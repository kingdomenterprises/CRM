// Network-only: no customer records or invitation URLs enter an offline cache.
self.addEventListener('fetch',event=>{
 if(event.request.mode==='navigate' && new URL(event.request.url).origin===self.location.origin){
  event.respondWith(fetch(event.request).catch(()=>new Response('Connect to the internet and reopen Kingdom CRM to access your workspace.',{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}})));
 }
});
