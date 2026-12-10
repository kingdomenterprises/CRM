const install=document.querySelector('#install'),statusText=document.querySelector('#status');
let offer;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();offer=e;install.hidden=false});
install.onclick=async()=>{if(!offer)return;await offer.prompt();await offer.userChoice;offer=null;install.hidden=true};
document.querySelector('#share').onclick=async()=>{
 const url=new URL('/mobile',location.origin).href;
 try{if(navigator.share)await navigator.share({title:'Kingdom Enterprises CRM',url});
 else{await navigator.clipboard.writeText(url);statusText.textContent='Mobile link copied.'}}
 catch(e){if(e.name!=='AbortError')statusText.textContent=url}
};
if('serviceWorker' in navigator)navigator.serviceWorker.register('/crm-sw.js').catch(()=>{});
