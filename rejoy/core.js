/* REJOY 2027: данные, даты, расчёты */
'use strict';
const COLS=['goals','pics','joys','months','checks','weeks','days','reviews','notes','events','shelf','trips','health','wardrobe','subs','buy','letters','settings'];
const D={}; COLS.forEach(c=>D[c]={});
const live={}, pend={};
let db=null, assets=null, downloads=null;
const S=[null,
 {n:'Здоровье',full:'Здоровье: тело и психология',c:'#A8F0DC'},
 {n:'Семья и дом',full:'Семья и дом',c:'#FFC6D6'},
 {n:'Карьера и деньги',full:'Карьера и деньги',c:'#FFD08A'},
 {n:'Творчество',full:'Развитие и творчество',c:'#D5C2FF'},
 {n:'Отдых',full:'Отдых',c:'#A9D4FF'},
 {n:'Впечатления',full:'Впечатления и радость',c:'#FFB3A8'},
 {n:'Я и смысл',full:'Я и смысл',c:'#FFFFFF'}];
const SI=[1,2,3,4,5,6,7];
const MN=['','январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
const MG=['','января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const MP=['','январе','феврале','марте','апреле','мае','июне','июле','августе','сентябре','октябре','ноябре','декабре'];
const M3=['','Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];
const ALL=[1,2,3,4,5,6,7,8,9,10,11,12];
const cap=s=>s?s[0].toUpperCase()+s.slice(1):'';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const p2=n=>String(n).padStart(2,'0');
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const plural=(n,a,b,c)=>{const x=Math.abs(n)%100,y=x%10;return x>10&&x<20?c:y===1?a:y>1&&y<5?b:c};

/* даты: всегда местные */
const now=()=>window.__now?new Date(window.__now):new Date();
const iso=d=>d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate());
const parse=s=>{const [y,m,d]=String(s).split('-').map(Number);return new Date(y,(m||1)-1,d||1)};
const today=()=>iso(now());
const monday=(d=now())=>{const x=new Date(d);x.setDate(x.getDate()-(x.getDay()+6)%7);return iso(x)};
const cm=()=>{const y=now().getFullYear();return y<2027?1:y>2027?12:now().getMonth()+1};
const pastM=m=>now().getFullYear()>2027||(now().getFullYear()===2027&&m<now().getMonth()+1);
const dim=m=>new Date(2027,m,0).getDate();
const dstr=s=>{if(!s)return'';const d=parse(s);return d.getDate()+' '+MG[d.getMonth()+1]+(d.getFullYear()!==2027?' '+d.getFullYear():'')};
const monOf=s=>s&&s.startsWith('2027-')?+s.slice(5,7):0;

/* запись: одна очередь на документ, последняя версия побеждает */
let txn=null;
const cset=()=>D.settings.main||{};
function canWrite(col){ if(!db){toast('Нет связи с базой, поэтому изменение не записано. Обнови страницу.');return false}
 if(!live[col]){toast('Данные ещё загружаются. Повтори через пару секунд.');return false} return true }
function save(col,id,data){ if(!canWrite(col))return false;
 if(txn)txn.push([col,id,D[col][id]]);
 if(data===null)delete D[col][id]; else D[col][id]=data;
 push(col,id); render(); return true }
const clone=o=>JSON.parse(JSON.stringify(o??{}));
function patch(col,id,f){ const o=clone(D[col][id]); typeof f==='function'?f(o):Object.assign(o,f); return save(col,id,o) }
async function push(col,id){ const k=col+'/'+id, st=pend[k]??={}; st.dirty=true; if(st.busy)return; st.busy=true; mark();
 let tries=0;
 while(st.dirty){ st.dirty=false; const v=D[col][id];
  try{ v===undefined?await db.doc(k).delete():await db.doc(k).set(clone(v)); tries=0 }
  catch(e){ if((e.code==='unavailable'||e.code==='resource_exhausted')&&tries++<4){st.dirty=true;await new Promise(r=>setTimeout(r,900*tries+Math.random()*500));continue}
   st.busy=false; st.failed=true; mark(); toast('Не записалось: '+(e.code==='quota_exceeded'?'хранилище заполнено. Удали лишние записи.':'нет связи с базой.'),{label:'Повторить',fn:()=>{st.failed=false;push(col,id)}},12000); return } }
 delete pend[k]; mark() }
const mark=()=>{const n=Object.values(pend),el=document.getElementById('sync');if(el)el.textContent=n.some(x=>x.failed)?'Есть незаписанное':n.length?'Записываю…':''};
/* действие с отменой */
function act(label,fn,extra){ txn=[]; let ok; try{ok=fn()}finally{} const t=txn; txn=null; if(ok===false||!t.length)return false;
 toast(label,{label:'Отменить',fn:()=>{for(const [c,i,p] of t.reverse())save(c,i,p===undefined?null:p)}},extra||7000); return true }

/* цели и задачи */
const goals=()=>Object.entries(D.goals).map(([id,g])=>({id,...g})).sort((a,b)=>a.sphere-b.sphere||(a.order??99)-(b.order??99));
const gTasks=g=>Object.entries(g.tasks||{}).map(([id,t])=>({id,g,...t})).sort((a,b)=>(a.order??99)-(b.order??99));
const allTasks=()=>goals().filter(g=>g.status!=='let').flatMap(gTasks);
const findTask=id=>{for(const [gid,g] of Object.entries(D.goals))if(g.tasks?.[id])return{id,g:{id:gid,...g},...g.tasks[id]};return null};
const isReg=t=>!!t.rep;
const setTask=(t,f)=>patch('goals',t.g.id,g=>{const x=g.tasks[t.id];typeof f==='function'?f(x):Object.assign(x,f)});
const planM=(t,m)=>isReg(t)&&(t.months||[]).includes(m)?(t.rep.per==='week'?4:1)*(t.rep.n||1):0;
const cntM=(t,m)=>(t.log||[]).filter(d=>monOf(d)===m).length;
const tMonth=t=>t.date?monOf(t.date):t.month||0;
const inMonth=(t,m)=>t.let?false:isReg(t)?planM(t,m)>0:tMonth(t)>0&&(t.date?tMonth(t)===m:(t.from||t.month)<=m&&m<=t.month);
const monthTasks=m=>allTasks().filter(t=>t.g.status!=='done'||t.done||cntM(t,m)).filter(t=>inMonth(t,m));
const doneIn=(t,m)=>isReg(t)?planM(t,m)>0&&cntM(t,m)>=planM(t,m):!!t.done;
const overdue=()=>allTasks().filter(t=>t.g.status==='active'&&!t.let&&!isReg(t)&&!t.done&&tMonth(t)&&pastM(tMonth(t)));
function when(t){ if(isReg(t)){const f=t.rep.n||1,r=t.rep.per==='week'?(f===1?'раз в неделю':f+' '+plural(f,'раз','раза','раз')+' в неделю'):(f===1?'раз в месяц':f+' '+plural(f,'раз','раза','раз')+' в месяц');
  const m=t.months||[]; if(!m.length)return r+', начало не выбрано'; if(m.length===12)return r+', весь год';
  const run=m.every((x,i)=>!i||x===m[i-1]+1); return r+', '+(run&&m.length>1?MN[m[0]]+'–'+MN[m.at(-1)]:m.map(x=>MN[x]).join(', ')) }
 if(t.date)return dstr(t.date); if(!t.month)return'без даты'; return t.from&&t.from<t.month?MN[t.from]+'–'+MN[t.month]:MN[t.month] }

/* прогресс. Регулярное: сделано от плана прошедших месяцев; в текущем месяце отметки только добавляют, начало месяца прогресс не роняет */
function ratio(t){ if(t.let)return null; if(!isReg(t))return t.done?1:0;
 let P=0,Dn=0,c=0,p=0; const M=cm(); for(const m of t.months||[]){const pl=planM(t,m),k=Math.min(pl,cntM(t,m)); if(pastM(m)){P+=pl;Dn+=k}else if(m===M){p=pl;c=k}else if(k){P+=k;Dn+=k}}
 if(!P&&!p)return null; return P?(Dn+c)/(P+c):c/p }
function progress(g){ if(g.type==='none'||g.status==='let')return null; if(g.status==='done')return 1;
 if(g.type==='money'){const T=+g.target||1; if(g.money==='income')return Math.min(1,lastIncome()/T); if(g.money==='cushion')return Math.max(0,Math.min(1,money().now/(cset().target||T))); return Math.min(1,(+g.sum||0)/T)}
 const r=gTasks(g).map(ratio).filter(x=>x!==null); return r.length?r.reduce((a,b)=>a+b,0)/r.length:0 }
const sphereP=s=>{const r=goals().filter(g=>g.sphere===s).map(progress).filter(x=>x!==null);return r.length?r.reduce((a,b)=>a+b,0)/r.length:0};
const pct=x=>Math.round(x*100)+'%';
function nextStep(g){ if(!g)return null; const M=cm(); const l=gTasks(g).filter(t=>!t.let&&(isReg(t)?true:!t.done));
 const k=t=>isReg(t)?((t.months||[]).find(m=>m>=M)||20)+(doneIn(t,M)?.9:.5):(Math.max(M,t.from||tMonth(t)||19)); return l.sort((a,b)=>k(a)-k(b))[0]||null }
function mains(m){ const l=monthTasks(m), ex=l.filter(t=>(t.main||[]).includes(m)); if(ex.length)return{list:ex.slice(0,3),auto:false};
 const c=l.filter(t=>t.g.type!=='none'); return{list:[...c.filter(t=>!isReg(t)),...c.filter(isReg)].slice(0,3),auto:true} }

/* отметка */
function tick(t,m){ // вернёт true, если стало сделано
 if(!isReg(t)){ const on=!t.done; if(act(on?'Готово: '+t.title:'Отметка снята',()=>setTask(t,{done:on?today():null}))===false)return null; return on }
 const inM=monOf(today())===m; const log=[...(t.log||[])], mine=log.filter(d=>monOf(d)===m).sort(), pl=planM(t,m)||1; let on=true;
 if(inM&&log.includes(today())){log.splice(log.indexOf(today()),1);on=false}
 else if(mine.length>=pl&&!inM){log.splice(log.indexOf(mine.at(-1)),1);on=false}
 else { let d=inM?today():null; if(!d){for(let i=1;i<=dim(m);i++){const x='2027-'+p2(m)+'-'+p2(i);if(!log.includes(x)){d=x;break}}} if(!d)return null; log.push(d) }
 if(act(on?'Отмечено: '+t.title:'Отметка снята',()=>setTask(t,{log:log.sort()}))===false)return null; return on }
function moveTask(t,from,to){ if(isReg(t)){const ms=new Set(t.months||[]); if(from)ms.delete(from); if(to)ms.add(to); return act(cap(MN[to]||'без месяца')+': '+t.title,()=>setTask(t,{months:[...ms].sort((a,b)=>a-b),main:[]}))}
 return act(to?'Перенесено на '+MN[to]:'Теперь без даты',()=>setTask(t,{month:to||0,from:null,date:null,main:[]})) }
function toggleMain(t,m){ const l=mains(m); const on=(t.main||[]).includes(m);
 if(!on&&!l.auto&&l.list.length>=3){toast('В месяце уже три главных дела. Сними звезду с одного из них.');return}
 act(on?'Больше не главное':'Теперь главное в '+MP[m],()=>setTask(t,x=>{x.main=(x.main||[]).filter(y=>y!==m);if(!on)x.main.push(m)})) }

/* деньги */
const CAT={life:'Обычные траты',trip:'Путешествия',reno:'Ремонт',other:'Другое'};
const usd=n=>(n<0?'−':'')+'$'+Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0');
const mdoc=m=>D.months['m'+m]||{};
const fact=(m,k)=>(mdoc(m).items||[]).filter(x=>x.k===k).reduce((a,x)=>a+(+x.sum||0),0);
const hasF=(m,k)=>(mdoc(m).items||[]).some(x=>x.k===k);
const planV=(m,k)=>+(mdoc(m).plan||{})[k]||0;
function money(){ const c=cset(),tax=(c.tax??6)/100,start=+c.start||0,target=+c.target||0,M=cm(); let cum=start,nw=start,lastF=0; const rows=ALL.map(m=>{
  const v=k=>pastM(m)?fact(m,k):hasF(m,k)?fact(m,k):planV(m,k); const inc=v('inc'),ex=Object.keys(CAT).reduce((a,k)=>a+v(k),0),tx=inc*tax,rest=inc-tx-ex; cum+=rest;
  if(pastM(m))nw+=rest; else if(m===M)nw+=fact(m,'inc')*(1-tax)-Object.keys(CAT).reduce((a,k)=>a+fact(m,k),0);
  const any=(mdoc(m).items||[]).length>0; if(any)lastF=m; return{m,inc,tx,ex,rest,cum,any} });
 const end=cum,left=12-Math.max(now().getFullYear()<2027?0:M,lastF); return{rows,start,target,end,now:nw,gap:target-end,left,tax} }
const lastIncome=()=>{for(let m=12;m>0;m--)if(hasF(m,'inc'))return fact(m,'inc');return 0};

const lived=()=>Object.entries(D.joys).flatMap(([id,j])=>(j.done||[]).map((x,i)=>({id,i,title:j.title,sphere:j.sphere,...x}))).sort((a,b)=>a.date<b.date?-1:1);
const imgSrc=s=>window.VAULT?VAULT.url(s):/^(board\/[\w-]+\.jpg|\/_blob\/[\w.:~@+-]+)$/.test(s||'')?s:'';
const seedRnd=s=>{let h=2166136261;for(const c of String(s))h=Math.imul(h^c.charCodeAt(0),16777619);return()=>((h=Math.imul(h^(h>>>15),2246822507)^Math.imul(h^(h>>>13),3266489909))>>>0)/4294967296};
