'use strict';
/* ---------- small helpers ---------- */
const $=(s,r=document)=>r.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const r2=n=>Math.round((n+Number.EPSILON)*100)/100;
const num=n=>r2(n).toLocaleString('en-IN',{maximumFractionDigits:2});
const rs=n=>'₹'+num(n);
const parse=s=>{const t=String(s??'').replace(/[₹,\s]/g,'');return /^\d+(\.\d{1,2})?$/.test(t)?Number(t):NaN};
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const clone=o=>JSON.parse(JSON.stringify(o));
const sum=(a,f)=>r2(a.reduce((t,x)=>t+f(x),0));
const plural=(n,w,p)=>n+' '+(n===1?w:(p||w+'s'));

/* ---------- dates: always local YYYY-MM-DD strings ---------- */
const pad=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const D=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const today=()=>iso(new Date());
const addDays=(s,n)=>{const d=D(s);d.setDate(d.getDate()+n);return iso(d)};
const days=(a,b)=>Math.round((D(b)-D(a))/864e5);
const monthOn=(s,add,day)=>{const[y,m]=s.split('-').map(Number);const last=new Date(y,m+add,0).getDate();return iso(new Date(y,m-1+add,Math.min(day,last)))};
const isDate=s=>/^\d{4}-\d\d-\d\d$/.test(s||'')&&iso(D(s))===s;
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const LONG=['January','February','March','April','May','June','July','August','September','October','November','December'];
const dmy=s=>s.split('-').reverse().join('/');
const mon=s=>MON[+s.slice(5,7)-1]+(s.slice(0,4)===today().slice(0,4)?'':' '+s.slice(2,4));
const longMon=s=>LONG[+s.slice(5,7)-1]+' '+s.slice(0,4);

/* ---------- storage ---------- */
const KEY='hisaab.v1';
let storeOK=true;
const blank=()=>({v:1,loans:[],me:'',lang:'en',big:false,lastBackup:null,changed:0});
function valid(o){
  return o&&typeof o==='object'&&Array.isArray(o.loans)&&o.loans.every(l=>l&&typeof l.id==='string'&&/^[\w-]+$/.test(l.id)&&typeof l.name==='string'
    &&['interest','instalment'].includes(l.type)&&l.principal>0&&isDate(l.lentOn)&&isDate(l.firstDue)&&l.dueDay>=1&&l.dueDay<=31
    &&(l.type==='interest'||l.total>0)
    &&Array.isArray(l.amounts)&&l.amounts.length&&l.amounts.every(a=>a.amount>0&&typeof a.from==='string')
    &&Array.isArray(l.payments)&&l.payments.every(p=>p&&/^[\w-]+$/.test(p.id)&&p.amount>0&&isDate(p.date)&&['monthly','principal'].includes(p.kind))
    &&(!l.closedOn||isDate(l.closedOn))&&(!l.promise||isDate(l.promise.date)));
}
function load(){
  try{
    localStorage.setItem(KEY+'.t','1');localStorage.removeItem(KEY+'.t');
    const raw=localStorage.getItem(KEY);
    if(!raw)return blank();
    let o=null;try{o=JSON.parse(raw)}catch(e){}
    if(valid(o))return Object.assign(blank(),o);
    localStorage.setItem(KEY+'.damaged',raw); // never throw away what was there
  }catch(e){storeOK=false}
  return blank();
}
let S=load();
function save(){try{localStorage.setItem(KEY,JSON.stringify(S));storeOK=true}catch(e){storeOK=false}}
function commit(msg,fn,quiet){
  const before=JSON.stringify(S);
  fn();S.changed=(S.changed||0)+1;save();render();
  const undo=()=>{S=JSON.parse(before);save();const id=route().id;if(id&&!get(id))location.hash='#/people';render();toast('Undone')};
  if(!quiet)toast(msg,[['Undo',undo]]);
  return undo;
}
const get=id=>S.loans.find(l=>l.id===id);
/* one person can have several loans: these tell them apart */
const heads=a=>plural(new Set(a.map(x=>x.l.name.trim().toLowerCase())).size,'person','people');
const given=l=>rs(l.principal)+' given '+dmy(l.lentOn);
const twice=l=>S.loans.some(x=>x!==l&&x.id!==l.id&&!x.closedOn&&x.name.trim().toLowerCase()===l.name.trim().toLowerCase());

/* ---------- the money logic ----------
   Monthly payments always clear the oldest pending month first.
   interest   : same amount every month until principal is returned
   instalment : monthly amount until `total` is received            */
function amountAt(l,date){let a=l.amounts[0].amount;for(const x of[...l.amounts].sort((p,q)=>p.from<q.from?-1:1))if(x.from<=date)a=x.amount;return a}
function calc(l,horizon){
  const t=today(),until=horizon&&horizon>t?horizon:t;
  const monthly=l.payments.filter(p=>p.kind==='monthly'),princ=l.payments.filter(p=>p.kind==='principal').sort((a,b)=>a.date<b.date?-1:1);
  let pool=sum(monthly,p=>p.amount);const got=pool,returned=sum(princ,p=>p.amount);
  let stop=l.closedOn||null;
  if(!stop&&l.type==='interest'){let c=0;for(const p of princ){c=r2(c+p.amount);if(c>=l.principal){stop=p.date;break}}}
  const dues=[];let cum=0,waivedAll=0,next=null;
  for(let i=0;i<1200;i++){
    const date=i?monthOn(l.firstDue,i,l.dueDay):l.firstDue;
    if(stop&&date>stop&&pool<=0)break;
    if(date>until&&pool<=0&&next)break;
    let amount=amountAt(l,date);
    if(l.type==='instalment'){amount=Math.min(amount,r2(l.total-cum));if(amount<=0)break;cum=r2(cum+amount)}
    const waived=Math.min(amount,(l.waived||{})[date.slice(0,7)]||0);waivedAll=r2(waivedAll+waived);
    const need=r2(amount-waived),paid=Math.min(pool,need);pool=r2(pool-paid);
    const left=r2(need-paid);
    let st=left<=0?(need>0?'paid':'off'):l.closedOn?'off':paid>0?'part':date<t?'late':date===t?'today':'soon';
    const d={date,amount,waived,need,paid,left,st};
    dues.push(d);
    if(date>t&&left>0&&!next&&!l.closedOn)next=d;
  }
  const open=l.closedOn?[]:dues.filter(d=>d.left>0&&d.date<=t);
  const pending=sum(open,d=>d.left);
  const principalLeft=l.type==='interest'?Math.max(0,r2(l.principal-returned)):0;
  const balance=l.closedOn?0:l.type==='interest'?r2(principalLeft+pending):Math.max(0,r2(l.total-got-(Object.values(l.waived||{}).reduce((a,b)=>a+b,0))));
  return{dues,open,pending,next,got,returned,principalLeft,balance,advance:pool,
    late:open.length?days(open[0].date,t):0,part:open.some(d=>d.paid>0),done:!l.closedOn&&balance<=0};
}
function status(l,c){
  if(l.closedOn)return['green','Closed'];
  if(c.done)return['green','All received'];
  if(c.pending>0){
    if(c.late>0)return[c.part&&c.open.length===1?'amber':'red',(c.part&&c.open.length===1?'Partly paid, ':'')+plural(c.late,'day')+' late'];
    return['amber',c.part?'Partly paid, due today':'Due today'];
  }
  if(c.next){const n=days(today(),c.next.date);return n<=7?['','Due '+(n===1?'tomorrow':'in '+n+' days')]:['green','Up to date']}
  return['green','Up to date'];
}
const pendText=c=>c.open.map(d=>esc(mon(d.date))+' '+rs(d.left)+(d.paid>0?' (rest of '+rs(d.need)+')':'')).join(', ');

/* ---------- icons ---------- */
const P={home:'M3 11l9-8 9 8M5 10v10h14V10',cal:'M4 6h16v15H4zM4 11h16M8 3v5M16 3v5',people:'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-7 7-7s7 3 7 7M16 3.5a4 4 0 010 7M18 14c2.500 1 4 3.500 4 7',
 gear:'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.500v5M8 14.500v5',plus:'M12 5v14M5 12h14',x:'M6 6l12 12M18 6L6 18',call:'M5 3h4l2 5-2.500 2a12 12 0 005.500 5.500L16 13l5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z',
 chat:'M21 12a8.500 8.500 0 01-12.600 7.400L3 21l1.600-5.200A8.500 8.500 0 1121 12z',back:'M15 5l-7 7 7 7',fwd:'M9 5l7 7-7 7',ok:'M5 13l4 4L19 7'};
