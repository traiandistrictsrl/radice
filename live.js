// Valerio dal vivo: stima della postura sul dispositivo (MediaPipe Pose Landmarker),
// conteggio ripetizioni, angoli e correzioni vocali. Nessun dato lascia il telefono.
import {FilesetResolver,PoseLandmarker,HandLandmarker} from './vendor/vision_bundle.mjs';
import {BAR_OF,LOSS_OPTS,DISC_OPTS,makeBar,drawBar,lossOf,shouldStop} from './bar.js';

const L={nose:0,ls:11,rs:12,le:13,re:14,lw:15,rw:16,lh:23,rh:24,lk:25,rk:26,la:27,ra:28};
const EDGES=[[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[27,31],[28,32]];
const ang=(a,b,c)=>{const v1=[a.x-b.x,a.y-b.y],v2=[c.x-b.x,c.y-b.y];const d=Math.hypot(...v1)*Math.hypot(...v2)||1;return Math.acos(Math.max(-1,Math.min(1,(v1[0]*v2[0]+v1[1]*v2[1])/d)))*180/Math.PI};
const vis=(p,ids)=>ids.every(i=>(p[i]?.visibility??0)>.5);
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,visibility:Math.min(a.visibility,b.visibility)});

// Modalità: name, kind rep|hold, side landmarks, metric, soglie, cue
export const MODES={
 squat:{n:'Squat',kind:'rep',tip:''},
 lunge:{n:'Affondo / split squat',kind:'rep',tip:''},
 hinge:{n:'Stacco rumeno / cerniera d’anca',kind:'rep',tip:''},
 push:{n:'Piegamenti',kind:'rep',tip:''},
 press:{n:'Spinta sopra la testa',kind:'rep',tip:''},
 plank:{n:'Plank',kind:'hold',tip:''},
 raise:{n:'Alzate laterali',kind:'rep',tip:''},
 curl:{n:'Curl',kind:'rep',tip:''},
 bench:{n:'Panca (bilanciere o manubri)',kind:'rep',tip:''},
 row:{n:'Rematore',kind:'rep',tip:''},
 pull:{n:'Trazioni / lat machine',kind:'rep',tip:''},
 facepull:{n:'Face pull',kind:'rep',tip:''},
 pushd:{n:'Push down',kind:'rep',tip:''},
 legpr:{n:'Leg press',kind:'rep',tip:''},
 hipth:{n:'Hip thrust',kind:'rep',tip:''},
 legcurl:{n:'Leg curl',kind:'rep',tip:''},
 hanglr:{n:'Sollevamento gambe',kind:'rep',tip:''},
 birddog:{n:'Bird dog',kind:'rep',tip:''},
 fly:{n:'Croci / pectoral machine',kind:'rep',tip:''},
 abd:{n:'Abductor / adductor machine',kind:'rep',tip:''},
 calf:{n:'Calf raise (polpacci)',kind:'rep',tip:''},
 shrug:{n:'Scrollate',kind:'rep',tip:''},
 arc:{n:'Braccia tese (alzate frontali, pulldown)',kind:'rep',tip:''},
 pallof:{n:'Pallof press',kind:'hold',tip:''},
 farmer:{n:'Farmer walk',kind:'hold',tip:''},
 zhan:{n:'Zhan zhuang (albero)',kind:'hold',tip:''}
};
export const MODE_OF={pecdeck:'fly:pec',cfly:'fly',cablexo:'fly',pecfly:'fly',revfly:'fly:rev',dbrevfly:'fly:rev',abduct:'abd',adduct:'abd:add',calf:'calf',seatcalf:'calf:seat',shrug:'shrug',bbshrug:'shrug',frontr:'arc',straparm:'arc:down',dips:'bench:dip',benchdip:'bench:dip',hyper:'hinge',lowrow:'row',machrow:'row',cablecurl:'curl',hammer:'curl',ropepd:'pushd',ohtri:'pushd:oh',chestpr:'bench',shpress:'press',legext:'legpr:ext',latraise:'raise',curl:'curl',bench:'bench',dbbench:'bench',incdb:'bench',floorpr:'bench:floor',bbrow:'row',dbrow:'row',cable:'row',csrow:'row:sup',invrow:'row:inv',pullup:'pull',lat:'pull',apull:'pull',bandlat:'pull',facepull:'facepull',pushd:'pushd',legpr:'legpr',hipth:'hipth',legcurl:'legcurl',hanglr:'hanglr',birddog:'birddog',pallof:'pallof',farmer:'farmer',backsq:'squat',gobsq:'squat',boxsq:'squat',hack:'squat',revlu:'lunge',bulg:'lunge',stepup:'lunge',rdlbb:'hinge',rdldb:'hinge',trapdl:'hinge',slrdl:'hinge',kbsw:'hinge:sw',pushup:'push',ohp:'press',dbohp:'press',landm:'press',pike:'push',sideplk:'plank',deadbug:'plank'};

let landmarker=null;
const TILT={roll:null,pitch:null,t:0,on:false};
function tiltStart(){if(TILT.on)return;TILT.on=true;addEventListener('devicemotion',e=>{const g=e.accelerationIncludingGravity;if(!g||g.x==null||g.y==null)return;const n=Math.hypot(g.x,g.y,g.z||0)||1;
 const r=Math.atan2(Math.abs(g.x),Math.abs(g.y))*180/Math.PI,pt=Math.asin(Math.max(-1,Math.min(1,(g.z||0)/n)))*180/Math.PI;const k=TILT.roll==null?1:.15;TILT.roll=TILT.roll==null?r:TILT.roll+(r-TILT.roll)*k;TILT.pitch=TILT.pitch==null?pt:TILT.pitch+(pt-TILT.pitch)*k;TILT.t=Date.now()})}
async function tiltPerm(){try{if(typeof DeviceMotionEvent!=='undefined'&&typeof DeviceMotionEvent.requestPermission==='function')await DeviceMotionEvent.requestPermission()}catch(e){}tiltStart()}
const tiltNow=()=>TILT.roll==null||Date.now()-TILT.t>1500?null:{roll:TILT.roll,pitch:TILT.pitch};
function tiltBadge(el,maxR,maxP){const T=tiltNow();if(!el)return true;if(!T){el.textContent='Livella non disponibile: appoggia il telefono dritto';el.className='lv-lvl warn';return null}
 const okR=T.roll<=maxR,okP=Math.abs(T.pitch)<=maxP;el.className='lv-lvl '+(okR&&okP?'ok':'bad');el.textContent=okR&&okP?`Telefono dritto ✓ (${T.roll.toFixed(1)}°)`:!okR?`Telefono storto di ${T.roll.toFixed(1)}°: raddrizzalo`:`Telefono ${T.pitch>0?'rivolto in alto':'rivolto in basso'} di ${Math.abs(T.pitch).toFixed(0)}°: mettilo verticale`;return okR&&okP}
