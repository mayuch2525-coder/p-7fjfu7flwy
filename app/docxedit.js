/* Word(.docx) の文字を元のXMLに書き戻す編集機能
   ・編集画面は document.xml の段落・表を項目ごとの入力欄にしたもの。保存時は「変わった段落の文字」だけを元の run（書式の単位）に差し込む
   ・書体・大きさ・色・罫線・表の幅・余白・ヘッダー/フッターなどは元のXMLのまま残る
   ・行の追加＝隣の行の複製（書式ごと）／段落の追加＝隣の段落の複製。元ファイルは一切変更しない（別の .docx として保存） */
(function(root){
'use strict';
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML_NS='http://www.w3.org/XML/1998/namespace';
const ln=n=>n.localName, isW=(n,name)=>n&&n.nodeType===1&&n.namespaceURI===W&&n.localName===name;
const kids=(n,name)=>[...n.childNodes].filter(c=>isW(c,name));
const kid=(n,name)=>[...n.childNodes].find(c=>isW(c,name))||null;
const attr=(n,name)=>n&&n.getAttributeNS(W,name);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function ancestorP(el){ let n=el.parentNode; while(n&&!isW(n,'p')) n=n.parentNode; return n; }
function inDeleted(el,stop){ for(let n=el.parentNode;n&&n!==stop;n=n.parentNode) if(isW(n,'del')||isW(n,'moveFrom')) return true; return false; }

/* 段落の文字（w:t／タブ／改行）を順番に並べたもの */
function leaves(p){
  const out=[]; const all=p.getElementsByTagNameNS(W,'*');
  for(const el of all){ if(ancestorP(el)!==p||inDeleted(el,p)) continue; const n=ln(el);
    if(n==='t') out.push({el,k:'t',text:el.textContent});
    else if(n==='tab'&&isW(el.parentNode,'r')) out.push({el,k:'tab',text:'\t'});
    else if((n==='br'&&(!attr(el,'type')||attr(el,'type')==='textWrapping'))||n==='cr') out.push({el,k:'br',text:'\n'}); }
  return out;
}
const textOf=p=>leaves(p).map(l=>l.text).join('');
const hasDrawing=p=>p.getElementsByTagNameNS(W,'drawing').length+p.getElementsByTagNameNS(W,'pict').length>0;

function parentRun(el){ let n=el.parentNode; while(n&&!isW(n,'r')) n=n.parentNode; return n; }
function stripRun(r){ const c=r.cloneNode(false); const pr=kid(r,'rPr'); if(pr) c.appendChild(pr.cloneNode(true)); return c; }
function mkT(text){ const t=document.createElementNS(W,'w:t'); t.setAttributeNS(XML_NS,'xml:space','preserve'); t.textContent=text; return t; }
function setT(el,text){ el.textContent=text; el.setAttributeNS(XML_NS,'xml:space','preserve'); }
function contentNodes(s){ // 文字列 → w:t / w:tab / w:br
  const out=[]; let buf=''; const flush=()=>{ if(buf){ out.push(mkT(buf)); buf=''; } };
  for(const ch of s){ if(ch==='\t'){ flush(); out.push(document.createElementNS(W,'w:tab')); } else if(ch==='\n'){ flush(); out.push(document.createElementNS(W,'w:br')); } else buf+=ch; }
  flush(); return out;
}
/* run を leaf の直後で分割し、新しい run を leaf の後ろに挿入する位置を返す */
function splitAfter(leafEl){ const r=parentRun(leafEl); const rest=[]; for(let n=leafEl.nextSibling;n;n=n.nextSibling) rest.push(n);
  const mid=stripRun(r); r.parentNode.insertBefore(mid,r.nextSibling);
  if(rest.length){ const tail=stripRun(r); rest.forEach(x=>tail.appendChild(x)); mid.parentNode.insertBefore(tail,mid.nextSibling); }
  return mid; }
function newRunFor(p){ const r=document.createElementNS(W,'w:r'); const first=[...p.getElementsByTagNameNS(W,'r')].find(x=>ancestorP(x)===p&&kid(x,'rPr')); const pr=first?kid(first,'rPr'):(kid(p,'pPr')&&kid(kid(p,'pPr'),'rPr')); if(pr) r.appendChild(pr.cloneNode(true)); return r; }

/* 段落の文字列を newText に変える。共通の前後を残し、変わった部分だけを直前の文字の書式で書く */
function applyText(p,newText){
  const L=leaves(p); const old=L.map(l=>l.text).join(''); if(old===newText) return false;
  let pre=0; const mn=Math.min(old.length,newText.length); while(pre<mn&&old[pre]===newText[pre]) pre++;
  let suf=0; while(suf<mn-pre&&old[old.length-1-suf]===newText[newText.length-1-suf]) suf++;
  const delFrom=pre, delTo=old.length-suf, ins=newText.slice(pre,newText.length-suf);
  // 位置情報
  let pos=0; const spans=L.map(l=>{ const s={l,a:pos,b:pos+l.text.length}; pos=s.b; return s; });
  // 挿入先（削除より前に決める）：直前の文字を含む leaf、先頭なら最初の leaf
  let anchor=null, off=0;
  if(pre>0){ const s=spans.find(s=>s.a<pre&&pre<=s.b); anchor=s.l; off=pre-s.a; }
  else if(spans.length){ anchor=spans[0].l; off=0; }
  // 削除
  const kill=[]; for(const s of spans){ const a=Math.max(s.a,delFrom), b=Math.min(s.b,delTo); if(a>=b) continue;
    if(s.l.k==='t'){ const t=s.l.el.textContent; setT(s.l.el,t.slice(0,a-s.a)+t.slice(b-s.a)); if(s.l===anchor&&pre>0){ /* 直前文字は削除範囲外 */ } }
    else kill.push(s.l.el); }
  // 挿入
  if(ins){
    const simple=!/[\t\n]/.test(ins);
    if(anchor&&anchor.k==='t'&&anchor.el.parentNode){
      if(simple){ const t=anchor.el.textContent; const o=Math.min(off,t.length); setT(anchor.el,t.slice(0,o)+ins+t.slice(o)); }
      else { const t=anchor.el.textContent; const o=Math.min(off,t.length); const head=t.slice(0,o), tail=t.slice(o); const r=parentRun(anchor.el);
        const rest=[]; for(let n=anchor.el.nextSibling;n;n=n.nextSibling) rest.push(n);
        setT(anchor.el,head); const mid=stripRun(r); contentNodes(ins).forEach(x=>mid.appendChild(x)); r.parentNode.insertBefore(mid,r.nextSibling);
        if(tail||rest.length){ const tl=stripRun(r); if(tail) tl.appendChild(mkT(tail)); rest.forEach(x=>tl.appendChild(x)); mid.parentNode.insertBefore(tl,mid.nextSibling); } }
    } else if(anchor&&anchor.el.parentNode){ // タブ・改行のそば
      if(pre>0){ const mid=splitAfter(anchor.el); contentNodes(ins).forEach(x=>mid.appendChild(x)); }
      else { const r=parentRun(anchor.el); const mid=stripRun(r); contentNodes(ins).forEach(x=>mid.appendChild(x)); r.parentNode.insertBefore(mid,r); }
    } else { const r=newRunFor(p); contentNodes(ins).forEach(x=>r.appendChild(x)); p.appendChild(r); }
  }
  kill.forEach(el=>{ const r=parentRun(el); el.remove(); if(r&&![...r.childNodes].some(c=>c.nodeType===1&&ln(c)!=='rPr')) r.remove(); });
  // 空になった run を整理（書式の入った空の run は残す）
  return true;
}

/* 複製：書式（pPr・最初の run の rPr）だけ残して空にした段落 */
function emptyParagraph(p){
  const c=p.cloneNode(false); const pPr=kid(p,'pPr'); if(pPr){ const pc=pPr.cloneNode(true); const sp=kid(pc,'sectPr'); if(sp) pc.removeChild(sp); c.appendChild(pc); }
  const r=newRunFor(p); c.appendChild(r); return c;
}
function emptyCell(tc){ const c=tc.cloneNode(false); const pr=kid(tc,'tcPr'); if(pr) c.appendChild(pr.cloneNode(true));
  const p=[...tc.childNodes].find(n=>isW(n,'p')); c.appendChild(p?emptyParagraph(p):document.createElementNS(W,'w:p')); return c; }
function cloneRow(tr){ const c=tr.cloneNode(false); for(const n of tr.childNodes){ if(isW(n,'tc')){ const e=emptyCell(n); const vm=e.getElementsByTagNameNS(W,'vMerge')[0]; if(vm) vm.parentNode.removeChild(vm); c.appendChild(e); } else if(isW(n,'trPr')||isW(n,'tblPrEx')) c.appendChild(n.cloneNode(true)); }
  const tp=kid(c,'trPr'); if(tp){ for(const x of ['cnfStyle']) kids(tp,x).forEach(y=>tp.removeChild(y)); } return c; }

/* ---------- 読み込み／書き出し ---------- */
async function load(bytes,JSZip){
  const zip=await JSZip.loadAsync(bytes); const f=zip.file('word/document.xml'); if(!f) throw new Error('Word文書として読めませんでした');
  const xml=await f.async('string'); return {zip,dom:parseXml(xml)};
}
function parseXml(xml){ const d=new DOMParser().parseFromString(xml,'application/xml'); if(d.getElementsByTagName('parsererror').length) throw new Error('文書の中身を解析できませんでした'); return d; }
const serialize=dom=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'+new XMLSerializer().serializeToString(dom).replace(/^<\?xml[^>]*\?>\s*/,'');
async function toBlob(zip,dom){ zip.file('word/document.xml',serialize(dom)); return zip.generateAsync({type:'uint8array',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}); }

/* ---------- 編集画面 ---------- */
function pStyle(p){ // 見た目の手がかり（編集欄の大きさ・太さ・色・揃え）
  const st={}; const ppr=kid(p,'pPr'); const jc=ppr&&kid(ppr,'jc'); if(jc){ const v=attr(jc,'val'); if(v==='center'||v==='right') st.al=v; if(v==='both') st.al='left'; }
  const run=[...p.getElementsByTagNameNS(W,'r')].find(r=>ancestorP(r)===p&&kid(r,'t')); const rp=run&&kid(run,'rPr')||(ppr&&kid(ppr,'rPr'));
  if(rp){ const b=kid(rp,'b'); if(b&&attr(b,'val')!=='0'&&attr(b,'val')!=='false') st.b=1; const sz=kid(rp,'sz'); if(sz) st.sz=+attr(sz,'val')/2; const c=kid(rp,'color'); if(c&&/^[0-9A-Fa-f]{6}$/.test(attr(c,'val')||'')) st.col='#'+attr(c,'val'); }
  return st; }
function fieldStyle(st){ let s=''; if(st.al) s+='text-align:'+st.al+';'; if(st.b) s+='font-weight:700;'; if(st.col) s+='color:'+st.col+';'; const px=st.sz?Math.max(12,Math.min(22,Math.round(st.sz*1.3))):14; s+='font-size:'+px+'px;'; return s; }
function cellFill(tc){ const pr=kid(tc,'tcPr'); const sh=pr&&kid(pr,'shd'); const f=sh&&attr(sh,'fill'); return f&&/^[0-9A-Fa-f]{6}$/.test(f)?'#'+f:''; }

function build(host,dom,hooks){
  const body=dom.getElementsByTagNameNS(W,'body')[0]; const fields=[]; let cnt=0;
  const cellW=tc=>{ const w=kid(kid(tc,'tcPr')||tc,'tcW'); return w?+attr(w,'w')||0:0; };
  function field(p,box){
    const wrap=document.createElement('div'); wrap.className='dxp'; const ta=document.createElement('textarea'); ta.value=textOf(p); ta.rows=1; ta.spellcheck=false; ta.setAttribute('style',fieldStyle(pStyle(p)));
    const lines=ta.value.split('\n').reduce((a,l)=>a+1+Math.floor(l.length/26),0); ta.style.minHeight=Math.max(1,lines)*1.6+1.2+'em';
    if(!ta.value) ta.placeholder='（空欄）'; ta.className=ta.value?'':'empty';
    ta.addEventListener('input',()=>{ ta.classList.toggle('empty',!ta.value); size(ta); hooks.changed(); });
    wrap.appendChild(ta); wrap._p=p; ta._p=p; fields.push(ta);
    if(hasDrawing(p)){ const t=document.createElement('span'); t.className='dxtag'; t.textContent='図あり（そのまま残ります）'; wrap.appendChild(t); }
    const ppr=kid(p,'pPr'); const sect=ppr&&kid(ppr,'sectPr'); const siblings=[...p.parentNode.childNodes].filter(n=>isW(n,'p')).length;
    if(siblings>1&&!sect){ const del=document.createElement('button'); del.type='button'; del.className='dxx'; del.title='この段落を削除'; del.textContent='×'; del.onclick=()=>{ if(!ta.value||confirm('この段落を削除しますか？')){ p.parentNode.removeChild(p); wrap.remove(); fields.splice(fields.indexOf(ta),1); hooks.changed(); } }; wrap.appendChild(del); }
    const add=document.createElement('button'); add.type='button'; add.className='dxa'; add.title='この下に段落を追加（書式はこの段落と同じ）'; add.textContent='＋段落'; add.onclick=()=>{ const np=emptyParagraph(p); p.parentNode.insertBefore(np,p.nextSibling); const nw=field(np,box); wrap.after(nw); nw.querySelector('textarea').focus(); hooks.changed(); };
    wrap.appendChild(add);
    return wrap; }
  function table(tbl){
    const wrap=document.createElement('div'); wrap.className='dxtw'; const t=document.createElement('table'); t.className='dxt'; wrap.appendChild(t);
    const grid=kid(tbl,'tblGrid'); const gw=grid?kids(grid,'gridCol').map(g=>+attr(g,'w')||0):[]; const total=gw.reduce((a,b)=>a+b,0)||9000;
    const cg=document.createElement('colgroup'); const c0=document.createElement('col'); c0.style.width='40px'; cg.appendChild(c0); gw.forEach(w=>{ const c=document.createElement('col'); c.style.width=(100*w/total).toFixed(2)+'%'; cg.appendChild(c); }); t.appendChild(cg);
    t.style.minWidth=(gw.length>3?gw.length*150+40:0)+'px';
    const tb=document.createElement('tbody'); t.appendChild(tb);
    const rowEl=tr=>{ const r=document.createElement('tr'); r._tr=tr;
      const ct=document.createElement('td'); ct.className='dxrc'; r.appendChild(ct);
      for(const tc of kids(tr,'tc')){ const td=document.createElement('td'); const gs=kid(kid(tc,'tcPr')||tc,'gridSpan'); if(gs&&+attr(gs,'val')>1) td.colSpan=+attr(gs,'val'); const fl=cellFill(tc); if(fl) td.style.background=fl; blocks(tc,td); r.appendChild(td); }
      const a=document.createElement('button'); a.type='button'; a.className='dxa'; a.textContent='＋'; a.title='この下に行を追加（書式はこの行と同じ）'; a.setAttribute('aria-label','この下に行を追加');
      a.onclick=()=>{ const nr=cloneRow(tr); tr.parentNode.insertBefore(nr,tr.nextSibling); const re=rowEl(nr); r.after(re); const f=re.querySelector('textarea'); if(f) f.focus(); hooks.changed(); };
      const d=document.createElement('button'); d.type='button'; d.className='dxx'; d.textContent='−'; d.title='この行を削除'; d.setAttribute('aria-label','この行を削除');
      d.onclick=()=>{ if(kids(tbl,'tr').length<=1){ hooks.toast('最後の1行は削除できません'); return; } if(!confirm('この行を削除しますか？')) return; tr.parentNode.removeChild(tr); r.querySelectorAll('textarea').forEach(x=>{ const i=fields.indexOf(x); if(i>=0) fields.splice(i,1); }); r.remove(); hooks.changed(); };
      ct.appendChild(a); ct.appendChild(d); return r; };
    for(const tr of kids(tbl,'tr')) tb.appendChild(rowEl(tr));
    return wrap; }
  function blocks(parent,box){ for(const n of parent.childNodes){ if(isW(n,'p')) box.appendChild(field(n,box)); else if(isW(n,'tbl')) box.appendChild(table(n)); else if(isW(n,'sdt')){ const c=kid(n,'sdtContent'); if(c) blocks(c,box); } } }
  blocks(body,host);
  return {fields, apply(){ let n=0; for(const ta of fields){ if(applyText(ta._p,ta.value)) n++; } return n; }};
}
function size(ta){ ta.style.height='auto'; ta.style.height=(ta.scrollHeight+2)+'px'; }
function autosize(host){ const io=new IntersectionObserver(es=>es.forEach(e=>{ if(e.isIntersecting){ size(e.target); io.unobserve(e.target); } }),{rootMargin:'400px'}); host.querySelectorAll('textarea').forEach(t=>io.observe(t)); return io; }

root.DocxEdit={load,build,autosize,toBlob,serialize,parseXml,applyText,textOf,leaves,emptyParagraph,cloneRow,W};
})(this);
