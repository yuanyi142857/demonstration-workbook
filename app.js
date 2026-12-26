(async()=>{
/* On your Mac, demonstration_workbook.py keeps progress.json. On a plain website (Vercel) there is no
   api/state, so SAVED stays null and progress lives only in this browser. */
let WS,ANS,SAVED=null;
try{
  const get=async u=>{const r=await fetch(u);if(!r.ok)throw new Error(u+' '+r.status);return r.json()};
  [WS,ANS]=await Promise.all([get('content.json'),get('answers.json')]);
  const r=await fetch('api/state');if(r.ok)SAVED=await r.json();else if(r.status!==404)throw new Error('api/state '+r.status);
}catch(e){document.querySelector('#view .empty').textContent='The worksheets didn’t load. If you run the workbook on your Mac, start it again. Then reload this page.';document.getElementById('sync').textContent='';return}
const ONLINE=!SAVED;
const fixM=s=>s==null?s:String(s).replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$/g,m=>m.replace(/</g,'\\lt ').replace(/>/g,'\\gt '));
WS.forEach(w=>{w.note=fixM(w.note);w.ex.forEach(e=>{e.t=fixM(e.t);e.h=fixM(e.h);if(e.p)e.p=e.p.map(fixM)})});
const ALL=[];const L='abcdefghijklmnop';
WS.forEach(w=>{const items=[];w.ex.forEach(e=>{
  if(e.p&&e.p.length){e.p.forEach((pt,i)=>items.push({...e,base:e.n,n:e.n+L[i],lab:e.n+'('+L[i]+')',pt,pi:i,ws:w.id,key:'x'+e.n.replace('.','_')+L[i]}))}
  else items.push({...e,base:e.n,lab:e.n,ws:w.id,key:'x'+e.n.replace('.','_')});
});w.items=items;items.forEach(x=>ALL.push(x))});
const byKey=Object.fromEntries(ALL.map(e=>[e.key,e]));
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const strip=s=>String(s||'').replace(/<[^>]+>/g,' ').replace(/[\\$]/g,' ').toLowerCase();

/* state: key -> {status, flagged, answer, elapsed, startedAt, showHint, showSol, showChk, ticks, updated} */
let S={}, meta={last:null,limit:60};
let cur=null, preview=false, filt='all', query='';
try{const v=localStorage.getItem('demo-wb');if(v)S=JSON.parse(v)}catch(e){}
try{const v=localStorage.getItem('demo-wb-meta');if(v)meta=JSON.parse(v)}catch(e){}

const rec=k=>S[k]||{status:'',flagged:false,answer:'',elapsed:0,startedAt:null};
const limitOf=k=>(rec(k).limit||meta.limit||60)*1000;
const spent=r=>(r.elapsed||0)+(r.startedAt?Math.max(0,Date.now()-r.startedAt):0);
const fmt=ms=>{const t=Math.max(0,Math.floor(ms/1000)),h=Math.floor(t/3600),m=Math.floor(t%3600/60),s=t%60;return h?`${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`:`${m}:${String(s).padStart(2,'0')}`};

/* Progress lives in this browser and, on your Mac, in progress.json too. The newest version of each record wins. */
const SYNC=(()=>{
  const dirty=new Set();let timer=null,sending=false,offline=false;
  const get=k=>k==='_meta'?meta:S[k],put=(k,r)=>{if(k==='_meta')meta={...r};else S[k]={...r}};
  const keep=()=>{try{localStorage.setItem('demo-wb',JSON.stringify(S));localStorage.setItem('demo-wb-meta',JSON.stringify(meta));return true}catch(e){return false}};
  const stored=()=>{try{return{...JSON.parse(localStorage.getItem('demo-wb')||'{}'),_meta:JSON.parse(localStorage.getItem('demo-wb-meta')||'{}')}}catch(e){return{}}};
  const later=ms=>{clearTimeout(timer);timer=setTimeout(send,ms)};
  function show(ok){offline=!ok;setSync(ok?'Saved on this computer':'The workbook has stopped. Your work is kept in this browser and will be saved when you start it again.')}
  function changed(k){
    if(ONLINE){adopt(stored());return setSync(keep()?'Saved in this browser':'This browser isn’t letting the page save. Your work will be lost when you close it.')}
    dirty.add(k);keep();if(!offline)setSync('Saving…');later(500)}
  async function send(leaving){
    clearTimeout(timer);
    if(!dirty.size||(sending&&leaving!==true))return;
    const keys=[...dirty],text=JSON.stringify(Object.fromEntries(keys.map(k=>[k,get(k)])));dirty.clear();sending=true;
    try{
      const r=await fetch('api/state',{method:'POST',headers:{'Content-Type':'application/json','X-Workbook':'1'},body:text,keepalive:leaving===true&&text.length<15000});
      if(!r.ok)throw new Error('HTTP '+r.status);
      sending=false;if(dirty.size)later(0);else show(true);
    }catch(e){sending=false;keys.forEach(k=>dirty.add(k));show(false);later(4000)}
  }
  function adopt(saved){
    let news=false;
    for(const [k,r] of Object.entries(saved))if((k==='_meta'||byKey[k])&&r.updated>(get(k)?.updated||0)){put(k,r);dirty.delete(k);news=true}
    return news;
  }
  /* Take anything newer from progress.json; send back anything newer here. */
  function merge(saved){
    const news=adopt(saved);
    for(const k of ['_meta',...Object.keys(S)])if((k==='_meta'||byKey[k])&&(get(k).updated||0)>(saved[k]?.updated||0))dirty.add(k);
    keep();if(dirty.size)later(0);else show(true);
    return news;
  }
  async function pull(){
    if(ONLINE){if(adopt(stored())){syncSet();renderAll()}return}  /* another tab may have saved something */
    try{if(merge(await(await fetch('api/state')).json())){syncSet();renderAll()}}catch(e){show(false);later(4000)}
  }
  return{changed,send,merge,pull};
})();
function save(k){S[k]={...rec(k),updated:Date.now()};SYNC.changed(k)}
function saveMeta(){meta.updated=Date.now();SYNC.changed('_meta')}
function setSync(t){$('sync').textContent=t}

function patch(k,ch){S[k]={...rec(k),...ch};save(k);renderAll()}

/* timer */
function startTimer(k){
  for(const [kk,r] of Object.entries(S)) if(kk!==k&&r.startedAt){S[kk]={...r,elapsed:spent(r),startedAt:null};save(kk)}
  const r=rec(k);if(r.startedAt)return;
  patch(k,{startedAt:Date.now(),status:r.status||'progress'});
}
function pauseTimer(k){const r=rec(k);if(!r.startedAt)return;patch(k,{elapsed:spent(r),startedAt:null})}
function toggleTimer(k){rec(k).startedAt?pauseTimer(k):startTimer(k)}
function resetTimer(k){patch(k,{elapsed:0,startedAt:null})}
/* If the page was closed or the computer slept while a timer ran, stop it at the last moment the page was open. */
const AWAY=5*60000;let seen=0;try{seen=+localStorage.getItem('demo-wb-seen')||0}catch(e){}
function settle(){
  const now=Date.now();let stopped=false;
  if(now-seen>AWAY)for(const [k,r] of Object.entries(S))if(r.startedAt&&now-r.startedAt>AWAY){
    S[k]={...r,elapsed:(r.elapsed||0)+Math.max(0,Math.max(seen,r.updated||0)-r.startedAt),startedAt:null};save(k);stopped=true}
  seen=now;try{localStorage.setItem('demo-wb-seen',now)}catch(e){}
  return stopped;
}

/* filtering */
function visible(e){
  const r=rec(e.key);
  if(filt==='open'&&r.status==='done')return false;
  if(filt==='flag'&&!r.flagged)return false;
  if(filt==='review'&&r.status!=='review')return false;
  if(filt==='core'&&e.tag==='Bonus')return false;
  if(query){const hay=(e.lab+' '+strip(e.t+' '+(e.pt||'')+' '+(e.h||''))+' '+WS[e.ws-1].title.toLowerCase());if(!hay.includes(query))return false}
  return true;
}

/* render */
function renderStats(){
  let d=0,t=0,f=0,rv=0;for(const e of ALL){const r=rec(e.key);if(r.status==='done')d++;if(r.flagged)f++;if(r.status==='review')rv++;t+=spent(r)}
  $('sDone').textContent=`${d}/${ALL.length}`;$('sTime').textContent=fmt(t);$('sFlag').textContent=f;$('sRev').textContent=rv;
  $('pBar').style.width=(100*d/ALL.length)+'%';
}
function renderNav(){
  let html='',part='';
  for(const w of WS){
    if(w.part!==part){part=w.part;html+=`<h3>${esc(part)}</h3>`}
    const done=w.items.filter(e=>rec(e.key).status==='done').length;
    const fl=w.items.some(e=>rec(e.key).flagged);
    html+=`<button class="ws" data-ws="${w.id}" aria-current="${cur&&cur.ws===w.id}"><span class="num">${w.id}</span><span>${esc(w.title)}${fl?' <span style="color:var(--rev)">●</span>':''}</span><span class="p">${done}/${w.items.length}</span><span class="mini"><i style="width:${100*done/w.items.length}%"></i></span></button>`;
  }
  $('wsList').innerHTML=html;
  $('mWs').innerHTML=WS.map(w=>`<option value="${w.id}"${cur&&cur.ws===w.id?' selected':''}>${w.id}. ${esc(w.title)} (${w.items.filter(e=>rec(e.key).status==='done').length}/${w.items.length})</option>`).join('');
}
function renderGrid(){
  const w=WS[cur.ws-1];const g=$('grid');if(!g)return;
  g.innerHTML=w.items.map(e=>{const r=rec(e.key);return `<button class="gx${visible(e)?'':' dim'}" data-k="${e.key}" data-s="${r.status}" aria-current="${e.key===cur.key}" title="${esc(e.lab)}${e.tag?' ('+e.tag+')':''}">${e.lab}${r.flagged?'<span class="fl"></span>':''}${r.startedAt?'<span class="run"></span>':''}</button>`}).join('');
}
const svg={play:'<svg viewBox="0 0 16 16"><path d="M4 2l10 6-10 6z" fill="currentColor"/></svg>',pause:'<svg viewBox="0 0 16 16"><path d="M3 2h4v12H3zM9 2h4v12H9z" fill="currentColor"/></svg>',flag:'<svg viewBox="0 0 16 16"><path d="M3 1v14M3 2h9l-2 3 2 3H3" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>'};
const triFig=`<svg class="fig" viewBox="0 0 240 190" role="img" aria-label="Triangle ABC with D on AB and E on BC"><g stroke="currentColor" fill="none" stroke-width="1.5"><path d="M70 15 L30 170 L225 150 Z"/><path d="M46 105 L225 150"/><path d="M70 15 L150 158"/></g><g font-family="Georgia" font-style="italic" font-size="15" fill="currentColor"><text x="64" y="11">A</text><text x="16" y="182">B</text><text x="228" y="156">C</text><text x="30" y="104">D</text><text x="147" y="178">E</text></g></svg>`;

/* Math: $...$, $$...$$, \\(...\\), \\[...\\] and \\begin{align}. */
const MATH=/\\\$|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$((?:\\[\s\S]|[^$\\])+?)\$|(\\begin\{(align\*?|equation\*?|gather\*?)\}[\s\S]+?\\end\{\6\})/g;
function typeset(el){
  const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),nodes=[];
  while(walk.nextNode())if(!walk.currentNode.parentElement.closest('.katex,code,textarea'))nodes.push(walk.currentNode);
  for(const n of nodes){
    const s=n.data,out=[];let at=0;
    for(const m of s.matchAll(MATH)){
      out.push(s.slice(at,m.index));at=m.index+m[0].length;
      if(m[0]==='\\$'){out.push('$');continue}
      const span=document.createElement('span');
      katex.render(m[1]??m[2]??m[3]??m[4]??m[5],span,{displayMode:(m[1]??m[2]??m[5])!=null,throwOnError:false,strict:'ignore',maxSize:40});
      out.push(span);
    }
    if(at){out.push(s.slice(at));n.replaceWith(...out)}
  }
}

