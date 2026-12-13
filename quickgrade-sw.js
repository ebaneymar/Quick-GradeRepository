const root=new URL('./',self.location.href);
const prefix='quickgrade.github.shell.'+root.pathname+'.';
const name=prefix+'tseksuha-1.9.1';
const paths=['./','master/','account/','dashboard/','master/authority.json','quickgrade.webmanifest',
  ...['app.mjs','vault.mjs','crypto.mjs','grading.mjs','sheets.mjs','workspace-cache.mjs','record-format.mjs','workspace.html','dialogs.html','grading.css','dashboard.css','access.css','favicon.svg','tseksuha.png','icon-192.png','icon-512.png'].map(file=>'dashboard/'+file)];
const urls=new Set(paths.map(path=>new URL(path,root).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(name);
  await cache.addAll([...urls].map(url=>new Request(url,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==name)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||!urls.has(event.request.url))return;
  event.respondWith((async()=>{
    const cache=await caches.open(name);
    try{
      const response=await fetch(event.request);
      if(response.ok){await cache.put(event.request,response.clone());return response;}
      return (await cache.match(event.request))||response;
    }catch{return (await cache.match(event.request))||Response.error();}
  })());
});