export const __tilt=TILT;
const WIDE={width:{ideal:1920},height:{ideal:1440},resizeMode:'none'};
const isFrontCam=d=>/front|user|anterior|frontal|selfie|facetime/i.test(d.label||'');
async function lensInfo(stream,facing){try{const tr=stream.getVideoTracks()[0];const cap=tr.getCapabilities?.()||{};const fm=tr.getSettings().facingMode||facing;const all=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'&&d.label);return{zoomMin:cap.zoom&&cap.zoom.min<1?cap.zoom.min:null,cams:fm==='user'?all.filter(isFrontCam):all.filter(d=>!isFrontCam(d))}}catch(e){return{zoomMin:null,cams:[]}}}
async function load(onProgress){if(landmarker)return landmarker;onProgress?.('Carico il modello di Valerio (circa 20 MB, solo la prima volta)…');
 const base=new URL('vendor',location.href).href;const fs=await FilesetResolver.forVisionTasks(base);
 const opts=d=>({baseOptions:{modelAssetPath:base+'/pose_landmarker_lite.task',delegate:d},runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.5,minTrackingConfidence:.5});
 try{landmarker=await PoseLandmarker.createFromOptions(fs,opts('GPU'))}catch(e){landmarker=await PoseLandmarker.createFromOptions(fs,opts('CPU'))}
 return landmarker}

// voce
let voiceOn=true,lastSaid={},lastKey='',hushT=0,ansN=0;
// Valerio tace mentre gli parli (pass) e mentre risponde a una domanda; lo stop di sicurezza passa sempre
const quiet=key=>key!=='stop'&&Date.now()<hushT;
function hush(ms=5000){hushT=Date.now()+ms;ansN++;try{speechSynthesis.cancel()}catch(e){}}
function answer(t){const id=++ansN;if(!voiceOn||!('speechSynthesis' in window)){hushT=0;return}try{speechSynthesis.cancel();hushT=Date.now()+t.length*90+1500;window.radiceSaid?.(t);const P=t.match(/[^.!?]+[.!?]*/g)||[t];P.forEach((x,i)=>{let u;if(window.radiceVoiceUtt)u=window.radiceVoiceUtt(x.trim());else{u=new SpeechSynthesisUtterance(x.trim());u.lang='it-IT'}u.rate=1.05;if(i===P.length-1)u.onend=()=>{if(id===ansN)hushT=Date.now()+300};speechSynthesis.speak(u)})}catch(e){hushT=0}}
function say(t,key=t,gap=4500){if(!voiceOn||!('speechSynthesis' in window)||quiet(key))return;const now=Date.now();if(lastSaid[key]&&now-lastSaid[key]<gap)return;
 // mentre dice il numero della ripetizione si può accodare una sola correzione; sopra il resto non si parla
 if(key!=='rep'&&key!=='stop'&&speechSynthesis.speaking&&(lastKey!=='rep'||speechSynthesis.pending))return;lastSaid[key]=now;lastKey=key;let u;if(window.radiceVoiceUtt)u=window.radiceVoiceUtt(t);else{u=new SpeechSynthesisUtterance(t);u.lang='it-IT'}u.rate=1.05;if(key==='rep'||key==='stop')speechSynthesis.cancel();window.radiceSaid?.(t);speechSynthesis.speak(u)}
const NUM=['zero','uno','due','tre','quattro','cinque','sei','sette','otto','nove','dieci','undici','dodici','tredici','quattordici','quindici','sedici','diciassette','diciotto','diciannove','venti'];

// Analizzatore per modalità
export const NEED={squat:{req:['h','k','a'],opt:['s'],lbl:'anca, ginocchio e caviglia (spalla utile)',place:'Telefono in verticale, appoggiato all’altezza delle anche, di lato a te, a circa 2 metri. Bastano dalle spalle ai piedi.'},
 lunge:{req:['h','k','a'],opt:['s'],lbl:'anca, ginocchio e caviglia',place:'Telefono in verticale, all’altezza delle anche, di lato, a circa 2 metri.'},
 hinge:{req:['s','h','k'],opt:['a','ear'],lbl:'spalla, anca e ginocchio',place:'Telefono in verticale, all’altezza dell’anca, di lato, a 1,5 metri. Bastano spalla, anca e ginocchio: i piedi possono restare fuori.'},
 push:{req:['s','e','w','h'],opt:['a','k'],lbl:'spalla, gomito, polso e anca',place:'Telefono a terra in orizzontale, di lato, a 1,5-2 metri.'},
 press:{req:[],opt:[],lbl:'spalle, gomiti e polsi',place:'Telefono di fronte a te, in verticale, a 1,5 metri: dalla testa alle anche.'},
 plank:{req:['s','h'],opt:['a','k'],lbl:'spalla, anca e ginocchio o caviglia',place:'Telefono a terra in orizzontale, di lato, a 1,5-2 metri.'},
 raise:{req:[],opt:[],lbl:'spalla, gomito e anca del braccio che lavora',place:'Telefono di fronte a te, in verticale, a 1,5-2 metri: dalla testa alle anche. Puoi lavorare con due braccia o con uno solo.'},
 curl:{req:['s','e','w','h'],opt:[],lbl:'spalla, gomito e polso',place:'Telefono di lato a te, in verticale, a 1,5 metri: dalla testa alle anche.'},
 bench:{req:['s','e','w','h'],opt:[],lbl:'spalla, gomito, polso e anca',place:'Telefono di lato alla panca, all’altezza della panca, a 1,5-2 metri: dalla testa alle anche.'},
 row:{req:['s','e','w','h'],opt:['k','a'],lbl:'spalla, gomito, polso e anca',place:'Telefono di lato, all’altezza delle anche, a 1,5-2 metri.'},
 pull:{req:[],opt:[],lbl:'testa, spalle, gomiti e polsi',place:'Telefono davanti a te, in verticale, a 2 metri, inclinato in su se serve: mani e testa sempre nell’inquadratura.'},
 facepull:{req:[],opt:[],lbl:'testa, spalle, gomiti e polsi',place:'Telefono davanti a te o un po’ di lato, in verticale, a 1,5-2 metri: dalla testa alle anche.'},
 pushd:{req:['s','e','w'],opt:['h'],lbl:'spalla, gomito e polso',place:'Telefono di lato, in verticale, a 1,5 metri: dalla testa alle anche.'},
 legpr:{req:['h','k','a'],opt:[],lbl:'anca, ginocchio e caviglia',place:'Telefono di lato alla macchina, a 1,5-2 metri, all’altezza del sedile.'},
 hipth:{req:['s','h','k'],opt:['a'],lbl:'spalla, anca e ginocchio',place:'Telefono a terra di lato, a 1,5-2 metri.'},
 legcurl:{req:['h','k','a'],opt:[],lbl:'anca, ginocchio e caviglia',place:'Telefono di lato alla macchina, a 1,5-2 metri.'},
 hanglr:{req:['s','h','k'],opt:['a'],lbl:'spalla, anca e ginocchio',place:'Telefono di lato alla sbarra, a 2-3 metri, inclinato in su: dalle mani alle ginocchia.'},
 birddog:{req:['s','h','k'],opt:['a','w'],lbl:'spalla, anca e ginocchio',place:'Telefono a terra di lato, a 1,5-2 metri.'},
 fly:{req:[],opt:[],lbl:'spalle, gomiti e polsi',place:'Telefono di fronte a te (per le alzate posteriori va bene anche dietro), in verticale, a 1,5-2 metri: dalla testa alle anche, mani sempre nell’inquadratura.'},
 abd:{req:[],opt:[],lbl:'anche e ginocchia',place:'Telefono di fronte alla macchina, all’altezza del sedile, a 1,5-2 metri: dalle spalle ai piedi.'},
 calf:{req:['k','a','f'],opt:[],lbl:'ginocchio, caviglia e punta del piede',place:'Telefono di lato, basso, a circa 1,5 metri: bastano dalle ginocchia ai piedi.'},
 shrug:{req:[],opt:[],lbl:'testa e spalle',place:'Telefono di fronte a te, in verticale, a 1,5 metri: dalla testa alle anche.'},
 arc:{req:['s','e','h'],opt:['w'],lbl:'anca, spalla e gomito',place:'Telefono di lato, in verticale, a 2 metri: dalle mani alzate alle anche.'},
 pallof:{req:[],opt:[],lbl:'spalle e anche',place:'Telefono davanti a te, in verticale, a 1,5-2 metri: dalla testa alle ginocchia. Il cavo arriva di lato.'},
 farmer:{req:[],opt:[],lbl:'spalle e anche',place:'Telefono davanti a te, a 3-4 metri: cammina verso di lui.'},
 zhan:{req:[],opt:[],lbl:'spalle, anche e ginocchia',place:'Telefono di fronte a te, a 2 metri, all’altezza della pancia. I piedi possono restare fuori.'}};
for(const k in MODES)MODES[k].tip=NEED[k].place;
const PTN={f:'punta del piede',s:'spalla',e:'gomito',w:'polso',h:'anca',k:'ginocchio',a:'caviglia',ear:'orecchio'};
const V=.45;const vv=(p,i)=>(p[i]?.visibility??0)>V;
const JN={7:'testa',8:'testa',11:'spalla',12:'spalla',13:'gomito',14:'gomito',15:'polso',16:'polso',23:'anca',24:'anca',25:'ginocchio',26:'ginocchio',27:'caviglia',28:'caviglia'};
const SEGN={'spalla-gomito':'braccio','gomito-polso':'avambraccio','spalla-anca':'busto e schiena','anca-ginocchio':'coscia e anca','ginocchio-caviglia':'ginocchio e gamba','spalla-spalla':'linea delle spalle','anca-anca':'bacino','testa-spalla':'collo e testa'};
function segName(a,b){const x=JN[a],y=JN[b];if(!x||!y)return null;return SEGN[x+'-'+y]||SEGN[y+'-'+x]||null}
// ---- Discesa del peso ----
// low: come cambia l'angolo misurato mentre il peso scende (-1 cala, 1 cresce).
// when: 'pre' la discesa viene prima della salita (squat), 'end' chiude la ripetizione (curl), 'next' arriva dopo che la ripetizione è già contata (spinte sopra la testa).
// R: inversione minima, min: escursione minima, in gradi (per 'pull' in % della larghezza spalle).
const DOWN='Scendi più lento: circa 2 secondi',BACK='Torna più lento: circa 2 secondi';
const TEMPO={squat:{low:-1,when:'pre',t:DOWN},lunge:{low:-1,when:'pre',t:DOWN},hinge:{low:-1,when:'pre',t:DOWN},push:{low:-1,when:'pre',t:DOWN},bench:{low:-1,when:'pre',t:DOWN},legpr:{low:-1,when:'pre',t:DOWN},'legpr:ext':{low:-1,when:'next',t:BACK},
 press:{low:-1,when:'next',t:DOWN},raise:{low:-1,when:'end',t:DOWN},curl:{low:1,when:'end',t:DOWN},row:{low:1,when:'end',t:BACK},pull:{low:-1,when:'end',t:BACK,R:20,min:50},facepull:{low:1,when:'end',t:BACK},pushd:{low:-1,when:'end',t:BACK},hipth:{low:-1,when:'end',t:DOWN},legcurl:{low:1,when:'end',t:BACK},hanglr:{low:1,when:'end',t:DOWN},
 fly:{low:1,when:'end',t:BACK},'fly:rev':{low:-1,when:'end',t:BACK},abd:{low:-1,when:'end',t:BACK,R:8,min:18},'abd:add':{low:1,when:'end',t:BACK,R:8,min:18},arc:{low:-1,when:'end',t:DOWN},'arc:down':{low:1,when:'end',t:BACK},'hinge:sw':null};
const SLOW=.9,VSLOW=.55; // secondi: sotto SLOW la discesa è troppo veloce, sotto VSLOW il peso cade
// Durata della discesa tra il punto alto hi e quello basso lo ({t in ms,h altezza}): tempo fra il 90% e il 10% dell'escursione,
// riportato all'intero movimento, così le pause in alto e in basso non contano.
export function dropTime(buf,hi,lo){const a=lo.h+.9*(hi.h-lo.h),b=lo.h+.1*(hi.h-lo.h);let ta=null;const X=(p,q,y)=>p.t+(q.t-p.t)*(p.h-y)/(p.h-q.h);
 for(let i=1;i<buf.length;i++){const p=buf[i-1],q=buf[i];if(q.t<=hi.t)continue;if(p.t>=lo.t)break;if(p.h>a&&q.h<=a)ta=X(p,q,a);if(ta!=null&&p.h>b&&q.h<=b)return(X(p,q,b)-ta)/700}
 return null}
// Segue l'altezza fotogramma per fotogramma e chiama onDrop(secondi) quando una discesa è finita (il peso risale o si ferma)
function dropTracker(R,min,onDrop){let t=0,buf=[],hi=null,lo=null,sig=null,fall=false,done=false;return{
 get done(){return fall&&done},
 add(h,dt){t+=dt;const q={t,h};buf.push(q);while(buf.length>2&&t-buf[0].t>20000)buf.shift();
  if(!hi){hi=q;return}
  if(!fall){if(h>=hi.h)hi=q;else if(h<hi.h-R){fall=true;done=false;lo=q;sig=q}}
  else{if(h<lo.h){lo=q;if(h<sig.h-10)done=false}
   if(h<sig.h-Math.max(1,.04*(hi.h-lo.h)))sig=q;
   if(!done&&(h>lo.h+R||t-sig.t>350)&&hi.h-lo.h>=min){done=true;const s=dropTime(buf,hi,lo);if(s!=null)onDrop(s)}
   if(h>lo.h+R){fall=false;hi=q}}}}}
const repScore=iss=>Math.max(30,100-Object.values(iss).reduce((t,l)=>t+(l>1?25:12),0));
export function makeAnalyzer(mode0){const [mode,SUB]=String(mode0).split(':');const st={reps:0,phase:'up',min:999,max:0,hold:0,holdOk:0,last:0,issues:{},depths:[],sway:[],ema:{},bad:{},cueLvl:0,jn:0,fn:0,wait:0,txt:{},where:{},pend:{},log:[],_dl:0,_vl:0};
 const TP=String(mode0) in TEMPO?TEMPO[mode0]:TEMPO[mode];st.when=TP?.when;
 const sm=(k,v)=>{st.ema[k]=st.ema[k]==null?v:st.ema[k]*.6+v*.4;return st.ema[k]};
 const key=(a,b)=>a<b?a+'-'+b:b+'-'+a;
 const mark=(pairs,lvl,ms=1300)=>{const u=performance.now()+ms;for(const [a,b] of pairs){const k=key(a,b);const o=st.bad[k];if(!o||o.until<performance.now()||o.lvl<=lvl)st.bad[k]={lvl,until:u}}};
 const issue=(k,t,lvl=1,pairs=[],voice=t)=>{st.issues[k]=(st.issues[k]||0)+1;st.txt[k]=t;st.pend[k]=Math.max(st.pend[k]||0,lvl);const w=st.where[k]||(st.where[k]=[]);for(const [a,b] of pairs){const n=segName(a,b);if(n&&!w.includes(n))w.push(n)}st.lvMax=st.lvMax||{};st.lvMax[k]=Math.max(st.lvMax[k]||0,lvl);st.cue=t;st.cueLvl=Math.max(st.cueLvl,lvl);if(pairs.length)mark(pairs,lvl);say(voice,k,lvl>1?2600:4500)};
 const side=p=>{const sc=ids=>ids.reduce((t,i)=>t+(p[i]?.visibility||0),0);const l=sc([L.lh,L.lk,L.la,L.ls,L.le,L.lw]),r=sc([L.rh,L.rk,L.ra,L.rs,L.re,L.rw]);return l>=r?{s:L.ls,e:L.le,w:L.lw,h:L.lh,k:L.lk,a:L.la,f:31,ear:7}:{s:L.rs,e:L.re,w:L.rw,h:L.rh,k:L.rk,a:L.ra,f:32,ear:8}};
 // a voce solo la parte breve, per finire prima del numero successivo
 const slow=l=>issue('fast',TP.t,l,[],TP.t.split(':')[0]);const eccLvl=s=>s<VSLOW?2:s<SLOW?1:0;
 // Chi conta: se il bilanciere è seguito senza buchi conta lui (T), il corpo aggiunge profondità ed errori; altrimenti conta il corpo.
 const commit=(b,extra)=>{const nw=performance.now();st.lastRep=nw;st.reps++;const num=NUM[st.reps]||String(st.reps);
  const vels=[...st.log.map(r=>r.vel),b?b.vel:null];const stop=!!b&&!st.stopAt&&shouldStop(vels,st.limit);if(b){st.barLoss=lossOf(vels);st.barVel=b.vel}
  if(stop){st.stopAt=st.reps;st.stopLoss=st.barLoss;say(num+'. Basta così, hai perso il '+st.barLoss+' per cento di velocità.','stop',0)}else say(num,'rep',0);
  extra?.();
  let ecc=null;if(b){ecc=b.ecc;st.ecc=null;const l=ecc!=null&&eccLvl(ecc);if(l)slow(l)}
  else if(TP&&TP.when!=='next'&&st.ecc!=null&&(TP.when==='pre'||trk.done)){ecc=st.ecc;st.ecc=null;const l=eccLvl(ecc);if(l)slow(l)}
  const rec={n:st.reps,at:nw,src:b?'bar':'body',ecc,dur:+((nw-(st.prevRep||st.t0||nw))/1000).toFixed(1),depth:st.depths.length>st._dl?Math.round(st.depths.at(-1)):null,con:b?b.con:st.vel?.length>st._vl?+st.vel.at(-1).toFixed(2):null,iss:{...st.pend}};
  if(b)Object.assign(rec,{vel:b.vel,rom:b.rom,drift:b.drift,path:b.path});
  // senza il corpo la tecnica non si giudica: niente punti
  rec.seen=!b||rec.depth!=null||st.jn>=st.fn*.6;st.jn=st.fn=0;
  st._dl=st.depths.length;st._vl=st.vel?.length||0;st.pend={};st.prevRep=nw;rec.score=rec.seen?repScore(rec.iss):null;st.log.push(rec)};
 // il corpo ha finito una ripetizione già contata dal bilanciere: aggiunge solo ciò che ha visto
 const absorb=(last,extra)=>{extra?.();if(st.depths.length>st._dl)last.depth=Math.round(st.depths.at(-1));for(const k in st.pend)last.iss[k]=Math.max(last.iss[k]||0,st.pend[k]);last.body=last.seen=true;last.score=repScore(last.iss);st._dl=st.depths.length;st._vl=st.vel?.length||0;st.pend={}};
 const repDone=(extra)=>{const nw=performance.now(),T=st.barT,last=st.log.at(-1);
  if(last?.src==='bar'&&!last.body&&nw-last.at<2000)return absorb(last,extra);
  // squat completo del corpo mentre il "disco" non si è mai mosso: non era il bilanciere (con le mani in vista lo controlla già bar.js)
  if(T?.covers(4000)&&!T.reps&&!T.manual&&!T.hands&&T.rising<T.min*.3&&/squat/.test(mode)&&st.depths.at(-1)<115)T.reject();
  if(T?.covers(4000)){if(T.rising>=T.min*.7){extra?.();st.wait=nw}else{st.pend={};st._dl=st.depths.length;st._vl=st.vel?.length||0}return} // bilanciere fermo: passi o assestamenti, non una ripetizione
  if(st.lastRep&&nw-st.lastRep<700)return;commit(null,extra)};
 // discesa finita: se la ripetizione è già contata si aggiunge a quella, altrimenti la prende repDone
 const onDrop=s=>{s=+s.toFixed(1);st.lastEcc=s;const last=st.log.at(-1);if(TP.when==='pre'||!last||last.ecc!=null){st.ecc=s;return}
  last.ecc=s;const l=eccLvl(s);if(!l)return;const old=st.pend.fast;slow(l);if(old==null)delete st.pend.fast;else st.pend.fast=old;last.iss.fast=l;last.score=repScore(last.iss)};
 const newTrk=()=>TP?dropTracker(TP.R||15,TP.min||30,onDrop):null;let trk=newTrk();
 const missing=(p,S)=>(NEED[mode]?.req||[]).filter(k=>(p[S[k]]?.visibility??0)<.6);
 const sev=(x,o,r)=>x>=r?2:x>=o?1:0;
 const A={st,side,
  miss(){st.fn++},
  barRep(b){const nw=performance.now(),last=st.log.at(-1);st.wait=0;
   if(last?.src==='body'&&last.vel===undefined&&nw-last.at<1500){Object.assign(last,{vel:b.vel,rom:b.rom,drift:b.drift,path:b.path,con:b.con??last.con});st.barVel=b.vel;const vs=st.log.map(r=>r.vel);st.barLoss=lossOf(vs);if(!st.stopAt&&shouldStop(vs,st.limit)){st.stopAt=st.reps;st.stopLoss=st.barLoss;say('Basta così, hai perso il '+st.barLoss+' per cento di velocità.','stop',0)}return}
   commit(b)},
  // il corpo aveva finito la ripetizione ma il bilanciere si è perso prima di confermarla: la conto lo stesso
  barTick(){if(st.wait&&(!st.barT?.tracked||performance.now()-st.wait>2500)){st.wait=0;commit(null)}},
  step(p,dt){st.cue=null;st.cueLvl=0;const S=side(p);let m={};const miss=missing(p,S);if(miss.length){st.okRun=0;return{need:true,miss}}st.okRun=(st.okRun||0)+1;if(st.okRun<8){st.phase='up';return{m:{}}}st.t0??=performance.now();
  if(mode==='squat'||mode==='lunge'){
   const knee=sm('k',ang(p[S.h],p[S.k],p[S.a]));m={Ginocchio:knee};let torso=null;if(vv(p,S.s)){torso=Math.abs(Math.atan2(p[S.s].x-p[S.h].x,p[S.h].y-p[S.s].y)*180/Math.PI);m.Busto=torso}
   if(st.phase==='up'&&knee<140){st.phase='down';st.min=999}
   if(st.phase==='down'){st.min=Math.min(st.min,knee);const lim=mode==='squat'?50:32;if(torso!=null){const l=sev(torso,lim,lim+14);if(l)issue('torso',l>1?'Busto troppo inclinato: petto alto, guarda avanti':'Petto un po’ più alto',l,[[S.s,S.h]])}
    if(knee>160){st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(d>110)issue('depth','Scendi un po’ di più: anca all’altezza del ginocchio',d>125?2:1,[[S.h,S.k],[S.k,S.a]]);else if(st.reps%3===0)say(['Ottima profondità','Così, controllato','Bene, continua'][st.reps%3],'good',8000)})}}
   if(vv(p,L.lk)&&vv(p,L.rk)&&vv(p,L.la)&&vv(p,L.ra)&&st.phase==='down'){const kd=Math.abs(p[L.lk].x-p[L.rk].x),ad=Math.abs(p[L.la].x-p[L.ra].x);if(ad>.05&&kd<ad*.85)issue('valgo','Ginocchia in dentro: spingile in fuori, sopra i piedi',kd<ad*.7?2:1,[[L.lh,L.lk],[L.lk,L.la],[L.rh,L.rk],[L.rk,L.ra]])}
   m.Profondità=st.min<999&&st.phase==='down'?st.min:(st.depths.at(-1)??null)}
  else if(mode==='hinge'){
   const hip=sm('h',ang(p[S.s],p[S.h],p[S.k]));m={Anca:hip};let knee=null;if(vv(p,S.a)){knee=sm('k',ang(p[S.h],p[S.k],p[S.a]));m.Ginocchio=knee}
   if(vv(p,S.ear)){const bk=sm('b',ang(p[S.ear],p[S.s],p[S.h]));m.Schiena=bk;if(st.phase==='down'){const l=bk<132?2:bk<145?1:0;if(l)issue('back',l>1?'Schiena che si arrotonda: petto aperto, sguardo un metro avanti':'Allunga la schiena, petto aperto',l,[[S.s,S.h],[S.ear,S.s]])}}
   if(st.phase==='up'&&hip<145){st.phase='down';st.min=999;st.hm=0;st.hb=0;st.ht=0}
   if(st.phase==='down'){st.min=Math.min(st.min,hip);st.hm=Math.max(st.hm,hip);if(hip>st.hb+1){st.hb=hip;st.ht=0}else st.ht+=dt;if(knee!=null&&SUB!=='nk'){const l=knee<108?2:knee<125?1:0;if(l)issue('kneebend','Troppe ginocchia: spingi le anche indietro',l,[[S.h,S.k],[S.k,S.a]])}
    if(st.hm>165&&(hip>=175||st.ht>250||hip<st.hm-5)){ // in alto: disteso, fermo o già in discesa
     st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(d>120)issue('depth','Porta le anche più indietro e scendi di più',d>135?2:1,[[S.s,S.h],[S.h,S.k]]);else if(st.hm<170)issue('lock','In alto chiudi stringendo i glutei',1,[[S.s,S.h]])})}}}
  else if(mode==='push'){const end=vv(p,S.a)?S.a:S.k;
   const el=sm('e',ang(p[S.s],p[S.e],p[S.w]));m={Gomito:el};if(vv(p,end)){const line=sm('l',ang(p[S.s],p[S.h],p[end]));m['Linea del corpo']=line;const l=line<145?2:line<157?1:0;if(l)issue('hips',p[S.h].y>(p[S.s].y+p[end].y)/2?'Bacino che cade: addome attivo, corpo come una tavola':'Abbassa il bacino',l,[[S.s,S.h],[S.h,S.k],[S.k,S.a]])}
   if(st.phase==='up'&&el<130){st.phase='down';st.min=999}
   if(st.phase==='down'){st.min=Math.min(st.min,el);if(el>155){st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(d>100)issue('depth','Petto più vicino a terra',d>115?2:1,[[S.s,S.e],[S.e,S.w]])})}}}
  else if(mode==='press'){if(![L.ls,L.rs,L.le,L.re,L.lw,L.rw].every(i=>vv(p,i)))return{need:true,miss:['s','e','w']};
   const el=sm('e',(ang(p[L.ls],p[L.le],p[L.lw])+ang(p[L.rs],p[L.re],p[L.rw]))/2);const wr=(p[L.lw].y+p[L.rw].y)/2,sh=(p[L.ls].y+p[L.rs].y)/2,no=p[L.nose].y;m={Gomiti:el};
   if(st.phase==='down'&&wr<no&&el>150){st.phase='up';st.max=el;repDone(()=>{const df=Math.abs(p[L.lw].y-p[L.rw].y);if(df>.06)issue('asym','Spingi uguale con le due braccia',df>.1?2:1,[[L.ls,L.le],[L.le,L.lw],[L.rs,L.re],[L.re,L.rw]])})}
   if(st.phase==='up'){st.max=Math.max(st.max,el);if(wr>sh-.02)st.phase='down'}
   if(st.reps===0&&st.phase==='up'&&wr>sh-.02)st.phase='down';
   if(vv(p,L.lh)&&vv(p,L.rh)){const hc=mid(p[L.lh],p[L.rh]),sc=mid(p[L.ls],p[L.rs]);const lean=Math.abs(Math.atan2(sc.x-hc.x,hc.y-sc.y)*180/Math.PI);const l=sev(lean,12,20);if(l)issue('lean','Non inarcare la schiena: addome e glutei attivi',l,[[L.ls,L.lh],[L.rs,L.rh]])}}
  else if(mode==='raise'){
   // ogni braccio per conto suo: vale anche l'alzata con un braccio solo, mentre l'altro è fermo, si appoggia o non si vede
   const AR=[{k:'l',s:L.ls,e:L.le,w:L.lw,h:L.lh},{k:'r',s:L.rs,e:L.re,w:L.rw,h:L.rh}].filter(q=>[q.s,q.e,q.h].every(i=>vv(p,i)));
   const act=()=>AR.filter(q=>st.arms?.[q.k]);if(!AR.length||(st.phase==='top'&&!act().length))return{need:true,miss:['s','e','h']};
   st.lo=st.lo||{};for(const q of AR){q.raw=ang(p[q.h],p[q.s],p[q.e]);q.a=sm('a'+q.k,q.raw);st.lo[q.k]=Math.min((st.lo[q.k]??999)+dt*.003,q.a);q.rise=q.a-st.lo[q.k]}
   const both=[L.ls,L.rs,L.lh,L.rh].every(i=>vv(p,i));let lean=null;if(both){const hc=mid(p[L.lh],p[L.rh]),sc=mid(p[L.ls],p[L.rs]);lean=Math.atan2(sc.x-hc.x,hc.y-sc.y)*180/Math.PI}
   if(st.phase==='up'&&AR.some(q=>q.a>60&&q.rise>30)){st.phase='top';st.max=0;st.arms={};st.lean0=lean}
   if(st.phase==='top')for(const q of AR)if(q.rise>25)st.arms[q.k]=1;
   const on=act().length?act():AR,ab=on.reduce((t,q)=>t+q.a,0)/on.length,uni=on.length===1,ARM=on.flatMap(q=>[[q.s,q.e],[q.e,q.w]]);m={[uni&&st.arms?'Braccio':'Braccia']:ab};
   if(st.phase==='top'){st.max=Math.max(st.max,ab);const l=ab>118?2:ab>102?1:0;if(l)issue('high','Fermati all’altezza delle spalle',l,ARM);
    if(!uni){const df=Math.abs(on[0].raw-on[1].raw);if(df>18)issue('asym','Sali uguale con le due braccia',df>28?2:1,ARM)}
    if(on.every(q=>q.a<Math.max(30,Math.min(45,st.lo[q.k]+10)))){st.phase='up';st.depths.push(st.max);repDone(()=>{if(st.max<70)issue('depth','Sali fino all’altezza delle spalle',1,ARM)})}}
   // con un braccio solo ci si può inclinare apposta: conta quanto ti muovi, non quanto sei inclinato
   if(lean!=null){const x=uni&&st.arms?(st.phase==='top'&&st.lean0!=null?Math.abs(lean-st.lean0):0):Math.abs(lean);const l2=sev(x,10,18);if(l2)issue('swing','Niente slancio: busto fermo',l2,[[L.ls,L.lh],[L.rs,L.rh]])}}
  else if(mode==='curl'){const el=sm('e',ang(p[S.s],p[S.e],p[S.w]));m={Gomito:el};
   if(st.phase==='up'&&el<120){st.phase='down';st.min=999}
   if(st.phase==='down'){st.min=Math.min(st.min,el);if(el>150){st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(d>70)issue('depth','Chiudi di più il gomito in alto',1,[[S.e,S.w]])})}}
   if(vv(p,S.h)){const drift=Math.abs(ang(p[S.h],p[S.s],p[S.e]));const l=drift>40?2:drift>25?1:0;if(l)issue('elbow','Gomito fermo vicino al fianco',l,[[S.s,S.e]]);const lean=Math.abs(Math.atan2(p[S.s].x-p[S.h].x,p[S.h].y-p[S.s].y)*180/Math.PI);const l2=sev(lean,10,18);if(l2)issue('swing','Niente slancio: busto fermo',l2,[[S.s,S.h]])}}
  else if(mode==='bench'){st.clock=(st.clock||0)+dt;
   const el=sm('e',ang(p[S.s],p[S.e],p[S.w]));m={Gomito:el};const ARM=[[S.s,S.e],[S.e,S.w]];
   if(st.phase==='up'&&el<130){st.phase='down';st.min=999;st.flare=9}
   if(st.phase==='down'){if(el<st.min){st.min=el;st.tMin=st.clock}
    if(el<115){const ax=[p[S.h].x-p[S.s].x,p[S.h].y-p[S.s].y],L2=Math.hypot(...ax)||1;const pr=((p[S.e].x-p[S.s].x)*ax[0]+(p[S.e].y-p[S.s].y)*ax[1])/(L2*L2);st.flare=Math.min(st.flare,9,pr<st.flare?pr:st.flare);if(SUB!=='dip'&&el<100&&ang(p[S.s],p[S.e],p[S.w])<100){const l=pr<.03?2:pr<.1?1:0;if(l)issue('flare','Gomiti troppo aperti: tienili a 45 gradi dal busto',l,[[S.s,S.e]])}}
    if(el>155){st.phase='up';const d=st.min,con=(st.clock-(st.tMin||st.clock))/1000;st.depths.push(d);(st.vel=st.vel||[]).push(con);
     repDone(()=>{if(d>(SUB==='floor'?110:SUB==='dip'?100:95))issue('depth',SUB==='floor'?'Porta i gomiti fino a terra':SUB==='dip'?'Scendi fino ad avere i gomiti a 90 gradi':'Scendi fino a sfiorare il petto',d>(SUB==='dip'?115:110)?2:1,ARM);
      const v0=st.vel[0],loss=v0&&con>0?Math.round((1-v0/con)*100):0;st.loss=loss;if(!st.barT?.tracked&&st.vel.length>2&&loss>=30)say('La salita rallenta: '+(loss>=40?'sei vicino al cedimento':'circa una ripetizione in riserva'),'loss',9000)})}}
   if(st.phase==='up'&&st.reps>0&&el>140&&el<158&&st.min<999){st.lock=(st.lock||0)+dt;if(st.lock>900){issue('lock','Distendi del tutto le braccia in alto',1,ARM);st.lock=0}}else st.lock=0;
   if(st.vel?.length)m.Salita=st.vel.at(-1);if(st.loss)m['Calo velocità %']=st.loss}
  else if(mode==='row'){const el=sm('e',ang(p[S.s],p[S.e],p[S.w]));m={Gomito:el};const tor=Math.atan2(p[S.s].x-p[S.h].x,p[S.h].y-p[S.s].y)*180/Math.PI;m.Busto=Math.abs(tor);
   if(st.phase==='up'&&el<120){st.phase='down';st.min=999;st.t0=tor;st.tmin=tor;st.tmax=tor}
   if(st.phase==='down'){st.min=Math.min(st.min,el);st.tmin=Math.min(st.tmin,tor);st.tmax=Math.max(st.tmax,tor);if(SUB!=='sup'&&SUB!=='inv'&&st.tmax-st.tmin>14)issue('swing','Busto fermo: tira con la schiena, non con lo slancio',st.tmax-st.tmin>22?2:1,[[S.s,S.h]]);
    if(SUB==='inv'){const end=vv(p,S.a)?S.a:vv(p,S.k)?S.k:null;if(end!=null){const line=ang(p[S.s],p[S.h],p[end]);const l=line<150?2:line<160?1:0;if(l)issue('hips','Bacino su: corpo come una tavola',l,[[S.s,S.h],[S.h,S.k]])}}
    if(el>150){st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(d>95)issue('depth','Tira di più: gomito oltre il busto, mano verso l’addome',d>110?2:1,[[S.s,S.e],[S.e,S.w]])})}}}
  else if(mode==='pull'){if(![L.ls,L.rs,L.lw,L.rw,L.le,L.re].every(i=>vv(p,i)))return{need:true,miss:['s','e','w']};
   const sw=Math.abs(p[L.ls].x-p[L.rs].x)||.1;const sy=(p[L.ls].y+p[L.rs].y)/2,wy=(p[L.lw].y+p[L.rw].y)/2;const rel=sm('r',(wy-sy)/sw);m={'Mani/spalle':rel*100};const ARM=[[L.ls,L.le],[L.le,L.lw],[L.rs,L.re],[L.re,L.rw]];
   if(st.phase==='up'&&rel<-1){st.phase='ready'}
   if(st.phase==='ready'&&rel>-.6){st.phase='pull';st.max=-9}
   if(st.phase==='pull'){st.max=Math.max(st.max,rel);if(Math.abs(p[L.lw].y-p[L.rw].y)>.06)issue('asym','Tira uguale con le due braccia',Math.abs(p[L.lw].y-p[L.rw].y)>.1?2:1,ARM);
    if(rel<-.9){st.phase='ready';const d=st.max;st.depths.push(d);repDone(()=>{if(d<-.35)issue('depth','Tira di più: petto verso la barra, gomiti verso i fianchi',d<-.5?2:1,ARM)})}
    else if(rel<st.max-.25&&st.max<-.35&&!st.warned){st.warned=1;issue('depth','Tira di più: petto verso la barra',1,ARM)}}
   if(st.phase==='ready')st.warned=0;
   if(vv(p,L.lh)&&vv(p,L.rh)){const hc=mid(p[L.lh],p[L.rh]),sc=mid(p[L.ls],p[L.rs]);const lean=Math.abs(Math.atan2(sc.x-hc.x,hc.y-sc.y)*180/Math.PI);const l=sev(lean,20,30);if(l)issue('lean','Non buttarti indietro: busto quasi dritto',l,[[L.ls,L.lh],[L.rs,L.rh]])}}
  else if(mode==='facepull'){if(![L.ls,L.rs,L.lw,L.rw,L.le,L.re,L.nose].every(i=>vv(p,i)))return{need:true,miss:['s','e','w']};
   const el=sm('e',(ang(p[L.ls],p[L.le],p[L.lw])+ang(p[L.rs],p[L.re],p[L.rw]))/2);m={Gomiti:el};const ARM=[[L.ls,L.le],[L.le,L.lw],[L.rs,L.re],[L.re,L.rw]];
   if(st.phase==='up'&&el<110){st.phase='down';st.min=999}
   if(st.phase==='down'){st.min=Math.min(st.min,el);const ey=(p[L.le].y+p[L.re].y)/2,sy=(p[L.ls].y+p[L.rs].y)/2;if(el<100&&ey>sy+.04)issue('low','Gomiti alti, all’altezza delle spalle',ey>sy+.08?2:1,ARM);
    if(el>150){st.phase='up';const wy=(p[L.lw].y+p[L.rw].y)/2;repDone(()=>{if(st.min>90)issue('depth','Porta le mani ai lati del viso',1,ARM)})}}}
  else if(mode==='pushd'){const el=sm('e',ang(p[S.s],p[S.e],p[S.w]));m={Gomito:el};
   if(st.phase==='up'&&el>130){st.phase='down';st.max=0}
   if(st.phase==='down'){st.max=Math.max(st.max,el);if(el<95){st.phase='up';const d=st.max;st.depths.push(d);repDone(()=>{if(d<158)issue('depth','Distendi del tutto il gomito in basso',d<145?2:1,[[S.e,S.w]])})}}
   if(SUB!=='oh'&&vv(p,S.h)){const drift=ang(p[S.h],p[S.s],p[S.e]);const l=drift>40?2:drift>25?1:0;if(l)issue('elbow','Gomiti fermi vicino ai fianchi',l,[[S.s,S.e]])}}
  else if(mode==='legpr'){const knee=sm('k',ang(p[S.h],p[S.k],p[S.a]));m={Ginocchio:knee};
   if(st.phase==='up'&&knee<140){st.phase='down';st.min=999}
   if(st.phase==='down'){st.min=Math.min(st.min,knee);if(knee>160){st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(d>100)issue('depth','Scendi di più: ginocchia verso il petto, schiena appoggiata',d>115?2:1,[[S.h,S.k],[S.k,S.a]])})}}
   if(SUB!=='ext'&&knee>176)issue('lock','Non bloccare le ginocchia in alto',1,[[S.h,S.k],[S.k,S.a]])}
  else if(mode==='hipth'){const hip=sm('h',ang(p[S.s],p[S.h],p[S.k]));m={Anca:hip};
   if(st.phase==='up'&&hip<130){st.phase='down';st.max=0}
   if(st.phase==='down'&&hip>150){st.phase='top';st.max=0;st.hold=0}
   if(st.phase==='top'){st.max=Math.max(st.max,hip);if(hip<135){st.phase='down';st.depths.push(st.max);repDone(()=>{if(st.max<165)issue('depth','Spingi le anche fino in alto: busto e cosce in linea',st.max<155?2:1,[[S.s,S.h],[S.h,S.k]])})}}}
  else if(mode==='legcurl'){const knee=sm('k',ang(p[S.h],p[S.k],p[S.a]));m={Ginocchio:knee};
   if(st.phase==='up'&&knee<130){st.phase='down';st.min=999}
   if(st.phase==='down'){st.min=Math.min(st.min,knee);if(knee>150){st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(d>85)issue('depth','Porta i talloni più vicino ai glutei',d>100?2:1,[[S.k,S.a]])})}}}
  else if(mode==='hanglr'){const hip=sm('h',ang(p[S.s],p[S.h],p[S.k]));m={Anca:hip};st.sx=st.sx||[];st.sx.push(p[S.h].x);if(st.sx.length>45)st.sx.shift();
   if(st.phase==='up'&&hip<140){st.phase='down';st.min=999}
   if(st.phase==='down'){st.min=Math.min(st.min,hip);if(hip>160){st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(d>110)issue('depth','Gambe più in alto, almeno all’altezza delle anche',d>125?2:1,[[S.h,S.k]])})}}
   const sw=Math.max(...st.sx)-Math.min(...st.sx);if(st.sx.length>20&&sw>.08)issue('swing','Niente dondolio: fermati e risali con l’addome',sw>.14?2:1,[[S.s,S.h],[S.h,S.k]])}
  else if(mode==='birddog'){const tr=Math.abs(Math.atan2(p[S.h].y-p[S.s].y,p[S.h].x-p[S.s].x)*180/Math.PI);const back=Math.min(tr,180-tr);m={'Schiena (inclinazione)':back};const legUp=vv(p,S.a)&&p[S.a].y<p[S.h].y+.03;
   if(st.phase==='up'&&legUp){st.phase='ext';st.hi=0}
   if(st.phase==='ext'){st.hi=Math.max(st.hi,p[S.h].y-p[S.a].y);if(p[S.h].y-p[S.a].y>.06)issue('high','Gamba non oltre il bacino: allunga, non alzare',p[S.h].y-p[S.a].y>.1?2:1,[[S.h,S.k],[S.k,S.a]]);if(!legUp){st.phase='up';repDone()}}
   const l=back>22?2:back>14?1:0;if(l)issue('back','Schiena piatta come un tavolo',l,[[S.s,S.h]])}
  else if(mode==='fly'){if(![L.ls,L.rs,L.le,L.re,L.lw,L.rw].every(i=>vv(p,i)))return{need:true,miss:['s','e','w']};
   const sc=mid(p[L.ls],p[L.rs]);const op=sm('o',ang(p[L.lw],sc,p[L.rw]));const el=(ang(p[L.ls],p[L.le],p[L.lw])+ang(p[L.rs],p[L.re],p[L.rw]))/2;m={Apertura:op};const ARM=[[L.ls,L.le],[L.le,L.lw],[L.rs,L.re],[L.re,L.rw]];
   const act=SUB==='rev'?op>110:op<75,rest=SUB==='rev'?op<80:op>105;
   if(st.phase==='up'&&act){st.phase='down';st.min=999;st.max=0}
   if(st.phase==='down'){st.min=Math.min(st.min,op);st.max=Math.max(st.max,op);if(SUB!=='pec'&&el<105)issue('elbow',SUB==='rev'?'Gomiti poco piegati: apri le braccia, non tirare come un rematore':'Gomiti poco piegati e fissi: abbraccia, non spingere come una panca',el<90?2:1,ARM);
    const df=Math.abs(p[L.lw].y-p[L.rw].y)/(Math.abs(p[L.ls].x-p[L.rs].x)||.1);if(df>.3)issue('asym','Muovi le due braccia insieme, alla stessa altezza',df>.5?2:1,ARM);
    if(rest){st.phase='up';const d=SUB==='rev'?st.max:st.min;st.depths.push(d);repDone(()=>{if(SUB==='rev'){if(d<135)issue('depth','Apri di più: braccia in linea con le spalle',d<120?2:1,ARM)}else if(d>55)issue('depth','Chiudi di più: mani che si avvicinano davanti al petto',d>70?2:1,ARM)})}}
   if(vv(p,L.lh)&&vv(p,L.rh)){const hc=mid(p[L.lh],p[L.rh]);if(SUB!=='rev'){const lean=Math.abs(Math.atan2(sc.x-hc.x,hc.y-sc.y)*180/Math.PI);const l=sev(lean,10,18);if(l)issue('swing','Schiena appoggiata e ferma: niente slancio',l,[[L.ls,L.lh],[L.rs,L.rh]])}}}
  else if(mode==='abd'){if(![L.lh,L.rh,L.lk,L.rk].every(i=>vv(p,i)))return{need:true,miss:['h','k']};
   const hc=mid(p[L.lh],p[L.rh]);const op=sm('o',ang(p[L.lk],hc,p[L.rk]));m={'Apertura ginocchia':op};const LEG=[[L.lh,L.lk],[L.rh,L.rk],[L.lk,L.la],[L.rk,L.ra]];
   const add=SUB==='add';if(!add){st.lo=st.lo==null?op:Math.min(st.lo,op)}else{st.hi=st.hi==null?op:Math.max(st.hi,op)}
   if(!add){if(st.phase==='up'&&op>st.lo+15){st.phase='down';st.max=0}
    if(st.phase==='down'){st.max=Math.max(st.max,op);if(op<st.lo+7){st.phase='up';const d=st.max;st.depths.push(d);repDone(()=>{if(d-st.lo<25)issue('depth','Apri di più le ginocchia, fino in fondo',d-st.lo<18?2:1,LEG)})}}}
   else{if(st.phase==='up'&&op<st.hi-15){st.phase='down';st.min=999}
    if(st.phase==='down'){st.min=Math.min(st.min,op);if(op>st.hi-7){st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(st.hi-d<25)issue('depth','Chiudi le ginocchia fino in fondo',st.hi-d<18?2:1,LEG)})}}}
   if(vv(p,L.ls)&&vv(p,L.rs)){const sc=mid(p[L.ls],p[L.rs]);st.sx=st.sx||[];st.sx.push(sc.y-hc.y);if(st.sx.length>40)st.sx.shift();const sw=Math.max(...st.sx)-Math.min(...st.sx);if(st.sx.length>20&&sw>.05)issue('swing','Schiena ferma sullo schienale: muovi solo le gambe',sw>.08?2:1,[[L.ls,L.lh],[L.rs,L.rh]])}}
  else if(mode==='calf'){st.clock=(st.clock||0)+dt;const an=sm('a',ang(p[S.k],p[S.a],p[S.f]));st.base=st.base==null?an:Math.min(st.base+dt*.002,an);m={Caviglia:an};const LEG=[[S.k,S.a]];
   if(st.phase==='up'&&an>st.base+14){st.phase='down';st.max=0;st.top=0}
   if(st.phase==='down'){if(an>st.max){st.max=an}if(an>st.max-4)st.top+=dt;if(an<st.base+6){st.phase='up';const d=st.max,r=d-st.base,tp=st.top;st.depths.push(d);repDone(()=>{if(r<22)issue('depth','Sali più in alto sulle punte',r<16?2:1,LEG);else if(tp<350)issue('fast','Fermati un secondo in alto',1,LEG)})}}
   if(vv(p,S.h)){const knee=ang(p[S.h],p[S.k],p[S.a]);if(SUB!=='seat'&&knee<150)issue('knee','Ginocchia quasi tese: spinge la caviglia, non le gambe',knee<138?2:1,[[S.h,S.k],[S.k,S.a]])}}
  else if(mode==='shrug'){if(![L.ls,L.rs,L.nose].every(i=>vv(p,i)))return{need:true,miss:['s']};
   const sw=Math.abs(p[L.ls].x-p[L.rs].x)||.1;const val=sm('v',((p[L.ls].y+p[L.rs].y)/2-p[L.nose].y)/sw);st.base=st.base==null?val:Math.max(st.base-dt*.00002,val);const rise=(st.base-val)*100;m={'Spalle su %':rise};
   if(st.phase==='up'&&rise>6){st.phase='down';st.max=0}
   if(st.phase==='down'){st.max=Math.max(st.max,rise);if(rise<2.5){st.phase='up';const d=st.max;repDone(()=>{if(d<10)issue('depth','Alza di più le spalle verso le orecchie',d<8?2:1,[[L.ls,L.rs]])})}}
   if([L.le,L.re,L.lw,L.rw].every(i=>vv(p,i))){const el=(ang(p[L.ls],p[L.le],p[L.lw])+ang(p[L.rs],p[L.re],p[L.rw]))/2;if(el<150)issue('elbow','Braccia distese: sale solo la spalla',el<135?2:1,[[L.ls,L.le],[L.le,L.lw],[L.rs,L.re],[L.re,L.rw]])}}
  else if(mode==='arc'){const sh=sm('s',ang(p[S.h],p[S.s],p[S.e]));m={Spalla:sh};const ARM=[[S.s,S.e],[S.e,S.w]];const tor=Math.atan2(p[S.s].x-p[S.h].x,p[S.h].y-p[S.s].y)*180/Math.PI;
   const up=SUB!=='down';
   if(st.phase==='up'&&(up?sh>50:sh<95)){st.phase='down';st.min=999;st.max=0;st.tmin=tor;st.tmax=tor}
   if(st.phase==='down'){st.min=Math.min(st.min,sh);st.max=Math.max(st.max,sh);st.tmin=Math.min(st.tmin,tor);st.tmax=Math.max(st.tmax,tor);if(st.tmax-st.tmin>14)issue('swing','Busto fermo: niente slancio',st.tmax-st.tmin>22?2:1,[[S.s,S.h]]);
    if(vv(p,S.w)){const el=ang(p[S.s],p[S.e],p[S.w]);if(el<140)issue('elbow','Braccia quasi tese, gomito appena morbido',el<125?2:1,ARM)}
    if(up&&sh>112)issue('high','Fermati all’altezza delle spalle',sh>125?2:1,ARM);
    if(up?sh<35:sh>110){st.phase='up';const d=up?st.max:st.min;st.depths.push(d);repDone(()=>{if(up){if(d<75)issue('depth','Sali fino all’altezza delle spalle',d<65?2:1,ARM)}else if(d>45)issue('depth','Porta le mani fino alle cosce',d>60?2:1,ARM)})}}}
  else if(mode==='pallof'){if(![L.ls,L.rs,L.lh,L.rh].every(i=>vv(p,i)))return{need:true,miss:['s','h']};
   const sw=Math.abs(p[L.ls].x-p[L.rs].x);st.bw=st.bw?Math.max(st.bw*.999,sw):sw;const rot=Math.max(0,1-sw/st.bw)*100;const tilt=Math.abs(p[L.ls].y-p[L.rs].y)*100;m={'Rotazione %':rot};
   let good=true;const T=[[L.ls,L.rs],[L.ls,L.lh],[L.rs,L.rh]];if(rot>10){good=false;issue('rot','Non ruotare: petto e bacino sempre verso di me',rot>18?2:1,T)}if(tilt>5){good=false;issue('tilt','Spalle alla stessa altezza',tilt>8?2:1,T)}
   st.hold+=dt;if(good)st.holdOk+=dt}
  else if(mode==='farmer'){if(![L.ls,L.rs,L.lh,L.rh].every(i=>vv(p,i)))return{need:true,miss:['s','h']};
   const hc=mid(p[L.lh],p[L.rh]),sc=mid(p[L.ls],p[L.rs]);const lean=Math.abs(Math.atan2(sc.x-hc.x,hc.y-sc.y)*180/Math.PI);const tilt=Math.abs(p[L.ls].y-p[L.rs].y)/(Math.abs(p[L.ls].x-p[L.rs].x)||.1)*100;m={'Inclinazione':lean};
   let good=true;const T=[[L.ls,L.lh],[L.rs,L.rh],[L.ls,L.rs]];if(lean>7){good=false;issue('lean','Busto dritto, non piegarti di lato',lean>12?2:1,T)}if(tilt>10){good=false;issue('tilt','Spalle alla stessa altezza, basse e indietro',tilt>16?2:1,T)}
   st.hold+=dt;if(good)st.holdOk+=dt}
  else if(mode==='plank'){const end=vv(p,S.a)?S.a:vv(p,S.k)?S.k:null;if(end==null)return{need:true,miss:['k']};
   const line=sm('l',ang(p[S.s],p[S.h],p[end]));m={'Linea del corpo':line};const l=line<150?2:line<162?1:0;
   if(!l){st.holdOk+=dt}else issue('hips',p[S.h].y>(p[S.s].y+p[end].y)/2?'Bacino che cade: alzalo un poco':'Bacino troppo alto: abbassalo',l,[[S.s,S.h],[S.h,S.k],[S.k,S.a]]);st.hold+=dt;
   const s=Math.floor(st.holdOk/1000);if(s&&s%15===0)say(s+' secondi, respira','t'+s,0)}
  else if(mode==='zhan'){if(![L.lh,L.rh,L.lk,L.rk,L.lw,L.rw,L.ls,L.rs].every(i=>vv(p,i)))return{need:true,miss:['s','h','k','w']};
   const hasA=vv(p,L.la)&&vv(p,L.ra);const knee=hasA?sm('k',(ang(p[L.lh],p[L.lk],p[L.la])+ang(p[L.rh],p[L.rk],p[L.ra]))/2):null;const hc=mid(p[L.lh],p[L.rh]);st.sway.push(hc.x);if(st.sway.length>90)st.sway.shift();
   const mean=st.sway.reduce((a,b)=>a+b,0)/st.sway.length;const sway=Math.sqrt(st.sway.reduce((a,b)=>a+(b-mean)**2,0)/st.sway.length)*1000;
   const wr=(p[L.lw].y+p[L.rw].y)/2,sh=(p[L.ls].y+p[L.rs].y)/2,hp=hc.y;m={Oscillazione:sway};if(knee!=null)m.Ginocchia=knee;const LEG=[[L.lh,L.lk],[L.lk,L.la],[L.rh,L.rk],[L.rk,L.ra]],ARM=[[L.ls,L.le],[L.le,L.lw],[L.rs,L.re],[L.re,L.rw]];
   let good=true;if(knee!=null){if(knee>174){good=false;issue('lock','Ginocchia bloccate: ammorbidiscile',1,LEG)}else if(knee<140){good=false;issue('deep','Troppo piegato: risali un poco',knee<128?2:1,LEG)}}
   if(wr<sh-.03||wr>hp){good=false;issue('arms','Braccia a cerchio all’altezza del petto',wr<sh-.08||wr>hp+.05?2:1,ARM)}
   if(sway>12)issue('sway','Radica i piedi, lascia scendere il peso',sway>20?2:1,LEG);
   st.hold+=dt;if(good)st.holdOk+=dt;const s=Math.floor(st.holdOk/1000);if(s&&s%30===0)say(['Respira con l’addome','Spalle morbide, testa sospesa','Lascia andare le tensioni'][(s/30)%3|0],'t'+s,0)}
  if(!st.lbl){const k0=Object.keys(m)[0];if(k0)st.lbl=k0}
  return{m}}};
 const base=A.step;A.step=(p,dt)=>{const o=base(p,dt);st.fn++;if(!o.need&&o.m&&Object.keys(o.m).length)st.jn++;if(!TP)return o;const x=o.m&&Object.values(o.m)[0];if(o.need||x==null){trk=newTrk();st.ecc=null;return o}
  trk.add(-TP.low*x,dt);if(st.lastEcc!=null)o.m.Discesa=st.lastEcc;return o};
 return A}
