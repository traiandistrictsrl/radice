// Valerio dal vivo: stima della postura sul dispositivo (MediaPipe Pose Landmarker),
// conteggio ripetizioni, angoli e correzioni vocali. Nessun dato lascia il telefono.
import {FilesetResolver,PoseLandmarker} from './vendor/vision_bundle.mjs';

const L={nose:0,ls:11,rs:12,le:13,re:14,lw:15,rw:16,lh:23,rh:24,lk:25,rk:26,la:27,ra:28};
const EDGES=[[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[27,31],[28,32]];
const ang=(a,b,c)=>{const v1=[a.x-b.x,a.y-b.y],v2=[c.x-b.x,c.y-b.y];const d=Math.hypot(...v1)*Math.hypot(...v2)||1;return Math.acos(Math.max(-1,Math.min(1,(v1[0]*v2[0]+v1[1]*v2[1])/d)))*180/Math.PI};
const vis=(p,ids)=>ids.every(i=>(p[i]?.visibility??0)>.5);
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,visibility:Math.min(a.visibility,b.visibility)});

// Modalità: name, kind rep|hold, side landmarks, metric, soglie, cue
export const MODES={
 squat:{n:'Squat',kind:'rep',tip:'Mettiti di lato alla fotocamera, a 2-3 metri, corpo intero visibile.'},
 lunge:{n:'Affondo / split squat',kind:'rep',tip:'Di lato alla fotocamera, corpo intero visibile.'},
 hinge:{n:'Stacco rumeno / cerniera d’anca',kind:'rep',tip:'Di lato alla fotocamera, corpo intero visibile.'},
 push:{n:'Piegamenti',kind:'rep',tip:'Telefono a terra, di lato, a 2 metri.'},
 press:{n:'Spinta sopra la testa',kind:'rep',tip:'Di fronte alla fotocamera, dalla testa alle anche visibili.'},
 plank:{n:'Plank',kind:'hold',tip:'Telefono a terra, di lato, corpo intero visibile.'},
 zhan:{n:'Zhan zhuang (albero)',kind:'hold',tip:'Di fronte alla fotocamera, corpo intero visibile.'}
};
export const MODE_OF={backsq:'squat',gobsq:'squat',boxsq:'squat',hack:'squat',revlu:'lunge',bulg:'lunge',stepup:'lunge',rdlbb:'hinge',rdldb:'hinge',trapdl:'hinge',slrdl:'hinge',kbsw:'hinge',pushup:'push',ohp:'press',dbohp:'press',landm:'press',pike:'push',sideplk:'plank',deadbug:'plank'};

let landmarker=null;
async function load(onProgress){if(landmarker)return landmarker;onProgress?.('Carico il modello di Valerio (circa 20 MB, solo la prima volta)…');
 const base=new URL('vendor',location.href).href;const fs=await FilesetResolver.forVisionTasks(base);
 const opts=d=>({baseOptions:{modelAssetPath:base+'/pose_landmarker_lite.task',delegate:d},runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.5,minTrackingConfidence:.5});
 try{landmarker=await PoseLandmarker.createFromOptions(fs,opts('GPU'))}catch(e){landmarker=await PoseLandmarker.createFromOptions(fs,opts('CPU'))}
 return landmarker}

// voce
let voiceOn=true,lastSaid={},speakQ=0;
function say(t,key=t,gap=4500){if(!voiceOn||!('speechSynthesis' in window))return;const now=Date.now();if(lastSaid[key]&&now-lastSaid[key]<gap)return;lastSaid[key]=now;if(speechSynthesis.speaking&&key!=='rep')return;const u=new SpeechSynthesisUtterance(t);u.lang='it-IT';u.rate=1.05;const v=speechSynthesis.getVoices().find(v=>v.lang&&v.lang.startsWith('it'));if(v)u.voice=v;if(key==='rep')speechSynthesis.cancel();speechSynthesis.speak(u)}
const NUM=['zero','uno','due','tre','quattro','cinque','sei','sette','otto','nove','dieci','undici','dodici','tredici','quattordici','quindici','sedici','diciassette','diciotto','diciannove','venti'];

