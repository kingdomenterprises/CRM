import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { api } from '../api.js';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort()) db.exec(readFileSync('drizzle/'+file,'utf8'));
let beforeStatement;
const DB = {prepare(sql){return {bind(...args){const s=db.prepare(sql);return {first:()=>{beforeStatement?.(sql);return s.get(...args)},all:()=>({results:s.all(...args)})}}}},batch:qs=>qs.map(q=>q.all())};
const cookies={};
async function call(user,path,method='GET',body,status=200,portal=user!=='owner'){
  const req=new Request('https://crm.test/api/'+path,{method,headers:{cookie:cookies[user]||'','oai-authenticated-user-id':user,'oai-authenticated-user-email':user+'@example.org','content-type':'application/json','x-crm-portal':portal?'sales':'manager'},body:JSON.stringify(body)});
  const r=await api(req,{DB});if(r.headers.has("set-cookie"))cookies[user]=r.headers.get("set-cookie").split(";")[0];const value=await r.json();assert.equal(r.status,status,JSON.stringify(value));return value;
}
async function enroll(user,accessRole){
 const record=await call('owner','employees','POST',{name:user,email:user+'@example.org',accessRole},201);
 if(accessRole!=='Administrator'){
   await call('owner','employees/'+record.id+'/access','POST',{},404);
   await call('admin','employees/'+record.id+'/credentials','POST',{username:user,password:'Demo-pass-Example-123'});
   await call(user,'login','POST',{username:user,password:'incorrect'},401);
   await call(user,'login','POST',{username:user,password:'Demo-pass-Example-123'});
   await call(user,'employees/'+record.id+'/credentials','POST',{username:user,password:'New-pass-Example-123'},403);
   return record.id;
 }
 const inv=await call('owner','employees/'+record.id+'/access','POST',{});
 const token=inv.url.split('access=')[1];
 await call('wrong','session','POST',{token},403);
 await call(user,'session','POST',{token});
 return record.id;
}
const admin=await enroll('admin','Administrator'),caller=await enroll('caller','Telecaller'),seller=await enroll('seller','Salesman');
const create=(id)=>call('admin','leads','POST',{name:'Customer',phone:'9000000012',product:'Mosquito Mesh',source:'Meta',employeeId:id},201);
const first=await create(caller),second=await create(seller);
assert.equal((await call('admin','state')).leads.length,2);
for(const u of ['caller','seller']){
 assert.equal((await call(u,'state')).leads.length,1);
 assert.equal((await call(u,'state','GET',undefined,200,false)).leads.length,1);
 await call(u,'leads/'+first.id,'PATCH',{employeeId:seller},403);
}
for(const u of ['caller','seller','admin']){
 await call(u,'employees/'+seller,'PATCH',{accessRole:'Administrator'},403);
 await call(u,'employees/'+admin+'/access','POST',{},403);
}
await call('caller','leads/'+first.id,'PATCH',{stage:'Contacted',notes:'Called'});
await call('caller','leads/'+first.id,'PATCH',{stage:'Won'},403);
await call('seller','leads/'+first.id,'PATCH',{stage:'Quoted'},409);
await call('admin','leads/'+first.id,'PATCH',{employeeId:seller});
await call('seller','leads/'+first.id,'PATCH',{stage:'Quoted'});
// A delegated administrator must see the same team after returning to the main URL.
const temporary = await call('admin','employees','POST',{name:'Office rep',phone:'9012345678',designation:'Inside Sales',accessRole:'Telecaller'},201,false);
let directory = await call('admin','state','GET',undefined,200,false);
assert.equal(directory.role,'administrator');
assert.ok(directory.employees.every(e => e.accessRole !== 'Administrator'));
assert.equal(directory.employees.find(e=>e.id===temporary.id).phone,'9012345678');
await call('admin','employees/'+temporary.id,'PATCH',{name:'Field rep',designation:'Outside Sales',accessRole:'Salesman',active:false},200,false);
directory = await call('admin','state','GET',undefined,200,false);
const persisted=directory.employees.find(e=>e.id===temporary.id);
assert.deepEqual([persisted.name,persisted.designation,persisted.accessRole,persisted.active],['Field rep','Outside Sales','Salesman',false]);
assert.ok((await call('owner','state')).employees.some(e=>e.id===admin));
assert.deepEqual((await call('owner','state')).employees.find(e=>e.id===temporary.id),persisted);
for(const data of [{name:'Renamed'},{active:false},{accessRole:'Salesman'}])
  await call('admin','employees/'+admin,'PATCH',data,403,false);
await call('admin','employees','POST',{name:'New admin',email:'t@example.org',accessRole:'Administrator'},403,false);
await call('admin','employees/'+temporary.id,'PATCH',{accessRole:'Administrator'},403,false);
const foreign = await call('other','employees','POST',{name:'Other workspace'},201,false);
await call('admin','employees/'+foreign.id,'PATCH',{name:'Foreign rep'},404,false);
assert.ok(!directory.employees.some(e=>e.id===foreign.id));

// The owner can promote a target between the administrator's read and write.
beforeStatement=sql=>{
  if (!sql.startsWith('UPDATE employees SET name=')) return;
  beforeStatement=undefined;
  db.prepare("UPDATE employees SET accessRole='Administrator',email='promoted@example.org' WHERE id=?").run(temporary.id);
};
await call('admin','employees/'+temporary.id,'PATCH',{name:'Concurrent edit'},409);
assert.equal(db.prepare('SELECT name FROM employees WHERE id=?').get(temporary.id).name,'Field rep');

// Revocation after resolving the session must still block the INSERT.
beforeStatement=sql=>{
  if(!sql.startsWith('INSERT INTO employees')) return;
  beforeStatement=undefined;
  db.prepare('UPDATE employees SET active=0 WHERE id=?').run(admin);
};
await call('admin','employees','POST',{name:'Blocked insert'},409);
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM employees WHERE name='Blocked insert'").get().n,0);
db.prepare('UPDATE employees SET active=1 WHERE id=?').run(admin);

await call('owner','employees/'+admin,'PATCH',{active:false});
await call('admin','state','GET',undefined,403);
console.log('Role, identity binding, tenant isolation, reassignment and revocation checks passed.');

await call('owner','employees/'+seller+'/credentials','POST',{username:'seller',password:'Replacement-Example-123'});await call('seller','state','GET',undefined,403);