const mFmt=(k,x)=>k==='Discesa'||k==='Salita'?x.toFixed(1)+' s':Math.round(x)+(k==='Oscillazione'||k.includes('%')||k==='Mani/spalle'?'':'°');
const COL=['rgba(95,211,196,.95)','#ff9f1c','#ff3b30'];
function drawLive(ctx,p,W,H,an,mode){const now=performance.now();const bad=an.st.bad;const lv=(a,b)=>{const k=a<b?a+'-'+b:b+'-'+a;const o=bad[k];return o&&o.until>now?o.lvl:0};
 const lw=Math.max(4,W/150);const E=mode==='hinge'?EDGES.concat([[7,11],[8,12]]):EDGES;
 for(const [a,b] of E){if((p[a]?.visibility??0)<.4||(p[b]?.visibility??0)<.4)continue;const l=lv(a,b);ctx.lineWidth=l?lw*1.8:lw;ctx.strokeStyle=COL[l];ctx.beginPath();ctx.moveTo(p[a].x*W,p[a].y*H);ctx.lineTo(p[b].x*W,p[b].y*H);ctx.stroke()}
 ctx.fillStyle='#fff';for(const i of [11,12,13,14,15,16,23,24,25,26,27,28])if(p[i].visibility>.4){ctx.beginPath();ctx.arc(p[i].x*W,p[i].y*H,lw*1.3,0,7);ctx.fill()}}

