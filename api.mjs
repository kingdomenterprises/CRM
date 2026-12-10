import { financeApi } from "./finance-api.js";

const stages = ["New", "Contacted", "Site Visit", "Quoted", "Won", "Lost"];
const products = ["UPVC Doors & Windows", "Mosquito Mesh", "Invisible Grill", "Ceiling Cloth Hanger"];
const sources = ["Meta", "Justdial"];
const employeeColumns = "id,name,phone,email,designation,accessRole,active,loginName";
const leadColumns = "id,name,phone,location,source,product,stage,employeeId,notes,followUp,date,updatedAt";
const invitationLifetime = 7 * 24 * 60 * 60 * 1000;

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function reject(status, message) { throw new RequestError(status, message); }
function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
}
function today() {
  return new Date(Date.now() + 19800000).toISOString().slice(0, 10);
}
async function readBody(request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) reject(415, "Send JSON content.");
  if (Number(request.headers.get("content-length")) > 32768) reject(413, "This record is too large.");
  const raw = await request.text();
  if (raw.length > 32768) reject(413, "This record is too large.");
  let result;
  try { result = JSON.parse(raw); } catch { reject(400, "Invalid JSON."); }
  if (!result || typeof result !== "object" || Array.isArray(result)) reject(400, "Enter a valid record.");
  return result;
}
function clean(value, label, max, required = false) {
  if (value == null && !required) return "";
  if (typeof value !== "string") reject(422, 'Invalid ' + label + '.');
  const result = value.trim();
  if ((required && !result) || result.length > max) reject(422, 'Check ' + label + '.');
  return result;
}
function date(value, label, required) {
  const result = clean(value, label, 10, required);
  if (!result) return "";
  const ms = Date.parse(result + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || !Number.isFinite(ms) ||
      new Date(ms).toISOString().slice(0, 10) !== result) reject(422, 'Check ' + label + '.');
  return result;
}
function choice(value, options, label) {
  if (!options.includes(value)) reject(422, "Choose a valid " + label + ".");
  return value;
}
function phone(value, required) {
  const result = clean(value, "phone number", 32, required);
  if (result && (!/^[+\d ()-]+$/.test(result) || !/^\d{7,15}$/.test(result.replace(/\D/g, ""))))
    reject(422, "Enter a phone number with 7–15 digits.");
  return result;
}
async function digest(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
function employeeRow(row) { return { ...row, active: Boolean(row.active) }; }
function displayName(request) {
  let name = request.headers.get("oai-authenticated-user-full-name");
  if (name && request.headers.get("oai-authenticated-user-full-name-encoding") === "percent-encoded-utf-8") {
    try { name = decodeURIComponent(name); } catch { name = ""; }
  }
  return name || request.headers.get("oai-authenticated-user-email")?.split("@")[0] || "Manager";
}
async function salesMember(db, request, account) {
  const cookie = request.headers.get("cookie")?.match(/(?:^|;\s*)crm_employee=([\w-]+)/)?.[1];
  const row = cookie
    ? await db.prepare("SELECT id,owner,name,accessRole FROM employees WHERE id=? AND account=? AND active=1 AND accessRole='Administrator'").bind(cookie, account).first()
    : await db.prepare("SELECT id,owner,name,accessRole FROM employees WHERE account=? AND active=1 AND accessRole='Administrator' ORDER BY id LIMIT 1").bind(account).first();
  if (!row) reject(403, "Open the personal sales access link from your manager.");
  return row;
}
async function activate(db, request, account) {
  const {token} = await readBody(request);
  if (typeof token !== "string" || token.length !== 72) reject(403, "This access link is invalid.");
  const hash = await digest(token);
  const email = (request.headers.get("oai-authenticated-user-email") || "").trim().toLowerCase();
  const row = await db.prepare("UPDATE employees SET account=?,invitationHash=NULL,invitationExpires=NULL WHERE invitationHash=? AND accessRole='Administrator' AND active=1 AND invitationExpires>? AND owner<>? AND lower(email)=? RETURNING id")
    .bind(account, hash, Date.now(), account, email).first();
  if (!row) reject(403, "Open an unused link with the employee’s registered account. Ask the manager for a new link if needed.");
  return json({ok:true}, 200, {"Set-Cookie":"crm_employee=" + row.id + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000"});
}
const staffRolesFilter = " AND accessRole IN ('Salesman','Telecaller')";
function adminGuard(admin, owner, account) {
  return admin ? {
    sql: " AND EXISTS (SELECT 1 FROM employees a WHERE a.id=? AND a.owner=? AND a.account=? AND a.active=1 AND a.accessRole='Administrator')",
    args: [admin.id, owner, account]
  } : {sql:"",args:[]};
}
async function saveEmployee(db, request, owner, id, admin, account) {
  const data = await readBody(request);
  const guard = adminGuard(admin,owner,account);
  if (admin && data.accessRole === "Administrator")
    reject(403,"Only the workspace owner can grant administrator access.");
  let existing;
  if (id) {
    existing = await db.prepare("SELECT " + employeeColumns + " FROM employees WHERE id=? AND owner=?").bind(id,owner).first();
    if (!existing) reject(404, "Employee not found.");
    if (admin && existing.accessRole === "Administrator")
      reject(403,"Only the workspace owner can change an administrator.");
    if (admin) guard.sql += staffRolesFilter;
    // Credential-reset decisions made before the UPDATE rely on these original values.
    guard.sql += " AND accessRole=? AND email=? AND active=?";
    guard.args.push(existing.accessRole,existing.email,existing.active);
  }
  const fields = {};
  if (!id || "name" in data) fields.name = clean(data.name, "employee name", 120, true);
  if (!id || "phone" in data) fields.phone = phone(data.phone, false);
  if (!id || "email" in data) {
    fields.email = clean(data.email, "email", 254).toLowerCase();
    if (fields.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) reject(422, "Enter a valid email address.");
  }
  if (!id || "designation" in data) fields.designation = clean(data.designation || "Salesman", "designation", 100, true);
  if ("accessRole" in data) fields.accessRole = choice(data.accessRole, ["Salesman","Telecaller","Administrator"], "access role");
  if ((fields.accessRole ?? existing?.accessRole) === "Administrator" && !(fields.email ?? existing?.email))
    reject(422,"Enter the administrator’s sign-in email before granting access.");
  if ("active" in data) {
    if (typeof data.active !== "boolean") reject(422, "Invalid employee status.");
    fields.active = Number(data.active);
  }
  if (id && ((fields.email !== undefined && fields.email !== existing.email) || fields.active === 0 || (fields.accessRole && fields.accessRole !== existing.accessRole))) {
    Object.assign(fields, {loginName:null,pwdHash:null,pwdSalt:null,sessionHash:null,sessionUntil:null,account:null, invitationHash:null, invitationExpires:null});
  }
  if (id && !Object.keys(fields).length) reject(422, "No employee changes provided.");
  const saved = await writeRecord(db, "employees", employeeColumns, fields, id, owner, guard.sql, guard.args);
  return json(employeeRow(saved), id ? 200 : 201);
}
// Tables, projections and field names are fixed by the handlers. All record values are bound.
async function writeRecord(db, table, projection, fields, id, owner, guard="", guardValues=[]) {
  const keys = Object.keys(fields);
  let statement;
  if (id) {
    statement = db.prepare("UPDATE " + table + " SET " + keys.map(k=>k+"=?").join(",") +
      " WHERE id=? AND owner=?" + guard + " RETURNING " + projection)
      .bind(...Object.values(fields), id, owner, ...guardValues);
  } else {
    statement = db.prepare("INSERT INTO " + table + " (id,owner,"+keys.join(",")+") SELECT "+
      Array(keys.length+2).fill("?").join(",") + (guard ? " WHERE 1=1" + guard : "") + " RETURNING " + projection)
      .bind(crypto.randomUUID(),owner,...Object.values(fields),...guardValues);
  }
  const saved = await statement.first();
  if (!saved) reject(409, "This record or its assignment has changed. Refresh and try again.");
  return saved;
}
async function saveLead(db, request, owner, member, id, admin, loginHash) {
  const data = await readBody(request);
  if (member?.accessRole === "Telecaller" && data.stage !== undefined && data.stage !== "Contacted")
    reject(403,"Telecallers may mark a new lead as Contacted.");
  if (member && Object.keys(data).some(k => !["stage","notes","followUp","updatedAt"].includes(k)))
    reject(403, "Sales staff can update stage, follow-up and notes for assigned leads.");
  const fields = {};
  if (!id || "name" in data) fields.name = clean(data.name, "customer name", 140, true);
  if (!id || "phone" in data) fields.phone = phone(data.phone, true);
  if (!id || "source" in data) fields.source = choice(data.source,sources,"lead source");
  if (!id || "product" in data) fields.product = choice(data.product,products,"product");
  if (!id || "stage" in data) fields.stage = choice(data.stage ?? "New",stages,"stage");
  if (!id || "date" in data) fields.date = date(data.date ?? today(), "lead date", true);
  if (!id || "location" in data) fields.location = clean(data.location,"location",200);
  if (!id || "followUp" in data) fields.followUp = date(data.followUp,"follow-up date",false);
  if (!id || "notes" in data) fields.notes = clean(data.notes,"notes",6000);
  if (!id || "employeeId" in data) fields.employeeId = clean(data.employeeId,"employee",80) || null;
  if (!Object.keys(fields).length) reject(422, "No lead changes provided.");
  fields.updatedAt = new Date().toISOString();
  let guard = "";
  const values = [];
  if (admin) {
    guard += " AND EXISTS (SELECT 1 FROM employees WHERE id=? AND owner=? AND account=? AND active=1 AND accessRole='Administrator' AND accessRole='Administrator')";
    values.push(admin.id,owner,request.headers.get("oai-authenticated-user-id"));
  }
  if (member?.accessRole === "Telecaller" && data.stage !== undefined) guard += " AND stage IN ('New','Contacted')";
  if (member) {
    guard += " AND employeeId=? AND EXISTS (SELECT 1 FROM employees WHERE id=? AND active=1 AND sessionHash=? AND sessionUntil>? AND accessRole=?)";
    values.push(member.id, member.id, loginHash,Date.now(),member.accessRole);
  }
  if (id && data.updatedAt) { guard += " AND updatedAt=?"; values.push(clean(data.updatedAt, "version", 40, true)); }
  if (fields.employeeId) {
    guard += " AND " + (id ? "(employeeId=? OR EXISTS (SELECT 1 FROM employees WHERE id=? AND owner=? AND active=1))"
                          : "EXISTS (SELECT 1 FROM employees WHERE id=? AND owner=? AND active=1)");
    if (id) values.push(fields.employeeId);
    values.push(fields.employeeId,owner);
  }
  return json(await writeRecord(db, "leads", leadColumns, fields,id,owner,guard,values), id ? 200 : 201);
}
async function handle(request, env) {
  const url = new URL(request.url);
  const account = request.headers.get("oai-authenticated-user-id");

  const method = request.method;
  if (method !== "GET" && (request.headers.get("sec-fetch-site") === "cross-site" ||
      (request.headers.has("origin") && new URL(request.headers.get("origin")).origin !== url.origin)))
    reject(403,"Use the CRM to make changes.");
  const db = env.DB;
  const parts = url.pathname.replace(/^\/api\//,"").replace(/\/$/,"").split("/");
  const [resource,id,action] = parts;
  if(resource==="login" && parts.length===1 && method==="POST") return passwordLogin(db,request);
  const rawSession = request.headers.get("cookie")?.match(/(?:^|;\s*)ke_staff=([a-f0-9]{64})(?:;|$)/)?.[1];
  const loginHash = rawSession ? await digest(rawSession) : null;
  if(resource==="logout" && method==="POST"){
    if(loginHash) await db.prepare("UPDATE employees SET sessionHash=NULL WHERE sessionHash=? RETURNING id").bind(loginHash).first();
    const response = json({ok:true});
    response.headers.append("Set-Cookie",staffCookie("",0,request));
    response.headers.append("Set-Cookie",staffCookie("",0,request,"crm_employee"));
    return response;
  }
  const signedStaff = loginHash ? await db.prepare("SELECT id,name,owner,accessRole FROM employees WHERE active=1 AND accessRole IN ('Telecaller','Salesman') AND sessionHash=? AND sessionUntil>?").bind(loginHash,Date.now()).first() : null;
  if(!signedStaff && !account) reject(401,"Sign in to your workspace.");
  if(resource==="session" && parts.length===1 && method==="POST" && !signedStaff) return activate(db,request,account);
  const financeRequest = resource === "finance" || resource === "export";
  const cookie = request.headers.get("cookie") || "";
  if (/(?:^|;\s*)ke_staff=/.test(cookie) && !signedStaff)
    reject(403, "Your staff session has expired. Sign in again.");
  const delegated = request.headers.get("x-crm-portal") === "sales" ||
    /(?:^|;\s*)crm_employee=/.test(cookie);
  const staff = signedStaff || (delegated ? await salesMember(db,request,account) : null);
  const admin = staff?.accessRole === "Administrator" ? staff : null;
  const member = admin ? null : staff;
  const owner = staff?.owner || account;
  if (member && resource === "employees") reject(403,"Employee management is restricted to the owner and administrators.");
  if (financeRequest) {
    if (member) reject(403,"Finance is available to the owner and administrators.");
    return financeApi({db,request,owner,admin,account,parts}, {reject,readBody,clean,date,choice,json,digest});
  }
  if (resource==="state" && parts.length===1 && method==="GET") {
    const guard = adminGuard(admin,owner,account);
    const args = member ? [owner,member.id] : [owner,...guard.args];
    const leadScope = member ? " AND employeeId=?" : guard.sql;
    const employeeScope = member ? " AND id=?" : guard.sql + (admin ? staffRolesFilter : "");
    const leadQuery = db.prepare("SELECT "+leadColumns+" FROM leads WHERE owner=?"+leadScope+" ORDER BY date DESC, updatedAt DESC");
    const empQuery = db.prepare("SELECT "+employeeColumns+" FROM employees WHERE owner=?"+employeeScope+" ORDER BY name COLLATE NOCASE");
    const [leadResult,empResult] = await db.batch([leadQuery.bind(...args),empQuery.bind(...args)]);
    return json({canFinance:!member,role:staff?staff.accessRole.toLowerCase():"manager",employeeId:member?.id || null,managerName:displayName(request),leads:leadResult.results,employees:empResult.results.map(employeeRow),stages,products,sources});
  }
  if (resource==="leads" && ((parts.length===1 && method==="POST" && !member) || (parts.length===2 && method==="PATCH"))) {
    return saveLead(db,request,owner,member,id,admin,loginHash);
  }
  if(resource==="employees" && parts.length===3 && action==="credentials" && method==="POST" && !member)
    return provision(db,request,owner,id,admin);
  if (resource==="employees" && !member && ((parts.length===1 && method==="POST") || (parts.length===2 && method==="PATCH")))
    return saveEmployee(db,request,owner,id,admin,account);
  if (staff) reject(403,"Only the workspace owner can grant administrator access.");
  if (resource==="employees" && parts.length===3 && action==="access" && method==="POST") {
    const token = crypto.randomUUID()+crypto.randomUUID();
    const result = await db.prepare("UPDATE employees SET invitationHash=?,invitationExpires=?,account=NULL WHERE id=? AND owner=? AND active=1 AND accessRole='Administrator' AND email<>'' RETURNING id")
      .bind(await digest(token),Date.now()+invitationLifetime,id,owner).first();
    if (!result) reject(404,"Choose an active employee in your workspace.");
    return json({url:url.origin+"/owner/login#access="+token});
  }
  reject(404,"CRM endpoint not found.");
}
export async function api(request,env) {
  try { return await handle(request,env); }
  catch (error) {
    if (error instanceof RequestError) return json({error:error.message},error.status);
    console.error("CRM request failed",error?.name);
    return json({error:"The database could not complete this request. Please try again."},500);
  }
}

function staffCookie(value,age,request,name="ke_staff"){
  const secure=new URL(request.url).protocol==="https:"?"; Secure":"";
  return name+"="+value+"; HttpOnly; SameSite=Lax; Path=/; Max-Age="+age+secure;
}
function randomHex(){
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
}
async function derive(password,salt){
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",iterations:100000,salt:enc.encode(salt)},key,256);
  return Array.from(new Uint8Array(bits),b=>b.toString(16).padStart(2,"0")).join("");
}
async function provision(db,request,owner,id,admin){
  const {username,password}=await readBody(request);
  const name=String(username||"").trim().toLowerCase();
  if(!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(name))reject(422,"Use 3–40 letters, numbers, dots, dashes or underscores for the username.");
  if(typeof password!=="string"||password.length<12||password.length>128)reject(422,"Choose a password of 12–128 characters.");
  const salt=randomHex(),value=await derive(password,salt);
  let guard="",args=[];
  if(admin){guard=" AND EXISTS(SELECT 1 FROM employees a WHERE a.id=? AND a.owner=? AND a.account=? AND a.active=1 AND a.accessRole='Administrator')";args=[admin.id,owner,request.headers.get("oai-authenticated-user-id")]}
  try{
    const row=await db.prepare("UPDATE employees SET loginName=?,pwdSalt=?,pwdHash=?,sessionHash=NULL,sessionUntil=NULL,account=NULL,invitationHash=NULL,failures=0,lockedUntil=0 WHERE id=? AND owner=? AND active=1 AND accessRole IN ('Salesman','Telecaller')"+guard+" RETURNING id").bind(name,salt,value,id,owner,...args).first();
    if(!row)reject(403,"Select an active salesman or telecaller.");
  }catch(e){if(/unique/i.test(String(e?.cause||e)))reject(409,"Username unavailable.");throw e}
  return json({ok:true});
}
async function passwordLogin(db,request){
  const {username,password}=await readBody(request);
  const name=String(username||"").trim().toLowerCase();
  const deny=()=>reject(401,"Login unsuccessful. Check your credentials or contact your administrator.");
  if(typeof password!=="string"||password.length>128||name.length>40)deny();
  const row=await db.prepare("SELECT id,pwdSalt,pwdHash,lockedUntil FROM employees WHERE loginName=? AND active=1 AND accessRole IN ('Salesman','Telecaller')").bind(name).first();
  if(!row||row.lockedUntil>Date.now())deny();
  const value=await derive(password,row.pwdSalt);
  if(value!==row.pwdHash){
    await db.prepare("UPDATE employees SET failures=CASE WHEN failures>=4 THEN 0 ELSE failures+1 END,lockedUntil=CASE WHEN failures>=4 THEN ? ELSE lockedUntil END WHERE id=? AND pwdHash=? RETURNING id").bind(Date.now()+900000,row.id,row.pwdHash).first();
    deny();
  }
  const secret=randomHex(),duration=12*3600;
  const ok=await db.prepare("UPDATE employees SET sessionHash=?,sessionUntil=?,failures=0,lockedUntil=0 WHERE id=? AND active=1 AND pwdHash=? AND lockedUntil<=? RETURNING id").bind(await digest(secret),Date.now()+duration*1000,row.id,value,Date.now()).first();
  if(!ok)deny();
  return json({ok:true},200,{"Set-Cookie":staffCookie(secret,duration,request)});
}
