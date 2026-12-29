// Valerio segue il bilanciere: trova il disco visto di lato, ne disegna la traiettoria e misura la velocità di salita.
// Tutto sul telefono, un fotogramma alla volta. Se il disco non si vede bene non dà numeri.

// Esercizi con bilanciere. pre: la salita conta solo dopo una discesa (squat, panca, rumeno); min: corsa minima in metri.
const SQ={pre:true,min:.2},BE={pre:true,min:.14},RD={pre:true,min:.2},DL={pre:false,min:.25};
export const BAR_OF={backsq:SQ,frontsq:SQ,smithsq:SQ,bench:BE,inclbb:BE,declbp:BE,cgbp:BE,smithbp:BE,rdlbb:RD,convdl:DL,sumodl:DL,trapdl:DL};
export const LOSS_OPTS=[[15,'15%'],[20,'20% · forza'],[25,'25% · misto'],[30,'30% · muscolo'],[0,'Mai, solo misura']];
export const DISC_OPTS=[45,40,35,32,28];

const MAXS=640;      // lato lungo dell'immagine di lavoro
const NA=64;         // raggi usati per controllare il cerchio
const CO=Array.from({length:NA},(_,i)=>Math.cos(i*2*Math.PI/NA)),SI=Array.from({length:NA},(_,i)=>Math.sin(i*2*Math.PI/NA));

// ---- Immagine: ritaglio in grigio e gradienti ----
function makeGrab(){const c=document.createElement('canvas'),x=c.getContext('2d',{willReadFrequently:true});
 // ritaglio [x0,y0,w,h] in pixel di lavoro, ridotto di k
 return(src,sc,x0,y0,w,h,k=1)=>{const cw=Math.max(8,Math.round(w*k)),ch=Math.max(8,Math.round(h*k));if(c.width<cw)c.width=cw;if(c.height<ch)c.height=ch;
  x.fillStyle='#000';x.fillRect(0,0,cw,ch);x.drawImage(src,x0/sc,y0/sc,w/sc,h/sc,0,0,cw,ch);const d=x.getImageData(0,0,cw,ch).data,g=new Float32Array(cw*ch);
  for(let i=0,j=0;i<g.length;i++,j+=4)g[i]=d[j]*.3+d[j+1]*.59+d[j+2]*.11;return gradients(g,cw,ch)}}
function gradients(g,w,h){const gx=new Float32Array(w*h),gy=new Float32Array(w*h);
 for(let y=1;y<h-1;y++)for(let x=1,i=y*w+1;x<w-1;x++,i++){const a=g[i-w-1],b=g[i-w],c=g[i-w+1],d=g[i-1],e=g[i+1],f=g[i+w-1],k=g[i+w],l=g[i+w+1];gx[i]=(c+2*e+l-a-2*d-f)/8;gy[i]=(f+2*k+l-a-2*b-c)/8}
 return{gx,gy,w,h}}
const MING=3.5;      // contrasto minimo di un bordo (livelli di grigio per pixel)

// Voti di Hough: ogni bordo indica due possibili centri lungo il suo gradiente. ok(x,y): zona ammessa.
function hough(G,radii,ok){const{gx,gy,w,h}=G,out=[];const E=[];
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x,m=Math.hypot(gx[i],gy[i]);if(m>MING)E.push(x,y,gx[i]/m,gy[i]/m)}
 const acc=new Float32Array(w*h);
 for(const r of radii){acc.fill(0);for(let k=0;k<E.length;k+=4)for(const s of [r,-r]){const x=Math.round(E[k]+E[k+2]*s),y=Math.round(E[k+1]+E[k+3]*s);if(x>0&&y>0&&x<w-1&&y<h-1)acc[y*w+x]++}
  let best=[];for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){const i=y*w+x;if(!acc[i])continue;const q=ok(x,y);if(!q)continue;let s=0;for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)s+=acc[i+a*w+b];s=s/(2*Math.PI*r)*q;
   if(best.length<3||s>best.at(-1).s){const near=best.findIndex(o=>Math.hypot(o.x-x,o.y-y)<r*.4);if(near>=0){if(best[near].s<s)best[near]={x,y,r,s}}else best.push({x,y,r,s});best.sort((a,b)=>b.s-a.s);best.length=Math.min(3,best.length)}}
  out.push(...best)}
 return out.sort((a,b)=>b.s-a.s)}