const ic=n=>`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;

/* ---------- messages ---------- */
const phone=p=>{let d=String(p||'').replace(/\D/g,'').replace(/^0+/,'');return d.length===10?'91'+d:d};
function remindText(l){
  const c=calc(l),d=c.open[0]||c.next;if(!d)return'';
  const amt=rs(c.pending>0?c.pending:d.left),sig=S.me?'\n- '+S.me:'',when=dmy(d.date),late=c.pending>0&&c.late>0;
  if(S.lang==='hi')return`नमस्ते ${l.name} जी, ${late?`${when} से ${amt} बाकी है। कृपया जल्द भेज दें।`:`${when} को ${amt} देय है। कृपया समय पर भेज दें।`} धन्यवाद।${sig}`;
  if(S.lang==='gu')return`નમસ્તે ${l.name}, ${late?`${when} થી ${amt} બાકી છે. કૃપા કરીને જલ્દી ચૂકવી આપશો.`:`${when} ના રોજ ${amt} ચૂકવવાના છે. કૃપા કરીને સમયસર ચૂકવી આપશો.`} આભાર.${sig}`;
  return`Namaste ${l.name}, ${late?`${amt} is pending since ${when}. Please send it when you can.`:`${amt} is due on ${when}. Please send it on time.`} Thank you.${sig}`;
}
const wa=(l,text)=>`https://wa.me/${phone(l.phone)}?text=${encodeURIComponent(text)}`;
function receiptText(l,p){
  const c=calc(l),bal=l.type==='interest'?(p.kind==='principal'?`Principal left: ${rs(c.principalLeft)}`:c.pending>0?`Monthly amount pending: ${rs(c.pending)}`:'No monthly amount pending'):`Balance left: ${rs(c.balance)}`;
  return`Received ${rs(p.amount)} from ${l.name} on ${dmy(p.date)} (${p.mode||'Cash'}${p.kind==='principal'?', principal':''}).\n${bal}.\nThank you.${S.me?'\n- '+S.me:''}`;
}
function statementText(l){
  const c=calc(l),pays=[...l.payments].sort((a,b)=>a.date<b.date?-1:1),show=pays.slice(-24);
  return[`Account of ${l.name} as on ${dmy(today())}`,`Amount given: ${rs(l.principal)} on ${dmy(l.lentOn)}`,
    l.type==='interest'?`Monthly amount: ${rs(amountAt(l,today()))}`:`Instalment: ${rs(amountAt(l,today()))} a month, total ${rs(l.total)}`,'',
    pays.length>show.length?`Last ${show.length} payments:`:'Payments received:',...(show.length?show.map(p=>`${dmy(p.date)}  ${rs(p.amount)}${p.kind==='principal'?' (principal)':''}`):['None yet']),'',
    l.closedOn?`Account closed on ${dmy(l.closedOn)}.`:`Pending now: ${rs(c.pending)}`,
    ...(l.closedOn?[]:[l.type==='interest'?`Principal left: ${rs(c.principalLeft)}`:`Balance left: ${rs(c.balance)}`])].join('\n');
}

/* ---------- navigation ---------- */
const TABS=[['today','Today','home'],['month','Month','cal'],['people','People','people'],['more','Settings','gear']];
function route(){const[,p,id]=location.hash.split('/');return p==='p'?{p:'p',id}:{p:TABS.some(t=>t[0]===p)?p:'today'}}
let ym=today().slice(0,7),filter='open',q='';

function render(){
  document.documentElement.classList.toggle('big',!!S.big);
  const r=route(),L=S.loans.map(l=>({l,c:calc(l)}));
  const chase=L.filter(x=>isChase(x)).length;
  const nav=`<nav aria-label="Main">${TABS.map(([k,n,i])=>`<a href="#/${k}" ${r.p===k||(r.p==='p'&&k==='people')?'aria-current="page"':''}>${ic(i)}<span>${n}</span>${k==='today'&&chase?`<b aria-label="${chase} to collect">${chase}</b>`:''}</a>`).join('')}</nav>`;
  $('#bar').innerHTML=`<div class="logo"><span class="mark" aria-hidden="true">₹</span><span>Hisaab<small>by FundVaani</small></span></div>${nav}<button class="btn mint" data-act="add" aria-label="Add person">${ic('plus')}Add</button>`;
  document.title=(chase?`(${chase}) `:'')+'Hisaab';
  let h='';
  if(!storeOK)h+=`<div class="note bad"><p><b>Nothing is being saved.</b> This browser is blocking storage. Open this file in Chrome or Safari, not in a preview or private window.</p></div>`;
  if(L.some(x=>x.l.demo))h+=`<div class="note"><p>You are looking at example people.</p><button class="btn" data-act="clearDemo">Remove examples</button></div>`;
  else if(L.length&&S.changed>=10&&(!S.lastBackup||days(S.lastBackup,today())>=14))
    h+=`<div class="note"><p><b>Take a backup.</b> ${S.lastBackup?'The last one was on '+dmy(S.lastBackup)+'.':'The records are only on this device.'}</p><button class="btn" data-act="backup">Save backup</button></div>`;
  $('#app').innerHTML=h+(r.p==='p'?vPerson(r.id):{today:vToday,month:vMonth,people:vPeople,more:vMore}[r.p](L));
}
const isChase=({l,c})=>!l.closedOn&&c.pending>0&&!(l.promise&&l.promise.date>today());

/* ---------- views ---------- */
const contact=l=>phone(l.phone)?`<div class="duo"><a class="btn" href="tel:+${phone(l.phone)}" aria-label="Call ${esc(l.name)}">${ic('call')}Call</a><a class="btn wa" target="_blank" rel="noopener" href="${esc(wa(l,remindText(l)))}" aria-label="Send WhatsApp reminder to ${esc(l.name)}">WhatsApp</a></div>`:'';
function strip(c,n=6){
  const past=c.dues.filter(d=>d.date<=today()||d.paid>0).slice(-n);if(!past.length)return'';
  const word={paid:'paid',part:'partly paid',late:'not paid',today:'due today',soon:'not due yet',off:'let go'};
  return`<ul class="strip">${past.map(d=>`<li class="${d.st}" aria-label="${longMon(d.date)}: ${word[d.st]}"><span class="box"><i style="height:${d.need?Math.round(d.paid/d.need*100):0}%"></i></span>${MON[+d.date.slice(5,7)-1]}</li>`).join('')}</ul>`;
}
function promiseLine(l){
  if(!l.promise)return'';
  const late=l.promise.date<today(),n=l.promise.note?' "'+esc(l.promise.note)+'"':'';
  return`<p class="small ${late?'t-red':''}" style="margin-top:6px">${late?'Promised for '+dmy(l.promise.date)+', not received.':l.promise.date===today()?'Promised to pay today.':'Promised to pay on '+dmy(l.promise.date)+'.'}${n}</p>`;
}
function card({l,c}){
  const[k,t]=status(l,c),amt=c.pending>0?c.pending:c.next?c.next.left:c.balance;
  return`<article class="card"><div class="row" style="align-items:flex-start"><div class="grow"><a class="name" href="#/p/${l.id}">${esc(l.name)}</a><span class="tag ${k}">${t}</span></div><div class="amt">${rs(amt)}</div></div>
  <p class="small" style="margin-top:8px">${given(l)}</p><p class="small soft">${c.pending>0?'Pending: '+pendText(c):c.next?'For '+dmy(c.next.date):''}</p>${promiseLine(l)}
  <div class="acts"><button class="btn main" data-act="pay" data-id="${l.id}">${ic('ok')}Money received</button>${contact(l)}<a class="btn" style="border-color:transparent;min-height:48px" href="#/p/${l.id}">See full account</a></div></article>`;
}
const section=(t,s,a,f=card)=>a.length?`<h2>${t} <small>${s}</small></h2><div class="cards">${a.map(f).join('')}</div>`:'';

