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
 <div class="lv-stage"><video id="lvV" playsinline muted></video><canvas id="lvC"></canvas>
 <div class="lv-count"><b id="lvN">0</b><span id="lvU">ripetizioni</span></div><div class="lv-cue" id="lvCue"></div><div class="lv-m" id="lvM"></div><div class="lv-msg" id="lvMsg"></div></div>
 <div class="lv-bot"><button id="lvReset" class="lv-b">Azzera</button><button id="lvSave" class="lv-b lv-pri">Fine serie</button></div>`;
 document.body.appendChild(root);document.body.style.overflow='hidden';
 const $=s=>root.querySelector(s);const v=$('#lvV'),c=$('#lvC'),ctx=c.getContext('2d');let facing='user',stream=null,raf=0,an=makeAnalyzer(mode),tPrev=0,stopped=false;
 const msg=t=>{$('#lvMsg').textContent=t||'';$('#lvMsg').style.display=t?'block':'none'};
 const setMode=m=>{mode=m;an=makeAnalyzer(m);$('#lvU').textContent=MODES[m].kind==='hold'?'secondi in posizione':'ripetizioni';msg(MODES[m].tip);setTimeout(()=>{if($('#lvMsg').textContent===MODES[m].tip)msg('')},4000)};
 async function cam(){stream?.getTracks().forEach(t=>t.stop());stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing,width:{ideal:720},height:{ideal:1280}},audio:false});v.srcObject=stream;await v.play();v.style.transform=c.style.transform=facing==='user'?'scaleX(-1)':'none'}
 function close(){stopped=true;cancelAnimationFrame(raf);stream?.getTracks().forEach(t=>t.stop());try{speechSynthesis.cancel()}catch(e){}root.remove();document.body.style.overflow=''}
 $('#lvClose').onclick=close;$('#lvMode').onchange=e=>setMode(e.target.value);
 $('#lvVoice').onclick=e=>{voiceOn=!voiceOn;e.target.setAttribute('aria-pressed',voiceOn);e.target.textContent=voiceOn?'Voce sì':'Voce no';if(!voiceOn)speechSynthesis.cancel()};
 $('#lvFlip').onclick=async()=>{facing=facing==='user'?'environment':'user';try{await cam()}catch(e){msg('Non riesco a cambiare fotocamera')}};
 $('#lvReset').onclick=()=>{an=makeAnalyzer(mode)};
 $('#lvSave').onclick=()=>{const s=an.st;const r={mode,name:MODES[mode].n,reps:s.reps,secs:Math.round(s.holdOk/1000),depths:s.depths.map(Math.round),issues:{...s.issues}};onSave?.(r);say(r.reps||r.secs?'Serie salvata. Ottimo lavoro.':'Chiuso','end',0);close()};
 setMode(mode);
 try{say('Ciao, sono Valerio. Mettiti in posizione.','hello',0);await cam()}catch(e){msg('Fotocamera non disponibile. Consenti l’accesso alla fotocamera nelle impostazioni del browser e riprova.');return}
 try{await load(t=>msg(t))}catch(e){msg('Non riesco a caricare il modello. Controlla la connessione la prima volta che lo usi.');return}
 msg(MODES[mode].tip);setTimeout(()=>msg(''),3500);
 const loop=t=>{if(stopped)return;raf=requestAnimationFrame(loop);if(v.readyState<2)return;const W=v.videoWidth,H=v.videoHeight;if(c.width!==W){c.width=W;c.height=H}
  let res;try{res=landmarker.detectForVideo(v,performance.now())}catch(e){return}const dt=tPrev?Math.min(200,t-tPrev):0;tPrev=t;ctx.clearRect(0,0,W,H);
  const p=res?.landmarks?.[0];if(!p){$('#lvCue').textContent='Entra nell’inquadratura';return}
  ctx.lineWidth=Math.max(3,W/180);ctx.strokeStyle='rgba(95,211,196,.9)';ctx.fillStyle='#fff';
  for(const [a,b] of EDGES){if(p[a].visibility<.4||p[b].visibility<.4)continue;ctx.beginPath();ctx.moveTo(p[a].x*W,p[a].y*H);ctx.lineTo(p[b].x*W,p[b].y*H);ctx.stroke()}
  for(const i of [11,12,13,14,15,16,23,24,25,26,27,28])if(p[i].visibility>.4){ctx.beginPath();ctx.arc(p[i].x*W,p[i].y*H,ctx.lineWidth*1.4,0,7);ctx.fill()}
  const out=an.step(p,dt);if(out.need){$('#lvCue').textContent='Fammi vedere tutto il corpo';say('Allontanati un po’, fammi vedere tutto il corpo','need',7000);return}
  const s=an.st;$('#lvN').textContent=MODES[mode].kind==='hold'?Math.floor(s.holdOk/1000):s.reps;$('#lvCue').textContent=s.cue||'';
  $('#lvM').innerHTML=Object.entries(out.m||{}).filter(([,x])=>x!=null).map(([k,x])=>`<span>${k} <b>${Math.round(x)}${k==='Oscillazione'?'':'°'}</b></span>`).join('')};
 raf=requestAnimationFrame(loop)}

export const supported=()=>!!navigator.mediaDevices?.getUserMedia&&!window.claude;