// Analizzatore per modalità
export function makeAnalyzer(mode){const st={reps:0,phase:'up',min:999,max:0,hold:0,holdOk:0,last:0,issues:{},depths:[],sway:[],ema:{}};
 const sm=(k,v)=>{st.ema[k]=st.ema[k]==null?v:st.ema[k]*.6+v*.4;return st.ema[k]};
 const issue=(k,t)=>{st.issues[k]=(st.issues[k]||0)+1;st.cue=t;say(t,k)};
 const side=p=>{const l=(p[L.lh].visibility+p[L.lk].visibility+p[L.la].visibility+p[L.ls].visibility),r=(p[L.rh].visibility+p[L.rk].visibility+p[L.ra].visibility+p[L.rs].visibility);return l>=r?{s:L.ls,e:L.le,w:L.lw,h:L.lh,k:L.lk,a:L.la}:{s:L.rs,e:L.re,w:L.rw,h:L.rh,k:L.rk,a:L.ra}};
 const repDone=(extra)=>{st.reps++;say(NUM[st.reps]||String(st.reps),'rep',0);extra?.();};
 return {st,step(p,dt){st.cue=null;const S=side(p);let m={};
  if(mode==='squat'||mode==='lunge'){if(!vis(p,[S.h,S.k,S.a,S.s]))return{need:true};
   const knee=sm('k',ang(p[S.h],p[S.k],p[S.a]));const torso=Math.abs(Math.atan2(p[S.s].x-p[S.h].x,p[S.h].y-p[S.s].y)*180/Math.PI);m={Ginocchio:knee,Busto:torso};
   if(st.phase==='up'&&knee<140){st.phase='down';st.min=999}
   if(st.phase==='down'){st.min=Math.min(st.min,knee);if(torso>(mode==='squat'?55:35))issue('torso','Petto alto, guarda avanti');
    if(knee>160){st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(d>110)issue('depth','Scendi un po’ di più');else if(st.reps%3===0)say(['Ottima profondità','Così, controllato','Bene, continua'][st.reps%3],'good',8000)})}}
   // ginocchia in dentro (vista frontale)
   if(vis(p,[L.lk,L.rk,L.la,L.ra])&&st.phase==='down'){const kd=Math.abs(p[L.lk].x-p[L.rk].x),ad=Math.abs(p[L.la].x-p[L.ra].x);if(ad>.05&&kd<ad*.8)issue('valgo','Spingi le ginocchia in fuori')}
   m.Profondità=st.min<999&&st.phase==='down'?st.min:(st.depths.at(-1)??null)}
  else if(mode==='hinge'){if(!vis(p,[S.s,S.h,S.k,S.a]))return{need:true};
   const hip=sm('h',ang(p[S.s],p[S.h],p[S.k])),knee=sm('k',ang(p[S.h],p[S.k],p[S.a]));m={Anca:hip,Ginocchio:knee};
   if(st.phase==='up'&&hip<145){st.phase='down';st.min=999}
   if(st.phase==='down'){st.min=Math.min(st.min,hip);if(knee<125)issue('kneebend','Meno ginocchia, spingi le anche indietro');
    if(hip>165){st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(d>120)issue('depth','Porta le anche più indietro, scendi di più');else if(hip<175)issue('lock','Chiudi in alto stringendo i glutei')})}}}
  else if(mode==='push'){if(!vis(p,[S.s,S.e,S.w,S.h,S.a]))return{need:true};
   const el=sm('e',ang(p[S.s],p[S.e],p[S.w])),line=sm('l',ang(p[S.s],p[S.h],p[S.a]));m={Gomito:el,'Linea del corpo':line};
   if(line<155)issue('hips',p[S.h].y>(p[S.s].y+p[S.a].y)/2?'Bacino in su, corpo come una tavola':'Abbassa il bacino');
   if(st.phase==='up'&&el<130){st.phase='down';st.min=999}
   if(st.phase==='down'){st.min=Math.min(st.min,el);if(el>155){st.phase='up';const d=st.min;st.depths.push(d);repDone(()=>{if(d>100)issue('depth','Petto più vicino a terra')})}}}
  else if(mode==='press'){const ok=vis(p,[L.ls,L.rs,L.le,L.re,L.lw,L.rw]);if(!ok)return{need:true};
   const el=sm('e',(ang(p[L.ls],p[L.le],p[L.lw])+ang(p[L.rs],p[L.re],p[L.rw]))/2);const wr=(p[L.lw].y+p[L.rw].y)/2,sh=(p[L.ls].y+p[L.rs].y)/2,no=p[L.nose].y;m={Gomiti:el};
   if(st.phase==='down'&&wr<no&&el>150){st.phase='up';st.max=el;repDone(()=>{if(Math.abs(p[L.lw].y-p[L.rw].y)>.06)issue('asym','Spingi uguale con le due braccia')})}
   if(st.phase==='up'){st.max=Math.max(st.max,el);if(wr>sh-.02)st.phase='down'}
   if(st.reps===0&&st.phase==='up'&&wr>sh-.02)st.phase='down';
   if(vis(p,[L.lh,L.rh])){const hc=mid(p[L.lh],p[L.rh]),sc=mid(p[L.ls],p[L.rs]);const lean=Math.abs(Math.atan2(sc.x-hc.x,hc.y-sc.y)*180/Math.PI);if(lean>15)issue('lean','Addome e glutei attivi, non inarcare la schiena')}}
  else if(mode==='plank'){if(!vis(p,[S.s,S.h,S.a]))return{need:true};
   const line=sm('l',ang(p[S.s],p[S.h],p[S.a]));m={'Linea del corpo':line};const good=line>160;
   if(good){st.holdOk+=dt}else issue('hips',p[S.h].y>(p[S.s].y+p[S.a].y)/2?'Alza il bacino':'Abbassa il bacino');st.hold+=dt;
   const s=Math.floor(st.holdOk/1000);if(s&&s%15===0)say(s+' secondi, respira','t'+s,0)}
  else if(mode==='zhan'){if(!vis(p,[L.lh,L.rh,L.lk,L.rk,L.la,L.ra,L.lw,L.rw,L.ls,L.rs]))return{need:true};
   const knee=sm('k',(ang(p[L.lh],p[L.lk],p[L.la])+ang(p[L.rh],p[L.rk],p[L.ra]))/2);const hc=mid(p[L.lh],p[L.rh]);st.sway.push(hc.x);if(st.sway.length>90)st.sway.shift();
   const mean=st.sway.reduce((a,b)=>a+b,0)/st.sway.length;const sway=Math.sqrt(st.sway.reduce((a,b)=>a+(b-mean)**2,0)/st.sway.length)*1000;
   const wr=(p[L.lw].y+p[L.rw].y)/2,sh=(p[L.ls].y+p[L.rs].y)/2,hp=hc.y;m={Ginocchia:knee,Oscillazione:sway};
   let good=true;if(knee>174){good=false;issue('lock','Ammorbidisci le ginocchia')}else if(knee<140){good=false;issue('deep','Risali un poco, ginocchia morbide non piegate')}
   if(wr<sh-.03||wr>hp){good=false;issue('arms','Braccia a cerchio all’altezza del petto')}
   if(sway>12)issue('sway','Radica i piedi, lascia scendere il peso');
   st.hold+=dt;if(good)st.holdOk+=dt;const s=Math.floor(st.holdOk/1000);if(s&&s%30===0)say(['Respira con l’addome','Spalle morbide, testa sospesa','Lascia andare le tensioni'][(s/30)%3|0],'t'+s,0)}
  return{m}}}}