function vToday(L){
  if(!L.length)return`<div class="card hero empty"><h1>Your lending book, <span style="color:var(--mint)">made simple.</span></h1><p class="soft" style="margin-top:10px">Add each person who took money. This page then tells you whom to collect from, and how much.</p>
    <button class="btn mint" data-act="add">${ic('plus')}Add person</button><br><button class="btn" data-act="demo">See it with examples</button><br><button class="btn" data-act="restore">I have a backup file</button></div>`;
  const t=today(),A=L.filter(x=>!x.l.closedOn),now=t.slice(0,7);
  const md=S.loans.map(l=>calc(l,monthOn(t,0,31)).dues.find(d=>d.date.slice(0,7)===now)).filter(d=>d&&d.st!=='off');
  const due=sum(md,d=>d.need),got=sum(md,d=>d.paid);
  const old=sum(A.filter(isChase),x=>sum(x.c.open.filter(d=>d.date.slice(0,7)<now),d=>d.left));
  const chase=A.filter(isChase).sort((a,b)=>b.c.late-a.c.late);
  const later=A.filter(x=>x.c.pending>0&&!isChase(x)).sort((a,b)=>a.l.promise.date<b.l.promise.date?-1:1);
  const soon=A.filter(x=>!x.c.pending&&!x.c.done&&x.c.next&&days(t,x.c.next.date)<=7).sort((a,b)=>a.c.next.date<b.c.next.date?-1:1);
  const done=A.filter(x=>x.c.done);
  return`<section class="card hero"><p class="eyebrow">To collect now</p><p class="big-amt">${rs(sum(chase,x=>x.c.pending))}</p><p class="soft">${chase.length?'from '+heads(chase):'Nobody to collect from today'}${old>0?', includes older months':''}</p>
    <div class="meter" role="img" aria-label="${due?Math.round(got/due*100):0} percent of this month received"><i style="width:${due?got/due*100:0}%"></i></div>
    <p>${LONG[+t.slice(5,7)-1]}: ${rs(got)} received out of ${rs(due)}</p>${'speechSynthesis' in window?'<button class="btn" style="margin-top:16px;width:100%;max-width:340px" data-act="speak">Read this to me</button>':''}</section>
    ${section('Collect now',heads(chase)+', '+rs(sum(chase,x=>x.c.pending)),chase)}
    ${chase.length?'':`<div class="card empty" style="margin-top:16px"><b>Nobody to chase today.</b><p class="soft">${soon.length?'The next collections are below.':'No collection falls due in the next 7 days.'}</p></div>`}
    ${section('Promised for later','they gave a date',later)}
    ${section('Coming up','next 7 days',soon)}
    ${section('Everything received','ready to close',done,({l})=>`<article class="card row wrap"><a class="name grow" href="#/p/${l.id}">${esc(l.name)}</a><button class="btn main" data-act="close" data-id="${l.id}">Close account</button></article>`)}`;
}

function vMonth(){
  const first=ym+'-01',end=monthOn(first,0,31),X={paid:['green','Paid'],part:['amber','Partly paid'],late:['red','Not paid'],today:['amber','Due today'],soon:['','Not due yet'],off:['','Let go']};
  const rows=S.loans.map(l=>({l,d:calc(l,end).dues.find(d=>d.date.slice(0,7)===ym)})).filter(x=>x.d);
  const ord={late:0,part:1,today:2,soon:3,paid:4,off:5};rows.sort((a,b)=>ord[a.d.st]-ord[b.d.st]||(a.d.date<b.d.date?-1:1));
  const live=rows.filter(x=>x.d.st!=='off'),due=sum(live,x=>x.d.need),got=sum(live,x=>x.d.paid);
  const cash=S.loans.flatMap(l=>l.payments).filter(p=>p.date.slice(0,7)===ym);
  return`<div class="row" style="justify-content:space-between;margin-bottom:14px"><button class="btn sq" data-act="mv" data-n="-1" aria-label="Previous month">${ic('back')}</button><h1>${longMon(first)}</h1><button class="btn sq" data-act="mv" data-n="1" aria-label="Next month">${ic('fwd')}</button></div>
  <dl class="card facts"><div><dt>Due for this month</dt><dd>${rs(due)}</dd></div><div><dt>Received for it</dt><dd class="t-green">${rs(got)}</dd></div><div><dt>Left</dt><dd class="${due-got>0?'t-red':''}">${rs(due-got)}</dd></div><div><dt>All money that came in</dt><dd>${rs(sum(cash,p=>p.amount))}</dd></div></dl>
  ${rows.length?`<h2>Check list <small>${live.filter(x=>x.d.st==='paid').length} of ${live.length} fully paid</small></h2><ul class="list">${rows.map(({l,d})=>`<li><a class="line" href="#/p/${l.id}"><div class="grow"><b>${esc(l.name)}</b><div class="small soft">Due ${dmy(d.date)}${twice(l)?'<br>'+given(l):''}</div></div><div class="right"><span class="tag ${X[d.st][0]}">${X[d.st][1]}</span><div class="small">${d.st==='part'?rs(d.paid)+' of '+rs(d.need):rs(d.st==='off'?d.amount:d.need)}</div></div></a></li>`).join('')}</ul>`:'<div class="card empty" style="margin-top:16px">No collection falls in this month.</div>'}`;
}

function peopleList(L){
  const F={open:x=>!x.l.closedOn,late:x=>x.c.pending>0&&x.c.late>0,part:x=>x.c.part&&!x.l.closedOn,closed:x=>!!x.l.closedOn};
  const a=L.filter(F[filter]).filter(x=>(x.l.name+' '+(x.l.phone||'')+' '+(x.l.note||'')).toLowerCase().includes(q.trim().toLowerCase())).sort((a,b)=>a.l.name.localeCompare(b.l.name));
  if(!a.length)return'<div class="card empty">Nobody here.</div>';
  return`<ul class="list">${a.map(({l,c})=>{const[k,t]=status(l,c);return`<li><a class="line" href="#/p/${l.id}"><div class="grow"><b>${esc(l.name)}</b><div class="small soft">${given(l)}, ${rs(amountAt(l,today()))} a month</div></div><div class="right"><b>${l.closedOn?rs(sum(l.payments,p=>p.amount)):rs(c.balance)}</b><div class="small soft">${l.closedOn?'received':'to come back'}</div><span class="tag ${k}">${t}</span></div></a></li>`}).join('')}</ul>`;
}
function vPeople(L){
  const A=L.filter(x=>!x.l.closedOn);
  return`<section class="card hero"><p class="soft">Still to come back from ${plural(A.length,'account')}</p><p class="big-amt">${rs(sum(A,x=>x.c.balance))}</p></section>
  <div style="margin:16px 0 12px"><input type="search" id="q" placeholder="Search name or phone" aria-label="Search" value="${esc(q)}"></div>
  <div class="row wrap" style="margin-bottom:14px">${[['open','Active'],['late','Late'],['part','Partly paid'],['closed','Closed']].map(([k,n])=>`<button class="chip" data-act="filter" data-k="${k}" aria-pressed="${filter===k}">${n}</button>`).join('')}</div><div id="plist">${peopleList(L)}</div>`;
}

