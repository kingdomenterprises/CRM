import {neon} from '@neondatabase/serverless';
import {api} from '../api.mjs';
import {adapter} from './postgres.mjs';
import {normalizeEmail,maySend,bindInvitation,resolveIdentity} from './access.mjs';

const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{"Cache-Control":"no-store",...headers}});
const cookieName="__Host-ke_owner";
const cookie=(value,age)=>cookieName+"="+encodeURIComponent(value)+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+age;
const readCookie=req=>{try{return decodeURIComponent(req.headers.get("cookie")?.match(/(?:^|;\s*)__Host-ke_owner=([^;]+)/)?.[1]||"")}catch{return ""}};
const ownerEmail=()=> "kingdomenterprisesofficial@gmail.com";
const authBase="https://ep-spring-river-bitklq1k.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth";
function sameOrigin(req){
  return req.headers.get("origin")===new URL(req.url).origin && req.headers.get("sec-fetch-site")!=="cross-site";
}
async function verifiedUser(token,sql){
  if(!token||typeof token!=="string"||token.length>512)return null;
  const rows=await sql.query('SELECT u.id,u.email,u.name,u."emailVerified" AS verified FROM neon_auth.session s JOIN neon_auth."user" u ON u.id=s."userId" WHERE s.token=$1 AND s."expiresAt">now() AND u."emailVerified"=true LIMIT 1',[token]);
  return rows[0]||null;
}
const workspace=env=>env.CRM_OWNER_ID.trim();
const queryFor=sql=>(text,args)=>sql.query(text,args);
async function identity(req,sql,env){
  return resolveIdentity(queryFor(sql),workspace(env),ownerEmail(env),await verifiedUser(readCookie(req),sql));
}
function cleanPortalCookies(headers,adminId){
  const values=(headers.get("cookie")||"").split(";").map(v=>v.trim()).filter(v=>v&&!v.startsWith("crm_employee="));
  if(adminId)values.push("crm_employee="+adminId);
  headers.set("cookie",values.join("; "));
}
function loginCookies(response,token){
  response.headers.append("Set-Cookie",cookie(token,token?86400:0));
  for(const key of ["ke_staff","crm_employee","ke_sales"])response.headers.append("Set-Cookie",key+"=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0");
  return response;
}
async function authPost(env,req,path,body){
  const target=authBase+path;
  let result;try{result=await fetch(target,{method:"POST",headers:{"Content-Type":"application/json","Origin":new URL(req.url).origin},body:JSON.stringify(body),redirect:"manual"});}catch(error){console.error("Neon auth network failure",error?.name);return {ok:false,status:503,data:{}};}
  let data={};try{data=await result.json()}catch{}
  if(!result.ok)console.warn("Neon auth upstream status",result.status);return {ok:result.ok,status:result.status,data};
}
const loginPage=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kingdom Enterprises CRM | Owner login</title><link rel="stylesheet" href="/style.css"><script src="/owner-login.js" defer></script></head><body><main class="gate"><div class="mark"><img src="/kingdom-enterprises.webp" alt="Kingdom Enterprises"></div><h1>Owner / administrator sign in</h1><p>Enter your registered email to receive a one-time code. New administrators must use their personal invitation link.</p><form id="send"><label>Email <input name="email" type="email" autocomplete="email" required></label><button class="btn primary">Send code</button></form><form id="verify" hidden><label>Verification code <input name="code" inputmode="numeric" autocomplete="one-time-code" required maxlength="10"></label><button class="btn primary">Sign in</button></form><p id="message" role="status"></p><a href="/sales">Employee sign in</a></main></body></html>`;
const loginJs=`let email="";const invitation=new URLSearchParams(location.hash.slice(1)).get("access")||"";if(invitation)history.replaceState(null,"",location.pathname);const message=document.getElementById("message");async function post(path,body){const res=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await res.json();if(!res.ok)throw Error(data.error||"Please retry.");return data;}document.getElementById("send").onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector("button");b.disabled=true;try{email=new FormData(e.target).get("email");await post("/owner/send",{email,invite:invitation});document.getElementById("verify").hidden=false;message.textContent="Check your email for the verification code."}catch(err){message.textContent=err.message}finally{b.disabled=false}};document.getElementById("verify").onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector("button");b.disabled=true;try{await post("/owner/verify",{email,invite:invitation,otp:new FormData(e.target).get("code")});location.replace("/")}catch(err){message.textContent=err.message}finally{b.disabled=false}};`;
export default {async fetch(req,env){
  try{
    const url=new URL(req.url),path=url.pathname;
    if(path==="/health")return json({status:"online",application:"Kingdom CRM independent"});
    if(path==="/owner-login.js")return new Response(loginJs,{headers:{"Content-Type":"text/javascript; charset=utf-8","Cache-Control":"no-store"}});
    if(path==="/owner/login"||path==="/signin-with-chatgpt")return new Response(loginPage,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'self'; frame-ancestors 'none'; base-uri 'none'"}});
    if(!env.DATABASE_URL||!env.CRM_OWNER_ID)return json({error:"Deployment configuration incomplete."},503);
    const sql=neon(env.DATABASE_URL.trim());
    if(path.startsWith("/owner/")){
      if(req.method!=="POST"||!sameOrigin(req))return json({error:"Invalid request origin."},403);
      if(path==="/owner/logout"){
        const token=readCookie(req);
        if(token)await sql.query('DELETE FROM neon_auth.session WHERE token=$1',[token]);
        return loginCookies(json({ok:true}),"");
      }
      if(!["/owner/send","/owner/verify"].includes(path))return json({error:"Not found."},404);
      if(!(req.headers.get("content-type")||"").startsWith("application/json"))return json({error:"Send JSON."},415);const raw=await req.text();if(raw.length>2048)return json({error:"Invalid request."},400);
      let body;try{body=JSON.parse(raw);if(!body||typeof body!=="object"||Array.isArray(body))throw Error()}catch{return json({error:"Invalid request."},400)}
      const email=normalizeEmail(body.email);
      const invite=typeof body.invite==="string"?body.invite:"";
      if(email===ownerEmail(env)&&invite)return json({error:"The owner must sign in without an employee invitation."},403);
      const ownerLogin=email===ownerEmail(env)&&!invite;
      if(!ownerLogin&&!await maySend(queryFor(sql),workspace(env),email,invite))return json({error:"Use your registered email and an active administrator invitation."},403);
      if(path==="/owner/send"){
        const r=await authPost(env,req,"/email-otp/send-verification-otp",{email,type:"sign-in"});
        return r.ok?json({ok:true}):json({error:r.status===503?"Verification service could not be reached. Please retry.":"Verification service refused the request (status "+r.status+"). Please report this code."},r.status===503?503:400);
      }
      const otp=String(body.otp||"");if(!/^\d{4,10}$/.test(otp))return json({error:"Invalid code."},400);
      const r=await authPost(env,req,"/sign-in/email-otp",{email,otp});
      const token=r.data.token;
      if(!r.ok||typeof token!=="string"||token.length>512)return json({error:"Verification failed. Request a new code."},401);
      const user=await verifiedUser(token,sql);
      if(!user||normalizeEmail(user.email)!==email)return json({error:"Verified email session required."},403);
      if(!ownerLogin&&invite&&!await bindInvitation(queryFor(sql),workspace(env),user,invite))return json({error:"Invitation expired, used, or assigned to another email."},403);
      const auth=await resolveIdentity(queryFor(sql),workspace(env),ownerEmail(env),user);
      if(!auth||(!ownerLogin&&auth.kind!=="administrator"))return json({error:"Your workspace access is not active."},403);
      return loginCookies(json({ok:true}),token);
    }
    if(path.startsWith("/api/")){
      if(req.method!=="GET"&&!sameOrigin(req))return json({error:"Invalid request origin."},403);
      // Never accept identity headers from public clients.
      const headers=new Headers(req.headers);
      for(const name of [...headers.keys()])if(name.startsWith("oai-authenticated-"))headers.delete(name);
      const staff=/^(?:.*;\s*)?ke_staff=/.test(req.headers.get("cookie")||"")||/(?:^|;\s*)ke_staff=/.test(req.headers.get("cookie")||"");
      const auth=staff?null:await identity(req,sql,env);
      cleanPortalCookies(headers,auth?.kind==="administrator"?auth.employeeId:null);
      headers.delete("x-crm-portal");
      if(auth){
        headers.set("oai-authenticated-user-id",auth.account);
        headers.set("oai-authenticated-user-email",auth.email);
        headers.set("oai-authenticated-user-full-name",encodeURIComponent(auth.name));
        headers.set("oai-authenticated-user-full-name-encoding","percent-encoded-utf-8");
        if(auth.kind==="administrator")headers.set("x-crm-portal","sales");
      }
      if(path.replace(/\/$/,"")==="/api/session")return json({error:"Open your administrator invitation in the email login page."},410);
      const clean=new Request(req,{headers});
      const response=await api(clean,{DB:adapter(queryFor(sql))});
      if(path.replace(/\/$/,"")==="/api/login"&&response.ok)response.headers.append("Set-Cookie",cookie("",0));
      return response;
    }
    if(path==="/"||path==="/index.html"){
      if(!await identity(req,sql,env))return Response.redirect(url.origin+"/owner/login",302);
    }
    if(path==="/sales"||path==="/sales/")return env.ASSETS.fetch(new Request(url.origin+"/index.html",req));
    if(path==="/mobile")return env.ASSETS.fetch(new Request(url.origin+"/mobile.html",req));
    return env.ASSETS.fetch(req);
  }catch(error){console.error("Independent CRM request failed",error?.name);return json({error:"CRM is temporarily unavailable."},503)}
}};