// Rifinisce il cerchio con precisione inferiore al pixel. score: parte della circonferenza che si vede davvero (0-1).
function refine(G,c,band=.2,iter=3){const{gx,gy,w,h}=G;let{x,y,r}=c,score=0,cover=0,rv=c.r;
 const at=(A,px,py)=>{const ix=px|0,iy=py|0;if(ix<1||iy<1||ix>=w-2||iy>=h-2)return 0;const fx=px-ix,fy=py-iy,i=iy*w+ix;return(A[i]*(1-fx)+A[i+1]*fx)*(1-fy)+(A[i+w]*(1-fx)+A[i+w+1]*fx)*fy};
 for(let it=0;it<iter;it++){const B=Math.max(2,r*band/(it+1)),P=[];
  for(let k=0;k<NA;k++){let bs=0,bd=0,pr=0,nx=0;const E=[];for(let d=-B;d<=B;d+=.5){const px=x+CO[k]*(r+d),py=y+SI[k]*(r+d),a=at(gx,px,py),b=at(gy,px,py),m=Math.hypot(a,b),e=Math.abs(a*CO[k]+b*SI[k]);E.push(m>MING&&e>.8*m?e:0)}
   for(let i=0;i<E.length;i++){const s=E[i]*(1-.5*Math.abs(-B+i*.5)/B);if(s>bs){bs=s;bd=i}}
   if(!bs)continue;pr=E[bd-1]||0;nx=E[bd+1]||0;const den=pr-2*E[bd]+nx,sub=den<0?Math.max(-1,Math.min(1,.5*(pr-nx)/den)):0;P.push([k,-B+(bd+sub)*.5])}
  if(P.length<NA*.3)return{x,y,r,score:0};
  // spostamento = dx·cos + dy·sin + dr + schiacciamento·cos2θ (disco un po' di taglio), con scarto dei bordi estranei
  let Q=P,s=[0,0,0,0];const tol=Math.max(1,r*.035);const res=q=>q[1]-(s[0]*CO[q[0]]+s[1]*SI[q[0]]+s[2]+s[3]*(2*CO[q[0]]**2-1));
  for(let z=0;z<4;z++){const t=solve(Q,.02*Q.length);if(!t)break;s=t;const lim=[4,2.5,1.5,1][z]*tol;Q=P.filter(q=>Math.abs(res(q))<lim);if(Q.length<NA*.25)return{x,y,r,score:0}}
  if(Math.abs(s[3])>r*.2)return{x,y,r,score:0};
  x+=s[0];y+=s[1];r+=s[2];rv=r-s[3];score=Q.length/NA;const qd=[0,0,0,0];for(const q of Q)qd[q[0]*4/NA|0]++;cover=qd.filter(n=>n>=NA/4*.25).length}
 return{x,y,r,rv,score:cover>=3?score:0}} // rv: raggio in verticale, giusto anche se il disco è un po' di taglio
function solve(Q,lam){const A=[[0,0,0,0,0],[0,0,0,0,0],[0,0,0,0,0],[0,0,0,0,0]];for(const[k,d]of Q){const v=[CO[k],SI[k],1,2*CO[k]**2-1,d];for(let i=0;i<4;i++)for(let j=0;j<5;j++)A[i][j]+=v[i]*v[j]}
 A[3][3]+=lam;for(let i=0;i<4;i++){let p=i;for(let j=i+1;j<4;j++)if(Math.abs(A[j][i])>Math.abs(A[p][i]))p=j;[A[i],A[p]]=[A[p],A[i]];if(Math.abs(A[i][i])<1e-6)return null;for(let j=0;j<4;j++)if(j!==i){const f=A[j][i]/A[i][i];for(let k=i;k<5;k++)A[j][k]-=f*A[i][k]}}
 return A.map((r,i)=>r[4]/r[i])}