function vPerson(id){
  const l=get(id);if(!l)return'<div class="card empty"><h1>Not found</h1><a class="btn" href="#/people">See all people</a></div>';
  const c=calc(l),[k,t]=status(l,c),pays=[...l.payments].sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:0);
  const X={paid:['green','Paid'],part:['amber','Partly paid'],late:['red','Not paid'],today:['amber','Due today'],soon:['','Next'],off:['','Let go']};
  const dues=[...c.dues].reverse(),all=vPerson.all===id,show=all?dues:dues.slice(0,6);
  return`<a class="row" href="#/people" style="text-decoration:none;font-weight:700;min-height:44px;width:max-content">${ic('back')}All people</a>
  <section class="card"><div class="row wrap" style="justify-content:space-between"><h1>${esc(l.name)}</h1><span class="tag ${k}">${t}</span></div>
   ${l.closedOn?`<p style="margin-top:10px">Closed on ${dmy(l.closedOn)}. ${rs(sum(l.payments,p=>p.amount))} received in total${l.writtenOff?', '+rs(l.writtenOff)+' let go':''}.</p>`:
   `<p class="soft" style="margin-top:10px">${c.pending>0?'Pending now':c.next?'Next collection, '+dmy(c.next.date):'Balance'}</p><p class="big-amt ${c.pending>0?'t-red':''}">${rs(c.pending||(c.next?c.next.left:c.balance))}</p>${c.pending>0?`<p class="small soft">${pendText(c)}</p>`:''}${promiseLine(l)}`}
   ${strip(c)}
   ${l.closedOn?`<div class="row wrap" style="margin-top:16px"><button class="btn" data-act="reopen" data-id="${id}">Open again</button></div>`:`<div class="acts"><button class="btn main" data-act="${c.done?'close':'pay'}" data-id="${id}">${ic('ok')}${c.done?'Close account':'Money received'}</button>${c.done?'':contact(l)}</div>
   ${c.pending>0?`<button class="btn" style="width:100%;margin-top:10px" data-act="promise" data-id="${id}">${l.promise?'Change promised date':'They promised a date'}</button>`:''}`}</section>
  <div class="split"><div>
   <h2>Months</h2>${dues.length?`<ul class="list">${show.map(d=>`<li><${d.left>0&&!l.closedOn||d.waived?'button':'div'} class="line" ${d.left>0&&!l.closedOn||d.waived?`data-act="due" data-id="${id}" data-m="${d.date.slice(0,7)}"`:''}><div class="grow"><b>${longMon(d.date)}</b><div class="small soft">Due ${dmy(d.date)}${d.waived&&d.need?', '+rs(d.waived)+' let go':''}</div></div><div class="right"><span class="tag ${X[d.st][0]}">${d.st==='soon'&&d!==c.next?'Later':X[d.st][1]}</span><div class="small">${d.st==='part'?rs(d.paid)+' of '+rs(d.need)+'<br>'+rs(d.left)+' left':rs(d.need||d.amount)}</div></div></${d.left>0&&!l.closedOn||d.waived?'button':'div'}></li>`).join('')}</ul>${dues.length>6&&!all?`<button class="btn" style="margin-top:10px" data-act="allDues" data-id="${id}">Show all ${dues.length} months</button>`:''}`:'<div class="card soft">No months yet.</div>'}
   <h2>Money received <small>${rs(sum(l.payments,p=>p.amount))}</small></h2>${pays.length?`<ul class="list">${pays.map(p=>`<li><button class="line" data-act="payopt" data-id="${id}" data-pid="${p.id}"><div class="grow"><b>${rs(p.amount)}</b>${p.kind==='principal'?' <span class="tag">Principal</span>':''}<div class="small soft">${esc(p.mode||'Cash')}${p.note?', '+esc(p.note):''}</div></div><div class="right soft">${dmy(p.date)}</div></button></li>`).join('')}</ul>`:'<div class="card soft">Nothing received yet.</div>'}
  </div><div>
   <h2>Account</h2><dl class="card facts"><div><dt>Money given</dt><dd>${rs(l.principal)}</dd></div><div><dt>Given on</dt><dd>${dmy(l.lentOn)}</dd></div><div><dt>Every month</dt><dd>${rs(amountAt(l,today()))}</dd></div><div><dt>Collection day</dt><dd>${l.dueDay}${['th','st','nd','rd'][l.dueDay%10>3||~~(l.dueDay/10)===1?0:l.dueDay%10]}</dd></div>
   ${l.type==='interest'?`<div><dt>Principal left</dt><dd>${rs(l.closedOn?0:c.principalLeft)}</dd></div>`:`<div><dt>Total to receive</dt><dd>${rs(l.total)}</dd></div><div><dt>Balance left</dt><dd>${rs(c.balance)}</dd></div>`}
   <div><dt>Type</dt><dd>${l.type==='interest'?'Interest every month':'Instalments'}</dd></div>${l.phone?`<div><dt>Phone</dt><dd>${esc(l.phone)}</dd></div>`:''}${l.note?`<div style="grid-column:1/-1"><dt>Note</dt><dd style="font-weight:400">${esc(l.note)}</dd></div>`:''}</dl>
   <div style="display:grid;gap:10px;margin-top:14px">${l.closedOn?'':`<button class="btn" data-act="calendar" data-id="${id}">Set phone reminder</button>`}<button class="btn" data-act="statement" data-id="${id}">Share account details</button>${l.closedOn?'':`<button class="btn" data-act="edit" data-id="${id}">Edit details</button>${c.done?'':`<button class="btn" data-act="close" data-id="${id}">Settle and close</button>`}`}<button class="btn red" data-act="del" data-id="${id}">Delete</button></div>
  </div></div>`;
}

function vMore(L){
  const canShare=!!navigator.canShare;
  return`<h1>Settings</h1>
  <h2>Backup</h2><div class="card"><p>The records are kept only on this device, in this browser. Clearing browser data or losing the phone will remove them, so keep a backup file somewhere else.</p><p class="soft small" style="margin-top:6px">${S.lastBackup?'Last backup: '+dmy(S.lastBackup):'No backup taken yet'}</p>
   <div class="row wrap" style="margin-top:14px"><button class="btn main" data-act="backup">Save backup file</button>${canShare?'<button class="btn" data-act="shareBackup">Send backup to someone</button>':''}<button class="btn" data-act="restore">Restore from file</button><button class="btn" data-act="csv">Download for Excel</button></div></div>
  <h2>Reminders</h2><div class="card"><p>Put every active person's collection day into this phone's calendar. The calendar will then ring even when this page is closed.</p><button class="btn" style="margin-top:14px" data-act="icsAll" ${L.some(x=>!x.l.closedOn)?'':'disabled'}>Add all to calendar</button>
   <div class="field"><label for="me">Your name, for WhatsApp messages</label><input type="text" id="me" value="${esc(S.me)}" maxlength="60" autocomplete="name"></div>
   <div class="field"><label for="lang">Language of WhatsApp reminders</label><select id="lang">${[['en','English'],['gu','ગુજરાતી'],['hi','हिन्दी']].map(([k,n])=>`<option value="${k}" ${S.lang===k?'selected':''}>${n}</option>`).join('')}</select></div></div>
  <h2>Display</h2><div class="card"><button class="chip" data-act="big" aria-pressed="${!!S.big}">Bigger text</button></div>`;
}

/* ---------- toast + dialog ---------- */
let tt;
function toast(msg,acts=[]){
  const el=$('#toast');clearTimeout(tt);el.innerHTML='';
  const s=document.createElement('span');s.textContent=msg;el.append(s);
  acts.forEach(([n,f])=>{const b=document.createElement('button');b.textContent=n;b.onclick=()=>{el.hidden=true;f()};el.append(b)});
  el.hidden=false;tt=setTimeout(()=>el.hidden=true,acts.length?9000:4000);
}
const dlg=$('#dlg');
function sheet(title,body,foot,onSubmit){
  dlg.innerHTML=`<form novalidate><div class="dh"><h2 id="dlgT">${title}</h2><button type="button" data-act="x" aria-label="Close">${ic('x')}</button></div><div class="db">${body}<p class="err" role="alert" hidden></p></div>${foot?`<div class="df">${foot}</div>`:''}</form>`;
  const f=$('form',dlg);f.onsubmit=e=>{e.preventDefault();if(onSubmit)onSubmit(f)};
  if(!dlg.open)dlg.showModal();dlg.scrollTop=0;showDates();return f;
}
const shut=()=>{if(dlg.open)dlg.close()};
function fail(f,name,msg){
  const e=$('.err',f);e.textContent=msg;e.hidden=false;
  f.querySelectorAll('[aria-invalid]').forEach(x=>x.removeAttribute('aria-invalid'));
  const x=name&&f.elements[name],dt=x&&x.closest&&x.closest('details');if(dt)dt.open=true;if(x&&x.setAttribute){x.setAttribute('aria-invalid','true');x.focus()}
  e.scrollIntoView({block:'nearest'});return false;
}
/* a warning lets the same values through on the second press */
function warn(f,key,msg){if(f.dataset.ok===key)return true;f.dataset.ok=key;fail(f,null,msg+' Press the button again to save anyway.');return false}
const money=(name,label,val,hint='')=>`<div class="field"><label for="f_${name}">${label}</label><input class="money" type="text" inputmode="decimal" autocomplete="off" id="f_${name}" name="${name}" placeholder="₹" value="${val?num(val):''}">${hint?`<p class="hint">${hint}</p>`:''}</div>`;
const dateF=(name,label,val,hint='',max='')=>`<div class="field"><label for="f_${name}">${label}</label><div class="date"><input type="date" id="f_${name}" name="${name}" value="${val||''}" ${max?`max="${max}"`:''}><span aria-hidden="true"></span>${ic('cal')}</div>${hint?`<p class="hint">${hint}</p>`:''}</div>`;
const textF=(name,label,val,type='text',x='')=>`<div class="field"><label for="f_${name}">${label}</label><input type="${type}" id="f_${name}" name="${name}" value="${esc(val||'')}" ${x}></div>`;
const radio=(name,opts,sel,h)=>`<div class="pick ${h?'h':''}">${opts.map(([v,n,s])=>`<label><input type="radio" name="${name}" value="${v}" ${v===sel?'checked':''}>${n}${s?`<span>${s}</span>`:''}</label>`).join('')}</div>`;