// Interfaccia
export async function openLive({mode='squat',onSave}={}){
 const root=document.createElement('div');root.id='live';root.innerHTML=`
 <div class="lv-top"><select id="lvMode" aria-label="Esercizio">${Object.entries(MODES).map(([k,v])=>`<option value="${k}" ${k===mode?'selected':''}>${v.n}</option>`).join('')}</select>
 <button id="lvVoice" class="lv-b" aria-pressed="true">Voce sì</button><button id="lvFlip" class="lv-b">Gira</button><button id="lvClose" class="lv-b">Chiudi</button></div>
 <div class="lv-stage"><video id="lvV" playsinline muted autoplay></video><canvas id="lvC"></canvas>
 <div class="lv-count"><b id="lvN">0</b><span id="lvU">ripetizioni</span></div><div class="lv-cue" id="lvCue"></div><div class="lv-m" id="lvM"></div><div class="lv-msg" id="lvMsg"></div></div>
 <div class="lv-bot"><button id="lvReset" class="lv-b">Azzera</button><button id="lvSave" class="lv-b lv-pri">Fine serie</button></div>`;
 document.body.appendChild(root);document.body.style.overflow='hidden';
 const $=s=>root.querySelector(s);const v=$('#lvV'),c=$('#lvC'),ctx=c.getContext('2d');let facing='user',stream=null,raf=0,an=makeAnalyzer(mode),tPrev=0,stopped=false,seen=0;
 const msg=t=>{$('#lvMsg').textContent=t||'';$('#lvMsg').style.display=t?'block':'none'};
 const setMode=m=>{mode=m;an=makeAnalyzer(m);$('#lvU').textContent=MODES[m].kind==='hold'?'secondi in posizione':'ripetizioni';msg(MODES[m].tip);setTimeout(()=>{if($('#lvMsg').textContent===MODES[m].tip)msg('')},4000)};
 async function cam(simple){stream?.getTracks().forEach(t=>t.stop());stream=await navigator.mediaDevices.getUserMedia({video:simple?{facingMode:facing}:{facingMode:facing,width:{ideal:720},height:{ideal:1280}},audio:false});v.srcObject=stream;await v.play();v.style.transform=c.style.transform=facing==='user'?'scaleX(-1)':'none';setTimeout(()=>checkDark(simple),2500)}
 async function checkDark(simple){if(stopped)return;let dark=!v.videoWidth;if(!dark){try{const k=document.createElement('canvas');k.width=32;k.height=32;const x=k.getContext('2d');x.drawImage(v,0,0,32,32);const d=x.getImageData(0,0,32,32).data;let s=0;for(let i=0;i<d.length;i+=4)s+=d[i]+d[i+1]+d[i+2];dark=s/(d.length/4*3)<6}catch(e){}}
  if(!dark)return;if(!simple){try{await cam(true);return}catch(e){}}msg('L’immagine della fotocamera è nera. Tocca Gira per usare l’altra fotocamera, oppure chiudi le altre app che la stanno usando e riapri Valerio.');say('Non vedo niente: la fotocamera è nera','dark',0)}
 function close(){stopped=true;cancelAnimationFrame(raf);stream?.getTracks().forEach(t=>t.stop());try{speechSynthesis.cancel()}catch(e){}root.remove();document.body.style.overflow=''}
 $('#lvClose').onclick=close;$('#lvMode').onchange=e=>setMode(e.target.value);
 $('#lvVoice').onclick=e=>{voiceOn=!voiceOn;e.target.setAttribute('aria-pressed',voiceOn);e.target.textContent=voiceOn?'Voce sì':'Voce no';if(!voiceOn)speechSynthesis.cancel()};
 $('#lvFlip').onclick=async()=>{facing=facing==='user'?'environment':'user';try{await cam()}catch(e){msg('Non riesco a cambiare fotocamera')}};
 $('#lvReset').onclick=()=>{an=makeAnalyzer(mode)};
 $('#lvSave').onclick=()=>{const s=an.st;const r={mode,name:MODES[mode].n,reps:s.reps,secs:Math.round(s.holdOk/1000),depths:s.depths.map(Math.round),issues:{...s.issues},seen};if(seen<15||(!r.reps&&r.secs<3)){msg(seen<15?'Non ti ho visto: nessun dato salvato.':'Nessuna ripetizione registrata: non salvo niente.');say('Non ho registrato niente','end',0);setTimeout(close,2200);return}onSave?.(r);say('Serie salvata. Ottimo lavoro.','end',0);close()};
 setMode(mode);
 try{say('Ciao, sono Valerio. Mettiti in posizione.','hello',0);await cam()}catch(e){msg('Fotocamera non disponibile. Consenti l’accesso alla fotocamera nelle impostazioni del browser e riprova.');return}
 try{await load(t=>msg(t))}catch(e){msg('Non riesco a caricare il modello. Controlla la connessione la prima volta che lo usi.');return}
 msg(MODES[mode].tip);setTimeout(()=>msg(''),3500);
 const loop=t=>{if(stopped)return;raf=requestAnimationFrame(loop);if(v.readyState<2)return;const W=v.videoWidth,H=v.videoHeight;if(c.width!==W){c.width=W;c.height=H}
  let res;try{res=landmarker.detectForVideo(v,performance.now())}catch(e){return}const dt=tPrev?Math.min(200,t-tPrev):0;tPrev=t;ctx.clearRect(0,0,W,H);
  const p=res?.landmarks?.[0];if(!p){$('#lvCue').textContent='Entra nell’inquadratura';return}seen++;
  ctx.lineWidth=Math.max(3,W/180);ctx.strokeStyle='rgba(95,211,196,.9)';ctx.fillStyle='#fff';
  for(const [a,b] of EDGES){if(p[a].visibility<.4||p[b].visibility<.4)continue;ctx.beginPath();ctx.moveTo(p[a].x*W,p[a].y*H);ctx.lineTo(p[b].x*W,p[b].y*H);ctx.stroke()}
  for(const i of [11,12,13,14,15,16,23,24,25,26,27,28])if(p[i].visibility>.4){ctx.beginPath();ctx.arc(p[i].x*W,p[i].y*H,ctx.lineWidth*1.4,0,7);ctx.fill()}
  const out=an.step(p,dt);if(out.need){$('#lvCue').textContent='Fammi vedere tutto il corpo';say('Allontanati un po’, fammi vedere tutto il corpo','need',7000);return}
  const s=an.st;$('#lvN').textContent=MODES[mode].kind==='hold'?Math.floor(s.holdOk/1000):s.reps;$('#lvCue').textContent=s.cue||'';
  $('#lvM').innerHTML=Object.entries(out.m||{}).filter(([,x])=>x!=null).map(([k,x])=>`<span>${k} <b>${Math.round(x)}${k==='Oscillazione'?'':'°'}</b></span>`).join('')};
 raf=requestAnimationFrame(loop)}