// Interfaccia
export async function openLive({mode='squat',onSave,exs=null,exId=null,kgFor=null,vbt={},heightCm=175,onVbt=null,ear=null}={}){let sub=String(mode).split(':')[1]||'';mode=String(mode).split(':')[0];const AM=()=>mode+(sub?':'+sub:'');
 const root=document.createElement('div');root.id='live';root.innerHTML=`
 <div class="lv-top lv-top2"><button id="lvEx" class="lv-ex" aria-haspopup="dialog"><span id="lvExN">Esercizio</span><span aria-hidden="true">▾</span></button>
 <button id="lvVoice" class="lv-i" aria-pressed="true" aria-label="Voce di Valerio">🔊</button><button id="lvFlip" class="lv-i" aria-label="Cambia fotocamera">⇄</button><button id="lvWide" class="lv-i lv-iw" hidden aria-label="Grandangolo">0,5×</button><button id="lvClose" class="lv-i" aria-label="Chiudi">✕</button></div>
 <div class="lv-pick" id="lvPick" hidden><div class="lv-pick-h"><input id="lvQ" placeholder="Cerca esercizio" autocomplete="off" aria-label="Cerca esercizio"><button id="lvPickX" class="lv-i" aria-label="Chiudi la ricerca">✕</button></div><div id="lvPL" class="lv-pl"></div><p class="va-small" style="text-align:center">Valerio dal vivo · versione 1.${new URL(import.meta.url).searchParams.get('v')||''}</p></div>
 <div class="lv-stage"><video id="lvV" playsinline muted autoplay></video><canvas id="lvC"></canvas>
 <div class="lv-guide" id="lvG"></div><div class="lv-pts" id="lvP"></div>
 <div class="lv-count"><b id="lvN">0</b><span id="lvU">ripetizioni</span></div><div class="lv-cue" id="lvCue"></div><div class="lv-m" id="lvM"></div><div class="lv-lvl" id="lvLvl"></div><div class="lv-stop" id="lvStop" role="status" hidden></div><div class="lv-msg" id="lvMsg"></div></div>${ear?'<button class="ear" id="lvEar"></button>':''}
 <div class="lv-bot"><button id="lvReset" class="lv-b">Azzera</button><button id="lvBar" class="lv-b" hidden></button><button id="lvSave" class="lv-b lv-pri">Fine serie</button></div>`;
 document.body.appendChild(root);document.body.style.overflow='hidden';
 const $=s=>root.querySelector(s);const v=$('#lvV'),c=$('#lvC'),ctx=c.getContext('2d');let facing='user',stream=null,raf=0,an=null,bar=null,tPrev=0,stopped=false,seen=0;
 // bilanciere: disco seguito, limite di calo della velocità, diametro del disco
 const VB={loss:vbt.loss??25,disc:vbt.disc||45};const barCfg=()=>BAR_OF[curId];
 const newBar=()=>{bar=barCfg()?makeBar(barCfg(),{heightCm,discCm:VB.disc,onRep:b=>{if(facing==='user')b.path.forEach(q=>{q[0]=-q[0]||0});an.barRep(b)}}):null;vfT=0};
 const newAn=()=>{an=makeAnalyzer(AM());an.st.barT=bar;an.st.limit=VB.loss;bar?.newSet();$('#lvStop').hidden=true;$('#lvBar').hidden=!bar;$('#lvBar').textContent=VB.loss?'Stop −'+VB.loss+'%':'Senza stop'};
 let vf=null,vfT=0;const vfc=()=>{if(stopped||!v.requestVideoFrameCallback)return;v.requestVideoFrameCallback((now,m)=>{vf={now,cap:m.captureTime};vfc()})};
 // istante del fotogramma: quello della fotocamera se il browser lo dà, altrimenti quello in cui appare
 let useCap=null;const frameT=t=>{if(!v.requestVideoFrameCallback)return t;if(!vf)return 0;useCap??=vf.cap>0;return useCap?vf.cap||0:vf.now};
 const msg=t=>{$('#lvMsg').textContent=t||'';$('#lvMsg').style.display=t?'block':'none'};
 const guide=on=>{const g=$('#lvG');if(!on){g.style.display='none';return}const N=NEED[mode];const opt=(a,x)=>a.map(([k,n])=>`<option value="${k}" ${k===x?'selected':''}>${n}</option>`).join('');g.innerHTML=`<b>Come mettere il telefono</b><p>${bar?'Telefono in verticale, esattamente di lato, su un appoggio alto circa 1 metro e a circa 3 metri. Il disco del bilanciere deve restare sempre nell’inquadratura, da terra fino in alto.':N.place}</p>${bar?`<p><b>Seguo il bilanciere:</b> cerco il disco da solo. Se non lo trovo, toccalo sullo schermo. In salita spingi sempre più veloce che puoi: solo così il calo di velocità misura la fatica.</p><label class="lv-set">Dimmi basta quando perdo <select id="lvLoss">${opt(LOSS_OPTS,VB.loss)}</select></label><label class="lv-set">Diametro del disco più grande <select id="lvDisc">${opt(DISC_OPTS.map(d=>[d,d+' cm']),VB.disc)}</select></label>`:''}<p>${bar?'Per la tecnica mi servono':'Mi servono'}: ${N.lbl}. Se il telefono ha il grandangolo, compare il bottone 0,5× in alto: così puoi stare più vicino.</p><button class="lv-b lv-pri" id="lvGok">Ho capito</button>`;g.style.display='block';g.querySelector('#lvGok').onclick=()=>{tiltPerm();guide(false)};
  const ch=()=>{VB.loss=+g.querySelector('#lvLoss').value;const d=+g.querySelector('#lvDisc').value;if(d!==VB.disc){VB.disc=d;bar?.setDisc(d)}an.st.limit=VB.loss;$('#lvBar').textContent=VB.loss?'Stop −'+VB.loss+'%':'Senza stop';onVbt?.({...VB})};if(bar)g.querySelectorAll('select').forEach(x=>x.onchange=ch)};
 const setMode=m=>{mode=m;newBar();newAn();barSaid={};$('#lvU').textContent=MODES[m].kind==='hold'?'secondi in posizione':'ripetizioni';guide(true)};
 let barSaid={};$('#lvBar').onclick=()=>guide($('#lvG').style.display!=='block');
 // tocco sul disco: dal punto sullo schermo al punto nell'immagine (object-fit: contain, eventualmente specchiata)
 $('.lv-stage').onclick=e=>{if(!bar||paused||!v.videoWidth||e.target.closest('button,.lv-guide,.lv-rep'))return;const b=$('.lv-stage').getBoundingClientRect(),k=Math.min(b.width/v.videoWidth,b.height/v.videoHeight);let x=(e.clientX-b.left-(b.width-v.videoWidth*k)/2)/(v.videoWidth*k);const y=(e.clientY-b.top-(b.height-v.videoHeight*k)/2)/(v.videoHeight*k);if(facing==='user')x=1-x;if(x<0||x>1||y<0||y>1)return;bar.pick(x,y,frameT(performance.now())||performance.now())};
 let devId=null,cams=[],zoomMin=null,zoomOn=false;const isFront=d=>/front|user|anterior|frontal|selfie|facetime/i.test(d.label||'');
 async function wideSetup(){try{const tr=stream.getVideoTracks()[0];const cap=tr.getCapabilities?.()||{};const fm=tr.getSettings().facingMode||facing;
  zoomMin=cap.zoom&&cap.zoom.min<1?cap.zoom.min:null;zoomOn=false;
  const all=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'&&d.label);
  cams=fm==='user'?all.filter(isFront):all.filter(d=>!isFront(d));
  const b=$('#lvWide');b.hidden=!(zoomMin||cams.length>1);b.textContent=zoomMin?'0,5×':'Lente';b.setAttribute('aria-pressed','false')}catch(e){}}
 async function cam(simple){stream?.getTracks().forEach(t=>t.stop());const base=devId?{deviceId:{exact:devId}}:{facingMode:facing};stream=await navigator.mediaDevices.getUserMedia({video:simple?base:{...base,...WIDE},audio:false});wideSetup();v.srcObject=stream;await v.play();v.style.transform=c.style.transform=facing==='user'?'scaleX(-1)':'none';setTimeout(()=>checkDark(simple),2500)}
 async function checkDark(simple){if(stopped)return;let dark=!v.videoWidth;if(!dark){try{const k=document.createElement('canvas');k.width=32;k.height=32;const x=k.getContext('2d');x.drawImage(v,0,0,32,32);const d=x.getImageData(0,0,32,32).data;let s=0;for(let i=0;i<d.length;i+=4)s+=d[i]+d[i+1]+d[i+2];dark=s/(d.length/4*3)<6}catch(e){}}
  if(!dark)return;if(!simple){try{await cam(true);return}catch(e){}}msg('L’immagine della fotocamera è nera. Tocca Gira per usare l’altra fotocamera, oppure chiudi le altre app che la stanno usando e riapri Valerio.');say('Non vedo niente: la fotocamera è nera','dark',0)}
 function close(){stopped=true;hushT=0;cancelAnimationFrame(raf);stream?.getTracks().forEach(t=>t.stop());try{speechSynthesis.cancel()}catch(e){}root.remove();document.body.style.overflow='';ear?.detach()}
 const LIST=exs?exs.filter(x=>MODE_OF[x.id]||x.mode):Object.entries(MODES).map(([k,v])=>({id:k,n:v.n,mode:k}));const modeOf=x=>x.mode||MODE_OF[x.id];
 const nz=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');let curId=exId||(LIST.find(x=>modeOf(x).split(':')[0]===mode)?.id);
 const pickEx=x=>{curId=x.id;$('#lvExN').textContent=x.n;const [b,s2]=modeOf(x).split(':');sub=s2||'';setMode(b)};
 const fillSel=()=>{const q=nz($('#lvQ').value.trim()).split(/\s+/).filter(Boolean);const L=LIST.filter(x=>q.every(w=>nz(x.n).includes(w)||nz(x.n).includes(w.slice(0,Math.max(3,w.length-2)))));
  $('#lvPL').innerHTML=L.map(x=>`<button data-x="${x.id}" class="${x.id===curId?'on':''}">${esc2(x.n)}</button>`).join('')||'<p>Nessun esercizio trovato.</p>';
  $('#lvPL').querySelectorAll('[data-x]').forEach(b=>b.onclick=()=>{const x=LIST.find(y=>y.id===b.dataset.x);$('#lvPick').hidden=true;if(x)pickEx(x)})};
 $('#lvQ').oninput=fillSel;$('#lvEx').onclick=()=>{$('#lvQ').value='';fillSel();$('#lvPick').hidden=false;$('#lvQ').focus()};$('#lvPickX').onclick=()=>{$('#lvPick').hidden=true};
 $('#lvExN').textContent=(LIST.find(x=>x.id===curId)||{n:MODES[mode]?.n||'Esercizio'}).n;
 $('#lvClose').onclick=close;
 $('#lvVoice').onclick=e=>{voiceOn=!voiceOn;e.target.setAttribute('aria-pressed',voiceOn);e.target.textContent=voiceOn?'🔊':'🔇';if(!voiceOn)speechSynthesis.cancel()};
 $('#lvWide').onclick=async()=>{const tr=stream?.getVideoTracks()[0];const b=$('#lvWide');
  if(zoomMin&&tr){zoomOn=!zoomOn;try{await tr.applyConstraints({advanced:[{zoom:zoomOn?zoomMin:1}]});b.textContent=zoomOn?'1×':'0,5×';b.setAttribute('aria-pressed',String(zoomOn));msg(zoomOn?'Grandangolo attivo: inquadri più corpo da vicino.':'Zoom normale.');setTimeout(()=>msg(''),2500)}catch(e){zoomOn=!zoomOn;msg('Questo telefono non permette lo zoom da qui')}return}
  if(cams.length>1){const cur=devId||tr?.getSettings().deviceId;const i=cams.findIndex(d=>d.deviceId===cur);const nx=cams[(i+1)%cams.length];devId=nx.deviceId;try{await cam();msg('Obiettivo '+((cams.findIndex(d=>d.deviceId===devId))+1)+' di '+cams.length+(nx.label?': '+nx.label:'')+'. Tocca ancora per cambiare.');setTimeout(()=>msg(''),3000)}catch(e){devId=null;msg('Questo obiettivo non si apre')}}};
 $('#lvFlip').onclick=async()=>{devId=null;facing=facing==='user'?'environment':'user';newBar();newAn();try{await cam()}catch(e){msg('Non riesco a cambiare fotocamera')}};
 $('#lvReset').onclick=()=>newAn();
 let paused=false;
 const showRep=()=>{const s=an.st;const ex=LIST.find(x=>x.id===curId);const R=buildReport(s,mode,ex?.n);paused=true;const K=(s.reps&&kgFor?.(curId))||{};
  const o=document.createElement('div');o.className='lv-rep';o.innerHTML=`<div class="lv-rep-h"><b>Rapporto della serie</b><button class="lv-i" id="lrX" aria-label="Torna alla fotocamera">✕</button></div><div class="va-body">${reportHtml(R)}</div>${K.ask?`<label class="lv-kg">Peso usato <input id="lrKg" type="number" inputmode="decimal" step="0.5" min="0" value="${K.kg??''}" placeholder="kg"> kg <small>per lo storico</small></label>`:K.kg!=null&&K.kg!==''?`<p class="lv-kg">Peso dalla tabella: <b>${esc2(K.kg)} kg</b></p>`:''}<div class="lv-rep-b"><button class="lv-b" id="lrNew">Nuova serie</button><button class="lv-b lv-pri" id="lrSave">Salva nello storico</button></div>`;root.appendChild(o);
  say(R.bad.length||R.judged===0?'Serie finita. '+R.tip:'Serie finita. Ottimo lavoro, nessun errore.','end',0);
  const rec={mode,exId:curId,name:R.name,reps:s.reps,secs:R.secs,depths:s.depths.map(Math.round),issues:{...s.issues},seen,report:{score:R.score,loss:R.loss??null,lossSrc:R.lossSrc||null,rir:R.rir||null,stopAt:R.stopAt||null,velAvg:R.velAvg??null,lbl:R.lbl,depthAvg:R.depthAvg??null,durAvg:R.durAvg??null,eccAvg:R.eccAvg??null,hold:R.hold,tot:R.tot,log:R.log.map(r=>({n:r.n,depth:r.depth,ecc:r.ecc??null,con:r.con,dur:r.dur,...(r.vel!=null?{vel:r.vel}:{}),...(r.rom!=null?{rom:r.rom,drift:r.drift}:{}),score:r.score,iss:Object.keys(r.iss).map(k=>shortT(R,k))})),good:R.good,bad:R.bad.map(x=>({t:x.t,lvl:x.lvl,n:x.n,reps:x.reps,where:x.where})),romVar:!!R.romVar,depthSd:R.depthSd??null,tip:R.tip}};
  let saved=false;const doSave=()=>{if(!saved){saved=true;const v=o.querySelector('#lrKg')?.value;rec.kg=K.ask?(v!==''&&v!=null&&!isNaN(+v)?+v:null):(K.kg!=null&&K.kg!==''?+K.kg:null);onSave?.(rec)}};
  o.querySelector('#lrSave').onclick=()=>{doSave();say('Serie salvata.','end',0);close()};
  o.querySelector('#lrNew').onclick=()=>{doSave();o.remove();newAn();seen=0;paused=false;say('Salvata. Pronto per la prossima serie.','end',0)};
  o.querySelector('#lrX').onclick=()=>{o.remove();paused=false}};
 const finish=()=>{if(paused)return true;const s=an.st;const secs=Math.round(s.holdOk/1000);if((seen<15&&!s.reps)||(!s.reps&&secs<3)){msg(seen<15?'Non ti ho visto: nessun dato da analizzare.':'Nessuna ripetizione registrata: niente da analizzare.');say('Non ho registrato niente','end',0);setTimeout(()=>msg(''),2500);return false}showRep();return true};$('#lvSave').onclick=finish;
 setMode(mode);
 // a voce: quello che Valerio sa della serie in corso e i comandi che può eseguire
 const mute=()=>{hushT=0;try{speechSynthesis.cancel()}catch(e){}};
 if(ear){const paint=()=>{const b=$('#lvEar');if(b)b.innerHTML=ear.html()};$('#lvEar').onclick=()=>ear.toggle();
  ear.attach({paint,answer,hush,mute,resume:()=>{hushT=0},ctx:()=>{const name=LIST.find(x=>x.id===curId)?.n||MODES[mode].n;return{exId:curId,name,seen,paused,limit:VB.loss,need:NEED[mode].lbl,R:buildReport(an.st,mode,name)}},
   reset:()=>newAn(),finish:()=>{mute();return finish()},save:()=>{mute();$('#lrSave')?.click()},again:()=>{mute();$('#lrNew')?.click()},kg:k=>{const i=$('#lrKg');if(i)i.value=k;return!!i}});paint()}
 try{say('Ciao, sono Valerio. Mettiti in posizione.','hello',0);await cam()}catch(e){msg('Fotocamera non disponibile. Consenti l’accesso alla fotocamera nelle impostazioni del browser e riprova.');return}
 try{await load(t=>msg(t))}catch(e){msg('Non riesco a caricare il modello. Controlla la connessione la prima volta che lo usi.');return}msg('');
  const loop=t=>{if(stopped)return;raf=requestAnimationFrame(loop);if(paused||v.readyState<2)return;if(((loop.n=(loop.n||0)+1)%8)===0)tiltBadge($('#lvLvl'),3,15);const W=v.videoWidth,H=v.videoHeight;if(c.width!==W){c.width=W;c.height=H}
  // prima il disco, sul fotogramma appena arrivato, poi il corpo (che è più lento)
  if(bar){const ft=frameT(t);if(ft>vfT){vfT=ft;bar.step(v,W,H,ft,lastP)}}
  let res;try{res=landmarker.detectForVideo(v,performance.now())}catch(e){return}const dt=tPrev?Math.min(200,t-tPrev):0;tPrev=t;ctx.clearRect(0,0,W,H);
  const p=lastP=res?.landmarks?.[0]||null,on=!!bar?.tracked,s=an.st,S=p&&an.side(p),N=NEED[mode];let m={};const cue=(t2,l)=>{$('#lvCue').textContent=t2;$('#lvCue').className='lv-cue'+(l?' l'+l:'')};
  if(p){seen++;if(seen===1)msg('');const out=an.step(p,dt);drawLive(ctx,p,W,H,an,mode);m=out.m||{};
   if(out.need){s.phase='up';s.okRun=0;const no=out.miss.map(k=>PTN[k]).join(', ');
    if(on)cue('Conto dal bilanciere. Non vedo '+no+': non giudico la tecnica',1);
    else{const t2='Non vedo '+no;cue(t2,1);say(t2+'. '+((bar?'Telefono di lato, più lontano':N.place.split('.')[0]))+'.','need',8000)}}
   else if(s.cue){cue(s.cue,s.cueLvl);an._cueT=performance.now()}else if(performance.now()-(an._cueT||0)>1800)cue('')}
  else{s.phase='up';s.okRun=0;an.miss();cue(on?'Conto dal bilanciere. Non ti vedo: non giudico la tecnica':'Entra nell’inquadratura')}
  if(bar){an.barTick();drawBar(ctx,bar,W,H);barTalk(p,t)}
  $('#lvP').innerHTML=(bar?`<span class="${on?'ok':'no'}">disco${on?'':': toccalo se non lo trovo'}</span>`:'')+(p?N.req.map(k=>`<span class="${(p[S[k]]?.visibility??0)>=.6?'ok':'no'}">${PTN[k]}</span>`).join(''):'');
  $('#lvN').textContent=MODES[mode].kind==='hold'?Math.floor(s.holdOk/1000):s.reps;
  if(bar){const l=s.log.at(-1);if(l?.src==='bar'){if(l.ecc!=null)m.Discesa=l.ecc;else delete m.Discesa}delete m['Salita'];delete m['Calo velocità %']}
  $('#lvM').innerHTML=(s.barVel!=null?`<span class="lv-v">Salita <b>${s.barVel.toFixed(2).replace('.',',')} m/s</b></span>`:'')+(s.barLoss!=null?`<span class="lv-v">Calo <b>${s.barLoss}%</b></span>`:'')+Object.entries(m).filter(([,x])=>x!=null).map(([k,x])=>`<span>${k} <b>${mFmt(k,x)}</b></span>`).join('');
  if(s.stopAt&&$('#lvStop').hidden){$('#lvStop').innerHTML=`<b>Basta così</b><span>${s.stopLoss}% di velocità persa</span>`;$('#lvStop').hidden=false}};
 let lastP=null,noT=0;
 // dice una volta sola se ha trovato il disco, se non lo trova o se l'ha perso
 function barTalk(p,t){if(bar.state==='on'){noT=0;if(!barSaid.on&&!window.speechSynthesis?.speaking){barSaid.on=1;say('Vedo il bilanciere.','bar',0)}barSaid.lost=0;return}
  if(bar.pickFail){bar.pickFail=false;msg('Lì non riconosco un disco. Tocca il centro del disco, ripreso di lato.');setTimeout(()=>msg(''),2500)}
  if(bar.state==='lost'&&an.st.reps&&!barSaid.lost){barSaid.lost=1;say('Non vedo più il disco: non misuro la velocità.','bar',0)}
  if(!p)return;noT=noT||t;if(!barSaid.no&&t-noT>12000&&$('#lvG').style.display!=='block'){barSaid.no=1;say('Non trovo il disco. Toccalo sullo schermo, oppure continuo senza misurare la velocità.','bar',0)}}
 vfc();
 raf=requestAnimationFrame(loop)}