const showDates=()=>dlg.querySelectorAll('.date').forEach(b=>{const v=$('input',b).value,s=$('span',b);s.textContent=v?dmy(v):'DD/MM/YYYY';s.className=v?'':'soft'});
dlg.addEventListener('input',showDates);dlg.addEventListener('change',showDates);
const openPicker=e=>{if(e.target.type!=='date'||!e.target.showPicker)return;if(e.type==='click'){if(matchMedia('(pointer:coarse)').matches)return}else{if(['Tab','Escape','Shift'].includes(e.key))return;e.preventDefault()}try{e.target.showPicker()}catch(x){}};
dlg.addEventListener('click',openPicker);dlg.addEventListener('keydown',openPicker);

/* ---------- add / edit person ---------- */
function openLoan(l){
  const t=today(),cur=l?amountAt(l,l.firstDue>t?l.firstDue:t):0;
  const f=sheet(l?'Edit details':'Add person',`
   ${textF('name','Name',l&&l.name,'text','maxlength="80" autocomplete="off"')}
   ${textF('phone','Mobile number (optional)',l&&l.phone,'tel','maxlength="20" autocomplete="off"')}
   ${money('principal','Money given',l&&l.principal)}${dateF('lentOn','Given on',l?l.lentOn:t,'',t)}
   ${l?'':`<fieldset class="field"><legend class="lab">How will it come back?</legend>${radio('type',[['interest','Interest every month','The full amount comes back later'],['instalment','Instalments','A part comes back every month until finished']],'interest')}</fieldset>`}
   ${money('monthly','To collect every month',cur)}
   <fieldset class="field" id="when" hidden><legend class="lab">Use the new monthly amount</legend>${radio('apply',[['next','From the next collection','Older months stay as they are'],['all','For all months','The old amount was a mistake']],'next')}</fieldset>
   <div id="tot">${money('total','Total to receive',l&&l.total,'Money given plus any interest.')}</div>
   ${l?'':`<fieldset class="field" id="old" hidden><legend class="lab">Are the older months already paid?</legend>${radio('old',[['yes','Yes, all paid till now'],['no','No, some months are pending']],'yes')}</fieldset>`}
   <p class="preview" id="pv" hidden></p>
   <details class="field"><summary>More details (optional)</summary>${dateF('firstDue','First collection to track',l&&l.firstDue,'Months before this date count as already settled. Pick an older date if older months are still unpaid.')}
   ${textF('note','Note',l&&l.note,'text','maxlength="300"')}</details>`,
   `<button class="btn main">${l?'Save changes':'Add person'}</button>`,submit);
  const E=f.elements,type=()=>l?l.type:E.type.value;
  let touchedDue=!!l,touchedTot=!!l;
  const autoDue=()=>{if(touchedDue||!isDate(E.lentOn.value))return;const s=E.lentOn.value,day=+s.slice(8);let i=1;if(E.old.value==='yes')while(monthOn(s,i,day)<t&&i<1200)i++;E.firstDue.value=monthOn(s,i,day)};
  const upd=e=>{
    const n=e&&e.target.name;
    if(n==='firstDue')touchedDue=true;if(n==='total')touchedTot=true;if(n==='lentOn'||n==='old')autoDue();
    if(!l){const o=!touchedDue&&isDate(E.lentOn.value)&&monthOn(E.lentOn.value,1,+E.lentOn.value.slice(8))<t;$('#old',f).hidden=!o;$('label[for=f_total]',f).textContent=o&&E.old.value==='yes'?'Total still to come back':'Total to receive'}
    if(!touchedTot&&(n==='principal'||n==='type')){const p=parse(E.principal.value);E.total.value=p>0?num(p):''}
    $('#tot',f).hidden=type()!=='instalment';
    if(l)$('#when',f).hidden=!(parse(E.monthly.value)>0&&parse(E.monthly.value)!==cur);
    const m=parse(E.monthly.value),T=parse(E.total.value),pv=$('#pv',f);let s='';
    if(m>0&&isDate(E.firstDue.value)){const day=dueDay();
      if(type()==='interest')s=`${rs(m)} every month, starting ${dmy(E.firstDue.value)}.`;
      else if(T>0&&!l){const c=Math.ceil(r2(T/m)),last=r2(T-m*(c-1));s=`${plural(c,'collection')}, from ${dmy(E.firstDue.value)} to ${dmy(monthOn(E.firstDue.value,c-1,day))}.${last!==m?' The last one is '+rs(last)+'.':''}`}}
    pv.hidden=!s;pv.textContent=s;showDates();
  };
  /* money given on the 31st should stay on the last day of each month */
  const dueDay=()=>{const d=E.firstDue.value,g=+E.lentOn.value.slice(8),x=+d.slice(8);if(l&&d===l.firstDue)return l.dueDay;return monthOn(d,0,31)===d&&g>x?g:x};
  f.oninput=upd;f.onchange=upd;autoDue();upd();
  function submit(){
    const name=E.name.value.trim(),ph=E.phone.value.trim(),principal=parse(E.principal.value),monthly=parse(E.monthly.value),total=parse(E.total.value),ty=type();
    if(!name)return fail(f,'name','Write the name.');
    if(ph&&(phone(ph).length<11||phone(ph).length>15))return fail(f,'phone','Check the mobile number. It should have 10 digits.');
    if(!(principal>0))return fail(f,'principal','Write how much money was given.');
    if(!isDate(E.lentOn.value)||E.lentOn.value>t)return fail(f,'lentOn','Pick the date the money was given. It cannot be in the future.');
    if(!(monthly>0))return fail(f,'monthly','Write how much to collect every month.');
    if(!isDate(E.firstDue.value)||E.firstDue.value<E.lentOn.value)return fail(f,'firstDue','The first collection cannot be before the money was given.');
    if(ty==='instalment'){if(!(total>0))return fail(f,'total','Write the total to receive.');
      if(monthly>total)return fail(f,'monthly','The monthly amount is more than the total to receive.');
      if(l){const min=r2(sum(l.payments,p=>p.amount)+Object.values(l.waived||{}).reduce((a,b)=>a+b,0));if(total<min)return fail(f,'total',`${rs(min)} is already received or let go, so the total cannot be less.`)}}
    else if(monthly>principal&&!warn(f,'m'+monthly+'/'+principal,'The monthly interest is more than the money given.'))return;
    if(l&&ty==='interest'&&principal<calc(l).returned)return fail(f,'principal',`${rs(calc(l).returned)} of principal is already returned.`);
    if(l&&l.payments.some(p=>p.date<E.lentOn.value))return fail(f,'lentOn','A payment was recorded before this date.');
    if(!l&&S.loans.some(x=>!x.closedOn&&x.name.trim().toLowerCase()===name.toLowerCase())&&!warn(f,'dup'+name,`${name} already has an account. This will be a second one.`))return;
    const base={name,phone:ph,principal,lentOn:E.lentOn.value,firstDue:E.firstDue.value,dueDay:dueDay(),note:E.note.value.trim()};
    if(ty==='instalment')base.total=total;
    shut();
    if(l)commit('Changes saved',()=>{const o=get(l.id);Object.assign(o,base);if(monthly!==cur){if(E.apply.value==='all')o.amounts=[{from:'0',amount:monthly}];else{o.amounts=o.amounts.filter(a=>a.from<t);if(!o.amounts.length)o.amounts=[{from:'0',amount:cur}];o.amounts.push({from:t,amount:monthly})}}});
    else{const id=uid();commit(name+' added',()=>S.loans.push({id,type:ty,...base,amounts:[{from:'0',amount:monthly}],payments:[],waived:{},promise:null,closedOn:null,created:t}));
      location.hash='#/p/'+id;if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{})}
  }
}