function renderView(){
  const w=WS[cur.ws-1],e=cur,r=rec(e.key),a=ANS[e.n];
  const lim=limitOf(e.key),sp=spent(r),over=sp>=lim;
  $('view').innerHTML=`
  <div class="wshead"><h2>${esc(w.title)}</h2><div class="meta">Worksheet ${w.id} · ${esc(w.part)} · book page ${w.page} · ${w.items.length} questions</div>${w.note?`<div class="note" id="wnote">${w.note}</div>`:''}</div>
  <div class="grid" id="grid"></div>
  <article class="card">
    <div class="ctop">
      <span class="exn">${e.lab}</span>${e.tag?`<span class="tag ${e.tag}">${e.tag}</span>`:''}
      <span class="spacer"></span>
      <div class="timer${over?' over':''}" id="tbox"><span class="clock${r.startedAt?' on':''}" id="clock">${clockText(e.key)}</span>
        <button class="btn pri" id="tgl">${r.startedAt?svg.pause+'Pause':svg.play+(r.elapsed?'Resume':'Start')}</button>
        <button class="btn" id="rst" title="Reset timer">Reset</button>
        <label class="lim" title="Time limit for this question">⏱<input id="lim" type="number" min="0.25" max="180" step="0.25" value="${lim/60000}" inputmode="decimal"> min</label></div>
      <button class="btn" id="flag" aria-pressed="${!!r.flagged}">${svg.flag}${r.flagged?'Flagged':'Flag'}</button>
    </div>
    <div class="stmt" id="stmt">${e.pt!=null?`<div class="stem">${e.t}</div><div class="part"><span class="pl">(${L[e.pi]})</span> ${e.pt}</div>`:e.t}${e.fig==='tri'?triFig:''}</div>
    <div class="timesup" id="tup" ${over?'':'hidden'}>Time’s up — keep going if you like. Nothing has been revealed.</div>
    <div class="help">
      ${e.h?`<details class="hint" id="hint"><summary>Book hint</summary><div>${e.h}</div></details>`:''}
      <div class="aibox"><div class="aibtns"><button class="btn" id="hintBtn" aria-expanded="${!!r.showHint}">${r.showHint?'Hide nudge':'Get a nudge'}</button><button class="btn" id="solBtn" aria-expanded="${!!r.showSol}">${r.showSol?'Hide solution':'Show solution'}</button></div>
      ${r.showHint?`<div class="aiout" id="hintOut"><div class="outhead">Nudge</div><div class="aitxt">${esc(a.nudge)}</div></div>`:''}
      ${r.showSol?`<div class="aiout sol" id="solOut"><div class="outhead">Model solution, written in advance by an AI (Claude). Read it critically.</div><div class="aitxt">${esc(a.solution)}</div></div>`:''}</div>
    </div>
    <div class="status" role="group" aria-label="Status">${[['','Not started'],['progress','In progress'],['review','Needs review'],['done','Done']].map(([v,l])=>`<button data-v="${v}" aria-pressed="${r.status===v}">${l}</button>`).join('')}</div>
    <div class="ans"><label for="answer">Your proof / answer <span><span class="saved" id="saved"></span> <button class="btn" id="pv" type="button">${preview?'Edit':'Preview math'}</button></span></label>
      <details class="ltx" id="ltx"><summary>LaTeX guide — click a symbol to insert it</summary><div id="ltxBody"></div></details>
      <textarea id="answer" placeholder="Write in complete sentences. Use $...$ for math, e.g. Fix $n\\in\\mathbb{Z}$." ${preview?'hidden':''}>${esc(r.answer)}</textarea>
      <div class="preview" id="prev" ${preview?'':'hidden'}></div>
      <div class="chkrow"><button class="btn pri" id="chk" aria-expanded="${!!r.showChk}">${r.showChk?'Hide checklist':'Check my answer'}</button><span class="aist" id="chkst" role="status"></span></div>
      ${r.showChk?`<div class="fb" id="fb"><p>Compare your answer with each point and tick the ones it covers. A different correct proof is fine too.</p>
        ${a.check.map((c,i)=>`<label class="pt"><input type="checkbox" data-i="${i}"${ticks(r).includes(i)?' checked':''}><span>${esc(c)}</span></label>`).join('')}
        <div class="aibtns"><span class="aist" id="tally"></span><button class="btn" id="chkDone">Mark done</button></div></div>`:''}</div>
    <div class="nav2"><button class="btn" id="prevEx" ${prevOf(e)?'':'disabled'}>← Previous</button><button class="btn pri" id="nextEx" ${nextOf(e)?'':'disabled'}>Next →</button></div>
    <div class="keys"><kbd>←</kbd> <kbd>→</kbd> move · <kbd>Space</kbd> start/pause · <kbd>F</kbd> flag · <kbd>D</kbd> done · <kbd>H</kbd> book hint (when not typing)</div>
  </article>`;
  renderGrid();
  if(preview)fillPreview();
  if(r.showChk)tally();
  ['stmt','hint','wnote','hintOut','solOut','fb'].forEach(id=>{const el=$(id);if(el)typeset(el)});
  bindView();
}
function clockText(k){const lim=limitOf(k),sp=spent(rec(k));return sp<lim?fmt(lim-sp):'+'+fmt(sp-lim)}
/* Nudges, solutions and checklists are in answers.json, written in advance. */
const ticks=r=>r.ticks||[];
function tally(){const n=ticks(rec(cur.key)).length,m=ANS[cur.n].check.length;$('tally').textContent=n===m?'All '+m+' points covered':n+' of '+m+' points covered'}
function toggleCheck(){
  flushAnswer();const r=rec(cur.key);
  if(!r.showChk&&!(r.answer||'').trim()){$('chkst').textContent='Write an answer first.';$('answer').focus();return}
  document.activeElement.blur();
  patch(cur.key,{showChk:!r.showChk});
}
function tick(i,on){
  flushAnswer();const k=cur.key,r=rec(k),t=ticks(r).filter(x=>x!==i);if(on)t.push(i);
  S[k]={...r,ticks:t};save(k);tally();
}
const LTX=[
['Basics','Wrap math in $...$ for inline, $$...$$ for its own line. Braces group: x^{n+1}, not x^n+1.',[
 ['$...$','$x^2$'],['$$...$$','$$x^2+1$$'],['x^{2}','x^{2}'],['a_{n}','a_{n}'],['\\frac{a}{b}','\\frac{a}{b}'],['\\sqrt{2}','\\sqrt{2}'],['\\sqrt[3]{x}','\\sqrt[3]{x}'],['\\cdot','a\\cdot b'],['\\dots','1,2,\\dots,n'],['|x|','|x|'],['\\text{ if }','f(x)=0\\text{ if }x<0']]],
['Number sets',null,[['\\mathbb{N}','\\mathbb{N}'],['\\mathbb{Z}','\\mathbb{Z}'],['\\mathbb{Q}','\\mathbb{Q}'],['\\mathbb{R}','\\mathbb{R}'],['\\mathbb{C}','\\mathbb{C}'],['\\mathbb{R}_{>0}','\\mathbb{R}_{>0}'],['\\mathbb{R}^2','\\mathbb{R}^2']]],
['Sets',null,[['\\in','x\\in A'],['\\notin','x\\notin A'],['\\subseteq','A\\subseteq B'],['\\subset','A\\subset B'],['\\cup','A\\cup B'],['\\cap','A\\cap B'],['\\setminus','A\\setminus B'],['A^{\\complement}','A^{\\complement}'],['\\varnothing','\\varnothing'],['\\times','A\\times B'],['\\mathcal{P}(X)','\\mathcal{P}(X)'],['\\{ x \\in \\mathbb{R} \\mid x^2 > 3 \\}','\\{ x \\in \\mathbb{R} \\mid x^2 > 3 \\}'],['[a,b)','[a,b)'],['(-\\infty,0)','(-\\infty,0)']]],
['Logic',null,[['\\forall','\\forall x'],['\\exists','\\exists y'],['\\neg','\\neg P'],['\\land','P\\land Q'],['\\lor','P\\lor Q'],['\\implies','P\\implies Q'],['\\iff','P\\iff Q'],['\\text{ such that }','\\exists x\\text{ such that }x>0']]],
['Relations',null,[['\\le','x\\le y'],['\\ge','x\\ge y'],['\\ne','x\\ne 0'],['<','x<y'],['\\equiv','a\\equiv b'],['\\approx','x\\approx 1.41'],['\\mid','3\\mid 12'],['\\nmid','3\\nmid 7'],['\\cong','\\overline{AB}\\cong\\overline{BC}']]],
['Functions',null,[['f\\colon A\\to B','f\\colon A\\to B'],['\\mapsto','x\\mapsto x^2'],['g\\circ f','g\\circ f'],['f^{-1}[B]','f^{-1}[B]'],['f[A]','f[A]'],['\\mathrm{Id}_X','\\mathrm{Id}_X'],['\\lceil x\\rceil','\\lceil x\\rceil'],['\\lfloor x\\rfloor','\\lfloor x\\rfloor'],['f\'(x)','f\'(x)'],['\\ln','\\ln(x)']]],
['Calculus & sums',null,[['\\lim_{x\\to\\infty}','\\lim_{x\\to\\infty}f(x)'],['\\sum_{j=1}^{n}','\\sum_{j=1}^{n}a_j'],['\\int_{a}^{b}','\\int_{a}^{b}f(x)\\,dx'],['\\infty','\\infty'],['n!','n!'],['\\binom{n}{k}','\\binom{n}{k}']]],
['Greek',null,[['\\varepsilon','\\varepsilon'],['\\delta','\\delta'],['\\alpha','\\alpha'],['\\beta','\\beta'],['\\theta','\\theta'],['\\pi','\\pi'],['\\lambda','\\lambda'],['\\sigma','\\sigma']]],
['Structures','Use & between columns and \\\\ between rows.',[
 ['\\begin{cases} x+1 & \\text{if } x\\ge 0\\\\ 0 & \\text{if } x<0 \\end{cases}','f(x)=\\begin{cases} x+1 & \\text{if } x\\ge 0\\\\ 0 & \\text{if } x<0 \\end{cases}'],
 ['\\begin{pmatrix} a & b\\\\ c & d \\end{pmatrix}','\\begin{pmatrix} a & b\\\\ c & d \\end{pmatrix}'],
 ['\\begin{bmatrix} 2\\\\ 3 \\end{bmatrix}','\\begin{bmatrix} 2\\\\ 3 \\end{bmatrix}'],['\\vec{v}','\\vec{v}'],['\\overline{AB}','\\overline{AB}'],['\\angle A','\\angle A']]]
];
function fillLtx(){const b=$('ltxBody');if(!b||b.dataset.done)return;b.dataset.done=1;
  b.innerHTML=LTX.map(([g,note,items])=>`<h4>${esc(g)}</h4>${note?`<p>${esc(note)}</p>`:''}<div class="lgrid">${items.map(([code,show])=>`<button type="button" class="lx" data-c="${esc(code)}" title="Insert ${esc(code)}"><span class="lr">${show.startsWith('$')?esc(show):'$'+esc(show)+'$'}</span><code>${esc(code)}</code></button>`).join('')}</div>`).join('')+'<p class="ltip">Tip: inserted code goes inside $...$ automatically if your cursor isn’t already in math. Use “Preview math” to see how it looks.</p>';
  typeset(b)}
