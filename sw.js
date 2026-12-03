/* Each release precaches just the assets it owns; safe on shared project origins. */
const root = new URL(self.registration.scope);
const namespace = 'lexi-pwa:'+root.pathname+':';
const release = namespace+'29cdc95292867516';
const files = ["app.js","app.webmanifest","exam.mjs","fsrs/index.mjs","icon-192.png","icon-512.png","index.html","style.css","training.mjs","words.js"];
const entries = files.map(file => new URL(file,root).href);
const assets = new Set(entries);
const home = new URL('index.html',root).href;
const expect = {
  '.html': /^text\/html(?:;|$)/i,
  '.js': /(?:java|ecma)script/i,
  '.mjs': /(?:java|ecma)script/i,
  '.css': /^text\/css(?:;|$)/i,
  '.webmanifest': /json/i,
  '.png': /^image\/png(?:;|$)/i
};

self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(release);
  try{
    await Promise.all(entries.map(async url=>{
      const req=new Request(url,{cache:'reload',credentials:'same-origin',redirect:'error'});
      const res=await fetch(req);
      const suffix=new URL(url).pathname.match(/\.[^.\/]+$/)?.[0];
      const type=res.headers.get('content-type')||'';
      if(!res.ok||(expect[suffix]&&!expect[suffix].test(type))||(!/\.html$/.test(url)&&/^text\/html/i.test(type))) {
        throw new Error('Invalid LEXI asset: '+url);
      }
      await cache.put(url,res);
    }));
  }catch(error){await caches.delete(release);throw error}
  await self.skipWaiting();
})()));

self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await Promise.all((await caches.keys()).filter(key=>key.startsWith(namespace)&&key!==release).map(key=>caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener('fetch',event=>{
  const req=event.request,u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==root.origin||!u.pathname.startsWith(root.pathname))return;
  u.search='';u.hash='';
  if(req.mode==='navigate'&&(u.href===root.href||u.href===home)){
    event.respondWith((async()=>{
      const shell=await (await caches.open(release)).match(home);
      if(shell)return shell;
      return fetch(req);
    })());
    return;
  }
  if(assets.has(u.href)){
    event.respondWith((async()=>{
      const cache=await caches.open(release);
      return (await cache.match(u.href))||fetch(req);
    })());
  }
});