/* ---------- money received ---------- */
function openPay(l,p){
  const t=today(),base=clone(l);if(p)base.payments=base.payments.filter(x=>x.id!==p.id);
  const c=calc(base),one=c.open[0]||c.next,int=l.type==='interest';
  const def=p?p.amount:c.pending>0?c.pending:one?one.left:0;
  const chips=[];if(c.pending>0)chips.push(['All pending',c.pending]);if(one&&one.left!==c.pending)chips.push([mon(one.date),one.left]);
  if(!int&&c.balance>0&&c.balance!==c.pending)chips.push(['Full balance',c.balance]);
  const f=sheet(p?'Edit payment':'Received from '+esc(l.name),`<p class="preview">${given(l)}</p>
   ${int?`<fieldset class="field"><legend class="lab">What was paid?</legend>${radio('kind',[['monthly','Monthly amount'],['principal','Principal']],p?p.kind:'monthly',true)}</fieldset>`:''}
   ${money('amount','Amount',def)}
   <div class="row wrap" id="chips" style="margin-top:10px">${chips.map(([n,a])=>`<button type="button" class="chip" data-fill="${a}">${n} ${rs(a)}</button>`).join('')}</div>
   <p class="preview" id="pv" aria-live="polite"></p>
   <div id="newm" hidden>${money('newMonthly','Monthly amount after this',amountAt(l,t),'Change it if less interest is due now.')}</div>
   <div id="prom" hidden>${dateF('promise','Rest promised on (optional)','','You will be reminded here on that day.')}</div>
   ${dateF('date','Received on',p?p.date:t,'',t)}
   <details class="field" ${p?'open':''}><summary>Cash, UPI or note (optional)</summary><fieldset class="field"><legend class="lab">Paid by</legend>${radio('mode',['Cash','UPI','Bank','Cheque'].map(x=>[x,x]),p?p.mode||'Cash':'Cash',true)}</fieldset>
   ${textF('note','Note',p&&p.note,'text','maxlength="200"')}</details>`,`<button class="btn main">Save</button>`,submit);
  const E=f.elements,kind=()=>int?E.kind.value:'monthly';let first=true;
  const upd=e=>{
    if(e&&e.target.name==='kind'&&!p){E.amount.value=kind()==='principal'?'':num(def)}
    const a=parse(E.amount.value),pr=kind()==='principal',pv=$('#pv',f);$('#chips',f).hidden=pr;
    let s='',left=0;
    if(a>0){
      if(pr){left=r2(c.principalLeft-a);s=left<0?`Only ${rs(c.principalLeft)} of principal is left.`:left?`${rs(left)} of principal will be left.`:'All principal will be back.'}
      else{const n=clone(base);n.payments.push({id:'x',date:t,amount:a,kind:'monthly'});const c2=calc(n);
        const was=new Map(c.dues.map(d=>[d.date,d.paid])),hit=c2.dues.filter(d=>d.paid>(was.get(d.date)||0));
        const cl=hit.filter(d=>d.left<=0).map(d=>mon(d.date)),pt=hit.find(d=>d.left>0);
        if(cl.length)s+=`Clears ${cl.length>4?cl[0]+' to '+cl.at(-1):cl.join(', ')}. `;if(pt)s+=`${rs(pt.left)} will be left for ${mon(pt.date)}. `;
        left=c2.pending;const still=c2.open.filter(d=>!pt||d.date!==pt.date);if(still.length)s+=`Still unpaid: ${still.map(d=>mon(d.date)).join(', ')}.`;
        if(!int&&a>c.balance)s=`Only ${rs(c.balance)} is left to receive.`;else if(!int&&c2.balance<=0)s+='Everything will be received.'}
    }
    pv.textContent=s;pv.hidden=!s;
    $('#newm',f).hidden=!(pr&&!p&&left>0);$('#prom',f).hidden=pr||!!p||!(left>0);
  };
  f.oninput=upd;f.onchange=upd;f.onclick=e=>{const b=e.target.closest('[data-fill]');if(b){E.amount.value=num(+b.dataset.fill);upd()}};upd();
  function submit(){
    const amount=parse(E.amount.value),k=kind(),date=E.date.value;
    if(!(amount>0))return fail(f,'amount','Write how much was received.');
    if(k==='principal'&&amount>c.principalLeft)return fail(f,'amount',`Only ${rs(c.principalLeft)} of principal is left.`);
    if(!int&&amount>c.balance)return fail(f,'amount',`Only ${rs(c.balance)} is left to receive.`);
    if(!isDate(date)||date>t)return fail(f,'date','Pick the date the money came. It cannot be in the future.');
    if(date<l.lentOn)return fail(f,'date','This is before the money was given.');
    const nm=!$('#newm',f).hidden?parse(E.newMonthly.value):0;if(Number.isNaN(nm)||(!$('#newm',f).hidden&&!(nm>0)))return fail(f,'newMonthly','Write the monthly amount.');
    const pd=!$('#prom',f).hidden?E.promise.value:'';if(pd&&pd<t)return fail(f,'promise','The promised date has already passed.');
    if(base.payments.some(x=>x.date===date&&x.amount===amount&&x.kind===k)&&!warn(f,'d'+date+amount+k,`${rs(amount)} on ${dmy(date)} is already recorded.`))return;
    const id=p?p.id:uid(),rec={id,date,amount,kind:k,mode:E.mode.value,note:E.note.value.trim()};
    shut();
    const undo=commit(p?'Payment changed':`${rs(amount)} from ${l.name} saved`,()=>{
      const o=get(l.id);o.payments=o.payments.filter(x=>x.id!==id);o.payments.push(rec);
      if(nm&&nm!==amountAt(o,addDays(date,1)))o.amounts.push({from:addDays(date,1),amount:nm,pid:id});
      if(pd)o.promise={date:pd,note:''};else if(!calc(o).pending)o.promise=null;
    },!p);
    if(p)return;
    const o=get(l.id),n=calc(o);
    sheet('Saved',`<div style="text-align:center;padding-top:22px"><span class="tick">${ic('ok')}</span><p class="big-amt" style="margin-top:12px">${rs(amount)}</p><p>received from <b>${esc(l.name)}</b></p><p class="small soft">${given(l)}</p><p class="preview">${n.done?'Everything is received. You can close this account.':n.pending>0?`<b class="t-red">${rs(n.pending)} is still pending.</b>`:'Nothing is pending now.'+(n.next?' Next collection: '+dmy(n.next.date)+'.':'')}</p>
      <div class="acts">${n.done?`<button type="button" class="btn main" data-act="close" data-id="${l.id}">Close account</button>`:''}<button type="button" class="btn ${n.done?'':'main'}" data-act="x">OK</button>${phone(l.phone)?`<a class="btn wa" target="_blank" rel="noopener" href="${esc(wa(o,receiptText(o,rec)))}">Send receipt on WhatsApp</a>`:''}<button type="button" class="btn red" id="undo">Undo, this was a mistake</button></div></div>`);
    $('#undo').onclick=()=>{shut();undo()};
  }
}

