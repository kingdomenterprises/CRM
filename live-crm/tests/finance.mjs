import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync,readFileSync } from "node:fs";
import { api } from "../api.js";

const database=new DatabaseSync(":memory:");
for (const file of readdirSync("drizzle").filter(f=>f.endsWith(".sql")).sort())
  database.exec(readFileSync("drizzle/"+file,"utf8"));
const DB = {
  prepare(sql) {
    const stmt=database.prepare(sql);
    return {bind(...args){ return {first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)})}; }};
  },
  batch:queries=>queries.map(q=>q.all())
};
const cookies = {};
async function call(user,path,{method="GET",body,status=200,portal=false}={}) {
  const headers={"oai-authenticated-user-id":user,"oai-authenticated-user-email":user+"@example.com",cookie:cookies[user]||"","content-type":"application/json"};
  if(portal)headers["x-crm-portal"]="sales";
  const response=await api(new Request("https://crm.example/api/"+path,{method,headers,body:JSON.stringify(body)}),{DB});
  const value=response.headers.get("content-type").startsWith("text/csv")?await response.text():await response.json();
  assert.equal(response.status,status,JSON.stringify(value));
  if(response.headers.has("set-cookie")) cookies[user]=response.headers.get("set-cookie").split(";")[0];
  return value;
}
const create=(user,body,status=201)=>call(user,"finance",{method:"POST",body,status});
const seed={type:"invoice",party:"=Untrusted client",date:"2026-12-07",notes:'Quotation, "A"\nconfirmed',requestId:"test-invoice-1",taxLabel:"GST",taxMode:"add",items:[{description:"UPVC window",unit:"sft",quantity:2.5,rate:270,taxRate:18}]};
const invoice=await create("owner",seed);
assert.deepEqual([invoice.subtotal,invoice.tax,invoice.total,invoice.number],[675,121.5,796.5,"INV-00001"]);
assert.equal((await create("owner",seed,200)).id,invoice.id);
await create("owner",{...seed,party:"Different party"},409);

for(const type of ["receipt","estimate","expense","purchase_order"]) {
  const doc=await create("owner",{...seed,type,requestId:"request-"+type,taxMode:"inclusive",items:[{description:"Service",quantity:1,rate:118,taxRate:18}]});
  assert.deepEqual([doc.subtotal,doc.tax,doc.total],[100,18,118]);
}
const withoutTax=await create("owner",{...seed,requestId:"remove-tax-one",taxMode:"remove",companyAddress:"Hyderabad",companyTaxId:"SellerID",partyTaxId:"PurchaserID",items:[{description:"Inclusive price",quantity:1,rate:118,taxRate:18}]});
assert.deepEqual([withoutTax.subtotal,withoutTax.tax,withoutTax.total,withoutTax.removedTax,withoutTax.companyTaxId],[100,0,100,18,"SellerID"]);
const changed=await call("owner","finance/"+invoice.id,{method:"PATCH",body:{...seed,taxMode:"none",version:1}});
assert.deepEqual([changed.version,changed.tax,changed.total,changed.items[0].taxRate],[2,0,675,0]);
await call("owner","finance/"+invoice.id,{method:"PATCH",body:{...seed,version:1},status:409});
await call("other","finance/"+invoice.id,{method:"PATCH",body:{...seed,version:2},status:409});
assert.equal((await call("other","finance")).documents.length,0);
assert.equal((await call("owner","finance")).documents.length,6);
await create("owner",{...seed,requestId:"invalid-quantity",items:[{description:"Error",quantity:-1,rate:3,taxRate:5}]},422);
await create("owner",{...seed,requestId:"invalid-rate",items:[{description:"Error",quantity:1,rate:0.005,taxRate:5}]},422);
await create("owner",{...seed,requestId:"foreign-lead",leadId:"outside-workspace"},409);
const decimal=await create("owner",{...seed,requestId:"test-decimals",items:[{description:"Decimal amount",quantity:"1.005",rate:"1.00",taxRate:"18.00"}]});
assert.deepEqual([decimal.subtotal,decimal.tax,decimal.total],[1.01,0.18,1.19]);
const secureCsv=await call("owner","export/documents");
assert.ok(secureCsv.includes('"\'=Untrusted client"'));
assert.ok(secureCsv.includes('"Quotation, ""A""\nconfirmed"'));
for(const role of ["Salesman","Telecaller","Administrator"]) {
  const user=role.toLowerCase();
  const employee=await call("owner","employees",{method:"POST",body:{name:user,email:user+"@example.com",accessRole:role},status:201});
  if(role==="Administrator") {
    const invitation=await call("owner","employees/"+employee.id+"/access",{method:"POST",body:{}});
    await call(user,"session",{method:"POST",body:{token:invitation.url.split("=")[1]}});
    assert.equal((await call(user,"finance")).documents.length,7);
    assert.equal((await call(user,"state",{portal:true})).canFinance,true);
    await create(user,{...seed,requestId:"admin-invoice"});
    for(const dataset of ["documents","leads","employees"]) await call(user,"export/"+dataset);
    await call("owner","employees/"+employee.id,{method:"PATCH",body:{active:false}});
    await call(user,"finance",{status:403});
  } else {
    await call("owner","employees/"+employee.id+"/credentials",{method:"POST",body:{username:user,password:"secret-example-12345"}});
    await call(user,"login",{method:"POST",body:{username:user,password:"secret-example-12345"}});
    for(const portal of [true,false]){
      assert.equal((await call(user,"state",{portal})).canFinance,false);
      await call(user,"finance",{portal,status:403});
      await call(user,"finance",{portal,method:"POST",body:seed,status:403});
      for(const dataset of ["documents","leads","employees"]) await call(user,"export/"+dataset,{portal,status:403});
    }
  }
}
console.log("Finance checks passed: five document types, tenant isolation, role permissions, revocation, exports, INR tax calculations, rounding, retries and version conflicts.");