export const supported=()=>!!navigator.mediaDevices?.getUserMedia&&!window.claude;

// ================= Analisi di un video registrato, ripetizione per ripetizione =================
const VMODE={
 squat:{sig:'knee',hi:155,lo:130,first:'ecc',pt:'hip',lbl:'Ginocchio'},
 lunge:{sig:'knee',hi:155,lo:125,first:'ecc',pt:'hip',lbl:'Ginocchio'},
 hinge:{sig:'hip',hi:160,lo:140,first:'ecc',pt:'wrist',lbl:'Anca'},
 push:{sig:'elbow',hi:150,lo:120,first:'ecc',pt:'sho',lbl:'Gomito'},
 press:{sig:'elbow2',hi:150,lo:110,first:'con',pt:'wrist2',lbl:'Gomiti'}
};
export const VIDEO_MODES=Object.keys(VMODE);
function sideOf(p){const l=p[L.lh].visibility+p[L.lk].visibility+p[L.la].visibility+p[L.ls].visibility+p[L.lw].visibility,r=p[L.rh].visibility+p[L.rk].visibility+p[L.ra].visibility+p[L.rs].visibility+p[L.rw].visibility;return l>=r?{s:L.ls,e:L.le,w:L.lw,h:L.lh,k:L.lk,a:L.la}:{s:L.rs,e:L.re,w:L.rw,h:L.rh,k:L.rk,a:L.ra}}
function feats(p,W,H){const P=i=>({x:p[i].x*W,y:p[i].y*H,visibility:p[i].visibility});const S=sideOf(p);const g=k=>P(S[k]);
 const f={vis:Math.min(p[S.h].visibility,p[S.k].visibility,p[S.s].visibility)};
 f.knee=ang(g('h'),g('k'),g('a'));f.hip=ang(g('s'),g('h'),g('k'));f.elbow=ang(g('s'),g('e'),g('w'));
 f.elbow2=(ang(P(L.ls),P(L.le),P(L.lw))+ang(P(L.rs),P(L.re),P(L.rw)))/2;
 const sh=g('s'),hp=g('h'),an=g('a');f.torso=Math.abs(Math.atan2(sh.x-hp.x,hp.y-sh.y)*180/Math.PI);
 f.line=ang(g('s'),g('h'),g('a'));f.hipY=hp.y;f.shoY=sh.y;f.wristY=g('w').y;f.wrist2Y=(P(L.lw).y+P(L.rw).y)/2;
 const nose=P(L.nose),am=mid(P(L.la),P(L.ra));f.body=Math.hypot(nose.x-am.x,nose.y-am.y);
 f.kneeW=Math.abs(P(L.lk).x-P(L.rk).x);f.ankW=Math.abs(P(L.la).x-P(L.ra).x);f.front=f.ankW>W*.06&&Math.abs(P(L.ls).x-P(L.rs).x)>W*.08;
 f.wAsym=Math.abs(P(L.lw).y-P(L.rw).y)/(f.body||1);
 return f}