// ---- Ripetizioni dalla traiettoria del disco (metri, y verso l'alto) ----
// mediana di 3 (toglie i salti) e media su circa ±70 ms, uguale a ogni numero di fotogrammi al secondo
const smoothY=(b,k)=>{const n=b.length,at=i=>b[Math.max(0,Math.min(n-1,i))][k],m=b.map((_,i)=>[at(i-1),at(i),at(i+1)].sort((p,q)=>p-q)[1]);
 return m.map((v,i)=>{let s=v,w=1;for(const d of[-1,1])for(let j=i+d;j>=0&&j<n;j+=d){const u=1-Math.abs(b[j].t-b[i].t)/70;if(u<=0)break;s+=m[j]*u;w+=u}return s/w})};
// Tratto in cui il bilanciere si muove davvero tra a e b (indici), senza le pause agli estremi: velocità media = spazio / tempo
export function moveSpan(B,ia,ib,vth=.05){const s=B.slice(Math.max(0,ia-6),ib+7);if(s.length<5)return null;const y=smoothY(s,'y'),n=s.length,up=y[n-1-Math.min(6,B.length-1-ib)]>=y[Math.min(6,ia)]?1:-1;
 // velocità tra un fotogramma e il successivo, riferita all'istante a metà
 const V=[];for(let i=1;i<n;i++)V.push({v:up*(y[i]-y[i-1])/Math.max(.001,(s[i].t-s[i-1].t)/1000),t:(s[i].t+s[i-1].t)/2,y:(y[i]+y[i-1])/2});const m=V.length;let pk=0;V.forEach((q,i)=>{if(q.v>V[pk].v)pk=i});
 const X=(p,q)=>{const f=(vth-p.v)/((q.v-p.v)||1e-9);return{t:p.t+(q.t-p.t)*f,y:p.y+(q.y-p.y)*f}};
 // si cerca dagli estremi verso l'interno: un punto di fatica a metà salita resta dentro
 let a=0;while(a<pk&&!(V[a].v>=vth&&V[a+1].v>=vth))a++;let b=m-1;while(b>pk&&!(V[b].v>=vth&&V[b-1].v>=vth))b--;if(b<=a)return null;
 const A=a?X(V[a-1],V[a]):V[0],Z=b<m-1?X(V[b],V[b+1]):V[m-1];const dt=(Z.t-A.t)/1000;if(dt<.12)return null;
 let gap=0;for(let i=Math.max(1,a);i<=Math.min(n-1,b+2);i++)gap=Math.max(gap,s[i].t-s[i-1].t);
 return{v:Math.abs(Z.y-A.y)/dt,sec:dt,gap,fps:(b-a)/dt,rom:Math.abs(Z.y-A.y)}}