/* ---------- close ---------- */
function openClose(l){
  const c=calc(l),t=today();
  const f=sheet('Settle and close',`<p class="preview">${given(l)}</p><p style="margin-top:14px">${c.balance>0?`${rs(c.balance)} is still to come from <b>${esc(l.name)}</b>${l.type==='interest'?` (${rs(c.principalLeft)} principal, ${rs(c.pending)} monthly amount)`:''}.`:`Everything is received from <b>${esc(l.name)}</b>.`}</p>
   ${c.balance>0?money('amount','Final amount received today',c.balance,'Write 0 if nothing was received.')+'<p class="preview" id="pv"></p>':''}
   <p class="hint soft" style="margin-top:14px">The account moves to Closed. The record stays and can be opened again.</p>`,`<button class="btn main">Close account</button>`,()=>{
    const a=c.balance>0?parse(f.elements.amount.value):0;
    if(!(a>=0))return fail(f,'amount','Write the final amount, or 0.');if(a>c.balance)return fail(f,'amount',`Only ${rs(c.balance)} is left to receive.`);
    shut();
    commit(l.name+' closed',()=>{const o=get(l.id);let m=l.type==='interest'?Math.min(a,c.pending):a;const pr=r2(a-m),n='Final settlement';
      if(m>0)o.payments.push({id:uid(),date:t,amount:m,kind:'monthly',mode:'Cash',note:n});if(pr>0)o.payments.push({id:uid(),date:t,amount:pr,kind:'principal',mode:'Cash',note:n});
      o.closedOn=t;o.writtenOff=r2(c.balance-a);o.promise=null});
  });
  f.oninput=()=>{const pv=$('#pv',f);if(!pv)return;const a=parse(f.elements.amount.value),x=r2(c.balance-a);pv.hidden=!(x>0);pv.textContent=`${rs(x>0?x:0)} will be let go.`};f.oninput();
}

/* ---------- calendar reminders ---------- */
function rrule(l,c){
  const d=l.dueDay,r='FREQ=MONTHLY;'+(d>28?`BYMONTHDAY=${Array.from({length:d-27},(_,i)=>28+i).join(',')};BYSETPOS=-1`:'BYMONTHDAY='+d);
  if(l.type!=='instalment')return r;
  const far=calc(l,monthOn(today(),1199,28)).dues.filter(x=>x.left>0&&x.date>=c.date);return r+';COUNT='+Math.max(1,far.length);
}
const nextDue=l=>{const c=calc(l),t=c.open.find(d=>d.date===today());return t||c.next};
function ics(loans){
  const e=s=>String(s).replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/[,;]/g,'\\$&'),st=new Date().toISOString().replace(/[-:]|\.\d+/g,'');
  const ev=loans.map(l=>{const d=nextDue(l);if(!d)return'';const x=d.date.replace(/-/g,'');
    return['BEGIN:VEVENT',`UID:hisaab-${l.id}@local`,`DTSTAMP:${st}`,`DTSTART:${x}T090000`,`DTEND:${x}T091500`,`RRULE:${rrule(l,d)}`,`SUMMARY:${e('Collect '+rs(amountAt(l,d.date))+' from '+l.name+(twice(l)?' ('+given(l)+')':''))}`,`DESCRIPTION:${e(l.phone?'Phone: '+l.phone:'Mark it in Hisaab after receiving.')}`,'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Collection due','TRIGGER:PT0M','END:VALARM','END:VEVENT'].join('\r\n')}).filter(Boolean);
  return['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Hisaab//EN','CALSCALE:GREGORIAN',...ev,'END:VCALENDAR',''].join('\r\n');
}
function openCal(l){
  const d=nextDue(l);if(!d)return toast('No collection is left to remind about.');
  const x=d.date.replace(/-/g,''),u='https://calendar.google.com/calendar/render?'+new URLSearchParams({action:'TEMPLATE',text:'Collect '+rs(amountAt(l,d.date))+' from '+l.name+(twice(l)?' ('+given(l)+')':''),dates:`${x}T090000/${x}T091500`,recur:'RRULE:'+rrule(l,d),ctz:'Asia/Kolkata'});
  sheet('Set phone reminder',`<p style="margin-top:14px">Your calendar will remind you at 9 in the morning on collection day, every month, even when this page is closed.</p><div style="display:grid;gap:10px;margin-top:16px"><a class="btn main" target="_blank" rel="noopener" href="${esc(u)}">Add to Google Calendar</a><button type="button" class="btn" data-act="icsOne" data-id="${l.id}">iPhone or other calendar</button></div><p class="hint soft" style="margin-top:14px">In Google Calendar, press Save. When the account is closed, delete the reminder from the calendar.</p>`);
}