export async function analyzeVideo(file,{mode='squat',heightCm=175,onProgress}={}){
 const lm=await load(t=>onProgress?.(t,0));const url=URL.createObjectURL(file);const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';v.src=url;
 await new Promise((res,rej)=>{v.onloadeddata=res;v.onerror=()=>rej(new Error('video'))});const dur=v.duration;if(!isFinite(dur)||!dur)throw new Error('video');
 const W=v.videoWidth,H=v.videoHeight;const step=Math.max(1/10,dur/420);const frames=[];let ts=performance.now();
 for(let t=0;t<dur;t+=step){v.currentTime=t;await new Promise(r=>{v.onseeked=r});await new Promise(r=>requestAnimationFrame(r));ts=Math.max(ts+1,performance.now());let res;try{res=lm.detectForVideo(v,ts)}catch(e){res=null}
  const p=res?.landmarks?.[0];frames.push({t,p:p?p.map(q=>({x:q.x,y:q.y,visibility:q.visibility??1})):null});onProgress?.('Valerio guarda il video…',t/dur)}
 const r=repsFrom(frames,mode,W,H,heightCm);return{...r,frames,W,H,url,dur,mode}}
function repsFrom(frames,mode,W,H,heightCm){const cfg=VMODE[mode];const F=frames.map(fr=>fr.p?{t:fr.t,...feats(fr.p,W,H)}:null);const ok=F.filter(f=>f&&f.vis>.4);
 if(ok.length<8)return{reps:[],seen:ok.length,issues:[]};
 const bodyPx=ok.map(f=>f.body).sort((a,b)=>a-b)[ok.length>>1];const mPerPx=(heightCm/100*.9)/(bodyPx||1);
 // segnale smussato
 let ema=null;const S=ok.map(f=>{const x=f[cfg.sig];ema=ema==null?x:ema*.55+x*.45;return{...f,s:ema,y:cfg.pt==='hip'?f.hipY:cfg.pt==='sho'?f.shoY:cfg.pt==='wrist'?f.wristY:f.wrist2Y}});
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
 const minDisp=bodyPx*.12;const clean=reps.filter(r=>cfg.first==='ecc'?(r.tEnd-r.tMin)>=.25&&Math.abs(r.yMin-r.yEnd)>=minDisp:(r.tTop-r.tStart)>=.25&&Math.abs(r.yStart-r.yTop)>=minDisp);
 const out=clean.map((r,i)=>{const o={n:i+1,issues:[],tStart:r.tStart};let pen=0;const add=(k,t,pn)=>{o.issues.push({k,t});pen+=pn};
  if(cfg.first==='ecc'){o.depth=Math.round(r.min);o.ecc=+(r.tMin-r.tStart).toFixed(2);o.con=+(r.tEnd-r.tMin).toFixed(2);o.vel=+(Math.abs(r.yMin-r.yEnd)*mPerPx/Math.max(.15,o.con)).toFixed(2);
   if(mode==='squat'){if(r.min>110)add('depth','Scendi di più: cosce almeno parallele',20);if(r.torso>55)add('torso','Petto più alto, busto meno inclinato',15)}
   if(mode==='lunge'){if(r.min>115)add('depth','Scendi di più col ginocchio dietro',15);if(r.torso>35)add('torso','Busto più verticale',10)}
   if(mode==='squat'||mode==='lunge'){const kr=r.kneeR.length?Math.min(...r.kneeR):null;if(kr!=null&&kr<.8)add('valgo','Spingi le ginocchia in fuori',15)}
   if(mode==='hinge'){if(r.min>120)add('depth','Porta le anche più indietro',15);if((r.kneeMin??180)<125)add('knee','Meno ginocchia, più anche',15)}
   if(mode==='push'){if(r.min>100)add('depth','Petto più vicino a terra',15);if(r.line<155)add('hips','Corpo in linea come una tavola',15)}
   if(o.ecc<.8)add('fast','Discesa più lenta e controllata (2 secondi)',10)}
  else{o.depth=Math.round(r.max);o.con=+(r.tTop-r.tStart).toFixed(2);o.ecc=r.tEnd?+(r.tEnd-r.tTop).toFixed(2):null;o.vel=+(Math.abs(r.yStart-r.yTop)*mPerPx/Math.max(.15,o.con)).toFixed(2);
   if(r.torso>15)add('lean','Glutei e addome attivi, non inarcare la schiena',15);if(r.asym>.06)add('asym','Spingi uguale con le due braccia',10);if(r.max<160)add('lock','Distendi del tutto le braccia in alto',10);if(o.ecc!=null&&o.ecc<.8)add('fast','Scendi più controllato',10)}
  if(o.vel>2.5)o.vel=null;o.score=Math.max(40,100-pen);return o});
 const vv=out.map(o=>o.vel).filter(x=>x!=null);const best=Math.max(0,...vv);const lastV=vv.at(-1)||0;const loss=best?Math.round((1-lastV/best)*100):0;
 const cnt={};out.forEach(o=>o.issues.forEach(x=>{cnt[x.k]=cnt[x.k]||{t:x.t,n:0};cnt[x.k].n++}));
 return{reps:out,seen:ok.length,loss:vv.length>=3?Math.max(0,loss):null,issues:Object.values(cnt).sort((a,b)=>b.n-a.n),score:out.length?Math.round(out.reduce((a,o)=>a+o.score,0)/out.length):null,lbl:cfg.lbl}}