export function repCounter(cfg,onRep){let B=[],hi=null,lo=null,dir=0,drop=0,done=false,rom=null;const R=.06;
 return{get buf(){return B},get min(){return cfg.min},reset(){B=[];hi=lo=null;dir=0;drop=0;done=false},
  // di quanto è salito nella salita in corso, non ancora contata
  rising(){return dir>0&&!done&&lo&&B.length?B.at(-1).y-lo.y:0},
  add(q){B.push(q);if(B.length>1500){const cut=300;B=B.slice(cut)}
   if(!hi){hi=lo=q;return}
   if(dir<=0){ // scende, oppure direzione ancora ignota
    if(q.y<lo.y)lo=q;if(dir===0&&q.y>hi.y)hi=q;
    if(dir===0&&q.y<hi.y-R){dir=-1;lo=q}
    else if(q.y>lo.y+R){drop=dir<0?hi.y-lo.y:0;dir=1;done=false;this.top0=dir&&drop?hi:null;hi=q}}
   if(dir>0){if(q.y>hi.y)hi=q;const asc=hi.y-lo.y,need=Math.max(cfg.min,cfg.pre?.8*drop:rom?.75*rom:0),fell=q.y<hi.y-R;
    // ferma in alto: nessun progresso oltre 1 cm negli ultimi 250 ms (al primo stacco un po' di più: potrebbe essere un punto di fatica)
    const wait=cfg.pre||rom?250:400;const still=()=>{const p=B.findLast(b=>q.t-b.t>=wait);return p&&p.t>=lo.t&&hi.y-p.y<.01};
    if(!done&&asc>=need&&(!cfg.pre||drop>=cfg.min)&&(fell||still())){done=true;rom=rom?rom*.6+asc*.4:asc;this.emit(lo,hi,cfg.pre?this.top0:null)}
    if(fell){dir=-1;lo=q}}},
  emit(lo,hi,top){const ix=q=>B.lastIndexOf(q),a=ix(lo),b=ix(hi);if(a<0||b<=a)return;const up=moveSpan(B,a,b);const good=up&&up.gap<=180&&up.fps>=12;
   const seg=B.slice(a,b+1),xs=smoothY(seg,'x');const ti=top?ix(top):-1,dn=ti>=0?moveSpan(B,ti,a):null;
   const step=Math.max(1,(seg.length-1)/23),path=[];for(let i=0;i<seg.length;i+=step){const s=seg[Math.round(i)];path.push([+((s.x-seg[0].x)*100).toFixed(1),+((s.y-seg[0].y)*100).toFixed(1)])}
   onRep({t:hi.t,vel:good?+up.v.toFixed(3):null,con:good?+up.sec.toFixed(2):null,ecc:dn&&dn.gap<=180?+dn.sec.toFixed(1):null,rom:Math.round((hi.y-lo.y)*100),drift:+((Math.max(...xs)-Math.min(...xs))*100).toFixed(1),path})}}}

// Perdita di velocità rispetto alla ripetizione migliore. vels: una voce per ripetizione, null se non misurata.
// Se mancano le prime due, che sono le più veloci, il calo sarebbe finto: meglio non darlo. Dalla terza misurata in poi può dire basta.
export function lossOf(vels){const v=vels.filter(x=>x!=null&&x>0);if(v.length<2||vels.at(-1)==null||vels[0]==null&&vels[1]==null)return null;return Math.max(0,Math.round((1-v.at(-1)/Math.max(...v))*100))}
export function shouldStop(vels,limit){const l=lossOf(vels);return!!limit&&l!=null&&vels.filter(x=>x!=null).length>=3&&l>=limit}

