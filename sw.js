const CACHE='poule-v214-1'
const app=['./','./index.html','./manifest.webmanifest','./icon.svg','./lineup-model.mjs','./classic-comparison.mjs','./seven-app.mjs?v=2.1.4','./seven-ranking.mjs?v=2.1.3','./seven-core.mjs','./seven-standings.mjs?v=2.1.4','./seven.css?v=2.1.4']
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(app)).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('poule-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())))
self.addEventListener('fetch',e=>{
 const req=e.request,url=new URL(req.url)
 if(req.method!=='GET'||url.origin!==location.origin||!url.href.startsWith(self.registration.scope))return
 const asset=app.find(p=>new URL(p,self.registration.scope).pathname===url.pathname)
 if(!asset&&req.mode!=='navigate')return
 e.respondWith(fetch(req,req.mode==='navigate'?{cache:'no-cache'}:{}).then(async r=>{
  if(r.ok&&asset){const c=await caches.open(CACHE);await c.put(asset,r.clone())}
  return r
 }).catch(()=>caches.match(asset||'./index.html')))
})
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>cs.length?cs[0].focus():clients.openWindow('./')))})