function insertLtx(code){const ta=$('answer');if(!ta)return;if(preview){preview=false;flushAnswer();renderView();return insertLtx(code)}
  const s=ta.selectionStart,e=ta.selectionEnd,before=ta.value.slice(0,s);
  const inMath=((before.match(/(?<!\\)\$/g)||[]).length%2)===1;
  const txt=(code.includes('$')||inMath)?code:'$'+code+'$';
  ta.focus();ta.setRangeText(txt,s,e,'end');
  if(!inMath&&!code.includes('$')){ta.selectionStart=ta.selectionEnd=ta.selectionStart-1}
  ta.dispatchEvent(new Event('input'))}
function fillPreview(){const p=$('prev');p.textContent=rec(cur.key).answer||'Nothing written yet.';typeset(p)}
function prevOf(e){const i=ALL.indexOf(e);for(let j=i-1;j>=0;j--)if(visible(ALL[j]))return ALL[j];return null}
function nextOf(e){const i=ALL.indexOf(e);for(let j=i+1;j<ALL.length;j++)if(visible(ALL[j]))return ALL[j];return null}

function go(e){if(!e)return;cur=e;meta.last=e.key;saveMeta();if(meta.auto!==false&&rec(e.key).status!=='done'&&spent(rec(e.key))<limitOf(e.key))startTimer(e.key);else for(const [kk,r] of Object.entries(S))if(r.startedAt){S[kk]={...r,elapsed:spent(r),startedAt:null};save(kk)}renderNav();renderView();window.scrollTo({top:0})}

