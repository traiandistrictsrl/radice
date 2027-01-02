/* Orologio: battito dal vivo via Bluetooth (profilo standard Heart Rate) e lettura
   dell'esportazione di Health Connect (zip con dentro un database SQLite).
   Tutto resta sul telefono: il file non viene mai inviato da nessuna parte. */

/* ---------- battito dal vivo ---------- */
export function parseHR(dv){ // caratteristica 0x2A37
  const f=dv.getUint8(0);const bpm=f&1?dv.getUint16(1,true):dv.getUint8(1);
  if((f&4)&&!(f&2))return null; // sensore presente ma non a contatto con la pelle
  return bpm>=25&&bpm<=240?bpm:null;
}
let dev=null,want=false,cb={},tries=0,rt=null,lastTs=0;
const state=(s,m)=>{try{cb.onState?.(s,m)}catch(e){}};
const onVal=e=>{const b=parseHR(e.target.value);if(b==null)return;lastTs=Date.now();try{cb.onBpm?.(b)}catch(e){}};
async function link(){
  const g=await dev.gatt.connect();const sv=await g.getPrimaryService('heart_rate').catch(e=>{if(e.name==='NotFoundError')e.step='servizio';throw e});
  const c=await sv.getCharacteristic('heart_rate_measurement');
  c.addEventListener('characteristicvaluechanged',onVal);await c.startNotifications();
  if(!want){dev.gatt.disconnect();return}
  tries=0;state('on',dev.name||'orologio');
}
function lost(){if(!want)return;if(tries>=8){want=false;state('off','Collegamento perso');return}
  state('wait');clearTimeout(rt);rt=setTimeout(()=>link().catch(lost),Math.min(20000,1000*2**tries++))}
export async function hrConnect(o){ // va chiamata da un tocco dell'utente
  cb=o;want=false;clearTimeout(rt);
  // alcuni orologi non annunciano il servizio del battito: li cerco anche per nome, o tra tutti
  const d=await navigator.bluetooth.requestDevice(o.all?{acceptAllDevices:true,optionalServices:['heart_rate']}
    :{filters:[{services:['heart_rate']},{namePrefix:'Amazfit'},{namePrefix:'Active'},{namePrefix:'Zepp'}],optionalServices:['heart_rate']})
    .catch(e=>{e.step='scelta';throw e});
  if(dev&&dev!==d){dev.removeEventListener('gattserverdisconnected',lost);try{dev.gatt.disconnect()}catch(e){}}
  if(dev!==d)d.addEventListener('gattserverdisconnected',lost);
  dev=d;want=true;tries=0;state('wait');
  try{await link()}catch(e){want=false;clearTimeout(rt);try{dev.gatt.disconnect()}catch(x){}state('off');e.device=d.name||'';throw e}
}
export function hrStop(){want=false;clearTimeout(rt);try{dev?.gatt.disconnect()}catch(e){}state('off')}
export const hrFresh=()=>Date.now()-lastTs<12000;