// ================= Rapporto di fine serie (Valerio dal vivo) =================
export function buildReport(st,mode,name){const hold=MODES[mode]?.kind==='hold';const log=st.log||[];const N=log.length;
 const R={mode,name:name||MODES[mode]?.n||mode,hold,reps:st.reps,secs:Math.round((st.holdOk||0)/1000),tot:Math.round((st.hold||0)/1000),lbl:st.lbl||'Angolo',log};
 const keys=Object.keys(st.issues||{});
 const per=k=>log.filter(r=>r.iss[k]).map(r=>r.n);
 R.issues=keys.map(k=>({k,t:st.txt?.[k]||k,lvl:st.lvMax?.[k]||1,where:st.where?.[k]||[],reps:per(k),n:hold?st.issues[k]:per(k).length})).filter(x=>x.n>0).sort((a,b)=>b.lvl-a.lvl||b.n-a.n);
 if(hold){const q=R.tot?R.secs/R.tot:0;R.score=Math.round(Math.max(0,Math.min(100,q*100)))}
 else{const sc=log.map(r=>r.score).filter(x=>x!=null);R.score=sc.length?Math.round(sc.reduce((a,b)=>a+b,0)/sc.length):N?null:0;R.judged=sc.length}
 const dd=log.map(r=>r.depth).filter(x=>x!=null);if(dd.length){const m=dd.reduce((a,b)=>a+b,0)/dd.length;R.depthAvg=Math.round(m);R.depthSd=Math.round(Math.sqrt(dd.reduce((a,b)=>a+(b-m)**2,0)/dd.length))}
 const cc=log.map(r=>r.con).filter(x=>x!=null&&x>0);
 const vm=log.map(r=>r.vel).filter(x=>x!=null);if(vm.length){R.velAvg=+(vm.reduce((a,b)=>a+b,0)/vm.length).toFixed(2);R.velBest=Math.max(...vm)}
 const vl=vm.length>=3?lossOf(log.map(r=>r.vel??null).slice(0,log.findLastIndex(r=>r.vel!=null)+1)):null;if(st.stopAt){R.stopAt=st.stopAt;R.stopLoss=st.stopLoss}
 if(vl!=null){R.loss=vl;R.lossSrc='bilanciere'}
 else if(cc.length>=3){const best=Math.min(...cc.slice(0,3));R.loss=Math.max(0,Math.round((1-best/cc.at(-1))*100));R.lossSrc='salita'}
 else{const lift=(r,i)=>{const e=st.when==='next'?log[i-1]?.ecc:r.ecc;return e!=null&&r.dur<15&&r.dur-e>.2?r.dur-e:null};
  // senza la discesa: scendere più lento non è fatica
  const li=log.map(lift).slice(1);const du=li.length&&li.every(x=>x!=null)?li:log.slice(1).map(r=>r.dur).filter(x=>x>0&&x<15);if(du.length>=4){const a=(du[0]+du[1])/2,b=(du.at(-1)+du.at(-2))/2;R.loss=Math.max(0,Math.round((1-a/b)*100));R.lossSrc='durata'}}
 if(R.loss!=null)R.rir=rirFromLoss(R.loss);
 const du=log.slice(1).map(r=>r.dur).filter(x=>x>0&&x<15);if(du.length)R.durAvg=+(du.reduce((a,b)=>a+b,0)/du.length).toFixed(1);
 const ee=log.map(r=>r.ecc).filter(x=>x!=null);if(ee.length)R.eccAvg=+(ee.reduce((a,b)=>a+b,0)/ee.length).toFixed(1);
 // dove hai fatto bene
 const good=[],bad=[];const clean=log.filter(r=>r.score!=null&&!Object.keys(r.iss).length).length;
 if(hold){if(R.score>=85)good.push(`Posizione tenuta bene per ${R.secs} secondi su ${R.tot}.`);else if(R.secs)good.push(`${R.secs} secondi in buona posizione.`)}
 else{if(N&&clean===N)good.push(`Tecnica pulita in tutte le ${N} ripetizioni.`);else if(clean)good.push(`${clean} ripetizioni su ${N} senza errori.`);
  if(R.depthSd!=null&&dd.length>=3&&R.depthSd<=6)good.push(`Ampiezza costante: ${R.lbl.toLowerCase()} sempre intorno a ${R.depthAvg}° (±${R.depthSd}°).`);
  if(R.loss!=null&&R.loss<20)good.push('Hai mantenuto la velocità fino alla fine.');
  if(R.eccAvg>=1.5&&!R.issues.some(x=>x.k==='fast'))good.push(`Discesa controllata: ${R.eccAvg} s in media.`);
  if(R.durAvg!=null&&R.durAvg>=2&&R.durAvg<=5)good.push(`Ritmo controllato: circa ${R.durAvg} s a ripetizione.`)}
 for(const x of R.issues)bad.push(x);
 if(!hold&&R.depthSd!=null&&dd.length>=3&&R.depthSd>10)R.romVar=true;
 const late=!hold&&N>=4&&R.issues.length&&R.issues.reduce((t,x)=>t+x.reps.filter(n=>n>N*2/3).length,0)>R.issues.reduce((t,x)=>t+x.reps.filter(n=>n<=N/3).length,0)*2;R.late=!!late;
 R.good=good;R.bad=bad;
 // consiglio di Valerio
 const top=R.issues[0];let tip;const over=R.stopAt?N-R.stopAt:0;
 if(over>=2)tip=`Alla ripetizione ${R.stopAt} avevi già perso il ${R.stopLoss}% di velocità e ne hai fatte altre ${over}. La prossima volta fermati quando te lo dico: recuperi meglio.`;
 else if(R.stopAt&&!over&&!top)tip='Ti sei fermato al momento giusto. Riposa bene e nella prossima serie cerca la stessa velocità della prima ripetizione.';
 else if(late)tip='Gli errori arrivano nelle ultime ripetizioni: è la fatica. Nella prossima serie fermati una o due ripetizioni prima, oppure togli circa il 5% di carico.';
 else if(top)tip=`Nella prossima serie pensa a una cosa sola: ${top.t.charAt(0).toLowerCase()+top.t.slice(1)}${/[.!]$/.test(top.t)?'':'.'}`;
 else if(R.romVar)tip='Cerca la stessa ampiezza in ogni ripetizione: scegli un punto di arrivo e toccalo sempre.';
 else if(R.judged!==0&&R.loss!=null&&R.loss<20&&!hold)tip='Serie pulita e veloce fino in fondo: se ti restavano 3 o più ripetizioni, la prossima volta aggiungi una ripetizione o un po’ di carico.';
 else if(R.judged===0&&!hold)tip='Questa volta ho seguito solo il bilanciere: per i consigli sulla tecnica sposta il telefono finché vedo anche te.';
 else tip=hold?'Ottimo controllo. La prossima volta prova ad aggiungere qualche secondo.':'Serie pulita. Continua così e alza le ripetizioni prima del carico (doppia progressione).';
 R.tip=tip;return R}

