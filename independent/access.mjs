// Administrator identity is bound to a verified Neon user, not a client header.
export const normalizeEmail=value=>typeof value==="string"?value.trim().toLowerCase():"";
export const isInvitation=value=>typeof value==="string"&&/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}){2}$/i.test(value);
export async function invitationHash(value){
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("");
}
export const adminAccount=id=>"neon-admin:"+id;
const eligible='owner=$1 AND active=1 AND "accessRole"=\'Administrator\' AND lower(trim(email))=$2';
export async function maySend(query,owner,email,invite,now=Date.now()){
  if(!email||email.length>254)return false;
  if(invite){
    if(!isInvitation(invite))return false;
    const rows=await query('SELECT id FROM employees WHERE '+eligible+' AND "invitationHash"=$3 AND "invitationExpires">$4 LIMIT 1',[owner,email,await invitationHash(invite),now]);
    return rows.length===1;
  }
  const rows=await query('SELECT id FROM employees WHERE '+eligible+' AND account LIKE \'neon-admin:%\' LIMIT 1',[owner,email]);
  return rows.length===1;
}
export async function bindInvitation(query,owner,user,invite,now=Date.now()){
  if(!user?.verified||!user.id||!isInvitation(invite))return false;
  const email=normalizeEmail(user.email);
  if(!email)return false;
  const rows=await query('UPDATE employees SET account=$5, "invitationHash"=NULL, "invitationExpires"=NULL WHERE '+eligible+' AND "invitationHash"=$3 AND "invitationExpires">$4 AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.owner=$1 AND e.account=$5 AND e.active=1 AND e."accessRole"=\'Administrator\') RETURNING id',[owner,email,await invitationHash(invite),now,adminAccount(user.id)]);
  return rows.length===1;
}
export async function resolveIdentity(query,owner,ownerEmail,user){
  if(!user?.verified||!user.id||!normalizeEmail(user.email))return null;
  if(normalizeEmail(user.email)===normalizeEmail(ownerEmail))return {kind:"owner",account:owner,name:"Shaik Azeem",email:normalizeEmail(user.email)};
  const rows=await query('SELECT id,name FROM employees WHERE '+eligible+' AND account=$3 LIMIT 2',[owner,normalizeEmail(user.email),adminAccount(user.id)]);
  if(rows.length!==1)return null;
  return {kind:"administrator",account:adminAccount(user.id),employeeId:rows[0].id,name:rows[0].name,email:normalizeEmail(user.email)};
}

// Portal intent only narrows permissions. Client headers never confer identity.
// The employee portal must never fall back to a previously signed-in manager.
export async function portalHeaders(request,resolveAdmin){
  const headers=new Headers(request.headers);
  const staffPortal=headers.get("x-crm-portal")==="sales";
  for(const key of [...headers.keys()])if(key.startsWith("oai-authenticated-"))headers.delete(key);
  headers.delete("x-crm-portal");
  const cookies=(headers.get("cookie")||"").split(";").map(v=>v.trim()).filter(v=>v&&!v.startsWith("crm_employee="));
  const auth=staffPortal?null:await resolveAdmin();
  const allowed=cookies.filter(v=>staffPortal?!v.startsWith("__Host-ke_owner="):!v.startsWith("ke_staff="));
  if(auth){
    headers.set("oai-authenticated-user-id",auth.account);
    headers.set("oai-authenticated-user-email",auth.email);
    headers.set("oai-authenticated-user-full-name",encodeURIComponent(auth.name));
    headers.set("oai-authenticated-user-full-name-encoding","percent-encoded-utf-8");
    if(auth.kind==="administrator"){
      headers.set("x-crm-portal","sales");
      allowed.push("crm_employee="+auth.employeeId);
    }
  }
  headers.set("cookie",allowed.join("; "));
  return headers;
}