let ansT;
function bindView(){
  $('tgl').onclick=()=>toggleTimer(cur.key);
  $('rst').onclick=()=>{if($('rst').dataset.c){delete $('rst').dataset.c;resetTimer(cur.key)}else{$('rst').dataset.c=1;$('rst').textContent='Sure?';setTimeout(()=>{const b=$('rst');if(b){delete b.dataset.c;b.textContent='Reset'}},2500)}};
  $('flag').onclick=()=>patch(cur.key,{flagged:!rec(cur.key).flagged});
  $('lim').onchange=ev=>{const v=parseFloat(ev.target.value);if(!(v>0)){ev.target.value=limitOf(cur.key)/60000;return}patch(cur.key,{limit:Math.round(v*60)})};
  $('ltx').ontoggle=()=>{if($('ltx').open)fillLtx()};
  $('ltxBody').onmousedown=ev=>{if(ev.target.closest('.lx'))ev.preventDefault()};
  $('ltxBody').onclick=ev=>{const b=ev.target.closest('.lx');if(b)insertLtx(b.dataset.c)};
  $('hintBtn').onclick=()=>patch(cur.key,{showHint:!rec(cur.key).showHint});
  $('solBtn').onclick=()=>patch(cur.key,{showSol:!rec(cur.key).showSol});
  $('chk').onclick=toggleCheck;
  document.querySelectorAll('#fb input').forEach(b=>b.onchange=()=>tick(+b.dataset.i,b.checked));
  if($('chkDone'))$('chkDone').onclick=()=>{document.activeElement.blur();patch(cur.key,{status:'done',elapsed:spent(rec(cur.key)),startedAt:null})};
  document.querySelectorAll('.status button').forEach(b=>b.onclick=()=>{const ch={status:b.dataset.v};if(b.dataset.v==='done'&&rec(cur.key).startedAt)Object.assign(ch,{elapsed:spent(rec(cur.key)),startedAt:null});patch(cur.key,ch)});
  $('pv').onclick=()=>{preview=!preview;flushAnswer();renderView()};
  const ta=$('answer');
  ta.oninput=()=>{$('saved').textContent='Saving…';clearTimeout(ansT);ansT=setTimeout(flushAnswer,900)};
  ta.onblur=flushAnswer;
  $('prevEx').onclick=()=>go(prevOf(cur));$('nextEx').onclick=()=>go(nextOf(cur));
}
function flushAnswer(){
  clearTimeout(ansT);const ta=$('answer');if(!ta||!cur)return;
  if(ta.value!==rec(cur.key).answer){S[cur.key]={...rec(cur.key),answer:ta.value};if(!S[cur.key].status&&ta.value.trim())S[cur.key].status='progress';save(cur.key);renderStatsNav()}
  const sv=$('saved');if(sv)sv.textContent='Saved';
}
function renderStatsNav(){renderStats();renderNav();renderGrid()}
/* re-render without touching a text box you are typing in */
function renderAll(){
  renderStats();renderNav();
  if(!cur)return;
  if(document.activeElement?.matches('#view textarea,#view input')){renderGrid();refreshControls();return}
  const y=window.scrollY;renderView();window.scrollTo({top:y});
}
function refreshControls(){
  const r=rec(cur.key);
  $('flag').setAttribute('aria-pressed',!!r.flagged);$('flag').innerHTML=svg.flag+(r.flagged?'Flagged':'Flag');
  $('tgl').innerHTML=r.startedAt?svg.pause+'Pause':svg.play+(r.elapsed?'Resume':'Start');
  $('clock').classList.toggle('on',!!r.startedAt);$('clock').textContent=clockText(cur.key);
  const ov=spent(r)>=limitOf(cur.key);$('tbox').classList.toggle('over',ov);$('tup').hidden=!ov;
  document.querySelectorAll('.status button').forEach(b=>b.setAttribute('aria-pressed',r.status===b.dataset.v));
}