function bars(vals,{max,cls,fmt,unit,title}){const W=300,H=96,n=vals.length;if(!n)return'';const bw=Math.min(28,(W-8)/n-4),gap=(W-n*bw)/(n+1);const mx=max||Math.max(...vals.filter(v=>v!=null),1);
 return `<svg viewBox="0 0 ${W} ${H+18}" class="lr-ch" role="img" aria-label="${title}">${vals.map((v,i)=>{if(v==null)return'';const h=Math.max(3,(v/mx)*(H-16)),x=gap+i*(bw+gap),y=H-h;return `<g><title>Rip. ${i+1}: ${fmt(v)}${unit}</title><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4" class="${cls?cls(v):'n'}"/><text x="${(x+bw/2).toFixed(1)}" y="${(y-4).toFixed(1)}" text-anchor="middle">${fmt(v)}</text><text x="${(x+bw/2).toFixed(1)}" y="${H+14}" text-anchor="middle" class="ax">${i+1}</text></g>`}).join('')}<line x1="0" x2="${W}" y1="${H}" y2="${H}" class="bl"/></svg>`}
// Bilanciere: velocità per ripetizione e traiettoria di ogni salita, tutte alla stessa scala
function barHtml(R){const L=R.log,V=L.filter(r=>r.vel!=null),P=L.filter(r=>r.path?.length>1);if(!P.length)return'';const n=x=>x.toFixed(2).replace('.',',');
 const H=Math.max(...P.flatMap(r=>r.path.map(q=>q[1])),1),k=110/H,wd=r=>{const x=r.path.map(q=>q[0]);return[Math.min(0,...x),Math.max(0,...x)]};
 const tr=P.map(r=>{const[a,b]=wd(r),w=Math.max(30,(b-a)*k+16),x0=w/2-(a+b)/2*k,d=r.path.map((q,i)=>(i?'L':'M')+(x0+q[0]*k).toFixed(1)+' '+(118-q[1]*k).toFixed(1)).join('');
  return`<figure><svg width="${w.toFixed(0)}" height="126" viewBox="0 0 ${w.toFixed(0)} 126" role="img" aria-label="Ripetizione ${r.n}: scarto orizzontale ${Math.round(r.drift)} cm"><line x1="${x0.toFixed(1)}" x2="${x0.toFixed(1)}" y1="4" y2="122"/><path d="${d}"/></svg><figcaption>${r.n}<small>${Math.round(r.drift)} cm</small></figcaption></figure>`}).join('');
 return`<div class="va-card"><h3>Velocità del bilanciere</h3>${V.length?`${bars(L.map(r=>r.vel??null),{cls:v=>v>=R.velBest*.85?'g':v>=R.velBest*.75?'y':'r',fmt:n,unit:' m/s',title:'Velocità media di salita per ripetizione'})}<p class="va-small lr-leg"><i class="g"></i>calo fino al 15% <i class="y"></i>fino al 25% <i class="r"></i>oltre</p>`:'<p class="va-small">Il disco non si vedeva abbastanza bene per misurare la velocità.</p>'}${R.stopAt?`<p>Ti ho detto basta alla ripetizione ${R.stopAt}, con il ${R.stopLoss}% di velocità persa.</p>`:''}</div>
 <div class="va-card"><h3>Traiettoria in salita</h3><div class="lr-paths">${tr}</div><p class="va-small">La linea tratteggiata è la verticale dal punto più basso; sotto, lo scarto orizzontale. ${/^(bench|push)/.test(R.mode)?'Nella panca è normale che salga un po’ verso la testa.':'Nello squat e nello stacco più è dritta, meglio è.'}</p></div>`}
const sc=v=>v>=85?'g':v>=70?'y':'r';const eccCls=v=>v<SLOW?'r':v<1.5?'y':'g';
export function reportHtml(R){const L=R.log;const issLbl={};
 const kpi=(v,l)=>`<div class="lr-k"><b>${v}</b><span>${l}</span></div>`;
 const hasCon=L.some(r=>r.con!=null),hasEcc=L.some(r=>r.ecc!=null);
 return `<div class="va-card va-head"><div class="va-score" style="--p:${R.score??0}%"><b>${R.score??'–'}</b><small>${R.score!=null?'/100':'tecnica'}</small></div><div><h3>${esc2(R.name)}</h3><p>${R.hold?`${R.secs} s in buona posizione su ${R.tot} s`:`${R.reps} ripetizioni`}${R.loss!=null?` · calo di velocità ${R.loss}%`:''}</p>${R.rir?`<p class="va-small">Ripetizioni in riserva, stima${R.lossSrc==='durata'?' grezza dai tempi':R.lossSrc==='bilanciere'?' dalla velocità del bilanciere':' dalla velocità di salita'}: ${R.rir}.</p>`:''}</div></div>
 <div class="lr-kpis">${R.hold?kpi(R.secs+' s','tenuti bene')+kpi(R.tot+' s','totali')+kpi(R.issues.length,'tipi di errore'):kpi(R.reps,'ripetizioni')+(R.judged?kpi(L.filter(r=>r.score!=null&&!Object.keys(r.iss).length).length,'senza errori'):'')+(R.depthAvg!=null?kpi(R.depthAvg+'°',R.lbl.toLowerCase()+' medio'):'')+(R.velAvg!=null?kpi(R.velAvg.toFixed(2).replace('.',','),'m/s in salita'):'')+(hasEcc?kpi(R.eccAvg+' s','discesa media'):'')+(R.durAvg!=null?kpi(R.durAvg+' s','per ripetizione'):'')}</div>
 ${barHtml(R)}${!R.hold&&L.length?`<div class="va-card"><h3>Punti per ripetizione</h3>${bars(L.map(r=>r.score),{max:100,cls:sc,fmt:v=>v,unit:' punti',title:'Punti per ripetizione'})}<p class="va-small lr-leg"><i class="g"></i>85 e oltre <i class="y"></i>70-84 <i class="r"></i>sotto 70</p></div>
 ${hasEcc?`<div class="va-card"><h3>Tempo di discesa</h3>${bars(L.map(r=>r.ecc),{cls:eccCls,fmt:v=>(+v).toFixed(1),unit:' s',title:'Tempo di discesa per ripetizione'})}<p class="va-small lr-leg"><i class="g"></i>1,5 s e oltre <i class="y"></i>0,9-1,4 s <i class="r"></i>troppo veloce</p></div>`:''}
 <div class="va-card"><h3>${hasCon?'Tempo di salita':'Durata di ogni ripetizione'}</h3>${bars(L.map((r,i)=>hasCon?r.con:(i?r.dur:null)),{fmt:v=>(+v).toFixed(1),unit:' s',title:'Tempi per ripetizione'})}<p class="va-small">${hasCon?'Se la salita si allunga, stai rallentando: è il segnale della fatica.':hasEcc?'Comprende discesa, salita e pause. La prima ripetizione non ha un tempo di riferimento.':'Barre che crescono verso la fine = stai rallentando. La prima ripetizione non ha un tempo di riferimento.'}</p></div>
 <div class="va-card"><h3>Ripetizione per ripetizione</h3><table class="va-t"><tr><th>#</th><th>${esc2(R.lbl)}</th>${hasEcc?'<th>Discesa</th>':''}<th>${hasCon?'Salita':'Durata'}</th><th>Errori</th><th>Punti</th></tr>${L.map((r,i)=>`<tr><td>${r.n}</td><td>${r.depth!=null?r.depth+'°':'–'}</td>${hasEcc?`<td>${r.ecc!=null?`<span class="${eccCls(r.ecc)}">${r.ecc} s</span>`:'–'}</td>`:''}<td>${hasCon?(r.con!=null?r.con+' s':'–'):(i?r.dur+' s':'–')}</td><td class="lr-e">${Object.entries(r.iss).map(([k,l])=>`<span class="${l>1?'r':'y'}">${esc2(shortT(R,k))}</span>`).join(' ')||(r.score!=null?'<span class="g">nessuno</span>':'non visto')}</td><td>${r.score!=null?`<b class="${sc(r.score)}">${r.score}</b>`:'–'}</td></tr>`).join('')}</table></div>`:''}
 <div class="va-card"><h3>Dove hai fatto bene</h3>${R.good.length?`<ul>${R.good.map(x=>`<li>${esc2(x)}</li>`).join('')}</ul>`:'<p class="va-small">Questa volta niente da segnalare in positivo: la prossima andrà meglio.</p>'}</div>
 <div class="va-card"><h3>Dove puoi migliorare</h3>${R.bad.length||R.romVar?`<ul>${R.bad.map(x=>`<li><b class="${x.lvl>1?'lr-r':'lr-y'}">${x.lvl>1?'Da correggere':'Attenzione'}</b> ${esc2(x.t)}<br><span class="va-small">${R.hold?x.n+' segnalazioni':`${x.n} su ${R.reps} ripetizioni (${x.reps.slice(0,8).join(', ')}${x.reps.length>8?'…':''})`}${x.where.length?' · dove: '+esc2(x.where.join(', ')):''}</span></li>`).join('')}${R.romVar?`<li><b class="lr-y">Attenzione</b> Ampiezza variabile tra le ripetizioni (±${R.depthSd}°).</li>`:''}</ul>`:R.judged===0?'<p>Non ti ho visto abbastanza per giudicare la tecnica.</p>':'<p>Nessun errore rilevato. Ottimo lavoro.</p>'}</div>
 <div class="va-card lr-tip"><div class="orb" aria-hidden="true"></div><div><h3>Il consiglio di Valerio</h3><p>${esc2(R.tip)}</p></div></div>
 <p class="va-small">Misure dalla fotocamera: indicative, non da strumento. Con dolore fermati e chiedi a un professionista.</p>`}
const shortT=(R,k)=>({depth:'ampiezza',fast:'troppo veloce',lock:'chiusura',asym:'asimmetria',back:'schiena',elbow:'gomito',kneebend:'ginocchia piegate',low:'troppo basso',swing:'slancio',torso:'busto',valgo:'ginocchia in dentro',flare:'gomiti aperti',high:'gamba alta',rot:'rotazione',tilt:'spalle',lean:'busto',hips:'bacino',arms:'braccia',sway:'equilibrio',deep:'troppo basso'}[k]||(R.issues.find(x=>x.k===k)?.t||k).split(/[:,.]/)[0].toLowerCase().slice(0,22));

export const supported=()=>!!navigator.mediaDevices?.getUserMedia&&!window.claude;

// ================= Analisi di un video registrato, ripetizione per ripetizione =================
const VMODE={
 squat:{sig:'knee',hi:155,lo:130,first:'ecc',pt:'hip',lbl:'Ginocchio'},
 lunge:{sig:'knee',hi:155,lo:125,first:'ecc',pt:'hip',lbl:'Ginocchio'},
 hinge:{sig:'hip',hi:160,lo:140,first:'ecc',pt:'wrist',lbl:'Anca'},
 push:{sig:'elbow',hi:150,lo:120,first:'ecc',pt:'sho',lbl:'Gomito'},
 press:{sig:'elbow2',hi:150,lo:110,first:'con',pt:'wrist2',lbl:'Gomiti'},
 // tirate: si parte dalle braccia distese e il gomito si chiude. top: chiusura minima del gomito, min: escursione minima (gradi)
 curl:{sig:'elbow',pull:true,top:65,min:45,lbl:'Gomito'},
 row:{sig:'elbow',pull:true,top:55,min:35,lbl:'Gomito'},
 pull:{sig:'elbowP',pull:true,top:60,min:45,lbl:'Gomiti'}
};
export const VIDEO_MODES=Object.keys(VMODE);
function sideOf(p){const l=p[L.lh].visibility+p[L.lk].visibility+p[L.la].visibility+p[L.ls].visibility+p[L.lw].visibility,r=p[L.rh].visibility+p[L.rk].visibility+p[L.ra].visibility+p[L.rs].visibility+p[L.rw].visibility;return l>=r?{s:L.ls,e:L.le,w:L.lw,h:L.lh,k:L.lk,a:L.la}:{s:L.rs,e:L.re,w:L.rw,h:L.rh,k:L.rk,a:L.ra}}
const SIDES=[{s:L.ls,e:L.le,w:L.lw,h:L.lh,k:L.lk,a:L.la},{s:L.rs,e:L.re,w:L.rw,h:L.rh,k:L.rk,a:L.ra}];
function feats(p,W,H,S=sideOf(p)){const P=i=>({x:p[i].x*W,y:p[i].y*H,visibility:p[i].visibility});const g=k=>P(S[k]);
 const f={vis:Math.min(p[S.h].visibility,p[S.k].visibility,p[S.s].visibility)};
 f.knee=ang(g('h'),g('k'),g('a'));f.hip=ang(g('s'),g('h'),g('k'));f.elbow=ang(g('s'),g('e'),g('w'));
 f.elbow2=(ang(P(L.ls),P(L.le),P(L.lw))+ang(P(L.rs),P(L.re),P(L.rw)))/2;
 const sh=g('s'),hp=g('h'),an=g('a');f.torso=Math.abs(Math.atan2(sh.x-hp.x,hp.y-sh.y)*180/Math.PI);
 f.line=ang(g('s'),g('h'),g('a'));f.hipY=hp.y;f.shoY=sh.y;f.wristY=g('w').y;f.wrist2Y=(P(L.lw).y+P(L.rw).y)/2;
 const nose=P(L.nose),am=mid(P(L.la),P(L.ra));f.body=Math.hypot(nose.x-am.x,nose.y-am.y);
 f.kneeW=Math.abs(P(L.lk).x-P(L.rk).x);f.ankW=Math.abs(P(L.la).x-P(L.ra).x);f.front=f.ankW>W*.06&&Math.abs(P(L.ls).x-P(L.rs).x)>W*.08;
 f.wAsym=Math.abs(P(L.lw).y-P(L.rw).y)/(f.body||1);
 // per le tirate
 const arm=T=>Math.min(p[T.s].visibility,p[T.e].visibility,p[T.w].visibility),aL=arm(SIDES[0]),aR=arm(SIDES[1]);
 f.visArm=Math.min(arm(S),p[S.h].visibility);f.visArms=Math.max(aL,aR);
 const elb=T=>ang(P(T.s),P(T.e),P(T.w));f.elbowP=Math.abs(aL-aR)<.25?f.elbow2:elb(SIDES[aL>aR?0:1]);
 f.tor=Math.atan2(sh.x-hp.x,hp.y-sh.y)*180/Math.PI;f.upArm=ang(hp,sh,g('e'));f.trunk=Math.hypot(sh.x-hp.x,sh.y-hp.y);
 const w=g('w'),sm=mid(P(L.ls),P(L.rs)),wm=mid(P(L.lw),P(L.rw));f.wx=w.x;f.wy=w.y;const hm=mid(P(L.lh),P(L.rh));f.torM=Math.atan2(sm.x-hm.x,hm.y-sm.y)*180/Math.PI;f.rx=wm.x-sm.x;f.ry=wm.y-sm.y;f.chin=(wm.y-nose.y)/(f.trunk||1);
 return f}
export async function analyzeVideo(file,{mode='squat',sub='',heightCm=175,onProgress}={}){
 const lm=await load(t=>onProgress?.(t,0));const url=URL.createObjectURL(file);const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';v.src=url;
 await new Promise((res,rej)=>{v.onloadeddata=res;v.onerror=()=>rej(new Error('video'))});const dur=v.duration;if(!isFinite(dur)||!dur)throw new Error('video');
 const W=v.videoWidth,H=v.videoHeight;const step=Math.max(1/15,dur/720);const frames=[];let ts=performance.now();
 for(let t=0;t<dur;t+=step){v.currentTime=t;await new Promise(r=>{v.onseeked=r});await new Promise(r=>requestAnimationFrame(r));ts=Math.max(ts+1,performance.now());let res;try{res=lm.detectForVideo(v,ts)}catch(e){res=null}
  const p=res?.landmarks?.[0];frames.push({t,p:p?p.map(q=>({x:q.x,y:q.y,visibility:q.visibility??1})):null});onProgress?.('Valerio guarda il video…',t/dur)}
 const r=repsFrom(frames,mode,W,H,heightCm,sub);return{...r,frames,W,H,url,dur,mode}}
export function repsFrom(frames,mode,W,H,heightCm,sub){const cfg=VMODE[mode];if(cfg.pull)return pullReps(frames,mode,W,H,heightCm,sub);const F=frames.map(fr=>fr.p?{t:fr.t,...feats(fr.p,W,H)}:null);const ok=F.filter(f=>f&&f.vis>.4);
 if(ok.length<8)return{reps:[],seen:ok.length,issues:[]};
 const coarse=isCoarse(frames);const bodyPx=ok.map(f=>f.body).sort((a,b)=>a-b)[ok.length>>1];const mPerPx=(heightCm/100*.9)/(bodyPx||1);
 // segnale smussato
 const S=smooth(ok.map(f=>f[cfg.sig])).map((x,i)=>{const f=ok[i];return{...f,s:x,y:cfg.pt==='hip'?f.hipY:cfg.pt==='sho'?f.shoY:cfg.pt==='wrist'?f.wristY:f.wrist2Y}});
 const reps=[];let state=null,lastHi=null,lastLo=null,cur=null;
 for(const f of S){
  if(cfg.first==='ecc'){
   if(f.s>cfg.hi){if(state==='bottom'&&cur){cur.tEnd=f.t;cur.yEnd=f.y;reps.push(cur);cur=null}state='top';lastHi=f}
   else if(f.s<cfg.lo&&state==='top'){state='bottom';cur={tStart:lastHi.t,min:f.s,tMin:f.t,yMin:f.y,torso:f.torso,kneeR:[],line:f.line,frames:[]}}
   if(state==='bottom'&&cur){if(f.s<cur.min){cur.min=f.s;cur.tMin=f.t;cur.yMin=f.y}cur.torso=Math.max(cur.torso,f.torso);cur.line=Math.min(cur.line,f.line);if(f.front&&f.ankW>0)cur.kneeR.push(f.kneeW/f.ankW);cur.kneeMin=Math.min(cur.kneeMin??999,f.knee)}}
  else{
   if(f.s<cfg.lo){if(state==='top'&&cur){cur.tEnd=f.t;reps.push(cur);cur=null}state='bottom';lastLo=f}
   else if(f.s>cfg.hi&&state==='bottom'){state='top';cur={tStart:lastLo.t,yStart:lastLo.y,tTop:f.t,yTop:f.y,max:f.s,torso:f.torso,asym:f.wAsym}}
   if(state==='top'&&cur){if(f.s>cur.max)cur.max=f.s;cur.torso=Math.max(cur.torso,f.torso);cur.asym=Math.max(cur.asym,f.wAsym)}}}
 if(cur&&cfg.first==='con'){cur.tEnd=null;reps.push(cur)}
 // discesa e salita misurate tra il punto più alto e quello più basso, senza le pause
 const B=S.map(f=>({t:f.t*1000,h:f.s,y:f.y})),mir=[...B].reverse().map(q=>({...q,t:-q.t}));const ext=(a,b,sg)=>B.filter(q=>q.t>=a*1000&&q.t<=b*1000).reduce((m,q)=>!m||sg*q.h>sg*m.h?q:m,null);
 const fall=(hi,lo)=>hi&&lo&&lo.t>hi.t?dropTime(B,hi,lo):null,rise=(lo,hi)=>hi&&lo&&hi.t>lo.t?dropTime(mir,{t:-hi.t,h:hi.h},{t:-lo.t,h:lo.h}):null;
 reps.forEach((r,i)=>{const nx=reps[i+1],pv=reps[i-1];let a,b;
  if(cfg.first==='ecc'){b=ext(r.tStart,r.tEnd,-1);r.drop=fall(ext(pv?pv.tEnd:0,r.tMin,1),b);a=ext(r.tEnd,nx?nx.tStart:1e9,1)}
  else{b=ext(pv?pv.tTop:0,r.tTop,-1);a=ext(r.tTop,r.tEnd??1e9,1);r.drop=r.tEnd?fall(a,ext(r.tTop,nx?.tTop??1e9,-1)):null}
  r.up=rise(b,a)??0;r.disp=a&&b?Math.abs(a.y-b.y):0});
 const minDisp=bodyPx*.12;const clean=reps.filter(r=>r.up>=.25&&r.disp>=minDisp);
 const out=clean.map((r,i)=>{const o={n:i+1,issues:[],tStart:r.tStart};let pen=0;const add=(k,t,pn)=>{o.issues.push({k,t});pen+=pn};
  if(cfg.first==='ecc'){o.depth=Math.round(r.min);o.ecc=+(r.drop??r.tMin-r.tStart).toFixed(2);o.con=+r.up.toFixed(2);o.vel=+(r.disp*mPerPx/Math.max(.15,o.con)).toFixed(2);
   if(mode==='squat'){if(r.min>110)add('depth','Scendi di più: cosce almeno parallele',20);if(r.torso>55)add('torso','Petto più alto, busto meno inclinato',15)}
   if(mode==='lunge'){if(r.min>115)add('depth','Scendi di più col ginocchio dietro',15);if(r.torso>35)add('torso','Busto più verticale',10)}
   if(mode==='squat'||mode==='lunge'){const kr=r.kneeR.length?Math.min(...r.kneeR):null;if(kr!=null&&kr<.8)add('valgo','Spingi le ginocchia in fuori',15)}
   if(mode==='hinge'){if(r.min>120)add('depth','Porta le anche più indietro',15);if(sub!=='nk'&&(r.kneeMin??180)<125)add('knee','Meno ginocchia, più anche',15)}
   if(mode==='push'){if(r.min>100)add('depth','Petto più vicino a terra',15);if(r.line<155)add('hips','Corpo in linea come una tavola',15)}
   if(o.ecc<SLOW&&!coarse&&sub!=='sw')add('fast','Discesa più lenta e controllata (2 secondi)',10)}
  else{o.depth=Math.round(r.max);o.con=+r.up.toFixed(2);o.ecc=r.drop!=null?+r.drop.toFixed(2):null;o.vel=+(r.disp*mPerPx/Math.max(.15,o.con)).toFixed(2);
   if(r.torso>15)add('lean','Glutei e addome attivi, non inarcare la schiena',15);if(r.asym>.06)add('asym','Spingi uguale con le due braccia',10);if(r.max<160)add('lock','Distendi del tutto le braccia in alto',10);if(o.ecc!=null&&o.ecc<SLOW&&!coarse)add('fast','Scendi più controllato (2 secondi)',10)}
  if(o.vel>2.5)o.vel=null;o.score=Math.max(40,100-pen);return o});
 return sumReps(out,ok.length,cfg)}
function sumReps(out,seen,cfg){
 const vv=out.map(o=>o.vel).filter(x=>x!=null);const best=Math.max(0,...vv);const lastV=vv.at(-1)||0;const loss=best?Math.round((1-lastV/best)*100):0;
 const cnt={};out.forEach(o=>o.issues.forEach(x=>{cnt[x.k]=cnt[x.k]||{t:x.t,n:0};cnt[x.k].n++}));
 return{reps:out,seen,loss:vv.length>=3?Math.max(0,loss):null,issues:Object.values(cnt).sort((a,b)=>b.n-a.n),score:out.length?Math.round(out.reduce((a,o)=>a+o.score,0)/out.length):null,lbl:cfg.lbl}}
// video lunghi: meno di 6 fotogrammi al secondo non bastano per giudicare una discesa veloce
const isCoarse=fr=>fr.length>1&&(fr.at(-1).t-fr[0].t)/(fr.length-1)>.17;
// mediana di 3 e media pesata: toglie i salti senza ritardare il movimento
function smooth(a){const n=a.length,at=(b,i)=>b[Math.max(0,Math.min(n-1,i))];const m=a.map((_,i)=>[at(a,i-1),a[i],at(a,i+1)].sort((x,y)=>x-y)[1]);return m.map((x,i)=>at(m,i-1)*.25+x*.5+at(m,i+1)*.25)}
// punti di inversione alternati, ignorando le oscillazioni sotto R
function pivots(b,R){const out=[];let hi=b[0],lo=b[0],dir=0;for(const q of b){if(q.h>hi.h)hi=q;if(q.h<lo.h)lo=q;
  if(dir>=0&&q.h<hi.h-R){out.push({...hi,top:true});dir=-1;lo=q}else if(dir<=0&&q.h>lo.h+R){out.push({...lo,top:false});dir=1;hi=q}}
 out.push(dir>=0?{...hi,top:true}:{...lo,top:false});return out}
// Curl, rematore e trazioni: braccia distese, tirata, ritorno
function pullReps(frames,mode,W,H,heightCm,sub){const cfg=VMODE[mode],coarse=isCoarse(frames);
 // se lo scheletro salta o si capovolge i numeri sarebbero inventati: meglio non dare voti
 const one=S=>{const ok=frames.filter(fr=>fr.p).map(fr=>({t:fr.t,...feats(fr.p,W,H,S)})).filter(f=>(mode==='pull'?f.visArms>.4&&Math.abs(f.torM)<70:f.visArm>.4));if(ok.length<8)return{ok,out:[]};
  const raw=ok.map(f=>180-f[cfg.sig]),h=smooth(raw);const rough=raw.map((x,i)=>Math.abs(x-h[i])).sort((a,b)=>a-b)[raw.length*.75|0];if(ok.length<frames.length*.6||rough>9)return{ok,out:[],bad:true,rough};const B=ok.map((f,i)=>({t:f.t*1000,h:h[i],i}));
  const med=a=>a.sort((x,y)=>x-y)[a.length>>1];const trunk=med(ok.map(f=>f.trunk))||1,mPx=heightCm/100*.288/trunk; // spalla-anca: circa il 28,8% dell'altezza
  const pv=pivots(B,20);const mir=[...B].reverse().map(q=>({t:-q.t,h:q.h}));const out=[];
  pv.forEach((q,k)=>{const lo=pv[k-1],nx=pv[k+1];if(!q.top||!lo||q.h<cfg.top||q.h-lo.h<cfg.min)return;if(!nx&&B.at(-1).t-q.t<200)return;const back=nx&&q.h-nx.h>=(q.h-lo.h)*.6;
   const con=dropTime(mir,{t:-q.t,h:q.h},{t:-lo.t,h:lo.h});if(con==null||con<.2)return;if(mode==='pull'&&ok[lo.i].ry>-.25*trunk)return; // si parte appesi o con le braccia in alto
   let ecc=back?dropTime(B,q,nx):null;if(ecc<.2)ecc=null;
   const a=ok[lo.i],b=ok[q.i],R=ok.slice(lo.i,(back?nx.i:q.i)+1);const dist=mode==='pull'?Math.hypot(b.rx-a.rx,b.ry-a.ry):Math.hypot(b.wx-a.wx,b.wy-a.wy);
   const o={n:out.length+1,issues:[],tStart:a.t,depth:Math.round(180-q.h),ecc:ecc!=null?+ecc.toFixed(2):null,con:+con.toFixed(2),vel:+(dist*mPx/Math.max(.15,con)).toFixed(2)};let pen=0;const add=(k2,t,pn)=>{o.issues.push({k:k2,t});pen+=pn};
   const tt=R.map(f=>mode==='row'?f.torM:f.tor),sw=Math.max(...tt)-Math.min(...tt);
   if(mode==='curl'){if(o.depth>70)add('depth','Chiudi di più il gomito in alto',15);if(Math.max(...R.map(f=>f.upArm))-a.upArm>35)add('elbow','Gomito fermo vicino al fianco',10);if(sw>15)add('swing','Niente slancio: busto fermo',15)}
   if(mode==='row'){if(o.depth>100)add('depth','Tira di più: gomito oltre il busto, mano verso l’addome',15);if(sw>18&&sub!=='sup'&&sub!=='inv')add('swing','Busto fermo: tira con la schiena, non con lo slancio',15)}
   if(mode==='pull'){if(Math.max(...R.map(f=>f.chin))<-.1)add('depth','Tira di più: mento sopra la sbarra, gomiti verso i fianchi',15);if(sw>22)add('swing','Niente slancio: busto fermo',10)}
   if(lo.h>40)add('ext','Distendi di più le braccia prima di ripartire',10);
   if(ecc!=null&&ecc<SLOW&&!coarse)add('fast','Discesa più lenta e controllata (2 secondi)',10);
   if(o.vel>2.5)o.vel=null;o.score=Math.max(40,100-pen);out.push(o)});
  return{ok,out,S,v:ok.reduce((t,f)=>t+f.visArm,0)}};
 const A=SIDES.map(one);const best=mode==='pull'?A[0]:A[0].out.length!==A[1].out.length?A[A[0].out.length>A[1].out.length?0:1]:A[(A[0].v||0)>=(A[1].v||0)?0:1];
 const seen=Math.max(A[0].ok.length,A[1].ok.length);if(seen<8||A.every(a=>a.bad||a.ok.length<8))return{reps:[],seen,issues:[],bad:seen>=8};
 return{...sumReps(best.out,seen,cfg),S:best.S}}
export const rirFromLoss=l=>l==null?null:l<10?'4 o più':l<20?'circa 3':l<30?'circa 2':l<40?'circa 1':'0, cedimento vicino';
export function drawPose(ctx,p,W,H){if(!p)return;ctx.lineWidth=Math.max(3,W/160);ctx.strokeStyle='rgba(95,211,196,.95)';ctx.fillStyle='#fff';
 for(const [a,b] of EDGES){if(p[a].visibility<.4||p[b].visibility<.4)continue;ctx.beginPath();ctx.moveTo(p[a].x*W,p[a].y*H);ctx.lineTo(p[b].x*W,p[b].y*H);ctx.stroke()}
 for(const i of [11,12,13,14,15,16,23,24,25,26,27,28])if(p[i].visibility>.4){ctx.beginPath();ctx.arc(p[i].x*W,p[i].y*H,ctx.lineWidth*1.3,0,7);ctx.fill()}}
export async function openVideoAnalysis({file,mode='squat',heightCm=175,name,onSave}={}){
 const [mode0,sub0='']=String(mode||'').split(':');mode=VMODE[mode0]?mode0:null;const nm=()=>mode===mode0&&name||MODES[mode].n;
 const root=document.createElement('div');root.id='live';root.className='va';root.innerHTML=`<div class="lv-top"><select id="vaMode" aria-label="Esercizio">${mode?'':'<option value="" selected disabled>Scegli il movimento</option>'}${VIDEO_MODES.map(k=>`<option value="${k}" ${k===mode?'selected':''}>${MODES[k].n}</option>`).join('')}</select><button id="vaClose" class="lv-b">Chiudi</button></div>
 <div class="va-body"><div class="va-prog" id="vaProg"><div class="orb think"></div><p id="vaPT">Preparo Valerio…</p><div class="va-bar"><i id="vaPB"></i></div><p class="va-small">Il video resta sul telefono.</p></div><div id="vaOut" hidden></div></div>`;
 document.body.appendChild(root);document.body.style.overflow='hidden';const $=s=>root.querySelector(s);let stop=false,raf=0,res=null;
 const close=()=>{stop=true;cancelAnimationFrame(raf);if(res?.url)URL.revokeObjectURL(res.url);root.remove();document.body.style.overflow=''};$('#vaClose').onclick=close;
 const run=async m=>{mode=m;$('#vaProg').hidden=false;$('#vaOut').hidden=true;cancelAnimationFrame(raf);
  try{res=await analyzeVideo(file,{mode,sub:mode===mode0?sub0:'',heightCm,onProgress:(t,f)=>{if(stop)return;$('#vaPT').textContent=t;$('#vaPB').style.width=Math.round((f||0)*100)+'%'}})}catch(e){$('#vaPT').textContent=e.message==='video'?'Non riesco a leggere questo video. Prova un MP4 più corto.':'Non riesco a caricare il modello: serve la connessione la prima volta.';return}
  if(stop)return;show()};
 const show=()=>{const R=res;$('#vaProg').hidden=true;const o=$('#vaOut');o.hidden=false;
  if(!R.reps.length){o.innerHTML=`<div class="va-card"><h3>Non ho trovato ripetizioni</h3><p>${R.seen<8||R.bad?'Non ti vedo abbastanza nel video: mi servono '+(VMODE[mode].pull?NEED[mode].lbl:'il corpo intero, di lato')+', con una buona luce e il telefono dritto e fermo.':'Ti vedo, ma non riconosco ripetizioni di '+MODES[mode].n.toLowerCase()+'. Controlla di aver scelto l’esercizio giusto in alto.'}</p></div>`;return}
  const avg=k=>{const a=R.reps.map(r=>r[k]).filter(x=>x!=null);return a.length?a.reduce((x,y)=>x+y,0)/a.length:null};
  o.innerHTML=`<div class="va-stage" style="aspect-ratio:${R.W}/${R.H};width:min(100%,calc(62vh*${R.W}/${R.H}));margin-left:auto;margin-right:auto"><video id="vaV" src="${R.url}" playsinline muted controls loop></video><canvas id="vaC"></canvas><div class="va-hud"><span id="vaRep"></span><span id="vaAng"></span></div></div>
  <div class="va-card va-head"><div class="va-score" style="--p:${R.score}%"><b>${R.score}</b><small>/100</small></div><div><h3>${esc2(nm())}</h3><p>${R.reps.length} ripetizioni · velocità media ${avg('vel')!=null?avg('vel').toFixed(2):'–'} m/s${R.loss!=null?` · perdita di velocità ${R.loss}%`:''}</p>${R.loss!=null?`<p class="va-small">Ripetizioni ancora in riserva, stima dalla velocità: ${rirFromLoss(R.loss)}.</p>`:''}</div></div>
  <div class="va-card"><h3>Ripetizione per ripetizione</h3><table class="va-t"><tr><th>#</th><th>${R.lbl}</th><th>Discesa</th><th>Salita</th><th>m/s</th><th>Punti</th></tr>${R.reps.map(r=>`<tr data-rep="${r.n}"><td>${r.n}</td><td>${r.depth}°</td><td>${r.ecc!=null?`<span class="${eccCls(r.ecc)}">${r.ecc} s</span>`:'–'}</td><td>${r.con} s</td><td>${r.vel??'–'}</td><td><b class="${r.score>=85?'g':r.score>=70?'y':'r'}">${r.score}</b></td></tr>`).join('')}</table><p class="va-small">Tocca una riga per rivederla. Discesa: verde da 1,5 s, rossa se troppo veloce.${isCoarse(R.frames)?' Il video è lungo: i tempi sono approssimati, per misurarli bene carica una sola serie.':''} Velocità stimata dalla tua altezza: è indicativa, non da strumento.</p></div>
  <div class="va-card"><h3>Correzioni di Valerio</h3>${R.issues.length?`<ul>${R.issues.map(x=>`<li><b>${esc2(x.t)}</b> <span class="va-small">(${x.n} su ${R.reps.length})</span></li>`).join('')}</ul>`:'<p>Esecuzione costante: nessun errore ricorrente nelle ripetizioni che ho visto.</p>'}</div>
  <div class="lv-bot" style="position:static;padding:4px 0 30px"><button id="vaSave" class="lv-b lv-pri">Salva nei controlli</button></div>`;
  const v=$('#vaV'),c=$('#vaC'),ctx=c.getContext('2d');c.width=R.W;c.height=R.H;
  const idx=t=>{let lo=0,hi=R.frames.length-1;while(lo<hi){const m=(lo+hi+1)>>1;if(R.frames[m].t<=t)lo=m;else hi=m-1}return lo};
  const tick=()=>{if(stop)return;raf=requestAnimationFrame(tick);const i=idx(v.currentTime);const fr=R.frames[i];ctx.clearRect(0,0,R.W,R.H);drawPose(ctx,fr?.p,R.W,R.H);
   if(fr?.p){const f=feats(fr.p,R.W,R.H,R.S);$('#vaAng').textContent=R.lbl+' '+Math.round(f[VMODE[mode].sig])+'°'}const k=R.reps.filter(r=>r.tStart<=v.currentTime).length;$('#vaRep').textContent='Ripetizione '+k+' di '+R.reps.length};
  v.play().catch(()=>{});raf=requestAnimationFrame(tick);
  root.querySelectorAll('[data-rep]').forEach(tr=>tr.onclick=()=>{const r=R.reps[+tr.dataset.rep-1];if(r.tStart!=null){v.currentTime=r.tStart;v.play().catch(()=>{})}});
  $('#vaSave').onclick=()=>{onSave?.({mode,same:mode===mode0,name:nm(),score:R.score,reps:R.reps.map(({n,depth,ecc,con,vel,score})=>({n,depth,ecc,con,vel,score})),loss:R.loss,issues:R.issues});$('#vaSave').textContent='Salvato';$('#vaSave').disabled=true}};
 $('#vaMode').onchange=e=>run(e.target.value);if(mode)run(mode);else{$('#vaProg').hidden=true;$('#vaOut').hidden=false;$('#vaOut').innerHTML=`<div class="va-card"><h3>Questo esercizio nei video non lo valuto ancora</h3><p>${name?`Per ${esc2(name)} non ho ancora le misure giuste`:'Non ho ancora le misure giuste'}, e un voto a caso non ti serve. Se il movimento è uno di quelli della lista in alto, sceglilo e guardo il video.</p></div>`}}
const esc2=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

// ================= Valutazione dalla fotocamera (test funzionali e postura) =================
// Misure 2D dal modello di posa: sono stime, non diagnosi. Precisione di qualche grado e qualche centimetro.
const TEST_INFO={
 squat:{n:'Squat profondo a braccia alzate',place:'Telefono in verticale appoggiato all’altezza delle anche, di lato a te, a circa 2-3 metri. Devo vedere spalla, anca, ginocchio e caviglia. Poi fai 2-3 squat lenti a braccia alzate.',unit:'ripetizioni'},
 fold:{n:'Flessione in avanti',place:'Telefono di lato a te, a circa 2 metri, corpo intero. Gambe tese, scendi lento verso i piedi e resta giù 2 secondi.',unit:'punto più basso'},
 bal:{n:'Equilibrio a occhi chiusi',place:'Telefono di fronte a te, a circa 2-3 metri, corpo intero. Mani sui fianchi, alza un piede e chiudi gli occhi: il tempo parte da solo e si ferma quando appoggi. Fai il lato peggiore.',unit:'secondi'},
 plank:{n:'Plank sugli avambracci',place:'Telefono a terra, di lato a te, a circa 2 metri. Devo vedere spalla, anca e caviglia. Il tempo conta solo quando il corpo è dritto.',unit:'secondi'},
 push:{n:'Piegamenti massimi',place:'Telefono a terra, di lato a te, a circa 2 metri. Conto solo i piegamenti completi con il corpo in linea.',unit:'piegamenti'},
 posture:{n:'Postura in piedi',place:'Telefono in verticale all’altezza del bacino (per esempio su una sedia), a 2-3 metri: devi entrare dalla testa ai piedi. Se non entri tutto tocca 0,5× in alto, se c’è. Maglietta aderente o petto nudo, mani vuote. 1) Di fronte, fermo e rilassato, braccia lungo i fianchi e mani come cadono da sole: guardo spalle, bacino, testa, busto e quanto le braccia sono girate in dentro. 2) Gomiti piegati a 90° attaccati ai fianchi, apri gli avambracci in fuori: misuro quanto ruotano le spalle. Fermati se senti dolore. 3) Di lato: guardo testa, spalle e curva del dorso. Se ti muovi il tempo si ferma.',unit:'secondi'}
};
// Lettura di mani, dorso e busto per il controllo postura. Il modello di posa segue male la rotazione della mano:
// si usa il modello delle mani sul ritaglio del polso, e la sagoma del corpo per il profilo del dorso.
let postM=null;
function loadPost(){return postM||=(async()=>{const base=new URL('vendor',location.href).href;const fs=await FilesetResolver.forVisionTasks(base);
 const mk=async(C,o)=>{try{return await C.createFromOptions(fs,{...o,baseOptions:{...o.baseOptions,delegate:'GPU'}})}catch(e){return C.createFromOptions(fs,{...o,baseOptions:{...o.baseOptions,delegate:'CPU'}})}};
 const one=p=>p.catch(()=>null);
 const [hand,body]=await Promise.all([one(mk(HandLandmarker,{baseOptions:{modelAssetPath:base+'/hand_landmarker.task'},runningMode:'IMAGE',numHands:1,minHandDetectionConfidence:.3,minHandPresenceConfidence:.3})),one(mk(PoseLandmarker,{baseOptions:{modelAssetPath:base+'/pose_landmarker_lite.task'},runningMode:'IMAGE',numPoses:1,outputSegmentationMasks:true}))]);
 if(!hand||!body)postM=null;return{hand,body}})()}
const cv=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
const deg=r=>r*180/Math.PI;const med=L=>{const a=[...L].sort((x,y)=>x-y);return a.length?a.length%2?a[a.length>>1]:(a[a.length/2-1]+a[a.length/2])/2:null};
// Angolo del dorso della mano verso il davanti: 0° = pollice in avanti, 90° = dorso tutto in avanti. left = mano sinistra della persona.
export function handAngle(r,left){const p=r?.landmarks?.[0],w=r?.worldLandmarks?.[0],h=(r?.handedness||r?.handednesses)?.[0]?.[0];if(!p||!w||!h)return null;
 if(h.categoryName!==(left?'Left':'Right')||h.score<.6)return null;if(p[9].y<=p[0].y)return null;
 const a=deg(Math.atan2((w[17].x-w[5].x)*(left?1:-1),w[17].z-w[5].z));return a>-30&&a<110?a:null}
function readHand(M,v,e,w,left){const l=Math.hypot(w.x-e.x,w.y-e.y);if(l<20)return null;const c=M.c1||=cv(384,384);const x=c.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,384,384);const r=.65*l;x.drawImage(v,w.x-r,w.y+.3*l-r,2*r,2*r,0,0,384,384);return handAngle(M.hand.detect(c),left)}
const small=(M,v,W,H,flip)=>{const h=640,w=Math.round(640*W/H/2)*2;const c=M.c2&&M.c2.width===w?M.c2:(M.c2=cv(w,h));const x=c.getContext('2d');x.save();if(flip){x.translate(w,0);x.scale(-1,1)}x.drawImage(v,0,0,w,h);x.restore();return c};
export const yawOf=w=>{const f=(a,b)=>deg(Math.atan2(w[a].z-w[b].z,w[a].x-w[b].x));return f(11,12)-f(23,24)};
// Rotazione del busto sul bacino: media tra immagine normale e specchiata, così l'errore fisso del modello si annulla.
function readYaw(M,v,W,H){const one=f=>{const r=M.body.detect(small(M,v,W,H,f));const w=r.worldLandmarks?.[0];r.close?.();return w?yawOf(w):null};const a=one(false),b=one(true);return a==null||b==null?null:(a-b)/2}
// Curva del dorso dalla sagoma di lato: sporgenza massima rispetto alla corda tra base del collo e zona lombare, in % della corda.
export function backCurve(a,mw,mh,p){const vs=L=>L.reduce((s,i)=>s+(p[i].visibility||0),0);const [s,h,e]=vs([11,23,7])>=vs([12,24,8])?[11,23,7]:[12,24,8];const dir=p[0].x>p[e].x?1:-1;const ys=p[s].y*mh,T=p[h].y*mh-ys;if(T<40)return null;
 const y0=Math.max(0,Math.round(ys-.25*T)),y1=Math.min(mh-1,Math.round(ys+.75*T));const x0=Math.round(p[s].x*mw);const pts=[];
 for(let y=y0;y<=y1;y++){const o=y*mw;let x=x0;if(a[o+x]<.5){let k=0;while(k<.35*T&&!(a[o+x+dir*k]>=.5))k++;if(k>=.35*T)return null;x+=dir*k}
  while(x-dir>=0&&x-dir<mw&&a[o+x-dir]>=.5)x-=dir;if(x-dir<0||x-dir>=mw)return null;const i=a[o+x],u=a[o+x-dir];pts.push({x:x-dir*((i-.5)/((i-u)||1)),y})}
 for(let i=1;i<pts.length;i++)if(Math.abs(pts[i].x-pts[i-1].x)>.06*T)return null;
 const A=pts[0],B=pts[pts.length-1],L=Math.hypot(B.x-A.x,B.y-A.y)||1;let m=0,mi=0;pts.forEach((q,i)=>{const d=((B.x-A.x)*(q.y-A.y)-(B.y-A.y)*(q.x-A.x))/L*dir;if(d>m){m=d;mi=i}});
 return{v:m/L*100,pts:pts.map(q=>({x:q.x/mw,y:q.y/mh})),i:mi}}
function readBack(M,v,W,H){const c=small(M,v,W,H,false);const r=M.body.detect(c);let o=null;const m=r.segmentationMasks?.[0],p=r.landmarks?.[0];if(m&&p)o=backCurve(m.getAsFloat32Array(),m.width,m.height,p);r.close?.();return o}
// Rotazione esterna a gomito piegato: arcoseno dello spostamento laterale del polso sulla lunghezza dell'avambraccio.
export function erAngle(e,w,L,out){const dy=w.y-e.y;const l=Math.sqrt(Math.max(1,L*L-dy*dy));return deg(Math.asin(Math.max(-1,Math.min(1,(w.x-e.x)*out/l))))}
export const POST_T={mano:[35,50],er:[40,30],dorso:[13,16],busto:[8,12]};
const erT=x=>x>60?'oltre 60°':Math.max(0,Math.round(x))+'°';
// Dalle misure alle frasi e alle zone da correggere (flags)
export function postureFindings(V){const good=[],bad=[],flags=[];const F=f=>{if(!flags.includes(f))flags.push(f)};
 if(Math.abs(V.spalle)>2.5)bad.push(`Spalla ${V.spalle>0?'sinistra':'destra'} più bassa di circa ${Math.abs(V.spalle).toFixed(1)}°`);else good.push('Spalle allo stesso livello');
 if(Math.abs(V.bacino)>2.5)bad.push(`Bacino più basso a ${V.bacino>0?'sinistra':'destra'} di circa ${Math.abs(V.bacino).toFixed(1)}°`);else good.push('Bacino in bolla');
 if(Math.abs(V.lato)>.12)bad.push(`Testa spostata verso ${V.lato>0?'un lato':'l’altro lato'}`);
 const S=[['sinistra','sinistro',V.manoS,V.erS],['destra','destro',V.manoD,V.erD]].map(([f,m,h,e])=>({f,m,h,e,hi:h!=null&&h>POST_T.mano[0],lo:e!=null&&e<POST_T.er[0]}));
 for(const s of S){const H=s.h!=null?Math.round(s.h):null;
  if(s.hi&&s.lo){bad.push(`Spalla ${s.f} intraruotata: a riposo il dorso della mano guarda avanti (${H}°) e la rotazione in fuori si ferma a ${erT(s.e)}`);F('spalle')}
  else if(s.hi&&s.e!=null){bad.push(`Braccio ${s.m} girato in dentro a riposo (${H}°), ma la spalla ruota ${s.e<50?'abbastanza':'bene'} in fuori (${erT(s.e)}): sembra più un’abitudine che una rigidità`);F('spalle')}
  else if(s.hi){bad.push(`Braccio ${s.m} girato in dentro a riposo (${H}°). Senza la prova di rotazione non so dire se viene dalla spalla o dall’avambraccio`);F('spalle')}
  else if(s.lo){bad.push(`Spalla ${s.f} rigida in rotazione esterna: ${erT(s.e)}, la media è circa 55°`);F('spalle')}}
 if(S.every(s=>!s.hi&&!s.lo)&&S.every(s=>s.h!=null))good.push(S.every(s=>s.e!=null)?'Braccia non intraruotate, spalle libere di ruotare in fuori':'Braccia non intraruotate a riposo');
 else if(S.every(s=>!s.lo&&s.e!=null))good.push('Spalle libere di ruotare in fuori');
 if(S[0].e!=null&&S[1].e!=null&&Math.abs(Math.min(60,S[0].e)-Math.min(60,S[1].e))>12){bad.push(`Le due spalle ruotano in modo diverso: sinistra ${erT(S[0].e)}, destra ${erT(S[1].e)}`);F('spalle')}
 if(V.busto!=null){if(Math.abs(V.busto)>POST_T.busto[0]){bad.push(`Busto ruotato verso ${V.busto>0?'sinistra':'destra'} rispetto al bacino di circa ${Math.abs(V.busto).toFixed(0)}°`);F('busto')}else good.push('Busto in linea con il bacino')}
 if(V.testa>4){bad.push(`Testa in avanti: orecchio circa ${V.testa.toFixed(0)}% dell’altezza davanti alla spalla`);F('testa')}else good.push('Testa sopra le spalle');
 if(V.avanti>4){bad.push('Spalle in avanti rispetto alle anche');F('dorso')}else if(V.avanti<-4)bad.push('Busto spostato indietro rispetto alle anche');
 if(V.dorso!=null){if(V.dorso>POST_T.dorso[0]){bad.push(`Dorso ${V.dorso>POST_T.dorso[1]?'molto ':''}curvo in avanti (curva ${V.dorso.toFixed(0)}%, riferimento 13%)`);F('dorso')}else good.push('Curva del dorso nella norma')}
 const na=[];if(S.some(s=>s.h==null))na.push('rotazione '+(S.every(s=>s.h==null)?'delle mani':'della mano '+S.find(s=>s.h==null).f));if(S.some(s=>s.e==null))na.push('rotazione esterna delle spalle');if(V.busto==null)na.push('rotazione del busto');if(V.dorso==null)na.push('curva del dorso');
 return{good,bad,flags,na}}
export const TESTS_CAM=Object.keys(TEST_INFO);
export async function openTest({test='squat',onResult}={}){const I=TEST_INFO[test];
 const root=document.createElement('div');root.id='live';root.innerHTML=`
 <div class="lv-top"><b style="flex:1;font-size:17px">${esc2(I.n)}</b><button id="ltWide" class="lv-i lv-iw" hidden aria-label="Grandangolo">0,5×</button><button id="ltFlip" class="lv-i" aria-label="Cambia fotocamera">⇄</button><button id="ltX" class="lv-i" aria-label="Chiudi">✕</button></div>
 <div class="lv-stage"><video id="ltV" playsinline muted autoplay></video><canvas id="ltC"></canvas>
 <div class="lv-guide" id="ltG" style="display:block"><b>Come mettere il telefono</b><p>${esc2(I.place)}</p><button class="lv-b lv-pri" id="ltOk" style="width:100%">Ho capito</button></div>
 <div class="lv-count"><b id="ltN">–</b><span>${esc2(I.unit)}</span></div><div class="lv-m" id="ltM" style="display:none"></div><div class="lv-lvl" id="ltLvl"></div><div class="lv-cue" id="ltCue"></div><div class="lv-msg" id="ltMsg"></div></div>
 <div class="lv-bot"><button id="ltRe" class="lv-b">Ricomincia</button><button id="ltSkip" class="lv-b" hidden>Salta la prova</button><button id="ltUse" class="lv-b lv-pri" disabled>Guarda il risultato</button></div>`;
 document.body.appendChild(root);document.body.style.overflow='hidden';
 const $=s=>root.querySelector(s);const v=$('#ltV'),c=$('#ltC'),ctx=c.getContext('2d');let facing=test==='bal'||test==='posture'?'user':'environment',stream=null,raf=0,stopped=false;
 const msg=t=>{$('#ltMsg').textContent=t||'';$('#ltMsg').style.display=t?'block':'none'};const cue=t=>{$('#ltCue').textContent=t||''};
 let devId=null,L2={zoomMin:null,cams:[]},zoomOn=false;
 async function cam(){stream?.getTracks().forEach(t=>t.stop());const base=devId?{deviceId:{exact:devId}}:{facingMode:facing};try{stream=await navigator.mediaDevices.getUserMedia({video:{...base,...WIDE},audio:false})}catch(e){stream=await navigator.mediaDevices.getUserMedia({video:base,audio:false})}v.srcObject=stream;await v.play();v.style.transform=c.style.transform=facing==='user'?'scaleX(-1)':'none';
  L2=await lensInfo(stream,facing);zoomOn=false;if(L2.zoomMin){try{await stream.getVideoTracks()[0].applyConstraints({advanced:[{zoom:L2.zoomMin}]});zoomOn=true}catch(e){}}
  const b=$('#ltWide');b.hidden=!(L2.zoomMin||L2.cams.length>1);b.textContent=L2.zoomMin?(zoomOn?'1×':'0,5×'):'Lente'}
 function close(){stopped=true;cancelAnimationFrame(raf);stream?.getTracks().forEach(t=>t.stop());try{speechSynthesis.cancel()}catch(e){}root.remove();document.body.style.overflow=''}
 $('#ltX').onclick=close;$('#ltOk').onclick=()=>{tiltPerm();$('#ltG').style.display='none';say('Pronto. Ti guardo.','go',0)};
 $('#ltWide').onclick=async()=>{const tr=stream?.getVideoTracks()[0];const b=$('#ltWide');
  if(L2.zoomMin&&tr){zoomOn=!zoomOn;try{await tr.applyConstraints({advanced:[{zoom:zoomOn?L2.zoomMin:1}]});b.textContent=zoomOn?'1×':'0,5×';msg(zoomOn?'Grandangolo attivo':'Zoom normale');setTimeout(()=>msg(''),1500)}catch(e){zoomOn=!zoomOn}return}
  if(L2.cams.length>1){const cur=devId||tr?.getSettings().deviceId;const i=L2.cams.findIndex(d=>d.deviceId===cur);devId=L2.cams[(i+1)%L2.cams.length].deviceId;try{await cam();msg('Obiettivo '+(L2.cams.findIndex(d=>d.deviceId===devId)+1)+' di '+L2.cams.length+'. Tocca ancora per cambiare.');setTimeout(()=>msg(''),2500)}catch(e){devId=null;msg('Questo obiettivo non si apre')}}};
 $('#ltFlip').onclick=async()=>{devId=null;facing=facing==='user'?'environment':'user';try{await cam()}catch(e){msg('Non riesco a cambiare fotocamera')}};
 let st,res=null;const reset=()=>{st={t0:0,reps:0,phase:'up',best:null,cur:null,hold:0,on:false,off:0,tries:[],fmax:null,okRun:0,post:{phase:'front',fr:[],sd:[],hs:[],hd:[],yw:[],bk:[],er:{t:0,mS:null,mD:null,L:[]}}};$('#ltSkip').hidden=true;res=null;$('#ltUse').disabled=true;$('#ltN').textContent='–';cue('');$('#ltM').style.display='none'};reset();
 $('#ltRe').onclick=reset;
 $('#ltUse').onclick=()=>{if(!res)return;const o=document.createElement('div');o.className='lv-rep';const V=res.vals;const C=(x,a,b)=>x<=a?'#5fd3c4':x<=b?'#ffb03d':'#ff5a5a';
  const rows=V?[['Dislivello spalle',Math.abs(V.spalle).toFixed(1)+'°',C(Math.abs(V.spalle),2.5,4)],['Dislivello bacino',Math.abs(V.bacino).toFixed(1)+'°',C(Math.abs(V.bacino),2.5,4)],['Testa in avanti',Math.max(0,V.testa).toFixed(0)+'%',C(Math.max(0,V.testa),4,7)],['Spalle avanti',(V.avanti??0).toFixed(0)+'%',C(Math.abs(V.avanti??0),4,7)],...[['Braccio sinistro girato in dentro',V.manoS],['Braccio destro girato in dentro',V.manoD]].filter(x=>x[1]!=null).map(([l,x])=>[l,Math.max(0,Math.round(x))+'°',C(x,...POST_T.mano)]),...[['Rotazione in fuori, spalla sinistra',V.erS],['Rotazione in fuori, spalla destra',V.erD]].filter(x=>x[1]!=null).map(([l,x])=>[l,erT(x),C(-x,-POST_T.er[0],-POST_T.er[1])]),...(V.busto!=null?[['Busto ruotato sul bacino',Math.abs(V.busto).toFixed(0)+'°',C(Math.abs(V.busto),...POST_T.busto)]]:[]),...(V.dorso!=null?[['Curva del dorso',V.dorso.toFixed(0)+'%',C(V.dorso,...POST_T.dorso)]]:[])]:[];
  o.innerHTML=`<div class="lv-rep-h"><b>${esc2(I.n)}: risultato</b><button class="lv-i" id="lrX" aria-label="Torna alla fotocamera">✕</button></div><div class="va-body" style="padding:6px 16px;overflow:auto;flex:1">
  ${res.value!=null&&!V?`<p style="font-size:44px;font-weight:800;margin:8px 0">${esc2(res.value)}<small style="font-size:16px;opacity:.7"> ${esc2(I.unit)}</small></p>`:''}<p style="font-size:18px">${esc2(res.text)}</p>
  ${rows.length?`<table style="width:100%;border-collapse:collapse;font-size:17px">${rows.map(r=>`<tr><td style="padding:8px 0;border-bottom:1px solid rgba(255,255,255,.1)">${r[0]}</td><td style="text-align:right;font-weight:800;color:${r[2]}">${r[1]}</td></tr>`).join('')}</table>`:''}
  ${res.good?.length?`<h3>Va bene</h3><ul>${res.good.map(x=>`<li>${esc2(x)}</li>`).join('')}</ul>`:''}${res.bad?.length?`<h3>Da migliorare</h3><ul>${res.bad.map(x=>`<li>${esc2(x)}</li>`).join('')}</ul>`:''}
  ${res.na?.length?`<p style="opacity:.7;font-size:14px">Non misurato, perché non si leggeva bene: ${esc2(res.na.join(', '))}.</p>`:''}
  ${res.tilt!=null?`<p style="opacity:.7;font-size:14px">Telefono durante la misura: inclinato al massimo di ${res.tilt.toFixed(1)}°.</p>`:'<p style="opacity:.7;font-size:14px">Inclinazione del telefono non letta da questo dispositivo: il risultato vale solo se il telefono era dritto.</p>'}
  <p style="opacity:.7;font-size:14px">Stima dalla fotocamera, non una diagnosi.</p></div><div class="lv-rep-b"><button class="lv-b" id="lrRe">Rifai</button><button class="lv-b lv-pri" id="lrOk">Salva il risultato</button></div>`;
  root.appendChild(o);o.querySelector('#lrX').onclick=()=>o.remove();o.querySelector('#lrRe').onclick=()=>{o.remove();reset()};o.querySelector('#lrOk').onclick=()=>{close();onResult?.(res)}};
 $('#ltSkip').onclick=()=>{const q=st.post;if(q.phase==='er'){q.er.skip=true;toSide()}};
 const toSide=()=>{const q=st.post;q.phase='side';q.win=[];q.last=null;$('#ltSkip').hidden=true;$('#ltN').textContent='–';say('Bene. Ora girati di lato, con il fianco verso il telefono, braccia rilassate.','side',0);cue('Ora girati di lato')};
 let PM=null;
 const setRes=r=>{if(st.tmax!=null)r.tilt=st.tmax;res=r;$('#ltUse').disabled=false};
 try{await cam()}catch(e){msg('Fotocamera non disponibile. Consenti l’accesso alla fotocamera nelle impostazioni del browser e riprova.');return}
 try{await load(t=>msg(t))}catch(e){msg('Non riesco a caricare il modello. Serve la connessione la prima volta.');return}msg('');
 if(test==='posture')Promise.race([loadPost(),new Promise(z=>setTimeout(()=>z({}),30000))]).then(m=>{PM=m||{}},()=>{PM={}});
 const sideIdx=p=>{const l=[11,23,25,27].reduce((s,i)=>s+(p[i]?.visibility||0),0),r=[12,24,26,28].reduce((s,i)=>s+(p[i]?.visibility||0),0);return l>=r?{s:11,e:13,w:15,h:23,k:25,a:27,ear:7}:{s:12,e:14,w:16,h:24,k:26,a:28,ear:8}};
 let tPrev=0;
 const loop=t=>{if(stopped)return;raf=requestAnimationFrame(loop);if(v.readyState<2||$('#ltG').style.display!=='none')return;const W=v.videoWidth,H=v.videoHeight;if(c.width!==W){c.width=W;c.height=H}
  let r;try{r=landmarker.detectForVideo(v,performance.now())}catch(e){return}const dt=tPrev?Math.min(200,t-tPrev):0;tPrev=t;ctx.clearRect(0,0,W,H);const p=r?.landmarks?.[0];if(!p){cue('Entra nell’inquadratura');return}
  drawPose(ctx,p,W,H);const P=i=>({x:p[i].x*W,y:p[i].y*H,v:p[i].visibility??0});const S=sideIdx(p);const ok=ids=>ids.every(i=>(p[i]?.visibility??0)>.55);
  if(!res){const lvOk=tiltBadge($('#ltLvl'),test==='posture'?2:3,test==='posture'?10:15);if(lvOk===false)return cue('Prima raddrizza il telefono');const T=tiltNow();if(T)st.tmax=Math.max(st.tmax||0,T.roll)}
  if(test==='squat'){if(!ok([S.s,S.h,S.k,S.a]))return cue('Non vedo spalla, anca, ginocchio e caviglia: mettiti di lato');
   const s=P(S.s),h=P(S.h),k=P(S.k),a=P(S.a);const knee=ang(h,k,a);const torso=Math.abs(Math.atan2(s.x-h.x,h.y-s.y)*180/Math.PI);const leg=Math.hypot(h.x-a.x,h.y-a.y)||1;const par=h.y>=k.y-.03*leg;
   if(st.phase==='up'&&knee<125){st.phase='down';st.cur={par:false,torso:0,arms:false}}
   if(st.phase==='down'){st.cur.par=st.cur.par||par;if(par||knee<100)st.cur.torso=Math.max(st.cur.torso,torso);st.cur.arms=st.cur.arms||(p[S.w]&&p[S.w].y<p[0].y)}
   if(st.phase==='down'&&knee>160){st.phase='up';st.reps++;const c0=st.cur;const sc=c0.par&&c0.torso<=45?2:c0.par?1:0;if(!st.best||sc>st.best.sc)st.best={sc,...c0};
    $('#ltN').textContent=st.reps;const tx=sc===2?'Sotto il parallelo, busto dritto. Ottimo.':sc===1?`Arrivi al parallelo ma il busto si inclina (${Math.round(c0.torso)}°).`:'Non arrivi al parallelo.';cue(tx);say(tx,'rep',0);
    const b=st.best;setRes({value:b.sc,text:`${st.reps} squat: ${b.sc===2?'cosce sotto il parallelo con busto eretto':b.sc===1?'arrivi al parallelo, busto inclinato di circa '+Math.round(b.torso)+'°':'non arrivi al parallelo'}${b.arms?'':' (braccia non sempre sopra la testa)'}`})}
   else if(st.phase==='down')cue(par?'Parallelo raggiunto':'Scendi');}
  else if(test==='fold'){if(!ok([S.h,S.k,S.a,S.w]))return cue('Non vedo anca, ginocchio, caviglia e mano: mettiti di lato, corpo intero');
   const h=P(S.h),k=P(S.k),a=P(S.a),w=P(S.w);const knee=ang(h,k,a);if(knee<160){cue('Gambe tese');return}const f=(w.y-k.y)/((a.y-k.y)||1);
   if(f>-0.5){st.fmax=Math.max(st.fmax??-1,f);const fm=st.fmax;const val=fm<.35?0:fm<.9?1:2;$('#ltN').textContent=fm<0?'sopra':fm<.35?'ginocchia':fm<.9?'stinchi':'piedi';
    if(fm>=0)setRes({value:val,text:`Arrivi ${fm<.35?'alle ginocchia o poco sotto':fm<.9?'agli stinchi':'ai piedi o oltre'} a gambe tese`});cue(f>=fm-.03?'Resta giù 2 secondi':'')}}
  else if(test==='bal'){if(!ok([0,27,28,11,12]))return cue('Non vedo piedi e spalle: allontanati, corpo intero');
   const bodyH=(P(27).y+P(28).y)/2-P(0).y;const up=Math.abs(P(27).y-P(28).y)>.06*bodyH;const now=performance.now();
   if(up){st.off=0;if(!st.on){st.okRun+=dt;if(st.okRun>300){st.on=true;st.t0=now-st.okRun;say('Via','go',0)}}}else{st.okRun=0;if(st.on){st.off+=dt;if(st.off>400){st.on=false;const sec=Math.round((now-st.off-st.t0)/100)/10;st.tries.push(sec);const val=Math.round(sec);setRes({value:val,text:`${sec} secondi su una gamba${st.tries.length>1?' (prove: '+st.tries.join(', ')+')':''}`});say(Math.round(sec)+' secondi','end',0);cue('Fatto: '+sec+' s. Puoi riprovare o usare il risultato')}}}
   if(st.on)$('#ltN').textContent=Math.floor((now-st.t0)/1000);else if(!st.tries.length)cue('Alza un piede per partire')}
  else if(test==='plank'){if(!ok([S.s,S.h,S.a]))return cue('Non vedo spalla, anca e caviglia: telefono a terra di lato');
   const s=P(S.s),h=P(S.h),a=P(S.a);const line=ang(s,h,a);const horiz=Math.abs(s.y-a.y)<.45*Math.abs(s.x-a.x);const good=line>=158&&horiz;
   if(good){st.off=0;st.on=true;st.hold+=dt;cue('Bene, corpo in linea')}else if(st.on){st.off+=dt;cue(line<158?(h.y>Math.max(s.y,a.y)?'Bacino che cade: stringi addome e glutei':'Bacino troppo alto'):'');if(st.off>1500){st.on=false;say('Fine plank','end',0);cue('Plank finito')}}
   $('#ltN').textContent=Math.floor(st.hold/1000);if(st.hold>3000)setRes({value:Math.floor(st.hold/1000),text:`${Math.floor(st.hold/1000)} secondi con il corpo in linea`})}
  else if(test==='push'){if(!ok([S.s,S.e,S.w,S.h]))return cue('Non vedo spalla, gomito, polso e anca: di lato, telefono a terra');
   const s=P(S.s),e=P(S.e),w=P(S.w),h=P(S.h);const el=ang(s,e,w);const end=(p[S.a]?.visibility??0)>.5?P(S.a):P(S.k);const line=ang(s,h,end);const horiz=Math.abs(s.y-end.y)<.6*Math.abs(s.x-end.x);
   if(!horiz){cue('Mettiti in posizione di piegamento');return}
   if(st.phase==='up'&&el<100){st.phase='down';st.cur={line}}if(st.phase==='down')st.cur.line=Math.min(st.cur.line,line);
   if(st.phase==='down'&&el>150){st.phase='up';if(st.cur.line>=150){st.reps++;say(String(st.reps),'rep',0);cue('')}else cue('Questo non lo conto: corpo in linea');$('#ltN').textContent=st.reps;if(st.reps)setRes({value:st.reps,text:`${st.reps} piegamenti completi`})}}
  else if(test==='posture'){const q=st.post;if(q.phase==='done')return;const NEED=5000;
   const lv=(x,a,b)=>x<=a?'#5fd3c4':x<=b?'#ffb03d':'#ff5a5a';const seg=(a,b,col,w=9)=>{ctx.strokeStyle=col;ctx.lineWidth=w;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke()};
   const dash=(a,b)=>{ctx.save();ctx.setLineDash([12,10]);ctx.strokeStyle='rgba(255,255,255,.75)';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.restore()};
   const avgW=(L,k,n=20)=>{const T=L.slice(-n);return T.reduce((s,x)=>s+x[k],0)/(T.length||1)};
   const panel=rows=>{$('#ltM').innerHTML=rows.map(([l,val,col])=>`<span>${l} <b style="color:${col}">${val}</b></span>`).join('');$('#ltM').style.display='flex'};
   const still=pt=>{const m=q.last?Math.hypot(pt.x-q.last.x,pt.y-q.last.y)/H:0;q.last=pt;q.mv=(q.mv||0)*.8+m*.2;return q.mv<.004};
   const side=x=>x>0?'sx':'dx';
   if(q.phase==='front'){if(!ok([0,11,12,23,24]))return cue('Di fronte: devo vedere testa, spalle e anche');
    const facingFront=Math.abs(P(11).x-P(12).x)>.5*Math.abs(P(23).y-P(11).y);if(!facingFront)return cue('Girati verso il telefono');
    const f={sh:Math.atan2(P(11).y-P(12).y,Math.abs(P(11).x-P(12).x))*180/Math.PI,hp:Math.atan2(P(23).y-P(24).y,Math.abs(P(23).x-P(24).x))*180/Math.PI,hd:(P(0).x-(P(11).x+P(12).x)/2)/(Math.abs(P(11).x-P(12).x)||1)};
    q.win=(q.win||[]).concat(f).slice(-20);const sh=avgW(q.win,'sh'),hp=avgW(q.win,'hp'),hd=avgW(q.win,'hd');
    const cS=lv(Math.abs(sh),2.5,4),cH=lv(Math.abs(hp),2.5,4),cD=lv(Math.abs(hd),.12,.2);
    const ms={x:(P(11).x+P(12).x)/2,y:(P(11).y+P(12).y)/2},mh={x:(P(23).x+P(24).x)/2,y:(P(23).y+P(24).y)/2};
    dash({x:P(11).x,y:ms.y},{x:P(12).x,y:ms.y});dash({x:P(23).x,y:mh.y},{x:P(24).x,y:mh.y});seg(P(11),P(12),cS);seg(P(23),P(24),cH);seg(P(0),ms,cD,6);
    panel([['Spalle',Math.abs(sh).toFixed(1)+'°'+(Math.abs(sh)>1?' ('+side(sh)+' più bassa)':''),cS],['Bacino',Math.abs(hp).toFixed(1)+'°'+(Math.abs(hp)>1?' ('+side(hp)+' più basso)':''),cH],['Testa',Math.abs(hd)<=.12?'centrata':'spostata',cD]]);
    if(!still(ms)){cue('Stai fermo, braccia lungo i fianchi');return}
    if(!PM){cue('Preparo la lettura di mani e dorso, un attimo');return}
    const now=performance.now();const L1=Math.hypot(P(13).x-P(15).x,P(13).y-P(15).y),L2=Math.hypot(P(14).x-P(16).x,P(14).y-P(16).y);const armOk=(s,e,w,l)=>ok([s,e,w])&&P(w).y>P(e).y&&P(e).y>P(s).y&&Math.abs(P(w).x-P(e).x)<.5*l;
    if(!armOk(11,13,15,L1)||!armOk(12,14,16,L2)){cue('Lascia cadere le braccia lungo i fianchi');return}
    q.er.L.push({l:L1,r:L2,t:Math.abs(mh.y-ms.y)});
    if(now-(q.tk||0)>180){q.tk=now;q.ti=(q.ti||0)+1;try{const j=q.ti%3;if(j<2&&PM.hand){const a=readHand(PM,v,P(j?14:13),P(j?16:15),!j);if(a!=null)(j?q.hd:q.hs).push(a)}else if(j===2&&PM.body){const y=readYaw(PM,v,W,H);if(y!=null)q.yw.push(y)}}catch(e){}}
    q.fr.push(f);q.ft=(q.ft||0)+dt;$('#ltN').textContent=Math.min(5,Math.floor(q.ft/1000))+'/5';cue('Fermo così: misuro di fronte');
    if(q.ft>=NEED){q.phase='er';q.win=[];q.last=null;$('#ltSkip').hidden=false;$('#ltM').style.display='none';$('#ltN').textContent='–';say('Bene. Ora piega i gomiti a novanta gradi, attaccati ai fianchi, e apri gli avambracci in fuori più che puoi, senza dolore.','er',0);cue('Gomiti ai fianchi, apri gli avambracci')}}
   else if(q.phase==='er'){if(!ok([11,12,13,14,15,16,23,24]))return cue('Di fronte: devo vedere gomiti e mani');
    const E=q.er,out=Math.sign(P(11).x-P(12).x)||1;const tor=Math.abs((P(23).y+P(24).y-P(11).y-P(12).y)/2);const k=tor/(med(E.L.map(x=>x.t))||tor);const one=(s,e,w,l,o)=>{const L=l*k,ua=Math.hypot(P(e).x-P(s).x,P(e).y-P(s).y)||1;if(P(e).y<=P(s).y||Math.abs(P(e).x-P(s).x)>.4*ua)return{no:'Tieni i gomiti attaccati ai fianchi'};if(Math.abs(P(w).y-P(e).y)>.5*L)return{no:'Piega i gomiti a 90°, avambracci orizzontali'};return{a:erAngle(P(e),P(w),L,o)}};
    const l=one(11,13,15,med(E.L.map(x=>x.l)),out),r=one(12,14,16,med(E.L.map(x=>x.r)),-out);if(l.no||r.no)return cue(l.no||r.no);
    const kE=.3;E.s=E.s==null?l.a:E.s+(l.a-E.s)*kE;E.d=E.d==null?r.a:E.d+(r.a-E.d)*kE;const cl=x=>lv(-x,-POST_T.er[0],-POST_T.er[1]);seg(P(13),P(15),cl(E.s));seg(P(14),P(16),cl(E.d));panel([['Sinistra',erT(E.s),cl(E.s)],['Destra',erT(E.d),cl(E.d)]]);
    E.n=(E.n||0)+dt;if(E.n<700)return;
    if(E.mS==null||E.s>E.mS+3||E.d>E.mD+3){E.mS=Math.max(E.mS??-90,E.s);E.mD=Math.max(E.mD??-90,E.d);E.t=0}
    if(E.s>E.mS-8&&E.d>E.mD-8&&Math.max(E.mS,E.mD)>10)E.t+=dt;$('#ltN').textContent=Math.min(3,Math.floor(E.t/1000))+'/3';cue(E.t>300?'Tieni così':'Apri in fuori più che puoi');
    if(E.t>=3000)toSide()}
   else if(q.phase==='side'){if(!ok([S.ear,S.s,S.h]))return cue('Di lato: devo vedere orecchio, spalla e anca');if(!ok([S.a])&&!ok([S.k]))return cue('Allontanati: devo vedere almeno le ginocchia');let kn=false;if(!ok([S.a])){S.a=S.k;kn=true}
    const sw=Math.abs(P(11).x-P(12).x),tor=Math.abs(P(S.h).y-P(S.s).y);if(sw>.45*tor)return cue('Girati ancora: di lato al telefono');
    const dir=Math.sign(P(0).x-P(S.ear).x)||1;const bodyH=(P(S.a).y-P(S.ear).y)/(kn?.72:1)||1;const f={head:(P(S.ear).x-P(S.s).x)*dir/bodyH*100,sho:(P(S.s).x-P(S.h).x)*dir/bodyH*100};
    q.win=(q.win||[]).concat(f).slice(-20);const hf=avgW(q.win,'head'),so=avgW(q.win,'sho');const cF=lv(Math.max(0,hf),4,7),cO=lv(Math.abs(so),4,7);
    dash(P(S.a),{x:P(S.a).x,y:P(S.ear).y-.05*bodyH});seg(P(S.ear),P(S.s),cF);seg(P(S.s),P(S.h),cO);seg(P(S.h),P(S.a),'#5fd3c4',6);
    const dc=q.bk.length?med(q.bk.slice(-7)):null;if(q.bc){const B=q.bc.pts,n=B.length-1,col=lv(dc,...POST_T.dorso);for(let i=4;i<=n;i+=4)seg({x:B[i-4].x*W,y:B[i-4].y*H},{x:B[i].x*W,y:B[i].y*H},col,7);dash({x:B[0].x*W,y:B[0].y*H},{x:B[n].x*W,y:B[n].y*H})}
    panel([['Testa avanti',Math.max(0,hf).toFixed(0)+'%',cF],['Spalle avanti',(so>0?'+':'')+so.toFixed(0)+'%',cO],...(dc!=null?[['Curva del dorso',dc.toFixed(0)+'%',lv(dc,...POST_T.dorso)]]:[])]);
    if(!still(P(S.s))){cue('Stai fermo, guarda davanti a te');return}
    const nb=performance.now();if(PM?.body&&nb-(q.tb||0)>350){q.tb=nb;try{q.bc=readBack(PM,v,W,H);if(q.bc)q.bk.push(q.bc.v)}catch(e){}}
    q.sd.push(f);q.st=(q.st||0)+dt;$('#ltN').textContent=Math.min(5,Math.floor(q.st/1000))+'/5';cue('Fermo così: misuro di lato');
    if(q.st>=NEED){q.phase='done';const avg=(L,k)=>L.reduce((s,x)=>s+x[k],0)/L.length;const sh=avg(q.fr,'sh'),hp=avg(q.fr,'hp'),hd=avg(q.fr,'hd'),hf=avg(q.sd,'head'),so=avg(q.sd,'sho');
     const M=(L,n)=>L.length>=n?+med(L).toFixed(1):null;const vals={spalle:+sh.toFixed(1),bacino:+hp.toFixed(1),testa:+hf.toFixed(1),lato:+hd.toFixed(2),avanti:+so.toFixed(1),manoS:M(q.hs,3),manoD:M(q.hd,3),erS:q.er.skip||q.er.mS==null?null:+q.er.mS.toFixed(1),erD:q.er.skip||q.er.mD==null?null:+q.er.mD.toFixed(1),busto:M(q.yw,3),dorso:M(q.bk,4)};
     const {good,bad,flags,na}=postureFindings(vals);
     panel([['Spalle',Math.abs(sh).toFixed(1)+'°',lv(Math.abs(sh),2.5,4)],['Bacino',Math.abs(hp).toFixed(1)+'°',lv(Math.abs(hp),2.5,4)],['Testa avanti',Math.max(0,hf).toFixed(0)+'%',lv(Math.max(0,hf),4,7)],['Spalle avanti',so.toFixed(0)+'%',lv(Math.abs(so),4,7)]]);
     setRes({text:bad.length?bad.join('; '):'Postura allineata nelle misure fatte',good,bad,flags,na,vals});say('Ho finito. Guarda il risultato.','end',0);cue(bad.length?bad[0]:'Postura allineata');$('#ltN').textContent='✓'}}}
 };
 raf=requestAnimationFrame(loop)}
export const __test={setLandmarker:x=>{landmarker=x},setPost:x=>{postM=Promise.resolve(x)}};
