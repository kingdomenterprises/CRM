import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync,existsSync,mkdirSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {api} from './api.mjs';

const root=new URL('./',import.meta.url);
const home=path.join(process.env.LOCALAPPDATA || os.homedir(),'Kingdom Enterprises CRM Offline');
mkdirSync(home,{recursive:true});
const db=new DatabaseSync(path.join(home,'kingdom.sqlite'));
db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='leads'").get()){
  db.exec('BEGIN;'+readFileSync(new URL('schema.sql',root),'utf8')+';COMMIT;');
}
const backupDir=path.join(home,'Backups');
mkdirSync(backupDir,{recursive:true});
function backup(){
  const date=new Date().toLocaleDateString('sv-SE');
  const dest=path.join(backupDir,date+'.sqlite');
  if(!existsSync(dest))db.prepare('VACUUM INTO ?').run(dest);
}
backup();setInterval(()=>{try{backup()}catch(e){console.error('Backup failed:',e.message)}},3600000).unref();
// Upgrade existing databases after taking the startup backup.
for(const [column,file] of [['accessRole','role-update.sql'],['loginName','login-update.sql']]){
 if(!db.prepare('PRAGMA table_info(employees)').all().some(c=>c.name===column)){
   db.exec('BEGIN;'+readFileSync(new URL(file,root),'utf8')+';COMMIT;');
 }
}
// Apply the finance migration once, in the same transaction as its version marker.
db.exec('CREATE TABLE IF NOT EXISTS local_upgrades (name TEXT PRIMARY KEY)');
if(!db.prepare('SELECT name FROM local_upgrades WHERE name=?').get('finance-1')){
  db.exec('BEGIN');
  try{
    db.exec(readFileSync(new URL('finance-update.sql',root),'utf8'));
    db.prepare('INSERT INTO local_upgrades(name) VALUES(?)').run('finance-1');
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
}
const DB={
  prepare(sql){return {bind(...args){const query=db.prepare(sql);return {first:()=>query.get(...args),all:()=>({results:query.all(...args)})}}}},
  batch:queries=>queries.map(q=>q.all())
};
const key=()=>randomBytes(32).toString('hex');
const hash=s=>createHash('sha256').update(s).digest('hex');
const launch=key(),manager=key();
const port=47831,origin='http://127.0.0.1:'+port;
const assets={'/finance.js':'finance.js','/finance.css':'finance.css','/mobile':'mobile.html','/mobile.js':'mobile.js','/crm.webmanifest':'crm.webmanifest','/crm-192.png':'crm-192.png','/crm-512.png':'crm-512.png','/crm-sw.js':'crm-sw.js','/':'index.html','/sales':'index.html','/index.html':'index.html','/app.js':'app.js','/import.js':'import.js','/style.css':'style.css','/kingdom-enterprises.webp':'kingdom-enterprises.webp','/favicon.svg':'kingdom-enterprises.webp'};
const types={png:'image/png',webmanifest:'application/manifest+json',html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css',webp:'image/webp'};
const cookie=(name,value)=>name+'='+value+'; Path=/; HttpOnly; SameSite=Strict';
const server=http.createServer(async(req,res)=>{
  const fail=(status,msg)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({error:msg}))};
  try{
    if(req.headers.host!=='127.0.0.1:'+port)return fail(403,'Use the local launch address.');
    const pathname=new URL(req.url,origin).pathname;
    res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
    if(pathname==='/launch/'+launch){res.writeHead(303,{'Set-Cookie':[cookie('ke_manager',manager),...['ke_staff','crm_employee','ke_sales'].map(n=>cookie(n,'')+'; Max-Age=0')],'Location':'/'});return res.end()}
    if(pathname==='/help'||pathname==='/signin-with-chatgpt'){res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'});return res.end('Manager: open the private URL printed in the CRM window. Staff: open /sales in your own browser profile and sign in with your issued username and password.')}
    if(Object.hasOwn(assets,pathname)){
      const file=assets[pathname];res.writeHead(200,{'Content-Type':types[file.split('.').pop()]});return res.end(readFileSync(new URL('public/'+file,root)));
    }
    if(!pathname.startsWith('/api/'))return fail(404,'Page not found.');
    if(req.method!=='GET'&&(req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site'))return fail(403,'Open the local CRM to make changes.');
    const cookies=Object.fromEntries((req.headers.cookie||'').split(/;\s*/).map(p=>p.split('=')));
    const activate=pathname==='/api/session'&&req.method==='POST';
    const sales=req.headers['x-crm-portal']==='sales'||activate||Boolean(cookies.ke_sales && cookies.crm_employee);
    const secret=activate?key():cookies.ke_sales;
    const headers={'content-type':req.headers['content-type']||'','origin':origin,'cookie':req.headers.cookie||'','x-crm-portal':sales?'sales':'manager'};
    if(sales&&secret)headers['oai-authenticated-user-id']='sales-'+hash(secret);
    else if(!sales&&cookies.ke_manager===manager){headers['oai-authenticated-user-id']='local-owner';headers['oai-authenticated-user-full-name']='Office Manager'}
    const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>131072)return fail(413,'Record too large.');chunks.push(chunk)}
    const body=Buffer.concat(chunks).toString('utf8');
    const result=await api(new Request(origin+req.url,{method:req.method,headers,...(body?{body}:{})}),{DB});
    const issued=result.headers.getSetCookie();
    if(activate&&result.ok)issued.push(cookie('ke_sales',secret)+'; Max-Age=31536000');
    if(issued.length)res.setHeader('Set-Cookie',issued);
    for(const name of ['Content-Type','Content-Disposition']){if(result.headers.has(name))res.setHeader(name,result.headers.get(name));}
    res.writeHead(result.status);res.end(Buffer.from(await result.arrayBuffer()));
  }catch(e){console.error(e.message);if(!res.headersSent)fail(500,'Local request failed.');else res.end()}
});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'CRM port is busy. Use the existing CRM window or close it and retry.':e.message);process.exit(1)});
server.listen(port,'127.0.0.1',()=>{
 const url=origin+'/launch/'+launch;
 console.log('Kingdom Enterprises CRM\nPrivate manager link: '+url+'\nDatabase: '+home+'\nKeep this window open. Press Ctrl+C to stop.');
 if(process.platform==='win32')spawn('explorer.exe',[url],{stdio:'ignore'}).unref();
});