/* events */
$('wsList').onclick=ev=>{const b=ev.target.closest('.ws');if(b){flushAnswer();const w=WS[b.dataset.ws-1];go(w.items.find(visible)||w.items[0])}};
$('mWs').onchange=ev=>{flushAnswer();const w=WS[ev.target.value-1];go(w.items.find(visible)||w.items[0])};
$('view').addEventListener('click',ev=>{const b=ev.target.closest('.gx');if(b){flushAnswer();go(byKey[b.dataset.k])}});
const syncSet=()=>{$('defLim').value=$('mDefLim').value=(meta.limit||60)/60;$('auto').checked=$('mAuto').checked=meta.auto!==false};
$('defLim').onchange=$('mDefLim').onchange=ev=>{const v=parseFloat(ev.target.value);if(v>0){meta.limit=Math.round(v*60);saveMeta();syncSet();renderAll()}};
$('auto').onchange=$('mAuto').onchange=ev=>{meta.auto=ev.target.checked;saveMeta();syncSet()};
$('filt').onchange=$('mFilt').onchange=ev=>{filt=ev.target.value;$('filt').value=$('mFilt').value=filt;renderAll()};
const onQ=v=>{query=v.trim().toLowerCase();renderAll();if(query){const hit=ALL.find(visible);if(hit&&hit!==cur)go(hit)}};
let qT;$('q').oninput=ev=>{clearTimeout(qT);qT=setTimeout(()=>onQ(ev.target.value),250)};
$('mq').oninput=ev=>{clearTimeout(qT);qT=setTimeout(()=>onQ(ev.target.value),250)};
document.addEventListener('keydown',ev=>{
  if(ev.target.closest('textarea,input,select')||ev.metaKey||ev.ctrlKey||ev.altKey)return;
  const k=ev.key.toLowerCase();
  if(k===' '&&ev.target.closest('button,summary,a'))return;
  if(k==='arrowright'){go(nextOf(cur))}else if(k==='arrowleft'){go(prevOf(cur))}
  else if(k===' '){ev.preventDefault();toggleTimer(cur.key)}
  else if(k==='f'){patch(cur.key,{flagged:!rec(cur.key).flagged})}
  else if(k==='d'){patch(cur.key,{status:'done',elapsed:spent(rec(cur.key)),startedAt:null})}
  else if(k==='h'){const h=$('hint');if(h)h.open=!h.open}
});
window.addEventListener('pagehide',()=>{flushAnswer();SYNC.send(true)});
document.addEventListener('visibilitychange',()=>{if(document.hidden){flushAnswer();SYNC.send(true)}else SYNC.pull()});

/* tick */
setInterval(()=>{if(settle())renderAll();const c=$('clock');if(c){c.textContent=clockText(cur.key);const ov=spent(rec(cur.key))>=limitOf(cur.key);$('tbox').classList.toggle('over',ov);$('tup').hidden=!ov}if(Object.values(S).some(r=>r.startedAt))$('sTime').textContent=fmt(ALL.reduce((a,e)=>a+spent(rec(e.key)),0))},1000);

/* boot */
if(ONLINE)setSync('Saved in this browser');else SYNC.merge(SAVED);
settle();
cur=byKey[meta.last]||ALL[0];
syncSet();renderStats();renderNav();renderView();
})();
