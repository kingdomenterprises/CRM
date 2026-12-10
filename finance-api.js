const prefixes = { invoice:"INV", receipt:"RCT", estimate:"EST", expense:"EXP", purchase_order:"PO" };
const types = Object.keys(prefixes);
const company = {name:"Kingdom Enterprises",city:"Hyderabad",currency:"INR"};
const columns = "id,type,serial,date,payload,subtotalPaise,taxPaise,totalPaise,version,createdAt,updatedAt";

function documentFromRow(row) {
  return {
    ...JSON.parse(row.payload), id:row.id, type:row.type,
    number:prefixes[row.type] + "-" + String(row.serial).padStart(5,"0"),
    date:row.date, subtotal:row.subtotalPaise/100, tax:row.taxPaise/100, total:row.totalPaise/100,
    version:row.version, createdAt:row.createdAt, updatedAt:row.updatedAt, currency:"INR"
  };
}

function scaled(value, places, label, max, reject) {
  const source = String(value ?? "");
  const match = /^(\d{1,12})(?:\.(\d+))?$/.exec(source);
  if (!match || (match[2]?.length || 0) > places) reject(422,"Check " + label + " and its decimal places.");
  const result = BigInt(match[1] + (match[2] || "").padEnd(places, "0"));
  if (result > max) reject(422,"The " + label + " exceeds the supported range.");
  return result;
}

function round(n, d) { return (n + d / 2n) / d; }
function paiseToRupees(value) { return Number(value) / 100; }

function validate(data, {reject, clean, choice, date}) {
  const type = choice(data.type, types, "document type");
  const issueDate = date(data.date,"document date",true);
  const taxMode = choice(data.taxMode ?? "none", ["add","inclusive","remove","none"],"tax mode");
  const payload = {
    party:clean(data.party,"customer or vendor name",200,true),
    partyPhone:clean(data.partyPhone,"contact number",40),
    companyAddress:clean(data.companyAddress,"company address",600),
    companyTaxId:clean(data.companyTaxId,"company tax ID",60),
    partyTaxId:clean(data.partyTaxId,"customer or vendor tax ID",60),
    partyAddress:clean(data.partyAddress,"address",600),
    dueDate:date(data.dueDate,"due date",false),
    reference:clean(data.reference,"reference",160),
    notes:clean(data.notes,"notes",3000),
    leadId:clean(data.leadId,"lead",100),
    paymentMethod:clean(data.paymentMethod,"payment method",80),
    category:clean(data.category,"expense category",100),
    taxLabel:choice(data.taxLabel ?? "GST",["GST","VAT","Sales Tax"],"tax label"),
    taxMode, items:[]
  };
  if (!Array.isArray(data.items) || !data.items.length || data.items.length > 100)
    reject(422,"Enter between 1 and 100 line items.");
  let subtotal = 0n, tax = 0n, removedTax = 0n;
  for (const item of data.items) {
    if (!item || typeof item !== "object") reject(422,"Enter a valid line item.");
    const description = clean(item.description,"item description",300,true);
    const unit = clean(item.unit,"unit",20);
    const quantity = scaled(item.quantity,3,"quantity",1000000000n,reject);
    const rate = scaled(item.rate,2,"rate",100000000000n,reject);
    const taxRate = taxMode === "none" ? 0n : scaled(item.taxRate ?? 0,2,"tax rate",10000n,reject);
    if (!quantity) reject(422,"Each item must have a positive quantity.");
    const amount = round(quantity * rate, 1000n);
    const reverse = taxMode === "inclusive" || taxMode === "remove";
    const base = reverse ? round(amount * 10000n, 10000n + taxRate) : amount;
    const deduction = taxMode === "remove" ? amount - base : 0n;
    const itemTax = taxMode === "remove" ? 0n : taxMode === "inclusive" ? amount - base : round(base * taxRate,10000n);
    subtotal += base; tax += itemTax; removedTax += deduction;
    if (subtotal + tax > 99999999999999n) reject(422,"This document exceeds the supported total.");
    payload.items.push({description,unit,quantity:Number(quantity)/1000,rate:paiseToRupees(rate),
      taxRate:Number(taxRate)/100,subtotal:paiseToRupees(base),tax:paiseToRupees(itemTax),removedTax:paiseToRupees(deduction),total:paiseToRupees(base+itemTax)});
  }
  payload.removedTax = paiseToRupees(removedTax);
  return {type,date:issueDate,payload,subtotal:Number(subtotal),tax:Number(tax),total:Number(subtotal+tax)};
}

function accessGuard({admin,owner,account}) {
  return admin ? {
    sql:" AND EXISTS(SELECT 1 FROM employees WHERE id=? AND owner=? AND account=? AND active=1 AND accessRole='Administrator')",
    values:[admin.id,owner,account]
  } : {sql:"",values:[]};
}

async function listDocuments(db,owner,guard) {
  const result = await db.prepare("SELECT "+columns+" FROM financeDocuments WHERE owner=?"+guard.sql+
    " ORDER BY date DESC,createdAt DESC,serial DESC").bind(owner,...guard.values).all();
  return result.results.map(documentFromRow);
}

function csvCell(value) {
  let field = String(value ?? "");
  if (/^[\s\uFEFF]*[=+@\-]/u.test(field) || /^[\r\n\t]/.test(field)) field = "'" + field;
  return '"' + field.replaceAll('"','""') + '"';
}