/* ---------- files ---------- */
function download(name,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
const backedUp=()=>{S.lastBackup=today();S.changed=0;save();render()};
function restore(){
  const i=document.createElement('input');i.type='file';i.onchange=async()=>{
    let o=null;try{o=JSON.parse(await i.files[0].text())}catch(e){}
    if(!valid(o))return toast('This is not a Hisaab backup file. Nothing was changed.');
    const go=()=>{shut();commit(plural(o.loans.length,'account')+' restored',()=>{S=Object.assign(blank(),o)});location.hash='#/today'};
    if(!S.loans.length)return go();
    sheet('Restore backup',`<p style="margin-top:14px">The file has ${plural(o.loans.length,'account')}. It will replace the ${plural(S.loans.length,'account')} on this device now.</p>`,`<button type="button" class="btn" data-act="x">Cancel</button><button class="btn main">Replace</button>`,go);
  };i.click();
}
function csv(){
  const xd=s=>({date:s}),c=v=>{if(v&&v.date)return'"=""'+dmy(v.date)+'"""';let s=String(v??'');if(typeof v==='string'&&/^[=+\-@\t]/.test(s))s="'"+s;return/[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
  const R=[['Name','Phone','Money given','Given on','Type','Monthly amount','Total received','Pending now','Still to come back','Status','Note']];
  S.loans.forEach(l=>{const k=calc(l);R.push([l.name,l.phone||'',l.principal,xd(l.lentOn),l.type==='interest'?'Interest every month':'Instalments',amountAt(l,today()),sum(l.payments,p=>p.amount),k.pending,k.balance,status(l,k)[1],l.note||''])});
  R.push([],['Payments'],['Name','Date','Amount','For','Paid by','Note']);
  S.loans.flatMap(l=>l.payments.map(p=>[l.name,p.date,p.amount,p.kind==='principal'?'Principal':'Monthly',p.mode||'',p.note||''])).sort((a,b)=>a[1]<b[1]?-1:1).forEach(x=>R.push([x[0],xd(x[1]),...x.slice(2)]));
  download('hisaab-'+dmy(today()).replace(/\//g,'-')+'.csv','\ufeff'+R.map(r=>r.map(c).join(',')).join('\r\n'),'text/csv');
}

/* ---------- example data ---------- */
function demo(){
  const t=today(),ago=(m,d)=>monthOn(t,-m,d),mk=(name,type,principal,m,day,monthly,x)=>({id:uid(),demo:true,name,phone:'',type,principal,lentOn:ago(m+1,day),firstDue:ago(m,day),dueDay:day,amounts:[{from:'0',amount:monthly}],payments:[],waived:{},promise:null,closedOn:null,note:'',...x});
  const pay=(date,amount,kind='monthly')=>({id:uid(),date:date>t?t:date,amount,kind,mode:'Cash',note:''});
  const dd=+t.slice(8),late=Math.max(1,dd-5);
  const a=mk('Example: Ramesh','interest',200000,4,late,4000);a.payments=[pay(ago(4,late),4000),pay(ago(3,late),4000),pay(ago(2,late),1500)];
  const b=mk('Example: Kiran','instalment',60000,3,dd,5000,{total:60000});b.payments=[1,2,3].map(i=>pay(ago(i,dd),5000));
  const s=addDays(t,4),c=mk('Example: Meena','interest',100000,3,+s.slice(8),2000);c.lentOn=monthOn(s,-4,c.dueDay);c.firstDue=monthOn(s,-3,c.dueDay);c.payments=[1,2,3].map(i=>pay(monthOn(s,-i,c.dueDay),2000));
  S.loans.push(a,b,c);save();render();
}

/* ---------- actions ---------- */
const ACT={
  x:shut,add:()=>openLoan(),edit:(l)=>openLoan(l),pay:l=>openPay(l),close:openClose,calendar:openCal,demo,restore,csv,
  clearDemo(){S.loans=S.loans.filter(l=>!l.demo);save();if(route().p==='p')location.hash='#/today';render()},
  speak(){const y=window.speechSynthesis;if(y.speaking){y.cancel();return}
    const a=S.loans.map(l=>({l,c:calc(l)})).filter(isChase).sort((x,z)=>z.c.late-x.c.late);
    const text=a.length?`Collect from ${heads(a)}. `+a.map(({l,c})=>`${l.name}${twice(l)?`, loan of ${num(l.principal)} rupees`:''}, ${num(c.pending)} rupees pending, ${c.late?plural(c.late,'day')+' late':'due today'}.`).join(' '):'Nobody to collect from today.';
    const u=new SpeechSynthesisUtterance(text);u.lang='en-IN';u.rate=.85;y.speak(u)},
  mv(_,e){ym=monthOn(ym+'-01',+e.dataset.n,1).slice(0,7);render();const b=$(`[data-act=mv][data-n="${e.dataset.n}"]`);b&&b.focus()},
  filter(_,e){filter=e.dataset.k;render()},allDues(l){vPerson.all=l.id;render()},big(){S.big=!S.big;save();render()},
  promise(l){const f=sheet('Promised date',`${dateF('date',esc(l.name)+' will pay on',l.promise&&l.promise.date>=today()?l.promise.date:'')}${textF('note','What they said (optional)',l.promise&&l.promise.note,'text','maxlength="150"')}`,`${l.promise?`<button type="button" class="btn" data-act="noPromise" data-id="${l.id}">Remove</button>`:''}<button class="btn main">Save</button>`,()=>{
    const d=f.elements.date.value;if(!isDate(d)||d<today())return fail(f,'date','Pick today or a later date.');const note=f.elements.note.value.trim();shut();commit('Will remind on '+dmy(d),()=>{get(l.id).promise={date:d,note}})})},
  noPromise(l){shut();commit('Promise removed',()=>{get(l.id).promise=null})},
  due(l,e){const m=e.dataset.m,d=calc(l).dues.find(x=>x.date.slice(0,7)===m);if(!d)return;
    sheet(longMon(d.date),`<p style="margin-top:14px">${d.left>0?`${rs(d.left)} left of ${rs(d.need)}, due ${dmy(d.date)}.`:`${rs(d.waived)} was let go for this month.`}</p><div style="display:grid;gap:10px;margin-top:16px">${d.left>0&&!l.closedOn?`<button type="button" class="btn main" data-act="pay" data-id="${l.id}">Received</button><button type="button" class="btn" data-act="waive" data-id="${l.id}" data-m="${m}">Let go of this ${rs(d.left)}</button>`:''}${d.waived&&!l.closedOn?`<button type="button" class="btn" data-act="unwaive" data-id="${l.id}" data-m="${m}">Collect the ${rs(d.waived)} after all</button>`:''}</div><p class="hint soft" style="margin-top:14px">Money received always clears the oldest unpaid month first.</p>`)},
  waive(l,e){const m=e.dataset.m,d=calc(l).dues.find(x=>x.date.slice(0,7)===m);shut();commit(rs(d.left)+' let go',()=>{const o=get(l.id);o.waived=o.waived||{};o.waived[m]=r2((o.waived[m]||0)+d.left);if(!calc(o).pending)o.promise=null})},
  unwaive(l,e){shut();commit('Added back',()=>{delete get(l.id).waived[e.dataset.m]})},
  payopt(l,e){const p=l.payments.find(x=>x.id===e.dataset.pid),a=`data-id="${l.id}" data-pid="${p.id}"`;
    sheet(rs(p.amount)+', '+dmy(p.date),`<div style="display:grid;gap:10px;margin-top:16px">${phone(l.phone)?`<a class="btn" target="_blank" rel="noopener" href="${esc(wa(l,receiptText(l,p)))}">Send receipt on WhatsApp</a>`:''}${l.closedOn?'<p class="soft">Open the account again to change this payment.</p>':`<button type="button" class="btn" data-act="payedit" ${a}>Edit payment</button><button type="button" class="btn red" data-act="paydel" ${a}>Delete payment</button>`}</div>`)},
  payedit(l,e){openPay(l,l.payments.find(x=>x.id===e.dataset.pid))},
  paydel(l,e){const id=e.dataset.pid;shut();commit('Payment deleted',()=>{const o=get(l.id);o.payments=o.payments.filter(x=>x.id!==id);o.amounts=o.amounts.filter(x=>x.pid!==id)})},
  reopen(l){commit(l.name+' opened again',()=>{const o=get(l.id);o.closedOn=null;o.writtenOff=0})},
  del(l){const c=calc(l);sheet('Delete '+esc(l.name)+'?',`<p class="preview">${given(l)}</p><p style="margin-top:14px">This removes the person and ${plural(l.payments.length,'payment')} from the records.${c.balance>0?` <b>${rs(c.balance)} is still to come back.</b>`:''}</p>${l.closedOn?'':'<p style="margin-top:10px">If the money is settled, close the account instead. That keeps the record.</p>'}`,`${l.closedOn?'<button type="button" class="btn" data-act="x">Keep</button>':`<button type="button" class="btn" data-act="close" data-id="${l.id}">Close instead</button>`}<button class="btn red main">Delete</button>`,()=>{shut();commit(l.name+' deleted',()=>{S.loans=S.loans.filter(x=>x.id!==l.id)});location.hash='#/people'})},
  async statement(l){const text=statementText(l);if(phone(l.phone))return sheet('Share account details',`<pre class="preview" style="white-space:pre-wrap;font:inherit">${esc(text)}</pre>`,`<a class="btn main" target="_blank" rel="noopener" href="${esc(wa(l,text))}">Send on WhatsApp</a>`);
    if(navigator.share){try{await navigator.share({text})}catch(e){}return}
    sheet('Account details',`<pre class="preview" style="white-space:pre-wrap;font:inherit">${esc(text)}</pre>`,`<a class="btn main" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">Send on WhatsApp</a>`)},
  icsOne(l){download('reminder.ics',ics([l]),'text/calendar');toast('Open the downloaded file to add it to the calendar.')},
  icsAll(){download('hisaab-reminders.ics',ics(S.loans.filter(l=>!l.closedOn)),'text/calendar');toast('Open the downloaded file to add the reminders.')},
  backup(){const s={...S,lastBackup:today(),changed:0};download('hisaab-backup-'+dmy(today()).replace(/\//g,'-')+'.json',JSON.stringify(s),'application/json');backedUp();toast('Backup saved in Downloads')},
  async shareBackup(){const file=new File([JSON.stringify({...S,lastBackup:today(),changed:0})],'hisaab-backup-'+dmy(today()).replace(/\//g,'-')+'.txt',{type:'text/plain'});
    if(!navigator.canShare({files:[file]}))return toast('This browser cannot send files. Use Save backup file.');
    try{await navigator.share({files:[file],title:'Hisaab backup'});backedUp()}catch(e){if(e.name!=='AbortError')toast('Could not send. Use Save backup file.')}}
};
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(!b)return;const f=ACT[b.dataset.act],l=b.dataset.id?get(b.dataset.id):null;if(b.dataset.id&&!l)return;f(l,b)});
document.addEventListener('input',e=>{if(e.target.id==='q'){q=e.target.value;$('#plist').innerHTML=peopleList(S.loans.map(l=>({l,c:calc(l)})))}});
document.addEventListener('change',e=>{if(e.target.id==='me'){S.me=e.target.value.trim();save()}if(e.target.id==='lang'){S.lang=e.target.value;save()}});
document.addEventListener('focusout',e=>{if(e.target.matches('input.money')){const n=parse(e.target.value);if(!Number.isNaN(n))e.target.value=num(n)}});
addEventListener('hashchange',()=>{shut();render();scrollTo(0,0)});
addEventListener('storage',e=>{if(e.key===KEY){S=load();shut();render()}});
/* new day while the page stayed open */
let shown=today();document.addEventListener('visibilitychange',()=>{if(!document.hidden&&shown!==today()){shown=today();ym=shown.slice(0,7);if(!dlg.open)render()}});
render();
