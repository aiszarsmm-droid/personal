/* Действия, маршруты, связь с базой */
'use strict';
const UI={det:{}}; let dirty=false, lastHash=null;
const args=v=>String(v||'').split('|').map(x=>x===''?undefined:x[0]==='{'?JSON.parse(x):x);
const go=h=>{closeSheet();if(location.hash==='#'+h)render(true);else location.hash=h};
const reSheet=()=>{if(cur)sheet(cur.name,cur.args,vals())};
function doTick(id,m){const t=findTask(id);if(!t)return;const on=tick(t,+m);if(!on)return;celebrateTask();const g={id:t.g.id,...D.goals[t.g.id]},l=gTasks(g).filter(x=>!x.let);if(g.status==='active'&&g.type==='once'&&l.every(x=>!isReg(x)&&x.done))setTimeout(()=>{if(!$('#sheet').open)sheet('done',[g.id])},900)}
const swap=(l,i,d)=>{const j=i+d;if(i<0||j<0||j>=l.length)return false;[l[i],l[j]]=[l[j],l[i]];return true};
const A={
 open(v){const [n,...a]=args(v);sheet(n,a)}, close(){closeSheet()}, go(v){go(v)},
 tick(v){doTick(...v.split('|'))}, tickSheet(v){closeSheet();doTick(...v.split('|'))},
 day(v){const [id,d]=v.split('|'),t=findTask(id),l=[...(t.log||[])],i=l.indexOf(d);i<0?l.push(d):l.splice(i,1);if(setTask(t,{log:l.sort()})&&i<0)ripple(...lastPt,2,.5);reSheet()},
 main(v){const [id,m]=v.split('|');toggleMain(findTask(id),+m);reSheet()}, mv(v){sheet('mv',v.split('|'))},
 mvTo(v){const [id,f,m]=v.split('|');closeSheet();moveTask(findTask(id),+f,+m)}, less(v){sheet('less',[v])},
 letTask(v){const t=findTask(v);closeSheet();act(t.let?'Задача снова в плане':'Отпущено: '+t.title,()=>setTask(t,{let:!t.let}))},
 gLet(v){closeSheet();act('Цель отпущена: '+D.goals[v].title,()=>patch('goals',v,{status:'let'}))}, gBack(v){act('Цель вернулась',()=>patch('goals',v,{status:'active'}))}, gLater(v){closeSheet();act('Срок перенесён на 31 декабря',()=>patch('goals',v,{due:'2027-12-31'}))},
 undone(v){act('Цель снова в работе',()=>patch('goals',v,{status:'active'}))},
 ord(v){const [id,d]=v.split('|'),t=findTask(id),l=gTasks({tasks:D.goals[t.g.id].tasks}).filter(x=>(x.stage||'')===(t.stage||'')),o=l.map(x=>x.order??99),i=l.findIndex(x=>x.id===id);if(!swap(l,i,+d)){toast(+d<0?'Уже первая':'Уже последняя');return}act('Порядок изменён',()=>patch('goals',t.g.id,g=>{const base=Math.min(...o);l.forEach((x,k)=>{g.tasks[x.id].order=base+k*.01+k})}))},
 gord(v){const [id,d]=v.split('|'),l=goals().filter(g=>g.sphere===D.goals[id].sphere),i=l.findIndex(g=>g.id===id);if(!swap(l,i,+d)){toast(+d<0?'Уже первая':'Уже последняя');return}act('Порядок изменён',()=>l.forEach((g,k)=>{if(D.goals[g.id].order!==k)patch('goals',g.id,{order:k})}))},
 sord(v){const [g,s,d]=v.split('|');act('Порядок изменён',()=>patch('goals',g,x=>{swap(x.stages,x.stages.findIndex(q=>q.id===s),+d)}))},
 picOrd(v){const [id,d]=v.split('|'),l=Object.entries(D.pics).filter(([,p])=>p.sphere===D.pics[id].sphere&&!p.hero).sort((a,b)=>(a[1].order??99)-(b[1].order??99)).map(x=>x[0]);const os=l.map(x=>D.pics[x].order??99);if(!swap(l,l.indexOf(id),+d)){toast('Дальше некуда');return}act('Порядок изменён',()=>l.forEach((x,k)=>{if(D.pics[x].order!==os[k])patch('pics',x,{order:os[k]})}))},
 picTrue(v){const p=D.pics[v],on=p.state!=='true';closeSheet();if(act(on?'Сбылось!':'Снова мечта',()=>patch('pics',v,{state:on?'true':'dream',doneAt:on?today():null}))&&on)setTimeout(celebrateGoal,100)},
 sheetDel(){cur.spec.del()}, sheetAlt(){cur.spec.altFn()}, allMonths(v,el){const c=$$('input',el.parentElement),on=c.some(x=>!x.checked);c.forEach(x=>x.checked=on);saveDraft()},
 photoClear(v,el){el.closest('.fld').innerHTML=photoField(cur.spec.f.find(x=>x.k===v),'')}, fileDel(v,el){const b=el.closest('[data-files]'),l=JSON.parse($('input[type=hidden]',b).value);l.splice(+v,1);b.parentElement.innerHTML=filesField(cur.spec.f.find(x=>x.k===b.dataset.files),l)},
 otherJoy(){joyShift++;render(true)}, draw(){const l=Object.keys(D.joys).filter(x=>x!==UI.draw);if(!l.length)return;UI.draw=l[Math.floor(Math.random()*l.length)];render(true);ripple(...lastPt,4,1.6)},
 hard(){const w=monday();if(act('Остальное подождёт',()=>patch('settings','main',{hard:w})))scrollTo(0,0)}, hardOff(){act('Обычный вид вернулся',()=>patch('settings','main',{hard:null}))}, hardTick(v){patch('weeks',monday(),w=>{(w.hardDone??={})[v]=!w.hardDone[v]});ripple(...lastPt,2,.7)},
 dTick(v){const [c,t,i]=v.split('|');let on;patch(c,t,d=>{on=d.items[i].done=!d.items[i].done});if(on){celebrateTask();const x=D[c][t].items[i],tk=monthTasks(cm()).find(q=>q.title===x.t&&!doneIn(q,cm()));if(tk)tick(tk,cm())}}, dDel(v){const [c,t,i]=v.split('|');act('Убрано',()=>patch(c,t,d=>{d.items.splice(+i,1)}))},
 ui(v){const [k,x]=v.split('|');UI[k]=+x;render(true)}, sec(v){UI.sec=+v;render(true)}, front(v){(UI.front??={})[v]=!UI.front[v];render(true)},
 noteTo(v){const [f,id]=v.split('|');sheet(f,[undefined,{title:D.notes[id].text.split('\n')[0].slice(0,140),noteId:id}])}, noteDel(v){act('Запись убрана',()=>save('notes',v,null))},
 closeM(v){if(act(cap(MN[v])+' подведён',()=>patch('reviews','m'+v,{closed:true,at:today()}))){UI.front={};UI.flip=+v;go('months');setTimeout(()=>glitter(innerWidth/2,innerHeight/2,30),500)}}, reopen(v){act('Месяц снова открыт',()=>patch('reviews','m'+v,{closed:false}))},
 revised(){act('Цели пересмотрены',()=>patch('reviews','revise'+cm(),{at:today()}))},
 asPlan(v){const p=mdoc(v).plan||{};moneyAct('Записано как в плане',()=>patch('months','m'+v,d=>{d.items??=[];for(const k of ['inc',...Object.keys(CAT)])if(+p[k]&&!hasF(v,k))d.items.push({id:uid()+k,k,sum:+p[k],name:'По плану'})}))},
 seal(){if(!(D.letters.y2027?.text||'').trim()){toast('Сначала напиши пару строк');return}if(act('Письмо запечатано',()=>patch('letters','y2027',{sealed:today()})))setTimeout(()=>glitter(innerWidth/2,innerHeight/2,40),100)}, unseal(){act('Письмо открыто для правок',()=>patch('letters','y2027',{sealed:null}))},
 async export(){if(window.VAULT){try{await VAULT.exportFile();toast('Копия скачана')}catch{toast('Копия не скачалась. Попробуй ещё раз.')}return}const data=JSON.stringify({app:'REJOY 2027',savedAt:new Date().toISOString(),data:D},null,1);if(downloads){try{await downloads.save({filename:'rejoy-2027-'+today()+'.json',data});toast('Копия готова')}catch(e){toast('Копия не сохранена. Нажми ещё раз и подтверди скачивание.')}}else{try{await navigator.clipboard.writeText(data);toast('Скачать здесь нельзя, поэтому копия лежит в буфере обмена')}catch{toast('Скачать копию здесь не получилось. Открой сайт в браузере на claude.ai.')}}}
};
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(b){e.preventDefault();A[b.dataset.a]?.(b.dataset.v,b);return} const s=e.target.closest('.sec');if(s)ripple(e.clientX,e.clientY,3,1);if(e.target===$('#sheet'))closeSheet()});
document.addEventListener('submit',e=>{const q=e.target.dataset.q;if(!q)return;const i=$('input',e.target),t=i.value.trim();if(!t){i.focus();return}const [c,k]=q.split('|');i.value='';i.blur();patch(c,k,d=>{(d.items??=[]).push({t,done:false})})});
/* поля на странице сохраняются сами */
const timers={}, bind=el=>{const [c,id,k]=el.dataset.b.split('|'),v=el.type==='range'||el.type==='number'?(el.value===''?null:+el.value):el.value;if((D[c][id]?.[k]??'')!==(v??''))patch(c,id,{[k]:v})};
const flush=el=>{if(timers[el.id]){clearTimeout(timers[el.id]);delete timers[el.id];bind(el)}};
$('#main').addEventListener('input',e=>{const el=e.target;if(el.dataset.b){clearTimeout(timers[el.id]);timers[el.id]=setTimeout(()=>{delete timers[el.id];bind(el)},700)}});
$('#main').addEventListener('change',e=>{const el=e.target;if(el.dataset.b)flush(el);if(el.dataset.sc){const [q,s]=el.dataset.sc.split('|');patch('reviews','q'+q,r=>{(r.scores??={})[s]=+el.value})}if(el.dataset.li){const [c,id,k,n]=el.dataset.li.split('|');patch(c,id,x=>{x[k][n].done=el.checked})}});
$('#main').addEventListener('focusout',e=>{if(e.target.dataset.b)flush(e.target);setTimeout(()=>{if(dirty&&!typing())render()},60)});
$('#main').addEventListener('toggle',e=>{if(e.target.dataset?.d)UI.det[e.target.dataset.d]=e.target.open},true);
addEventListener('pagehide',()=>$$('[data-b]').forEach(flush));
/* перетаскивание */
let drag=null;
document.addEventListener('dragstart',e=>{const d=e.target.closest?.('[data-drag]');if(!d)return;drag=d.dataset.drag;e.dataTransfer.setData('text/plain',drag);e.dataTransfer.effectAllowed='move';d.classList.add('dragging')});
document.addEventListener('dragover',e=>{const t=e.target.closest?.('[data-drop]');$$('.over').forEach(x=>x!==t&&x.classList.remove('over'));if(drag&&t){e.preventDefault();t.classList.add('over')}});
document.addEventListener('dragend',()=>{drag=null;$$('.over,.dragging').forEach(x=>x.classList.remove('over','dragging'))});
document.addEventListener('drop',e=>{const t=e.target.closest?.('[data-drop]');if(!drag||!t)return;e.preventDefault();const [id,f]=drag.split('|'),to=+t.dataset.drop;drag=null;if(+f!==to){moveTask(findTask(id),+f,to);ripple(e.clientX,e.clientY,3,1)}});
/* маршруты */
function view(){const h=location.hash.slice(1)||'home',[n,...r]=h.split('-');if(['m','s','goal','review'].includes(n))return V[n](r.join('-'));if(MOD[n])return V.mod(n);return(V[n]||V.home)()}
const typing=()=>{const a=document.activeElement;return a&&$('#main').contains(a)&&a.matches('input:not([type=checkbox]),textarea')};
let queued=false;
function render(force){ if(!booted)return; if(force===true){paint();return} if(queued)return; queued=true; queueMicrotask(()=>{queued=false;paint()}) }
function paint(){ const h=location.hash,moved=h!==lastHash; if(!moved&&typing()){dirty=true;return} dirty=false; const m=$('#main'),a=document.activeElement,key=a&&m.contains(a)?[a.dataset.a,a.dataset.v,a.id,a.getAttribute('href')]:null;
 const sc=$$('.scroll',m).map(x=>x.scrollLeft); try{m.innerHTML=view()}catch(e){console.error(e);m.innerHTML=`<div class="wrap">${head('Экран не открылся','Данные целы. Вернись на главную или обнови страницу.')}<a class="more" href="#home">На главную</a></div>`}
 if(!moved)$$('.scroll',m).forEach((x,i)=>x.scrollLeft=sc[i]||0); document.documentElement.classList.toggle('still',cset().anim===false); growWheel(); setSky(h==='#board'?'castle':$('.hardw')?'wings':'sky'); 
 const top=h.slice(1).split('-')[0]||'home',near={m:'months',s:'spheres',goal:'spheres'}[top]||top; $$('nav.main a').forEach(x=>x.getAttribute('href')==='#'+near?x.setAttribute('aria-current','page'):x.removeAttribute('aria-current'));
 $$('.strip [aria-current],.strip [aria-pressed=true]').forEach(x=>{const p=x.parentElement;if(moved||p.scrollLeft===0)p.scrollLeft=x.offsetLeft-p.clientWidth/2+30}); if(moved)$$('.hg .td').forEach(x=>{const p=x.closest('.hg');p.scrollLeft=x.offsetLeft-p.clientWidth/2});
 if(UI.flip){const f=$(`[data-drop="${UI.flip}"] .flip`);UI.flip=null;if(f){f.classList.remove('on');f.closest('.mc').scrollIntoView({block:'center'});setTimeout(()=>f.classList.add('on'),450)}lastHash=h;return}
 if(moved){lastHash=h;scrollTo(0,0);const t=$('h1',m);if(t&&!first)t.focus({preventScroll:true});first=false}
 else if(key){const el=[...m.querySelectorAll('button,a,input')].find(x=>x.dataset.a===key[0]&&x.dataset.v===key[1]&&x.id===key[2]&&x.getAttribute('href')===key[3]);el?.focus({preventScroll:true})} }