async function exportData({db,owner,parts,admin},guard,{reject}) {
  const dataset = parts[1];
  let headers, rows;
  if (dataset === "leads") {
    headers = ["Lead ID","Customer","Phone","Location","Source","Product","Stage","Assigned employee","Lead date","Follow-up","Notes","Updated at"];
    const result = await db.prepare("SELECT l.id,l.name,l.phone,l.location,l.source,l.product,l.stage,COALESCE(e.name,'') AS assignee,l.date,l.followUp,l.notes,l.updatedAt FROM leads l LEFT JOIN employees e ON e.id=l.employeeId AND e.owner=l.owner WHERE l.owner=?" + guard.sql + " ORDER BY l.date DESC,l.updatedAt DESC").bind(owner,...guard.values).all();
    rows = result.results.map(l=>[l.id,l.name,l.phone,l.location,l.source,l.product,l.stage,l.assignee,l.date,l.followUp,l.notes,l.updatedAt]);
  } else if (dataset === "employees") {
    headers = ["Employee ID","Name","Phone","Email","Designation","Access role","Status"];
    const result = await db.prepare("SELECT id,name,phone,email,designation,accessRole,active FROM employees WHERE owner=?"+(admin?" AND accessRole IN ('Salesman','Telecaller')":"")+guard.sql+" ORDER BY name").bind(owner,...guard.values).all();
    rows=result.results.map(e=>[e.id,e.name,e.phone,e.email,e.designation,e.accessRole,e.active?"Active":"Inactive"]);
  } else if (dataset === "documents") {
    headers = ["Document number","Type","Date","Customer or vendor","Phone","Address","Due date","Reference","Payment method","Category","Tax mode","Tax label","Currency","Subtotal","Tax","Total","Tax removed","Company address","Company tax ID","Customer or vendor tax ID","Notes","Lead ID","Line items (JSON)"];
    rows=(await listDocuments(db,owner,guard)).map(d=>[d.number,d.type,d.date,d.party,d.partyPhone,d.partyAddress,d.dueDate,d.reference,d.paymentMethod,d.category,d.taxMode,d.taxLabel,"INR",d.subtotal.toFixed(2),d.tax.toFixed(2),d.total.toFixed(2),(d.removedTax||0).toFixed(2),d.companyAddress,d.companyTaxId,d.partyTaxId,d.notes,d.leadId,JSON.stringify(d.items)]);
  } else reject(404,"Export not found.");
  const csv="\uFEFF"+[headers,...rows].map(row=>row.map(csvCell).join(",")).join("\r\n")+"\r\n";
  return new Response(csv,{headers:{"Content-Type":"text/csv; charset=utf-8","Cache-Control":"private, no-store","Content-Disposition":'attachment; filename="Kingdom_Enterprises_'+dataset+'.csv"'}});
}

export async function financeApi(context,helpers) {
  const {db,request,owner,parts} = context;
  const {reject,readBody,json,digest,clean} = helpers;
  const guard = accessGuard(context);
  const method = request.method;
  if (parts[0] === "export" && parts.length === 2 && method === "GET") return exportData(context,guard,helpers);
  if (parts[0] !== "finance") reject(404,"Finance endpoint not found.");
  if (parts.length === 1 && method === "GET")
    return json({documents:await listDocuments(db,owner,guard),types,company});
  const creating = method === "POST" && parts.length === 1;
  const editing = method === "PATCH" && parts.length === 2;
  if (!creating && !editing) reject(404,"Finance endpoint not found.");
  const input = await readBody(request);
  const record = validate(input,helpers);
  const payload = JSON.stringify(record.payload);
  const now = new Date().toISOString();
  let condition = guard.sql;
  const params = [...guard.values];
  if (record.payload.leadId) {
    condition += " AND EXISTS(SELECT 1 FROM leads WHERE id=? AND owner=?)";
    params.push(record.payload.leadId,owner);
  }
  if (editing) {
    if (!Number.isSafeInteger(input.version) || input.version < 1) reject(422,"Supply the current document version.");
    const result = await db.prepare("UPDATE financeDocuments SET date=?,payload=?,subtotalPaise=?,taxPaise=?,totalPaise=?,updatedAt=?,version=version+1 WHERE id=? AND owner=? AND type=? AND version=?"+
      condition+" RETURNING "+columns).bind(record.date,payload,record.subtotal,record.tax,record.total,now,parts[1],owner,record.type,input.version,...params).first();
    if (!result) reject(409,"The document changed, the selected lead is unavailable or access expired. Refresh before editing.");
    return json(documentFromRow(result));
  }
  const requestId = clean(input.requestId,"save request ID",96,true);
  if (!/^[A-Za-z0-9_-]{8,96}$/.test(requestId)) reject(422,"A valid save request ID is required.");
  const requestHash = await digest(JSON.stringify(record));
  const result = await db.prepare("INSERT INTO financeDocuments (id,owner,type,serial,date,payload,subtotalPaise,taxPaise,totalPaise,version,requestId,requestHash,createdAt,updatedAt) "+
    "SELECT ?,?,?,(SELECT COALESCE(MAX(serial),0)+1 FROM financeDocuments WHERE owner=? AND type=?),?,?,?,?,?,1,?,?,?,? WHERE 1=1"+
    condition+" ON CONFLICT(owner,requestId) DO NOTHING RETURNING "+columns)
    .bind(crypto.randomUUID(),owner,record.type,owner,record.type,record.date,payload,record.subtotal,record.tax,record.total,requestId,requestHash,now,now,...params).first();
  if (result) return json(documentFromRow(result),201);
  const previous = await db.prepare("SELECT "+columns+",requestHash FROM financeDocuments WHERE owner=? AND requestId=?"+
    guard.sql).bind(owner,requestId,...guard.values).first();
  if (previous?.requestHash === requestHash) return json(documentFromRow(previous));
  reject(409,previous?"This save ID belongs to a different document.":"The selected lead is unavailable or access has changed.");
}
