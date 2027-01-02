// Valerio in ascolto durante l'allenamento: orecchio sempre aperto (dettatura del browser) e risposte sulla serie in corso.
// Nessuna IA: domande riconosciute a regole, risposte costruite sui dati misurati dalla fotocamera o sulla scheda.
export const norm=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[’`´]/g,"'").replace(/\be'/g,'e').replace(/[.,!?;:…"“”]+(?=\s|$)/g,' ').replace(/\s+/g,' ').trim();
const NAME=/\b(?:valerio|valeria|valeri|valero|vallerio|walerio|galerio)\b/g;
const W={un:1,uno:1,una:1,due:2,tre:3,quattro:4,cinque:5,sei:6,sette:7,otto:8,nove:9,dieci:10,undici:11,dodici:12,tredici:13,quattordici:14,quindici:15,sedici:16,diciassette:17,diciotto:18,diciannove:19,venti:20,venticinque:25,trenta:30,quaranta:40,cinquanta:50,sessanta:60,settanta:70,ottanta:80,novanta:90,cento:100};
const NW=`\\d+(?:[.,]\\d+)?|${Object.keys(W).sort((a,b)=>b.length-a.length).join('|')}`;
const nv=w=>w==null?null:/^\d/.test(w)?+w.replace(',','.'):W[w]??null;
const isNum=w=>/^\d+$/.test(w)||w in W||w==='zero';
// Domande che Valerio riconosce anche senza essere chiamato per nome (solo domande, mai comandi)
const PLAIN=/come (posso |potrei |devo fare (a|per) )?miglior(o|are)\b|come sto andando|(cosa|dove) (sto )?sbagli(o|ando)|\bmi (senti|ascolti)\b|(quante|a quante) (ripetizioni )?(ne )?(ho fatto|ho fatte|mancano|sono arrivato)|scendo abbastanza|sto scendendo abbastanza/;

/* ---------- Orecchio ---------- */
// o: {SR, cont, want(), speaking(), onState(s,errore), onLive(testo|'voce'|'muto'), onMiss(testo), onName(), onCall(), onHeard(testo,{named,win}), now()}
export function makeEar(o){const now=o.now||Date.now;
 let rec=null,state='off',t0=0,tEv=0,got=false,next=0,fails=0,blocked=false,base=0,dispI=-1,disp='',dispT=0,buf='',fin=false,qt=0,win=0,said=[],called=false,up=false,err='',mute=0,spk=0;
 const set=s=>{if(s!==state){state=s;o.onState?.(s,err)}};
 // quello che Valerio ha appena detto può rientrare dal microfono: non va preso per una domanda
 const echo=t=>{const n=now();said=said.filter(x=>x.until>n);const w=t.split(' ').filter(Boolean);if(!w.length||w.every(isNum))return true;const S=new Set(said.flatMap(x=>x.w));return w.filter(x=>S.has(x)||isNum(x)).length/w.length>=.75};
 const text=R=>{const P=[];let last=null;for(let i=base;i<R.length;i++){let t=norm(R[i][0].transcript);last=R[i];if(!t)continue;
   if(disp){if(i===dispI){if(!t.startsWith(disp))continue;t=t.slice(disp.length).trim()}else if(t===disp){if(now()-dispT<2500)continue}else if(now()-dispT<8000&&t.startsWith(disp+' '))t=t.slice(disp.length).trim()}
   if(!t)continue;
   // su Android ogni risultato può ripetere dall'inizio quello precedente
   if(P.length&&t.startsWith(P[P.length-1].t))P[P.length-1].t=t;else P.push({t})}
  fin=!!last?.isFinal;return P.map(x=>x.t).join(' ')};
 const flush=()=>{clearTimeout(qt);const t=buf;buf='';called=false;if(!t)return;
  const m=[...t.matchAll(NAME)].pop();
  if(m){if(said.some(x=>x.until>now()&&x.w.includes('valerio'))&&t!==m[0]&&echo(t))return;const a=t.slice(m.index+m[0].length).trim(),b=t.slice(0,m.index).trim();const q=a&&!a.split(' ').every(isNum)?a:b;
   if(!q||echo(q)&&!a){win=now()+10000;o.onName?.();return}win=0;o.onHeard(q,{named:true});return}
  if(echo(t))return;
  if(now()<win){o.onHeard(t,{win:true});return}
  if(PLAIN.test(t))o.onHeard(t,{});else o.onMiss?.(t)};
 const start=()=>{const r=new o.SR();rec=r;t0=tEv=now();got=up=false;base=0;dispI=-1;disp='';buf='';r.lang='it-IT';r.continuous=o.cont!==false;r.interimResults=true;r.maxAlternatives=1;
  r.onstart=()=>{if(rec===r){up=true;tEv=now();err='';set('on')}};
  // conferma a schermo che il microfono sente una voce, anche prima delle parole
  r.onspeechstart=()=>{if(rec===r){tEv=now();mute=0;o.onLive?.('voce')}};
  r.onresult=e=>{if(rec!==r)return;tEv=now();got=true;fails=mute=0;const R=e.results;buf=text(R);if(!buf)return;if(!echo(buf))o.onLive?.(buf);if(!called&&buf.match(NAME)&&!echo(buf)){called=true;o.onCall?.()}
   clearTimeout(qt);const n=R.length,f=fin,raw=norm(R[n-1][0].transcript);qt=setTimeout(()=>{disp=raw;dispI=f?-1:n-1;dispT=now();base=f?n:n-1;flush()},f?700:1400)};
  r.onerror=e=>{if(rec!==r)return;if(e.error==='no-speech'){if(++mute===3)o.onLive?.('muto')}else err=e.error;if(['not-allowed','service-not-allowed','language-not-supported'].includes(e.error)){blocked=true}else if(e.error!=='no-speech'&&e.error!=='aborted')fails++};
  r.onend=()=>{if(rec!==r)return;flush();rec=null;if(!got&&now()-t0<1200)fails++;next=now()+(fails?Math.min(15000,500*2**fails):250);set(blocked?'blocked':fails>2?'retry':o.want()?'on':'off')};
  try{r.start()}catch(e){rec=null;fails++;next=now()+1000*fails}};
 const tick=()=>{const w=o.want();if(!w){if(rec){const r=rec;rec=null;clearTimeout(qt);buf='';called=false;try{r.abort()}catch(e){}next=now()+400}win=0;if(!blocked)set('off');return}
  if(blocked){set('blocked');return}
  // su Android a volte il microfono non parte e non dà errori
  if(rec&&!up&&now()-t0>5000){const r=rec;rec=null;try{r.abort()}catch(e){}err='start';fails++;next=now()+1000;if(fails>2)set('retry');return}
  if(rec&&now()-tEv>(o.cont===false?25000:90000)){const r=rec;rec=null;try{r.abort()}catch(e){}next=now()+500}
  // riaprire il microfono mentre Valerio parla può troncargli la voce
  // (ma su Android "sta parlando" può restare acceso per sempre: dopo un po' non ci credo più)
  if(o.speaking?.())spk=spk||now();else spk=0;
  if(!rec&&now()>=next&&(!spk||now()-spk>15000))start()};
 return{tick,get state(){return state},unblock(){blocked=false;fails=0;next=0},
  spoke(t){const s=norm(t);said.push({w:s.split(' ').map(x=>x.replace(/[^\w']/g,'')),until:now()+s.length*75+2500})},
  // dopo una risposta, per qualche secondo si può continuare senza ripetere il nome
  open(t){win=now()+String(t||'').length*70+9000}}}

/* ---------- Risposte ---------- */
const low=s=>s?s.charAt(0).toLowerCase()+s.slice(1):'';
const end=s=>/[.!?]$/.test(s)?s:s+'.';
const pl=(n,a,b)=>n===1?`una ${a}`:`${n} ${b}`;
// come correggere, in una frase
const HOW={
 'depth:squat':'Piedi appena più larghi, spingi le ginocchia in fuori e siediti tra i talloni. Se i talloni si alzano, mettici sotto un rialzo.',
 'depth:lunge':'Fai un passo un po’ più lungo e scendi dritto, portando il ginocchio dietro verso terra.',
 'depth:hinge':'Pensa a chiudere una porta con i glutei: il peso resta vicino alle gambe e la schiena lunga.',
 'depth:press':'Pensa a spingere il soffitto, fino a distendere le braccia.',
 'depth:bench':'Porta il peso giù fino a sfiorare il petto, con le scapole strette.',
 'depth:row':'Parti dal gomito, non dalla mano, e stringi la scapola per un secondo.',
 'depth:pull':'Abbassa prima le spalle, poi porta i gomiti verso le tasche.',
 'depth:curl':'Arriva in cima senza muovere il gomito, poi distendi del tutto.',
 depth:'Cerca sempre lo stesso punto di arrivo. Se non ci arrivi, togli un po’ di peso.',
 fast:'Conta mentalmente mille e uno, mille e due mentre il peso torna giù.',
 torso:'Petto verso lo specchio, addome duro come se dovessi ricevere una spinta.',
 valgo:'Spingi in fuori le ginocchia, come se volessi strappare il pavimento con i piedi.',
 back:'Allunga la nuca lontano dal bacino e stringi l’addome. Se la schiena cede ancora, togli peso.',
 kneebend:'Blocca le ginocchia appena morbide e manda indietro solo il bacino.',
 elbow:'Immagina di tenere un foglio tra gomito e fianco.',
 flare:'Gira leggermente i gomiti verso i piedi.',
 swing:'Addome stretto e peso più leggero: se serve la spinta del corpo, è troppo.',
 asym:'Guida con il lato più debole e fai adeguare l’altro.',
 lean:'Stringi glutei e addome prima di muovere il peso.',
 lock:'Chiudi il movimento con calma, senza scatto.',
 tilt:'Abbassa tutte e due le spalle, lontano dalle orecchie.',
 hips:'Stringi i glutei e tira le costole verso il bacino.',
 low:'Alza i gomiti prima di tirare.',
 high:'Fermati un attimo prima e allunga invece di alzare.'};
const how=(k,mode)=>HOW[k+':'+mode]||HOW[k]||'';
// errori visti nelle ultime ripetizioni, dal più importante
function recent(R){const last=R.log.slice(-3);return R.issues.map(x=>({...x,r:last.filter(r=>r.iss[x.k]).length})).sort((a,b)=>(b.r>0)-(a.r>0)||b.lvl-a.lvl||b.r-a.r)}
const unseen=l=>`Non ti vedo ancora bene. Controlla che nell’inquadratura ci siano ${l.need||'le parti del corpo che lavorano'}.`;
function improve(c){const l=c.live;
 if(!l){const a=c.last?.problems?.length?`L’ultima volta che ti ho guardato, la cosa da correggere era: ${end(low(c.last.problems[0]))} `:'';
  return c.cue?`${a}${a?'Per il resto: ':'Ora non ti sto guardando, quindi ti dico su cosa concentrarti. '}${c.cue}`:`Apri ${c.name||'un esercizio'} con la fotocamera e ti correggo mentre lo fai.`}
 const R=l.R,N=R.reps;
 if(R.hold){if(!R.tot)return l.seen<15?unseen(l):`Mettiti in posizione e ti guardo. ${c.cue||''}`;const x=R.issues[0];return x?`${R.secs} secondi buoni su ${R.tot}. Cura questo: ${end(low(x.t))} ${how(x.k,R.mode)}`:`Posizione pulita, ${R.secs} secondi buoni. Resta così e respira lento.`}
 if(!N)return l.seen<15?unseen(l):`Non ho ancora contato ripetizioni complete. Parti così: ${c.cue||'movimento pieno e lento'}`;
 if(R.judged===0)return 'Sto seguendo solo il bilanciere. Per correggerti la tecnica devo vedere anche te: sposta un po’ il telefono.';
 const I=recent(R),x=I[0],slow=R.loss>=20?` Stai anche rallentando, circa il ${R.loss} per cento: sei vicino al limite.`:'';
 if(x?.r)return `${end(x.t)} L’ho visto in ${x.n} ${x.n===1?'ripetizione':'ripetizioni'} su ${N}. ${how(x.k,R.mode)}${slow}`;
 if(x)return `Meglio adesso: prima c’era da correggere questo, ${low(end(x.t))} Nelle ultime ripetizioni non lo vedo più, continua così.${slow}`;
 if(R.loss>=20)return `Tecnica pulita.${slow}`;
 if(R.eccAvg!=null&&R.eccAvg<1.5)return `Tecnica pulita. Per migliorare ancora rallenta la discesa: ora dura ${String(R.eccAvg).replace('.',',')} secondi, cerca i due.`;
 return `Stai andando bene: ${N===1?'la prima ripetizione è pulita':N+' ripetizioni senza errori nelle ultime'}. ${R.romVar?'Cerca solo la stessa ampiezza ogni volta.':'Tieni questo ritmo.'}`}
const BREATH={hold:'Respiro corto e continuo dal naso, senza mai trattenere.',rep:'Inspira mentre il peso scende o torna, butta fuori l’aria mentre spingi o tiri. Non trattenere a lungo.'};

// c: {name,cue,range,rir,kg,tip,prim,sec,restLeft,restSec,setN (0 = finite),setTot,next,last:{problems},live:{R,seen,need,limit,paused}}
// restituisce {text} e/o {act}, oppure null se la domanda non riguarda l'esercizio in corso
export function coachReply(q,c){const t=norm(q);const is=r=>r.test(t);const l=c.live,R=l?.R;const say=(text,act)=>({text:text.replace(/\s+/g,' ').trim(),...(act?{act}:{})});
 // salute prima di tutto
 if(is(/\b(petto|torace|cuore)\b/)&&is(/\b(male|dolore|fitta|oppress\w*|stringe)\b/)&&!is(/non (mi )?(fa|ho)/))return say('Fermati subito e appoggia il peso. Se il dolore al petto è forte, dura più di qualche minuto, o senti fiato corto, sudore freddo o dolore al braccio, chiama il 112.');
 if(is(/gira la testa|capogir|svenen|svenire|vedo (nero|sfocato)|nausea/))return say('Fermati, appoggia il peso e siediti. Respira con calma e bevi un po’ d’acqua. Se non passa in pochi minuti, chiedi aiuto a chi è in sala o chiama il 112.');
 if(is(/non ce la faccio|aiuto\b|sono al limite|sto cedendo/)&&!is(/con il peso|aiuto a/))return say('Allora chiudi qui: appoggia il peso in sicurezza. Una ripetizione in meno non cambia niente, una fatta male sì.');
 // ascolto e voce
 if(is(/(smetti|basta|smettila) (di )?ascolt|spegni il microfono|non ascoltare/))return say('Va bene, smetto di ascoltare. Mi riaccendi dal microfono.',{k:'off'});
 // comandi sulla serie
 const kgM=t.match(new RegExp(`\\b(${NW})( e mezzo)? ?(?:kg|chil[io]|chilogramm\\w*)\\b`)),kg=kgM?nv(kgM[1])+(kgM[2]?.5:0):null;
 const t1=kgM?t.replace(kgM[0],' '):t;const rpM=t1.match(new RegExp(`\\b(?:fatt[eoai]|segna\\w*|chius[oe]|finit[oa] con)\\b(?: (?:ne|con|altre|circa|solo|la serie|da))* (${NW})\\b(?! ?(?:minut|second|serie|or[ae]\\b))`))||t1.match(new RegExp(`^(${NW}) ripetizioni$`)),reps=rpM?nv(rpM[1]):null;
 const ask=is(/^(quant|come|cosa|che|dove|perche|quando|qual)|\bquant[eio]\b/);
 if(l?.paused){if(is(/\bsalva\w*|\bregistra\w*/))return{act:{k:'save',kg}};if(is(/nuova serie|altra serie|ricominci|prossima serie|ripart/)&&!ask)return{act:{k:'again',kg}}}
 if(!ask&&!is(/allenament|scheda|sessione/)&&(is(/\b(ho finito|serie (finita|fatta|completata|chiusa)|(fine|chiudi|finita|finito|fatta|segna) (la |questa )?serie)\b|^(ho |e )?(finit[oa]|fatt[oa])$/)||reps!=null&&reps>0&&reps<=100))return{act:{k:'done',reps:Number.isInteger(reps)?reps:null,kg}};
 if(l&&!l.paused&&!ask&&is(/\bazzera|ricominci|da capo|riparti(amo)? da zero/))return{act:{k:'reset'}};
 if(kg!=null&&!ask&&is(/\b(metti|segna|scrivi|imposta|uso|usero|passo a|sono a|carico)\b/))return{act:{k:'kg',kg}};
 if(!ask&&is(/(prossimo|altro) esercizio|(passa|passiamo|vai|andiamo) (al prossimo|avanti|oltre)/)&&!is(/al posto|cambia|sostitu/))return{act:{k:'next'}};
 if(is(/^(stop|basta|zitto|silenzio|ok basta|grazie basta)$/))return{act:{k:'mute'}};
 if(l&&!l.paused&&is(/^salva( la serie| tutto)?$/))return{act:{k:'done',reps:null,kg:null}};
 if(!ask&&is(/\b(finito|chiudi|chiudiamo|termina|salva)\b.*(allenament|sessione)/))return say('Per chiudere l’allenamento tocca Chiudi in alto: così controlli i dati prima di salvarli.');
 // domande sull'esercizio
 if(is(/quante serie|a che serie|che serie (e|sono|sto)/)&&c.setTot)return say(c.setN?`Sei alla serie ${c.setN} di ${c.setTot}.`:'Qui hai già chiuso tutte le serie.');
 if(is(/(qual|quale|cosa|che).*(prossimo esercizio|viene dopo|c'e dopo|esercizio dopo)/)&&c.setTot)return say(c.next?`Dopo c’è ${c.next}.`:'Questo è l’ultimo esercizio.');
 if(is(/quant[oi]? .*(manca|recuper|ripos|second)|manca .*recuper/)&&!is(/ripetizion|serie\b|finire|fine/)&&(c.restLeft||is(/recuper|ripos/)))return say(c.restLeft?`Mancano ${c.restLeft} secondi.`:`Per questo esercizio recupera ${c.restSec>=120?String(Math.round(c.restSec/30)/2).replace('.5',' e mezzo')+' minuti':c.restSec+' secondi'}.`);
 if(is(/quant[ei] (ne |ripetizioni |ripetizione )*(ho fatt|ho gia|mancan|me ne|devo|sono|faccio|servono|sto)|a (quante|quanto|che numero|che ripetizione) (ripetizioni )?(sono|sto|siamo)|quante ripetizioni|quante ne/)){
  const g=c.range,tgt=g?`${g[0]} a ${g[1]}`:null;
  if(l&&R.hold)return say(`${R.secs} secondi in buona posizione.`);
  if(l){const d=g?g[1]-R.reps:null;return say(`${R.reps?`Ne hai fatt${R.reps===1?'a':'e'} ${R.reps===1?'una':R.reps}`:'Non ne ho ancora contate'}.${d==null?'':d>0?` L’obiettivo è da ${tgt}: ${R.reps>=g[0]?'sei già dentro, al massimo ancora '+(d===1?'una':d):'te ne mancano almeno '+(g[0]-R.reps===1?'una':g[0]-R.reps)}.`:' Obiettivo raggiunto: chiudi la serie.'}`)}
  return say(tgt?`Da ${tgt} ripetizioni${c.rir!=null?`, lasciandone ${c.rir} in riserva`:''}.${is(/fatt|sono|sto/)?' Le conto solo se mi apri la fotocamera.':''}`:'Le conto se mi apri la fotocamera.')}
 if(is(/(scend|arriv|vado|sto)\w* (abbastanza|giu|bene giu|fino in fondo)|abbastanza (giu|profond|in basso)|profondita|quanto (devo )?scend/)){
  if(!l||!R.reps||R.judged===0)return say(`${l?'Non ho ancora una ripetizione da misurare. ':'Per misurarlo devo vederti con la fotocamera. '}${c.cue||''}`);
  const d=recent(R).find(x=>x.k==='depth'),a=R.depthAvg!=null?` ${R.lbl} in media a ${R.depthAvg} gradi.`:'';return say(d?.r?`Non ancora. ${end(d.t)} ${how('depth',R.mode)}`:`Sì, l’ampiezza va bene.${a}`)}
 if(is(/troppo (veloce|lento|in fretta)|(veloc|ritmo|tempo|lent).*(giust|bene|devo)|che (ritmo|velocita)/)&&!is(/recuper/)){
  if(l&&R.eccAvg!=null)return say(R.eccAvg<.9?`Sì, troppo veloce: la discesa dura ${String(R.eccAvg).replace('.',',')} secondi. Cerca di arrivare a due.`:R.eccAvg<1.5?`Puoi rallentare un po’: la discesa dura ${String(R.eccAvg).replace('.',',')} secondi, l’ideale è circa due.`:`Il ritmo va bene: ${String(R.eccAvg).replace('.',',')} secondi di discesa.`);
  return say('Scendi in circa due secondi, controllando il peso, poi sali deciso senza slancio.')}
 if(is(/respir/)&&!is(/rilass|ansia|calm|stress/))return say(l&&R.hold?BREATH.hold:BREATH.rep);
 if(is(/dove (lo |la )?(devo |dovrei )?sent|che muscol|quali muscol|cosa (sto )?allen(o|ando)|a cosa serve/)&&c.prim)return say(`Devi sentire soprattutto ${c.prim}.${c.sec?` Aiutano anche ${c.sec}.`:''} Se lo senti altrove, alleggerisci e rallenta.`);
 if(is(/(mi fermo|devo fermarmi|continuo|vado avanti|ne faccio (un'altra|ancora|altre)|ancora una)\b/)){
  if(l&&!R.hold&&R.reps){const lim=l.limit||25;const bad=recent(R).find(x=>x.r&&x.lvl>1);if(bad)return say(`Meglio fermarsi: la tecnica si sta sporcando. ${end(bad.t)}`);if(R.loss>=lim)return say(`Fermati qui: hai perso circa il ${R.loss} per cento di velocità.`);if(c.range&&R.reps>=c.range[1])return say('Hai raggiunto l’obiettivo: chiudi la serie.');return say(R.loss!=null?'Continua, la velocità tiene ancora.':'Continua finché il movimento resta pulito.')}
  return say(`Continua se ne hai ancora più di ${c.rir??2} in riserva e il movimento è pulito. Altrimenti chiudi.`)}
 if(is(/\b(peso|carico|chili|kg|pesante|leggero|leggera)\b/)&&is(/quant|aument|alz|abbass|diminu|cambi|troppo|giust|aggiung|tolg|che peso/)){
  if(is(/troppo pesant|abbass|diminu|tolg/))return say('Togli il 5 o 10 per cento e tieni il movimento pulito. Il peso giusto ti lascia un paio di ripetizioni in riserva.');
  if(l&&R.reps&&recent(R)[0]?.r)return say(`Non aumentare ancora: prima sistema questo. ${end(recent(R)[0].t)}`);
  if(is(/quant|che peso/)&&!is(/aument|aggiung/)&&c.kg)return say(`In scheda hai ${String(c.kg).replace('.',',')} chili. ${c.tip||''}`);
  return say(`${c.range?`Se arrivi a ${c.range[1]} ripetizioni pulite e te ne restano ancora ${(c.rir??2)+1} o più, aumenta`:'Se la serie è pulita e ti avanzano tre ripetizioni, aumenta'} del 2 o 5 per cento. Altrimenti resta qui.`)}
 if(is(/miglior|sbagli|corregg|error|come (sto|vado|va|andava|e andata)\b|sto (andando|facendo) bene|(lo |la )?(faccio|sto facendo) (bene|giusto|male)|va bene( cosi)?|e giusto|consigl|a cosa (devo )?(pensare|stare attent)|su cosa mi concentro|tecnica (va|e)\b|(schien|ginocchi|gomit|spall|busto|bacin|piedi|testa|collo)\w* .*(giust|bene|dritt|corrett|a posto|ok\b)/)&&!is(/progress|peso corp|settiman|dieta|mangi|dormi/))return say(improve(c));
 if(is(/^(ma |e )?come (si fa|si esegue|lo faccio|la faccio|lo devo fare|devo farlo|funziona)( bene| questo| questo esercizio| l'esercizio)?$|ricordami (la tecnica|come si fa)$|^(la )?tecnica$|spiegami (questo|l')? ?esercizio|come si fa questo/)&&c.cue)return say(`${c.name}. ${c.cue}`);
 return null}