let booted=false,first=true;
addEventListener('hashchange',()=>{closeSheet();render(true)});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)render()});
/* запуск */
(async()=>{ const wait=window.VAULT?0:setTimeout(()=>msg('База отвечает дольше обычного. Подожди ещё немного или обнови страницу.'),10000);
 const use=n=>window.VAULT?VAULT.use(n):window.claude?.use?window.claude.use(n).catch(()=>null):Promise.resolve(null);
 function msg(t){const el=$('#loadmsg');if(el)el.textContent=t}
 use('assets').then(x=>assets=x); use('downloads').then(x=>downloads=x);
 db=await use('db'); if(!db){clearTimeout(wait);msg('Планер открывается только у владелицы. Войди в свой аккаунт на claude.ai и открой страницу снова.');return}
 let need=new Set(COLS); const start=()=>{if(booted)return;booted=true;clearTimeout(wait);render(true);const h=window.claude?.hot;const re=d=>{if(d?.sheet)sheet(d.sheet.name,d.sheet.args,d.sheet.vals)};h?.ready?h.ready(re):re(h?.data)};
 for(const c of COLS)db.collection(c).onSnapshot(s=>{ const seen=new Set(); for(const d of s.docs){seen.add(d.id);if(!pend[c+'/'+d.id])D[c][d.id]=d.data()} for(const id of Object.keys(D[c]))if(!seen.has(id)&&!pend[c+'/'+id])delete D[c][id];
   if(!s.metadata?.fromCache){live[c]=true;need.delete(c);if(!need.size)start()} render() },e=>{live[c]=false;msg('Нет связи с базой. Проверь интернет и обнови страницу.');if(booted)toast('Связь с базой прервалась. Обнови страницу, чтобы продолжить.',null,15000)});
})();
