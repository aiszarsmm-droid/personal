/* Личное хранилище. Всё шифруется в браузере (AES-256-GCM, ключ из логина и пароля через PBKDF2).
   В этом коде и репозитории нет ни пароля, ни личных данных. */
'use strict';
const VAULT=(()=>{
 const te=new TextEncoder(),td=new TextDecoder(),ITER=600000,cs=crypto.subtle;
 let dek=null,head=null,docs={},files=new Set(),sync=null,idb,timer=null,busy=null,ready; const opened=new Promise(r=>ready=r), urls={},subs=[],pendingUp=new Set();
 const b64=u=>{u=new Uint8Array(u);let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)}, un=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 const rnd=n=>crypto.getRandomValues(new Uint8Array(n));
 /* IndexedDB: только зашифрованное */
 const open=()=>new Promise((ok,no)=>{const r=indexedDB.open('rejoy-vault',1);r.onupgradeneeded=()=>{r.result.createObjectStore('kv')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
 const tx=(m,f)=>new Promise((ok,no)=>{const t=idb.transaction('kv',m),q=f(t.objectStore('kv'));t.oncomplete=()=>ok(q.result);t.onerror=t.onabort=()=>no(t.error)});
 const get=k=>tx('readonly',s=>s.get(k)),put=(k,v)=>tx('readwrite',s=>s.put(v,k)),keys=()=>tx('readonly',s=>s.getAllKeys());
 async function kek(login,pass,salt,iter){const m=await cs.importKey('raw',te.encode(login.trim().toLowerCase()+'\u0000'+pass),'PBKDF2',false,['deriveKey']);return cs.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:iter},m,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
 const enc=async(k,d)=>{const iv=rnd(12);return{iv,ct:new Uint8Array(await cs.encrypt({name:'AES-GCM',iv},k,d))}},dec=async(k,o)=>new Uint8Array(await cs.decrypt({name:'AES-GCM',iv:o.iv},k,o.ct));
 const pack=o=>{const u=new Uint8Array(12+o.ct.length);u.set(o.iv);u.set(o.ct,12);return u},unpack=u=>({iv:u.slice(0,12),ct:u.slice(12)});
 async function makeHead(login,pass,raw){const salt=rnd(16),w=pack(await enc(await kek(login,pass,salt,ITER),raw));return{v:1,salt:b64(salt),iter:ITER,wrap:b64(w),t:Date.now()}}
 const openHead=async(h,login,pass)=>dec(await kek(login,pass,un(h.salt),h.iter),unpack(un(h.wrap)));
 const setKey=async raw=>{dek=await cs.importKey('raw',raw,'AES-GCM',true,['encrypt','decrypt'])};
 let saving=Promise.resolve();
 const persist=()=>saving=saving.catch(()=>{}).then(async()=>{await put('head',head);await put('docs',pack(await enc(dek,te.encode(JSON.stringify({docs,sync})))))});
 async function addFile(id,blob){const buf=new Uint8Array(await blob.arrayBuffer()),h=te.encode(JSON.stringify({type:blob.type})),u=new Uint8Array(2+h.length+buf.length);u[0]=h.length>>8;u[1]=h.length&255;u.set(h,2);u.set(buf,2+h.length);await put('f:'+id,pack(await enc(dek,u)));files.add(id);show(id,u)}
 function show(id,u){const n=(u[0]<<8)|u[1],h=JSON.parse(td.decode(u.subarray(2,2+n))),t=/^(image\/(jpeg|png|webp|gif)|application\/pdf|text\/plain)$/.test(h.type)?h.type:'application/octet-stream';if(urls[id])URL.revokeObjectURL(urls[id]);urls[id]=URL.createObjectURL(new Blob([u.subarray(2+n)],{type:t}))}
 async function loadFiles(){const l=(await keys()).filter(k=>String(k).startsWith('f:'));await Promise.all(l.map(async k=>{const id=k.slice(2);try{show(id,await dec(dek,unpack(await get(k))));files.add(id)}catch{}}))}
 /* база в том же виде, в каком её ждёт приложение */
 const snap=c=>({docs:Object.keys(docs).filter(k=>k.startsWith(c+'/')&&docs[k].v!==null).map(k=>({id:k.slice(c.length+1),exists:true,data:()=>docs[k].v})),metadata:{fromCache:false}});
 const fire=c=>subs.forEach(s=>(!c||s[0]===c)&&s[1](snap(s[0])));
 const write=async(p,v)=>{docs[p]={v,t:Date.now()};fire(p.split('/')[0]);await persist();later()};
 const db={collection:c=>({onSnapshot(f){subs.push([c,f]);queueMicrotask(()=>f(snap(c)));return()=>{}}}),doc:p=>({set:v=>write(p,v),delete:()=>write(p,null)})};
 const api={db,assets:{async upload(b){if(b.size>32*1048576)throw{code:'too_large'};const id='u'+Date.now().toString(36)+b64(rnd(5)).replace(/\W/g,'');await addFile(id,b);later();return{id}}},downloads:null};
 const use=async n=>{await opened;return api[n]??null};
 const idOf=s=>{s=String(s||'');return s.startsWith('/_blob/')?s.slice(7):s},url=s=>urls[idOf(s)]||'';
 /* копия и стартовый файл */
 async function exportFile(){const f={};for(const id of files){const b=await(await fetch(urls[id])).blob();f[id]='data:'+b.type+';base64,'+b64(await b.arrayBuffer())}const a=document.createElement('a'),o={app:'REJOY',docs:Object.fromEntries(Object.entries(docs).filter(e=>e[1].v!==null).map(([k,x])=>[k,x.v])),files:f};a.href=URL.createObjectURL(new Blob([JSON.stringify(o)],{type:'application/json'}));a.download='rejoy-copy.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
 async function importFile(file){let o;try{o=JSON.parse(await file.text())}catch{throw Error('Это не файл REJOY. Выбери файл с окончанием .json.')} if(!o||typeof o.docs!=='object')throw Error('В файле нет данных REJOY.');
  for(const [id,d] of Object.entries(o.files||{})){const m=/^data:([\w/+.-]+);base64,(.+)$/.exec(d);if(m&&/^[\w./-]+$/.test(id))await addFile(id,new Blob([un(m[2])],{type:m[1]}))}
  const t=Date.now();for(const [k,v] of Object.entries(o.docs))if(/^[a-z]+\/[\w.-]+$/.test(k)&&v&&typeof v==='object')docs[k]={v,t};await persist();fire();later()}
 /* синхронизация через приватный репозиторий: туда уходит только шифр */
 const gh=async(path,o={},s=sync)=>{const r=await fetch('https://api.github.com/repos/'+s.repo+path,{cache:'no-store',...o,headers:{Authorization:'Bearer '+s.token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(o.headers||{})}});if(!r.ok&&r.status!==404)throw Object.assign(Error('GitHub ответил '+r.status),{status:r.status});return r};
 const raw=async(sha,s)=>new Uint8Array(await(await gh('/git/blobs/'+sha,{headers:{Accept:'application/vnd.github.raw+json'}},s)).arrayBuffer());
 const list=async(p,s)=>{const r=await gh('/contents/'+p,{},s);if(r.status===404)return{};const j=await r.json();return Array.isArray(j)?Object.fromEntries(j.map(x=>[x.name,x.sha])):{}};
 const up=(p,u,sha,s)=>gh('/contents/'+p,{method:'PUT',body:JSON.stringify({message:'sync',content:b64(u),...(sha?{sha}:{})})},s);
 async function check(s){const r=await gh('',{},s);if(r.status===404)throw Error('Репозиторий не найден. Проверь имя и доступ токена.');if(!(await r.json()).private)throw Error('Этот репозиторий публичный. Для данных нужен приватный.')}
 const fname=id=>b64(te.encode(id)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');const fid=n=>td.decode(un(n.replace(/-/g,'+').replace(/_/g,'/')));
 let lastSha=null;
 async function run(){ if(!sync||!dek)return; if(busy)return busy.then(()=>{},()=>{}); busy=(async()=>{for(let n=0;n<4;n++){
   const root=await list(''),sha=root['vault.json'];let dirty=!sha,changed=false;
   if(sha&&sha!==lastSha){const v=JSON.parse(td.decode(await raw(sha))),r=JSON.parse(td.decode(await dec(dek,unpack(un(v.docs)))));for(const [k,x] of Object.entries(r))if(!docs[k]||x.t>docs[k].t){docs[k]=x;changed=true} if(v.head.t>head.t)head=v.head;else if(v.head.t<head.t)dirty=true;for(const k in docs)if(!r[k]||docs[k].t>r[k].t)dirty=true} else if(sha)dirty=dirtyLocal;
   const rf=await list('files'),have=new Set(Object.keys(rf).map(fid));let got=false;
   for(const id of have)if(!files.has(id)){const u=await raw(rf[fname(id)]);await put('f:'+id,u);show(id,await dec(dek,unpack(u)));files.add(id);got=true}
   for(const id of files)if(!have.has(id))await up('files/'+fname(id),await get('f:'+id));
   if(changed||got){await persist();fire()}
   if(!dirty){lastSha=sha;return}
   dirtyLocal=false;try{const r=await up('vault.json',te.encode(JSON.stringify({head,docs:b64(pack(await enc(dek,te.encode(JSON.stringify(docs)))))})),sha);lastSha=(await r.json()).content.sha;return}catch(e){dirtyLocal=true;if(e.status!==409&&e.status!==422)throw e}
  }})();try{await busy;note('')}catch(e){note(e.status===401||e.status===403?'Нет доступа к синхронизации':'Синхронизирую позже')}finally{busy=null} }
 let dirtyLocal=true; const later=()=>{dirtyLocal=true;if(!sync)return;clearTimeout(timer);timer=setTimeout(run,2500)}, note=t=>{const e=document.getElementById('sync');if(e&&!e.textContent.startsWith('Записываю'))e.textContent=t};
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)run();else if(timer){clearTimeout(timer);run()}});setInterval(()=>{if(!document.hidden)run()},45000);

 /* экран входа */
 const f=(id,l,t,a,x='')=>`<div class="fld"><label for="${id}">${l}</label><input id="${id}" name="${id}" type="${t}" autocomplete="${a}" autocapitalize="none" spellcheck="false" required ${x}></div>`;
 const SY=f('v-repo','Приватный репозиторий','text','off','placeholder="имя/rejoy-data"')+f('v-token','Токен доступа к нему','password','off');
 function gate(mode,err){ document.body.classList.add('locked'); const m=document.getElementById('main'); const T={in:['С возвращением','Войти'],new:['Создай вход','Создать и войти'],link:['Подключить устройство','Подключить и войти']}[mode];
  m.innerHTML=`<div class="gate"><img class="rj" src="art/rejoy.webp" alt="REJOY" width="768" height="308"><form id="gate"><h1 tabindex="-1">${T[0]}</h1>${mode==='new'?'<p>Логин и пароль придумываешь ты. Они никуда не отправляются, поэтому восстановить пароль нельзя: сохрани его в надёжном месте.</p>':mode==='link'?'<p>Введи те же логин и пароль, что на первом устройстве.</p>':''}${f('v-login','Логин','text','username')}${f('v-pass','Пароль','password',mode==='new'?'new-password':'current-password',mode==='new'?'minlength="10"':'')}${mode==='new'?f('v-pass2','Пароль ещё раз','password','new-password')+'<div class="fld"><span class="lab">Файл с твоим планом</span><label class="b2">Выбрать файл<input type="file" class="vh" id="v-file" accept=".json,application/json"></label> <small id="v-fn">Можно пропустить и начать с чистого листа.</small></div>':''}${mode==='link'?SY:''}<p class="err" role="alert" ${err?'':'hidden'}>${err||''}</p><button class="b1" type="submit">${T[1]}</button>${mode==='new'?'<button type="button" class="link" data-g="link">Планер уже есть на другом устройстве</button>':mode==='link'?'<button type="button" class="link" data-g="new">Создать новый планер</button>':''}</form></div>`;
  const F=m.querySelector('form'),E=F.querySelector('.err'),B=F.querySelector('.b1'),$=i=>document.getElementById(i),fail=t=>{E.textContent=t;E.hidden=false;B.disabled=false;B.textContent=T[1]};
  F.querySelectorAll('[data-g]').forEach(b=>b.onclick=()=>gate(b.dataset.g)); $('v-file')?.addEventListener('change',e=>{$('v-fn').textContent=e.target.files[0]?.name||''}); if(matchMedia('(hover:hover)').matches)$('v-login').focus();
  F.noValidate=true; F.onsubmit=async e=>{e.preventDefault();e.stopPropagation();E.hidden=true;const l=$('v-login').value,p=$('v-pass').value;if(!l.trim()||!p){fail('Впиши логин и пароль.');return}
   if(mode==='new'){if(p.length<10){fail('Пароль нужен длиннее: хотя бы 10 символов.');return}if(p!==$('v-pass2').value){fail('Пароли не совпали. Впиши второй ещё раз.');return}}
   B.disabled=true;B.textContent='Открываю…';
   try{ if(mode==='in'){let r;try{r=await openHead(head,l,p)}catch{await new Promise(r=>setTimeout(r,700));fail('Логин или пароль не подошли.');return}await setKey(r);const o=JSON.parse(td.decode(await dec(dek,unpack(await get('docs')))));docs=o.docs;sync=o.sync;await loadFiles()}
    else if(mode==='new'){const r=rnd(32);head=await makeHead(l,p,r);await setKey(r);const fl=$('v-file').files[0];if(fl){try{await importFile(fl)}catch(x){fail(x.message);return}}await persist()}
    else{const s={repo:$('v-repo').value.trim().replace(/^https:\/\/github\.com\//,'').replace(/\/$/,''),token:$('v-token').value.trim()};if(!/^[\w.-]+\/[\w.-]+$/.test(s.repo)||!s.token){fail('Впиши репозиторий в виде имя/название и токен.');return}await check(s);const sha=(await list('',s))['vault.json'];if(!sha){fail('В репозитории пока нет планера. Сначала включи синхронизацию на первом устройстве.');return}const v=JSON.parse(td.decode(await raw(sha,s)));let r;try{r=await openHead(v.head,l,p)}catch{fail('Логин или пароль не подошли.');return}head=v.head;await setKey(r);docs=JSON.parse(td.decode(await dec(dek,unpack(un(v.docs)))));sync=s;await persist()}
    document.body.classList.remove('locked');m.innerHTML='<div class="load"><img src="art/sun.webp" alt="" width="120" height="120"><p id="loadmsg" role="status">Открываю твой год…</p></div>';ready();run();navigator.storage?.persist?.()
   }catch(x){fail(x.status===401?'Токен не подошёл. Проверь его и попробуй снова.':x.message||'Не получилось открыть. Попробуй ещё раз.')} } }
 const settings=()=>`<h2>Вход и устройства</h2><p class="mut">${sync?'Синхронизация включена: '+esc(sync.repo)+'.':'Сейчас данные живут только на этом устройстве.'}</p>`+btn('open',sync?'Изменить синхронизацию':'Включить синхронизацию','b2','vsync')+btn('open','Загрузить данные из файла','b2','vfile')+btn('open','Сменить пароль','b2','vpass')+btn('lock','Выйти','b2');
 (async()=>{document.body.classList.add('locked');try{idb=await open();head=await get('head');gate(head?'in':'new')}catch{document.getElementById('main').innerHTML='<div class="gate"><form><h1>Хранилище закрыто</h1><p>Браузер не разрешает сохранять данные. Открой сайт в обычном окне, без режима инкогнито.</p></form></div>'}})();
 return{use,url,exportFile,importFile,settings,async forms(){await 0;
  F.vsync=()=>({title:'Синхронизация',nodraft:true,save:'Проверить и включить',v:{repo:sync?.repo||''},top:'<p class="mut">Нужен приватный репозиторий и токен GitHub с правом Contents: Read and write только на него. Данные уходят туда зашифрованными.</p><p class="mut"><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Создать токен на GitHub</a></p>',f:[{k:'repo',l:'Репозиторий',req:1,ph:'имя/rejoy-data',err:'Впиши имя репозитория'},{k:'token',l:'Токен',t:'password',req:1,err:'Вставь токен'}],ok:v=>{const s={repo:v.repo.replace(/^https:\/\/github\.com\//,'').replace(/\/$/,''),token:v.token};(async()=>{try{await check(s);const sha=(await list('',s))['vault.json'];if(sha){const o=JSON.parse(td.decode(await raw(sha,s)));try{await dec(dek,unpack(un(o.docs)))}catch{throw Error('Там уже лежит другой планер. На этом устройстве выбери при входе «Планер уже есть».')}}sync=s;lastSha=null;dirtyLocal=true;await persist();closeSheet();toast('Синхронизация включена');run()}catch(e){toast(e.status===401?'Токен не подошёл':e.message,null,9000)}})();return false}});
  F.vfile=()=>({title:'Данные из файла',nodraft:true,top:'<p class="mut">Записи из файла заменят такие же записи здесь. Остальное останется.</p><label class="b1">Выбрать файл<input type="file" class="vh" id="vf-in" accept=".json,application/json"></label>',after(){document.getElementById('vf-in').addEventListener('change',async e=>{e.stopPropagation();try{await importFile(e.target.files[0]);closeSheet();toast('Данные загружены')}catch(x){toast(x.message)}})}});
  F.vpass=()=>({title:'Новый логин и пароль',nodraft:true,save:'Сменить',f:[{k:'l',l:'Логин',req:1,err:'Впиши логин'},{k:'p',l:'Новый пароль, от 10 символов',t:'password',req:1,err:'Впиши пароль'},{k:'q',l:'Пароль ещё раз',t:'password'}],ok:v=>{if(v.p.length<10){toast('Нужно хотя бы 10 символов');return false}if(v.p!==v.q){toast('Пароли не совпали');return false}(async()=>{head=await makeHead(v.l,v.p,new Uint8Array(await cs.exportKey('raw',dek)));await persist();later();toast('Пароль изменён')})()}});
  A.lock=async()=>{await saving;location.hash='';location.reload()} }};
})();
window.VAULT=VAULT;
addEventListener('DOMContentLoaded',()=>VAULT.forms());
