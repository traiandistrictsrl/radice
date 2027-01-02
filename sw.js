const CACHE='radice-v43';
const CORE=['./','./index.html','./live.js','./bar.js','./coach.js','./watch.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE&&k!=='radice-cfg').map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;
 if(r.mode==='navigate'){e.respondWith(fetch(r,{cache:'no-cache'}).then(res=>{const c=res.clone();caches.open(CACHE).then(x=>x.put('./index.html',c));return res}).catch(()=>caches.match('./index.html')));return}
 if(/\/(live|bar|coach|watch)\.js$/.test(new URL(r.url).pathname)){e.respondWith(fetch(r,{cache:'no-cache'}).then(res=>{const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c));return res}).catch(()=>caches.match(r)));return}
 e.respondWith(caches.match(r).then(hit=>hit||fetch(r).then(res=>{if(res.ok||res.type==='opaque'){const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c))}return res}).catch(()=>hit)))});
self.addEventListener('notificationclick',e=>{e.notification.close();const u=e.notification.data?.url||'./index.html';e.waitUntil(self.clients.matchAll({type:'window'}).then(cs=>{for(const c of cs){if('focus' in c){c.navigate(u);return c.focus()}}return self.clients.openWindow(u)}))});
self.addEventListener('periodicsync',e=>{if(e.tag!=='radice-remind')return;e.waitUntil((async()=>{const c=await caches.open('radice-cfg');const r=await c.match('./cfg.json');if(!r)return;const cfg=await r.json();const R=cfg.rem||{};if(!R.on)return;const now=new Date();const td=now.toISOString().slice(0,10);const hm=now.getHours()*60+now.getMinutes();const t2m=t=>{const [h,m]=(t||'0:0').split(':').map(Number);return h*60+m};
 const sent=await c.match('./sent-'+td);const done=sent?await sent.json():{};const note=async(k,t,b,url)=>{if(done[k])return;done[k]=1;await self.registration.showNotification(t,{body:b,icon:'icon-192.png',tag:'radice-'+k,data:{url}})};
 if((cfg.days||[]).includes(now.getDay())&&cfg.last!==td&&hm>=t2m(R.time))await note('train','È l’ora dell’allenamento','Valerio ti aspetta.','./index.html#oggi');
 if(R.ck&&cfg.ck!==td&&hm>=t2m(R.ckTime)&&hm<t2m(R.ckTime)+240)await note('check','Check-in di prontezza','Come hai dormito?','./index.html#oggi');
 if(R.diet&&cfg.food!==td&&hm>=t2m(R.dietTime))await note('diet','Diario alimentare','Segna i pasti di oggi.','./index.html#diario');
 await c.put('./sent-'+td,new Response(JSON.stringify(done)))})())});
