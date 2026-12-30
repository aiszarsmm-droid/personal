/* Всплывающие формы, уведомления, фото, вспышки */
'use strict';
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const icon=(n,c='')=>`<svg class="i ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const btn=(a,label,cls='',arg='')=>`<button type="button" class="${cls}" data-a="${a}" data-v="${esc(arg)}">${label}</button>`;

function toast(text,action,ms=5000){ const t=$('#toast'); t.innerHTML=`<span>${esc(text)}</span>`; if(action){const b=document.createElement('button');b.textContent=action.label;b.onclick=()=>{t.classList.remove('on');action.fn()};t.append(b)}
 const host=$('#sheet').open?$('#sheet'):document.body; host.append(t); t.classList.add('on'); clearTimeout(toast.t); toast.t=setTimeout(()=>t.classList.remove('on'),ms) }

/* поле формы: {k,l,t,o,hint,show,req,ph,n} */
function field(f,v){ const id='f-'+f.k, val=v[f.k]??f.def??''; let h='';
 const lab=`<label for="${id}">${f.l}</label>`, hint=f.hint?`<small id="${id}-h">${f.hint}</small>`:'', d=f.hint?` aria-describedby="${id}-h"`:'';
 if(f.t==='html')h=f.html;
 else if(f.t==='area'||f.t==='list'){const x=f.t==='list'?(val||[]).map(i=>i.t).join('\n'):val; h=lab+`<textarea id="${id}" name="${f.k}" rows="${f.rows||3}"${d} placeholder="${esc(f.ph||'')}">${esc(x)}</textarea>`}
 else if(f.t==='select')h=lab+`<select id="${id}" name="${f.k}"${d}>${opts(f.o,val)}</select>`;
 else if(f.t==='seg')h=`<fieldset><legend>${f.l}</legend><div class="seg">${f.o.map(([a,b],i)=>`<label><input type="radio" id="${id}-${i}" name="${f.k}" value="${esc(a)}"${String(a)===String(val)?' checked':''}><span>${b}</span></label>`).join('')}</div></fieldset>`;
 else if(f.t==='months')h=`<fieldset><legend>${f.l}</legend><div class="mons">${ALL.map(m=>`<label><input type="checkbox" id="${id}-${m}" name="${f.k}" value="${m}"${(val||[]).includes(m)?' checked':''}><span>${M3[m]}</span></label>`).join('')}</div>${btn('allMonths','Весь год','link')}</fieldset>`;
 else if(f.t==='check')h=`<label class="chk"><input type="checkbox" id="${id}" name="${f.k}"${val?' checked':''}><span>${f.l}</span></label>`;
 else if(f.t==='range')h=`<label for="${id}">${f.l}: <output id="${id}-o">${val||'не выбрано'}</output></label><input type="range" id="${id}" name="${f.k}" min="1" max="10" step="1" value="${val||5}" data-touched="${val?1:''}"${val?'':' data-unset'}><div class="ends"><span>${f.lo||'спокойно'}</span><span>${f.hi||'очень тревожно'}</span></div>`;
 else if(f.t==='photo')h=photoField(f,val);
 else if(f.t==='files')h=filesField(f,val||[]);
 else h=lab+`<input id="${id}" name="${f.k}" type="${f.t||'text'}" value="${esc(val)}"${f.t==='number'?' inputmode="decimal" step="any" min="0"':''}${f.req?' required':''}${d} placeholder="${esc(f.ph||'')}" autocomplete="off">`;
 return `<div class="fld"${f.show?` data-show="${f.show}"`:''}>${h}${f.t==='html'?'':hint}</div>` }
const opts=(o,val)=>o.map(x=>x.g?`<optgroup label="${esc(x.g)}">${opts(x.o,val)}</optgroup>`:`<option value="${esc(x[0])}"${String(x[0])===String(val??'')?' selected':''}>${esc(x[1])}</option>`).join('');
function photoField(f,v){const s=imgSrc(v);return `<span class="lab">${f.l}</span><div class="photo" data-photo="${f.k}"><input type="hidden" name="${f.k}" value="${esc(v||'')}">${s?`<img src="${s}" alt="Выбранное фото">`:''}<label class="b2">${s?'Заменить фото':'Выбрать фото'}<input type="file" accept="image/*" id="f-${f.k}" class="vh"></label>${s?btn('photoClear','Убрать','link',f.k):''}<em role="status"></em></div>`}
function filesField(f,v){return `<span class="lab">${f.l}</span><div class="files" data-files="${f.k}"><input type="hidden" name="${f.k}" value="${esc(JSON.stringify(v))}">${v.map((x,i)=>`<div class="file">${icon('clip')}<a href="${esc(imgSrc(x.id))}" target="_blank" rel="noopener">${esc(x.name)}</a>${btn('fileDel',icon('x')+`<span class="vh">Открепить ${esc(x.name)}</span>`,'ic',i)}</div>`).join('')}<label class="b2">Прикрепить файл<input type="file" id="f-${f.k}" class="vh"></label><em role="status"></em></div>`}

/* окно */
const F={}; let cur=null;
function sheet(name,args=[],vals){ const spec=F[name](...args); if(!spec)return; const v={...(spec.v||{}),...(vals||{})}; cur={name,args,spec,base:spec.v||{}};
 const d=$('#sheet'); $('#sh').innerHTML=`<form id="form" method="dialog" novalidate><header><h2 id="sh-t">${esc(spec.title)}</h2>${btn('close',icon('x')+'<span class="vh">Закрыть</span>','ic')}</header><div class="bodyf">${spec.top||''}${(spec.f||[]).map(f=>field(f,v)).join('')}${spec.end||''}</div>${spec.save?`<footer>${spec.del?btn('sheetDel',spec.delLabel||'Удалить','danger'):''}${spec.alt?btn('sheetAlt',spec.alt,'b2'):''}<button type="submit" class="b1">${spec.save}</button></footer>`:''}</form>`;
 if(!d.open){d.showModal()} d.scrollTop=0; $('#sh .bodyf').scrollTop=0; sync(); spec.after?.(); if(matchMedia('(hover:hover)').matches&&!spec.nofocus)$('#sh .bodyf input:not([type=hidden]):not([type=radio]):not(.vh),#sh .bodyf textarea')?.focus(); else $('#sh-t').setAttribute('tabindex','-1'),$('#sh-t').focus() }
const closeSheet=()=>{if($('#sheet').open)$('#sheet').close();cur=null};
$('#sheet').addEventListener('close',()=>{document.body.append($('#toast'),$('#fx'));cur=null;saveDraft()});
function sync(){ const v=vals(); $$('#sh [data-show]').forEach(e=>{const ok=e.dataset.show.split('&').every(c=>{const [k,x]=c.split('=');return x.split('|').includes(String(v[k]??''))});e.hidden=!ok}) }
function vals(){ const o={}; for(const e of $('#form')?.elements||[]){ if(!e.name)continue; const f=cur.spec.f.find(x=>x.k===e.name);
  if(e.type==='radio'){if(e.checked)o[e.name]=e.value; continue}
  if(f?.t==='months'){(o[e.name]??=[]);if(e.checked)o[e.name].push(+e.value);continue}
  if(e.type==='checkbox'){o[e.name]=e.checked;continue}
  if(f?.t==='files'){o[e.name]=JSON.parse(e.value||'[]');continue}
  if(f?.t==='range'){o[e.name]=e.dataset.touched?+e.value:null;continue}
  if(f?.t==='list'){const old=cur.base[f.k]||[];o[e.name]=e.value.split('\n').map(s=>s.trim()).filter(Boolean).map(t=>old.find(x=>x.t===t)||{t,done:false});continue}
  o[e.name]=e.type==='number'?(e.value===''?'':+String(e.value).replace(',','.')):e.value.trim?.()??e.value } return o }
document.addEventListener('submit',e=>{ e.preventDefault(); if(e.target.id!=='form'||!cur)return; const v=vals();
 if($('#sh em[data-busy]')){toast('Фото ещё загружается');return}
 for(const f of cur.spec.f)if(f.req&&!v[f.k]){const el=$('#f-'+f.k);el.setAttribute('aria-invalid','true');el.focus();toast(f.err||'Напиши название, и можно сохранять');return}
 const c=cur; const r=c.spec.ok(v); if(r===false)return; if(cur===c)closeSheet() });
document.addEventListener('pointerup',e=>{const r=e.target;if(r.type==='range'&&r.hasAttribute('data-unset')){r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}))}});
document.addEventListener('input',e=>{ if(e.target.type==='range'){e.target.removeAttribute('data-unset');e.target.dataset.touched=1;const o=$('#'+CSS.escape(e.target.id)+'-o');if(o)o.textContent=e.target.value} if(e.target.closest('#form')){e.target.removeAttribute('aria-invalid');sync();saveDraft()} });

/* файлы */
async function shrink(file){ if(!/^image\/(jpeg|png|webp|heic|heif)/.test(file.type))return file; try{const b=await createImageBitmap(file),k=Math.min(1,1600/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=b.width*k;c.height=b.height*k;c.getContext('2d').drawImage(b,0,0,c.width,c.height);return await new Promise(r=>c.toBlob(x=>r(x||file),'image/jpeg',.86))}catch{return file} }
async function upload(file,box){ const em=$('em',box); if(!assets){em.textContent='Загрузка файлов сейчас недоступна. Сохрани без файла и добавь его позже.';return null}
 em.textContent='Загружаю…'; em.dataset.busy=1; try{const r=await assets.upload(await shrink(file));em.textContent='';return '/_blob/'+r.id}catch(e){em.textContent=e.code==='unsupported_type'?(e.message||'Такой тип файла не подходит.')+' Подойдут фото, PDF и текст.':'Не загрузилось. Проверь связь и выбери файл ещё раз (до 32 МБ).';return null}finally{delete em.dataset.busy} }
document.addEventListener('change',async e=>{ const el=e.target; if(el.type!=='file'){if(el.closest('#form'))sync();return}
 const file=el.files[0]; if(!file)return; const ph=el.closest('[data-photo]'),fl=el.closest('[data-files]');
 if(ph){const id=await upload(file,ph);if(id&&ph.isConnected){ph.parentElement.innerHTML=photoField(cur.spec.f.find(x=>x.k===ph.dataset.photo),id);saveDraft()}}
 if(fl){const id=await upload(file,fl);if(id&&fl.isConnected){const v=JSON.parse($('input[type=hidden]',fl).value);v.push({id,name:file.name.slice(0,120)});fl.parentElement.innerHTML=filesField(cur.spec.f.find(x=>x.k===fl.dataset.files),v);saveDraft()}} });

/* черновик формы переживает обновление страницы */
const draft=()=>({hash:location.hash,sheet:cur&&!cur.spec.nodraft?{name:cur.name,args:cur.args,vals:vals()}:null});
const saveDraft=()=>window.claude?.hot?.snapshot?.(draft);

/* вспышки: холст живёт, только пока что-то летит */
const still=()=>cset().anim===false||matchMedia('(prefers-reduced-motion: reduce)').matches;
const FX={p:[],on:false};
function fxRun(){ if(FX.on)return; FX.on=true; const c=$('#fx'),x=c.getContext('2d'),k=Math.min(2,devicePixelRatio||1); c.width=innerWidth*k;c.height=innerHeight*k;c.hidden=false; ($('#sheet').open?$('#sheet'):document.body).append(c); let last=performance.now();
 const step=t=>{const dt=Math.min(.05,(t-last)/1000);last=t;x.setTransform(k,0,0,k,0,0);x.clearRect(0,0,innerWidth,innerHeight);
  FX.p=FX.p.filter(p=>{p.t+=dt;if(p.t<0)return true;const u=p.t/p.life;if(u>=1)return false;p.draw(x,u,dt,p);return true});
  if(FX.p.length)requestAnimationFrame(step);else{FX.on=false;c.hidden=true}}; requestAnimationFrame(step) }
const GOLD=['#ffd877','#ffe9ad','#fff6d8','#ffffff','#ffd9e4'];
function spark4(x,X,Y,r,a){x.globalAlpha=a;x.beginPath();for(let i=0;i<8;i++){const q=i*Math.PI/4,R=i%2?r*.16:r;x[i?'lineTo':'moveTo'](X+Math.sin(q)*R,Y-Math.cos(q)*R)}x.closePath();x.fill();x.globalAlpha=1}
function ripple(X,Y,n=3,s=1){ if(still())return; for(let i=0;i<n;i++)FX.p.push({t:-i*.16,life:1.3,draw(x,u){x.strokeStyle='#ffe6a8';x.globalAlpha=(1-u)*.8;x.lineWidth=1.6*(1-u)+.4;x.beginPath();x.ellipse(X,Y,(8+70*s*Math.sqrt(u)),(8+70*s*Math.sqrt(u))*.38,0,0,7);x.stroke();x.globalAlpha=1}}); fxRun() }
function glitter(X,Y,n=26,s=1){ if(still())return; for(let i=0;i<n;i++){const a=Math.random()*6.28,v=(40+Math.random()*150)*s,r=2+Math.random()*5,c=GOLD[i%5];let px=X,py=Y,vx=Math.cos(a)*v,vy=Math.sin(a)*v-40;
  FX.p.push({t:-Math.random()*.12*s,life:.8+Math.random()*1.1*s,draw(x,u,dt){vx*=1-1.6*dt;vy=vy*(1-1.4*dt)+46*dt;px+=vx*dt;py+=vy*dt;x.fillStyle=c;spark4(x,px,py,r*(1-u*.5),(1-u)*(.55+.45*Math.sin(u*30+i)))}})} fxRun() }
function shooting(){ if(still())return; const W=innerWidth,H=innerHeight,x0=W*(.15+Math.random()*.25),y0=H*.08,x1=W*(.75+Math.random()*.2),y1=H*(.30+Math.random()*.15);
 FX.p.push({t:0,life:1.15,draw(x,u){const e=1-(1-u)**2,X=x0+(x1-x0)*e,Y=y0+(y1-y0)*e*e,al=Math.sin(Math.PI*u)**.6,dx=(x1-x0),dy=(y1-y0)*2*e,l=Math.hypot(dx,dy),L=150*Math.min(1,u*3);
  const g=x.createLinearGradient(X,Y,X-dx/l*L,Y-dy/l*L);g.addColorStop(0,'rgba(255,240,200,'+al+')');g.addColorStop(1,'rgba(226,184,102,0)');x.strokeStyle=g;x.lineWidth=3;x.lineCap='round';x.beginPath();x.moveTo(X,Y);x.quadraticCurveTo(X-dx/l*L*.5,Y-dy/l*L*.5-6,X-dx/l*L,Y-dy/l*L);x.stroke();x.fillStyle='#fff6d8';spark4(x,X,Y,13,al)}}); fxRun() }
function dove(X,Y){ if(still())return; const el=document.createElement('div');el.className='dove';el.innerHTML='<svg viewBox="0 0 120 80"><use href="#dove"/></svg><img src="art/star8.png" alt="">';document.body.append(el);
 const W=innerWidth; el.animate([{transform:`translate(${X-60}px,${Y-40}px) scale(.5)`,opacity:0},{opacity:1,offset:.12},{transform:`translate(${X+(W-X)*.3-60}px,${Y-150}px) scale(1)`,offset:.5},{transform:`translate(${W+40}px,${Math.max(-60,Y-430)}px) scale(.8)`,opacity:1}],{duration:3200,easing:'cubic-bezier(.4,0,.5,1)'}).onfinish=()=>el.remove() }
let lastPt=[innerWidth/2,innerHeight/2]; document.addEventListener('pointerdown',e=>{lastPt=[e.clientX,e.clientY]},true);
function celebrateTask(){ ripple(...lastPt,3,.8); glitter(...lastPt,10,.6); setTimeout(shooting,180) }
function celebrateGoal(bird=true){ const [x,y]=[innerWidth/2,innerHeight*.4]; glitter(x,y,90,1.8); ripple(x,y,5,2.4); const f=$('#flash'); if(!still())f.animate([{opacity:0},{opacity:.55,offset:.18},{opacity:0}],{duration:1300}); if(bird)setTimeout(()=>dove(x,y),350) }

/* живые блёстки: летят за стеклом, не под текстом */
function sprite(c,g){const k=document.createElement('canvas');k.width=k.height=64;const x=k.getContext('2d'),r=x.createRadialGradient(32,32,0,32,32,30);r.addColorStop(0,g);r.addColorStop(.28,g.replace(/[\d.]+\)$/,'.35)'));r.addColorStop(1,g.replace(/[\d.]+\)$/,'0)'));x.fillStyle=r;x.fillRect(0,0,64,64);x.fillStyle=c;spark4(x,32,32,30,1);return k}
const Dust={init(){const c=$('#dust'),x=c.getContext('2d'),sp=[sprite('#fff','rgba(255,255,255,.95)'),sprite('#fff3cf','rgba(255,221,140,.95)'),sprite('#ffe9b8','rgba(255,205,110,.95)'),sprite('#fff','rgba(255,217,232,.9)')]; let P=[],W,H,k,last=0;
 const size=()=>{k=Math.min(1.5,devicePixelRatio||1);W=innerWidth;H=innerHeight;c.width=W*k;c.height=H*k;const n=Math.round(Math.min(210,Math.max(90,W*H/5200)));P=Array.from({length:n},(_,i)=>({x:Math.random()*W,y:Math.random()*H,r:i%11===0?9+Math.random()*9:1.6+Math.random()**2*5,p:Math.random()*6.3,w:.5+Math.random()*1.4,v:3+Math.random()*8,s:sp[Math.floor(Math.random()*4)]}))};
 size();let rt;addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(size,200)});
 const draw=t=>{requestAnimationFrame(draw);if(document.hidden||still()&&last||t-last<42)return;const dt=Math.min(.1,(t-last)/1000);last=t;x.setTransform(k,0,0,k,0,0);x.clearRect(0,0,W,H);for(const p of P){p.y-=p.v*dt;p.x+=Math.sin(t/2600+p.p)*.12;if(p.y<-20){p.y=H+20;p.x=Math.random()*W}const a=Math.max(0,Math.sin(t/1000*p.w+p.p));x.globalAlpha=.12+.88*a*a*a;const r=p.r*(.75+.5*a);x.drawImage(p.s,p.x-r,p.y-r,r*2,r*2)}x.globalAlpha=1};requestAnimationFrame(draw)}};
const SKY={};function setSky(n){const v=n+(innerWidth>=860?'-d':'-m');if(!SKY[v]){const i=new Image();i.alt='';i.src='art/'+v+'.jpg';$('#sky').append(i);SKY[v]=i}for(const k in SKY)SKY[k].classList.toggle('on',k===v)}
setSky('sky');Dust.init();
