import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {api} from '../api.mjs';
import {maySend,bindInvitation,resolveIdentity,invitationHash,adminAccount,portalHeaders} from './access.mjs';

const token='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaabbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const owner='test-workspace', email='manager@example.test';
const verified={id:'test-auth-user',email,verified:true};
const origin='https://crm.example.test';
function database(){
  const db=new DatabaseSync(':memory:');
  for(const f of ['schema.sql','role-update.sql','login-update.sql','finance-update.sql'])db.exec(readFileSync(new URL('../'+f,import.meta.url),'utf8'));
  const insert=db.prepare('INSERT INTO employees(id,owner,name,email,accessRole) VALUES(?,?,?,?,?)');
  insert.run('admin',owner,'Manager',email,'Administrator');
  insert.run('sales',owner,'Seller','sales@example.test','Salesman');
  insert.run('caller',owner,'Caller','caller@example.test','Telecaller');
  insert.run('other','other-workspace','Other','other@example.test','Administrator');
  const lead=db.prepare("INSERT INTO leads(id,owner,name,phone,source,product,stage,employeeId,date,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)");
  for(const id of ['sales','caller'])lead.run('lead-'+id,owner,'Customer '+id,'9999999999','Meta','Mosquito Mesh','New',id,'2026-12-10','2026-12-10T00:00:00Z');
  return db;
}
function pgQuery(db){return async(sql,args)=>db.prepare(sql).all(Object.fromEntries(args.map((v,i)=>['$'+(i+1),v])));}
function env(db){return {DB:{prepare(sql){return {bind(...args){return {first:()=>db.prepare(sql).get(...args),all:()=>({results:db.prepare(sql).all(...args)})}}}},batch:async list=>Promise.all(list.map(s=>s.all()))}}}
function request(path,{method='GET',body,account,cookie,portal}={}){
  return new Request(origin+'/api/'+path,{method,headers:{'Content-Type':'application/json',Origin:origin,...(account?{'oai-authenticated-user-id':account}:{}),...(cookie?{Cookie:cookie}:{}),...(portal?{'x-crm-portal':portal}:{})},...(body?{body:JSON.stringify(body)}:{})});
}
test('invitation requires exact verified email, correct workspace, expiry and single use',async()=>{
  const db=database(),query=pgQuery(db),now=100000;
  db.prepare('UPDATE employees SET invitationHash=?,invitationExpires=? WHERE id=?').run(await invitationHash(token),now+100,'admin');
  assert.equal(await maySend(query,owner,email,token,now),true);
  assert.equal(await maySend(query,owner,'wrong@example.test',token,now),false);
  assert.equal(await maySend(query,owner,email,token,now+101),false);
  assert.equal(await maySend(query,'other-workspace',email,token,now),false);
  assert.equal(await bindInvitation(query,owner,{...verified,verified:false},token,now),false);
  assert.equal(await bindInvitation(query,owner,{...verified,email:'wrong@example.test'},token,now),false);
  assert.equal(await bindInvitation(query,owner,verified,token,now+101),false);
  assert.equal(await bindInvitation(query,owner,verified,token,now),true);
  assert.equal(await bindInvitation(query,owner,verified,token,now),false);
  assert.equal(await maySend(query,owner,email,'',now),true);
  assert.equal((await resolveIdentity(query,owner,'owner@example.test',verified)).kind,'administrator');
  assert.equal(await resolveIdentity(query,owner,'owner@example.test',{...verified,id:'different-user'}),null);
  db.prepare('UPDATE employees SET active=0 WHERE id=?').run('admin');
  assert.equal(await resolveIdentity(query,owner,'owner@example.test',verified),null);
  db.close();
});
test('only owner can issue admin invites; admin cannot promote or edit another admin',async()=>{
  const db=database(),e=env(db);
  db.prepare('UPDATE employees SET account=? WHERE id=?').run(adminAccount(verified.id),'admin');
  const admin={account:adminAccount(verified.id),portal:'sales',cookie:'crm_employee=admin'};
  assert.equal((await api(request('state'),e)).status,401);
  const state=await api(request('state',admin),e);
  assert.equal(state.status,200);assert.equal((await state.json()).role,'administrator');
  assert.equal((await api(request('employees/admin/access',{...admin,method:'POST',body:{}}),e)).status,403);
  assert.equal((await api(request('employees/admin',{...admin,method:'PATCH',body:{name:'Changed'}}),e)).status,403);
  assert.equal((await api(request('employees/sales',{...admin,method:'PATCH',body:{accessRole:'Administrator'}}),e)).status,403);
  const issued=await api(request('employees/admin/access',{account:owner,method:'POST',body:{}}),e);
  assert.equal(issued.status,200);assert.match((await issued.json()).url,/\/owner\/login#access=/);
  assert.equal(db.prepare('SELECT account FROM employees WHERE id=?').get('admin').account,null);
  db.close();
});
test('individual staff password and scoped leads; finance and unauthorized edits denied',async()=>{
  const db=database(),e=env(db);
  for(const id of ['sales','caller']){
    const r=await api(request('employees/'+id+'/credentials',{account:owner,method:'POST',body:{username:id,password:'example-password-123'}}),e);
    assert.equal(r.status,200);
    const login=await api(request('login',{method:'POST',body:{username:id,password:'example-password-123'}}),e);
    assert.equal(login.status,200);
    const cookie=login.headers.get('Set-Cookie').split(';')[0];
    const info=await api(request('state',{cookie}),e);assert.equal(info.status,200);
    const data=await info.json();assert.equal(data.leads.length,1);assert.equal(data.leads[0].id,'lead-'+id);
    assert.equal((await api(request('finance',{cookie}),e)).status,403);
    assert.equal((await api(request('employees',{cookie,method:'POST',body:{name:'Unauthorized',accessRole:'Salesman'}}),e)).status,403);
    assert.equal((await api(request('employees/'+id,{cookie,method:'PATCH',body:{name:'Unauthorized'}}),e)).status,403);
    assert.equal((await api(request('employees/'+id+'/credentials',{cookie,method:'POST',body:{username:'unauthorized',password:'example-password-123'}}),e)).status,403);
    assert.equal((await api(request('employees/admin/access',{cookie,method:'POST',body:{}}),e)).status,403);
    assert.equal((await api(request('leads/lead-'+(id==='sales'?'caller':'sales'),{cookie,method:'PATCH',body:{notes:'not allowed'}}),e)).status,409);
    if(id==='caller')assert.equal((await api(request('leads/lead-caller',{cookie,method:'PATCH',body:{stage:'Won'}}),e)).status,403);
    assert.equal((await api(request('leads/lead-'+id,{cookie,method:'PATCH',body:{stage:'Contacted'}}),e)).status,200);
    db.prepare('UPDATE employees SET active=0 WHERE id=?').run(id);
    assert.equal((await api(request('state',{cookie}),e)).status,401);
  }
  db.close();
});

test('employee portal cannot inherit an owner or admin session, even with mixed cookies',async()=>{
  const db=database(),e=env(db);
  const ownerIdentity={kind:'owner',account:owner,email:'owner@example.test',name:'Owner'};
  const resolve=async()=>ownerIdentity;
  const h=new Headers({'X-CRM-Portal':'sales','oai-authenticated-user-id':owner,'Cookie':'__Host-ke_owner=existing-owner-session; crm_employee=admin'});
  const filtered=await portalHeaders(new Request(origin+'/api/state',{headers:h}),()=>{throw Error('Employee portal must not resolve a management session')});
  assert.equal(filtered.has('oai-authenticated-user-id'),false);
  assert.equal(filtered.get('cookie'),'');
  assert.equal((await api(new Request(origin+'/api/state',{headers:filtered}),e)).status,401);
  const credentials=await api(request('employees/caller/credentials',{account:owner,method:'POST',body:{username:'caller',password:'example-password-123'}}),e);
  assert.equal(credentials.status,200);
  const login=await api(request('login',{method:'POST',body:{username:'caller',password:'example-password-123'}}),e);
  const staffCookie=login.headers.get('Set-Cookie').split(';')[0];
  h.set('cookie','__Host-ke_owner=existing-owner-session; '+staffCookie);
  const staffHeaders=await portalHeaders(new Request(origin+'/api/state',{headers:h}),resolve);
  const state=await api(new Request(origin+'/api/state',{headers:staffHeaders}),e);
  assert.equal(state.status,200);
  const data=await state.json();
  assert.equal(data.role,'telecaller');
  assert.equal(data.canFinance,false);
  assert.equal(data.leads.length,1);
  assert.equal(data.leads[0].employeeId,'caller');
  h.delete('x-crm-portal');
  const managementHeaders=await portalHeaders(new Request(origin+'/api/state',{headers:h}),resolve);
  assert.doesNotMatch(managementHeaders.get('cookie'),/ke_staff=/);
  assert.equal((await (await api(new Request(origin+'/api/state',{headers:managementHeaders}),e)).json()).role,'manager');
  db.close();
});