// ---- Inseguimento ----
export function makeBar(cfg,{heightCm=175,discCm=45,onRep}={}){const grab=makeGrab();const T={state:'search',x:0,y:0,r:0,score:0,disc:discCm,trail:[],since:0,lastT:0,reps:0};
 let unit=0,sc=1,W=0,H=0,vx=0,vy=0,cand=null,rs=[],known=0,lostAt=0,ban=null,want=null,wr=[],rej=0;
 const rc=repCounter(cfg,b=>{T.reps++;onRep?.(b)});const mpp=()=>T.disc/200/unit;
 const lock=(c,t)=>{T.state='on';T.x=c.x;T.y=c.y;T.r=c.r;T.score=c.score;T.since=t;T.lastT=t;vx=vy=0;if(!known||rs.length<10){rs=[c.rv];known=c.r;unit=c.rv}rc.reset();T.trail=[]};
 // cerchio esterno: tra cerchi concentrici (bordo, anello, foro) si tiene il più grande che si vede bene
 const outer=(G,c,rmax)=>{let best=c;for(let r=c.r*1.12;r<=rmax;r*=1.07){const q=refine(G,{x:c.x,y:c.y,r},.08,2);if(q.score>=Math.max(.6,c.score*.85)&&Math.hypot(q.x-c.x,q.y-c.y)<c.r*.12&&q.r>best.r)best=q}return best};
 function search(src,t,p){let a,R,r0,r1;
  const V=i=>p&&(p[i]?.visibility??0)>.5?{x:p[i].x*W,y:p[i].y*H}:null;
  if(want){a=want;r0=.025*MAXS;r1=.17*MAXS;R=r1*.5}
  else{const s=V(11)||V(12),h=V(23)||V(24);if(!s||!h)return null;const w1=V(15),w2=V(16);a=w1&&w2?{x:(w1.x+w2.x)/2,y:(w1.y+w2.y)/2}:w1||w2;if(!a){if(!(cfg===SQ))return null;a=s}
   const pxm=Math.hypot(s.x-h.x,s.y-h.y)/(.288*heightCm/100);r0=T.disc/200*pxm*.75;r1=T.disc/200*pxm*1.75;R=pxm*.42;if(r0<9)return null}
  if(known){r0=known*.88;r1=known*1.12}
  const m=R+r1*1.15,x0=Math.max(0,a.x-m),y0=Math.max(0,a.y-m),x1=Math.min(W,a.x+m),y1=Math.min(H,a.y+m);if(x1-x0<20||y1-y0<20)return null;
  const k=Math.min(1,Math.max(.4,10/r0)),G=grab(src,sc,x0,y0,x1-x0,y1-y0,k);const rad=[];for(let r=r0*k;r<=r1*k;r*=1.09)rad.push(r);
  const ok=(x,y)=>{const X=x/k+x0,Y=y/k+y0,d=Math.hypot(X-a.x,Y-a.y);if(d>R||(ban&&t<ban.t&&Math.hypot(X-ban.x,Y-ban.y)<ban.r))return 0;return 1-.35*d/R};
  const C=hough(G,rad,ok).slice(0,8);if(!C.length)return null;const F=k<1?grab(src,sc,x0,y0,x1-x0,y1-y0,1):G;
  const best=C.map(c=>({...refine(F,{x:c.x/k,y:c.y/k,r:c.r/k},.18,3),h:c.s})).filter(c=>c.score>=(want||known?.55:.7)&&c.r>=r0*.9&&c.r<=r1*1.08).sort((p,q)=>q.score*q.h-p.score*p.h)[0];if(!best)return null;
  const o=known?best:outer(F,best,r1);return{x:o.x+x0,y:o.y+y0,r:o.r,rv:o.rv,score:o.score}}
 function track(src,t){const dt=Math.min(400,t-T.lastT)/1000,px=T.x+vx*dt,py=T.y+vy*dt,m=known*(1.12+Math.min(1.3,.45+dt*3)),x0=Math.max(0,px-m),y0=Math.max(0,py-m),x1=Math.min(W,px+m),y1=Math.min(H,py+m);if(x1-x0<known||y1-y0<known)return null;
  const G=grab(src,sc,x0,y0,x1-x0,y1-y0,1),cx=px-x0,cy=py-y0;const C=hough(G,[known*.97,known,known*1.03],(x,y)=>Math.exp(-(((x-cx)**2+(y-cy)**2)/(known*known*1.2)))).slice(0,3);
  C.push({x:cx,y:cy,r:known});let b=null;for(const c of C){const q=refine(G,{x:c.x,y:c.y,r:known},.16,3);if(q.score>=.42&&Math.abs(q.r/known-1)<.07&&(!b||q.score>b.score+.04))b=q}
  return b&&{x:b.x+x0,y:b.y+y0,r:b.r,rv:b.rv,score:b.score}}
 return Object.defineProperties(T,Object.getOwnPropertyDescriptors({
  get tracked(){return T.state==='on'},get mpp(){return known?mpp():0},get vis(){return T.score},get scale(){return sc},get rising(){return T.state==='on'?rc.rising():0},
  // la traiettoria copre senza buchi gli ultimi ms millisecondi
  covers(ms){return T.state==='on'&&T.lastT-T.since>=ms},get min(){return cfg.min},get hands(){return wr.length>12},newSet(){T.reps=0;T.trail=[];rc.reset();T.since=T.lastT},
  range(t,ms){let a=1e9,b=-1e9;for(let i=rc.buf.length-1;i>=0&&t-rc.buf[i].t<=ms;i--){a=Math.min(a,rc.buf[i].y);b=Math.max(b,rc.buf[i].y)}return b>=a?b-a:0},
  // disco sbagliato: si lascia e per qualche secondo non si riprende
  reject(){ban={x:T.x,y:T.y,r:T.r*1.2,t:T.lastT+4000};T.state='search';known=0;rs=[];cand=null;wr=[];rc.reset()},
  // tocco sullo schermo: coordinate 0-1 dell'immagine
  pick(nx,ny,t){want={x:nx*W,y:ny*H};known=0;rs=[];cand=null;ban=null;T.manual=false;T.state='search';T.pickT=t;T.pickFail=false;rc.reset()},
  setDisc(cm){T.disc=cm;rc.reset();T.since=T.lastT},
  step(src,sw,sh,t,p){sc=MAXS/Math.max(sw,sh);W=sw*sc;H=sh*sc;
   if(T.state==='on'){const c=track(src,t);
    if(c){const dt=Math.max(.008,(t-T.lastT)/1000);vx=vx*.3+.7*(c.x-T.x)/dt;vy=vy*.3+.7*(c.y-T.y)/dt;T.x=c.x;T.y=c.y;T.r=c.r;T.score=T.score*.8+c.score*.2;T.lastT=t;lostAt=0;
     if(rs.length<10){rs.push(c.rv);unit=[...rs].sort((a,b)=>a-b)[rs.length>>1]} // poi la scala resta fissa per tutta la serie
     if(rs.length>=10){const s=mpp();rc.add({t,x:c.x*s,y:-c.y*s})}
     T.trail.push({x:c.x/W,y:c.y/H,t});while(T.trail.length&&t-T.trail[0].t>6000)T.trail.shift();
     // le mani si muovono ma questo disco no: è un disco appoggiato, non il bilanciere
     const w=p&&[15,16].filter(i=>(p[i]?.visibility??0)>.7).map(i=>p[i].y*H);if(w?.length)wr.push({t,y:w.reduce((a,b)=>a+b)/w.length});while(wr.length&&t-wr[0].t>2500)wr.shift();
     if(!T.reps&&!T.manual&&wr.length>12){const ys=wr.map(o=>o.y),d=(Math.max(...ys)-Math.min(...ys))*mpp();if(d>.3&&T.trail.length>12&&T.range(t,2500)<.04)T.reject()}
     return T}
    if(t-T.lastT>500){T.state='lost';lostAt=t;cand=null;rc.reset();wr=[]}return T}
   if(T.state==='lost'&&t-lostAt>5000&&!want){known=0;rs=[]}
   // la ricerca costa di più: una volta ogni 60 ms
   if(t-(T.sT||0)<60)return T;T.sT=t;const c=search(src,t,p);
   if(want){if(c){lock(c,t);T.manual=true;want=null;T.pickFail=false}else if(t-T.pickT>1500){want=null;T.pickFail=true;T.pickT=t}return T}
   if(!c){if(cand&&t-cand.t>400)cand=null;return T}
   if(cand&&Math.hypot(c.x-cand.x,c.y-cand.y)<cand.r*.5&&Math.abs(c.r/cand.r-1)<.1)cand={...c,t,n:cand.n+1,t0:cand.t0};else cand={...c,t,n:1,t0:t};
   if(cand.n>=(known?2:5)&&t-cand.t0>=(known?60:300)){lock(cand,t);cand=null}
   return T}}))}

// Disco e traiettoria sopra il video
export function drawBar(ctx,T,W,H){if(T.state!=='on')return;const k=1/T.scale,l=Math.max(3,W/220);ctx.save();ctx.lineCap=ctx.lineJoin='round';
 const tr=T.trail;if(tr.length>1){for(const[c,w]of[['rgba(0,0,0,.45)',l*2],['#ffd166',l]]){ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();tr.forEach((q,i)=>i?ctx.lineTo(q.x*W,q.y*H):ctx.moveTo(q.x*W,q.y*H));ctx.stroke()}}
 ctx.strokeStyle='#ffd166';ctx.lineWidth=l;ctx.beginPath();ctx.arc(T.x*k,T.y*k,T.r*k,0,7);ctx.stroke();ctx.fillStyle='#ffd166';ctx.beginPath();ctx.arc(T.x*k,T.y*k,l*1.4,0,7);ctx.fill();ctx.restore()}