/* ---------- file di Health Connect ---------- */
const DB_NAME='health_connect_export.db';
export class BadFile extends Error{}
async function unzip(file){
  const n=file.size;const tail=new DataView(await file.slice(Math.max(0,n-65557)).arrayBuffer());
  let p=-1;for(let i=tail.byteLength-22;i>=0;i--)if(tail.getUint32(i,true)===0x06054b50){p=i;break}
  if(p<0)throw new BadFile('Questo non è un file zip. Scegli "Health Connect.zip".');
  const cnt=tail.getUint16(p+10,true),size=tail.getUint32(p+12,true),off=tail.getUint32(p+16,true);
  const cd=new DataView(await file.slice(off,off+size).arrayBuffer());let i=0;
  for(let k=0;k<cnt&&i+46<=cd.byteLength;k++){
    if(cd.getUint32(i,true)!==0x02014b50)break;
    const m=cd.getUint16(i+10,true),cs=cd.getUint32(i+20,true),nl=cd.getUint16(i+28,true),xl=cd.getUint16(i+30,true),cl=cd.getUint16(i+32,true),lo=cd.getUint32(i+42,true);
    const name=new TextDecoder().decode(new Uint8Array(cd.buffer,i+46,nl));i+=46+nl+xl+cl;
    if(name.split('/').pop()!==DB_NAME)continue;
    const h=new DataView(await file.slice(lo,lo+30).arrayBuffer());const st=lo+30+h.getUint16(26,true)+h.getUint16(28,true);
    const raw=file.slice(st,st+cs);
    if(m===0)return new Uint8Array(await raw.arrayBuffer());
    if(m!==8)throw new BadFile('Formato dello zip non riconosciuto.');
    try{return new Uint8Array(await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())}
    catch(e){throw new BadFile('Il file è rovinato o incompleto. Scaricalo di nuovo.')}
  }
  throw new BadFile('In questo zip non c’è l’esportazione di Health Connect.');
}
let sqlP=null;
function loadSql(){return sqlP||(sqlP=(async()=>{const base=new URL('./vendor/sql/',import.meta.url).href;
  if(!globalThis.initSqlJs)await new Promise((ok,no)=>{const s=document.createElement('script');s.src=base+'sql-wasm.js';s.onload=ok;s.onerror=()=>no(new Error('lettore non caricato'));document.head.appendChild(s)});
  return globalThis.initSqlJs({locateFile:f=>base+f})})().catch(e=>{sqlP=null;throw e}))}
const r1=x=>Math.round(x*10)/10;

/* sessions: [{id,ts,min}] per cui cercare il battito. Restituisce notti per data del risveglio. */
export async function readHC(file,sessions=[]){
  const bytes=await unzip(file);const SQL=await loadSql();let db;
  try{db=new SQL.Database(bytes);db.exec('select count(*) from sqlite_master')}catch(e){throw new BadFile('Il file è rovinato o incompleto. Scaricalo di nuovo.')}
  // le versioni di Android non esportano tutte le stesse tabelle: quella che manca vale vuota
  const q=(sql,a)=>{try{const r=db.exec(sql,a);return r[0]?r[0].values:[]}catch(e){if(/no such/.test(String(e.message)))return[];throw e}};
  try{
    const st={};for(const [k,a,b,t] of q('select parent_key,stage_start_time,stage_end_time,stage_type from sleep_stages_table'))(st[k]??=[]).push([a,b,t]);
    const nights={};
    for(const [id,a,b,day] of q("select row_id,start_time,end_time,date(end_time/1000+end_zone_offset,'unixepoch') from sleep_session_record_table")){
      if(!day||!(b>a))continue;const S=st[id]||[];const sum=(...ty)=>S.reduce((t,[x,y,k])=>t+(ty.includes(k)?y-x:0),0)/36e5;
      const h=S.length?sum(2,4,5,6):(b-a)/36e5;if(h<=0)continue;
      if(nights[day]&&nights[day].h>=h)continue; // il sonno più lungo del giorno: i pisolini non contano
      nights[day]={h,deep:S.length?sum(5):null,rem:S.length?sum(6):null,awake:S.length?sum(1,3,7):null,a,b};
    }
    for(const n of Object.values(nights)){
      const v=q('select avg(heart_rate_variability_millis),count(*) from heart_rate_variability_rmssd_record_table where time between ? and ?',[n.a,n.b])[0];
      n.hrv=v&&v[1]?r1(v[0]):null;n.rhr=null;for(const k of['h','deep','rem','awake'])if(n[k]!=null)n[k]=Math.round(n[k]*100)/100;
      delete n.a;delete n.b}
    for(const [d,b] of q("select date(time/1000+zone_offset,'unixepoch'),beats_per_minute from resting_heart_rate_record_table order by time"))if(nights[d])nights[d].rhr=Math.round(b);
    const hr={};
    if(sessions.length){try{db.run('create index radice_hr on heart_rate_record_series_table(epoch_millis)')}catch(e){}
      for(const s of sessions){const v=q('select avg(beats_per_minute),max(beats_per_minute),count(*) from heart_rate_record_series_table where epoch_millis between ? and ?',[s.ts,s.ts+s.min*6e4])[0];
        if(v&&v[2]>=3)hr[s.id]={avg:Math.round(v[0]),max:Math.round(v[1]),src:'hc'}}}
    return{nights,hr};
  }finally{db.close()}
}