export const rirFromLoss=l=>l==null?null:l<10?'4 o più':l<20?'circa 3':l<30?'circa 2':l<40?'circa 1':'0, cedimento vicino';
export function drawPose(ctx,p,W,H){if(!p)return;ctx.lineWidth=Math.max(3,W/160);ctx.strokeStyle='rgba(95,211,196,.95)';ctx.fillStyle='#fff';
 for(const [a,b] of EDGES){if(p[a].visibility<.4||p[b].visibility<.4)continue;ctx.beginPath();ctx.moveTo(p[a].x*W,p[a].y*H);ctx.lineTo(p[b].x*W,p[b].y*H);ctx.stroke()}
 for(const i of [11,12,13,14,15,16,23,24,25,26,27,28])if(p[i].visibility>.4){ctx.beginPath();ctx.arc(p[i].x*W,p[i].y*H,ctx.lineWidth*1.3,0,7);ctx.fill()}}
export async function openVideoAnalysis({file,mode='squat',heightCm=175,name,onSave}={}){
 const root=document.createElement('div');root.id='live';root.className='va';root.innerHTML=`<div class="lv-top"><select id="vaMode" aria-label="Esercizio">${VIDEO_MODES.map(k=>`<option value="${k}" ${k===mode?'selected':''}>${MODES[k].n}</option>`).join('')}</select><button id="vaClose" class="lv-b">Chiudi</button></div>
 <div class="va-body"><div class="va-prog" id="vaProg"><div class="orb think"></div><p id="vaPT">Preparo Valerio…</p><div class="va-bar"><i id="vaPB"></i></div><p class="va-small">Il video resta sul telefono.</p></div><div id="vaOut" hidden></div></div>`;
 document.body.appendChild(root);document.body.style.overflow='hidden';const $=s=>root.querySelector(s);let stop=false,raf=0,res=null;
 const close=()=>{stop=true;cancelAnimationFrame(raf);if(res?.url)URL.revokeObjectURL(res.url);root.remove();document.body.style.overflow=''};$('#vaClose').onclick=close;
 const run=async m=>{mode=m;$('#vaProg').hidden=false;$('#vaOut').hidden=true;cancelAnimationFrame(raf);
  try{res=await analyzeVideo(file,{mode,heightCm,onProgress:(t,f)=>{if(stop)return;$('#vaPT').textContent=t;$('#vaPB').style.width=Math.round((f||0)*100)+'%'}})}catch(e){$('#vaPT').textContent=e.message==='video'?'Non riesco a leggere questo video. Prova un MP4 più corto.':'Non riesco a caricare il modello: serve la connessione la prima volta.';return}
  if(stop)return;show()};
 const show=()=>{const R=res;$('#vaProg').hidden=true;const o=$('#vaOut');o.hidden=false;
  if(!R.reps.length){o.innerHTML=`<div class="va-card"><h3>Non ho trovato ripetizioni</h3><p>${R.seen<8?'Non ti vedo abbastanza nel video: serve il corpo intero, di lato, ben illuminato.':'Ti vedo, ma non riconosco ripetizioni di '+MODES[mode].n.toLowerCase()+'. Controlla di aver scelto l’esercizio giusto in alto.'}</p></div>`;return}
  const avg=k=>{const a=R.reps.map(r=>r[k]).filter(x=>x!=null);return a.length?a.reduce((x,y)=>x+y,0)/a.length:null};
  o.innerHTML=`<div class="va-stage" style="aspect-ratio:${R.W}/${R.H};width:min(100%,calc(62vh*${R.W}/${R.H}));margin-left:auto;margin-right:auto"><video id="vaV" src="${R.url}" playsinline muted controls loop></video><canvas id="vaC"></canvas><div class="va-hud"><span id="vaRep"></span><span id="vaAng"></span></div></div>
  <div class="va-card va-head"><div class="va-score" style="--p:${R.score}%"><b>${R.score}</b><small>/100</small></div><div><h3>${esc2(name||MODES[mode].n)}</h3><p>${R.reps.length} ripetizioni · velocità media ${avg('vel')!=null?avg('vel').toFixed(2):'–'} m/s${R.loss!=null?` · perdita di velocità ${R.loss}%`:''}</p>${R.loss!=null?`<p class="va-small">Ripetizioni ancora in riserva, stima dalla velocità: ${rirFromLoss(R.loss)}.</p>`:''}</div></div>
  <div class="va-card"><h3>Ripetizione per ripetizione</h3><table class="va-t"><tr><th>#</th><th>${R.lbl}</th><th>Discesa</th><th>Salita</th><th>m/s</th><th>Punti</th></tr>${R.reps.map(r=>`<tr data-rep="${r.n}"><td>${r.n}</td><td>${r.depth}°</td><td>${r.ecc!=null?r.ecc+' s':'–'}</td><td>${r.con} s</td><td>${r.vel??'–'}</td><td><b class="${r.score>=85?'g':r.score>=70?'y':'r'}">${r.score}</b></td></tr>`).join('')}</table><p class="va-small">Tocca una riga per rivederla. Velocità stimata dalla tua altezza: è indicativa, non da strumento.</p></div>
  <div class="va-card"><h3>Correzioni di Valerio</h3>${R.issues.length?`<ul>${R.issues.map(x=>`<li><b>${esc2(x.t)}</b> <span class="va-small">(${x.n} su ${R.reps.length})</span></li>`).join('')}</ul>`:'<p>Esecuzione costante: nessun errore ricorrente nelle ripetizioni che ho visto.</p>'}</div>
  <div class="lv-bot" style="position:static;padding:4px 0 30px"><button id="vaSave" class="lv-b lv-pri">Salva nei controlli</button></div>`;
  const v=$('#vaV'),c=$('#vaC'),ctx=c.getContext('2d');c.width=R.W;c.height=R.H;
  const idx=t=>{let lo=0,hi=R.frames.length-1;while(lo<hi){const m=(lo+hi+1)>>1;if(R.frames[m].t<=t)lo=m;else hi=m-1}return lo};
  const tick=()=>{if(stop)return;raf=requestAnimationFrame(tick);const i=idx(v.currentTime);const fr=R.frames[i];ctx.clearRect(0,0,R.W,R.H);drawPose(ctx,fr?.p,R.W,R.H);
   if(fr?.p){const f=feats(fr.p,R.W,R.H);$('#vaAng').textContent=R.lbl+' '+Math.round(f[VMODE[mode].sig])+'°'}const k=R.reps.filter(r=>r.tStart<=v.currentTime).length;$('#vaRep').textContent='Ripetizione '+k+' di '+R.reps.length};
  v.play().catch(()=>{});raf=requestAnimationFrame(tick);
  root.querySelectorAll('[data-rep]').forEach(tr=>tr.onclick=()=>{const r=R.reps[+tr.dataset.rep-1];if(r.tStart!=null){v.currentTime=r.tStart;v.play().catch(()=>{})}});
  $('#vaSave').onclick=()=>{onSave?.({mode,name:name||MODES[mode].n,score:R.score,reps:R.reps.map(({n,depth,ecc,con,vel,score})=>({n,depth,ecc,con,vel,score})),loss:R.loss,issues:R.issues});$('#vaSave').textContent='Salvato';$('#vaSave').disabled=true}};
 $('#vaMode').onchange=e=>run(e.target.value);run(mode)}
const esc2=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
