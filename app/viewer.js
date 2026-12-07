/* 資料ビューア・エディタ：docs.html の中で復号して表示・編集（ダウンロード不要）
   - 表示: docx(docx-preview) / pdf(pdf.js) / pptx(pptx-preview) / xlsx(SheetJS) / md・txt・画像・音声・動画 / Driveリンク(プレビュー埋め込み)
   - 編集: docx・md・txt → 編集用HTML（mammoth）→ data/docs/e/<id>.enc.json に暗号化保存（元ファイルはそのまま残す）
   - 委員会の下書き（記入例）・統一書式は minutes.html の項目別エディタを画面内に埋め込み */
(function(root){
'use strict';
const V='app/vendor/';
const loaded={};
function loadScript(src){ return loaded[src]||(loaded[src]=new Promise((ok,ng)=>{ const s=document.createElement('script'); s.src=src; s.onload=()=>ok(); s.onerror=()=>{ delete loaded[src]; ng(new Error('表示用ライブラリを読み込めませんでした（通信状態を確認してください）')); }; document.head.appendChild(s); })); }
const LIB={
  jszip:async()=>{ await loadScript(V+'jszip.min.js'); return root.JSZip; },
  docx:async()=>{ await LIB.jszip(); await loadScript(V+'docx-preview.min.js'); return root.docx; },
  mammoth:async()=>{ await loadScript(V+'mammoth.browser.min.js'); return root.mammoth; },
  pdf:async()=>{ await loadScript(V+'pdfjs/pdf.min.js'); const p=root.pdfjsLib; p.GlobalWorkerOptions.workerSrc=V+'pdfjs/pdf.worker.min.js'; return p; },
  pptx:async()=>{ await loadScript(V+'pptx-preview.umd.js'); return root.pptxPreview; },
  xlsx:async()=>{ await loadScript('app/xlsx.full.min.js'); return root.XLSX; },
  dx:async()=>{ await LIB.jszip(); await loadScript('app/docxedit.js'); return root.DocxEdit; },
};
const KIND={'虐待防止委員会':'gyaku','身体拘束等適正化委員会':'kosoku','感染症対策委員会':'kansen','BCP・緊急時対策委員会':'bcp'};
const EDIT_FMT=new Set(['docx','md','txt']);
const IMG=new Set(['png','jpg','jpeg','gif','webp']);
const MIME={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',mp3:'audio/mpeg',mp4:'video/mp4'};
const fmtOf=it=>String(it.fmt||'').toLowerCase();
/* 項目別エディタ（minutes.html）で扱うもの */
function structured(it){ if(it.fmt==='min'||it.hasMinutes) return 'min'; if(it.type==='下書き（記入例）'&&(it.kind||KIND[it.cat])) return 'min'; if(it.type==='テンプレート'&&!it.link) return 'tpl'; return ''; }
function canEdit(it){ if(it.link) return false; const s=structured(it); if(s==='min') return true; if(s==='tpl') return !!(it.kind||KIND[it.cat]); return EDIT_FMT.has(fmtOf(it)); }
function editLabel(it){ return structured(it)==='tpl'?'この書式で作成':'編集'; }
function minutesUrl(it){ const s=structured(it); if(s==='tpl') return 'minutes.html?embed=1&kind='+encodeURIComponent(it.kind||KIND[it.cat]); return 'minutes.html?embed=1&id='+encodeURIComponent(it.id); }

/* ---------- 安全なHTML（保存・表示前に必ず通す） ---------- */
const DROP=new Set(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','LINK','META','FORM','INPUT','BUTTON','TEXTAREA','SELECT','SVG','MATH','TEMPLATE','NOSCRIPT','BASE']);
const KEEP=new Set(['P','DIV','SPAN','BR','HR','H1','H2','H3','H4','H5','H6','B','STRONG','I','EM','U','S','STRIKE','DEL','SUP','SUB','UL','OL','LI','TABLE','THEAD','TBODY','TFOOT','TR','TD','TH','COLGROUP','COL','CAPTION','A','IMG','BLOCKQUOTE','PRE','CODE','FONT','MARK','SMALL','DL','DT','DD','SECTION','ARTICLE']);
function sanitize(html){
  const doc=new DOMParser().parseFromString('<body>'+html+'</body>','text/html');
  const walk=el=>{ for(const n of [...el.childNodes]){
    if(n.nodeType===8){ n.remove(); continue; } if(n.nodeType!==1) continue;
    if(DROP.has(n.tagName)){ n.remove(); continue; }
    if(!KEEP.has(n.tagName)){ walk(n); n.replaceWith(...n.childNodes); continue; }
    for(const a of [...n.attributes]){ const k=a.name.toLowerCase(), v=a.value;
      let ok=false;
      if(k==='href') ok=/^(https?:|#|mailto:)/i.test(v);
      else if(k==='src') ok=n.tagName==='IMG'&&/^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(v);
      else if(['colspan','rowspan','alt','width','height','align','span'].includes(k)) ok=true;
      else if(k==='style'){ const m=/text-align:\s*(left|right|center|justify)/i.exec(v); if(m){ n.setAttribute('style','text-align:'+m[1].toLowerCase()); continue; } }
      if(!ok) n.removeAttribute(a.name); }
    if(n.tagName==='A'){ n.setAttribute('target','_blank'); n.setAttribute('rel','noopener noreferrer'); }
    walk(n); } };
  walk(doc.body); return doc.body.innerHTML;
}
/* ---------- Markdown → HTML（簡易） ---------- */
function mdToHtml(md){
  const E=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const inl=s=>E(s).replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/__([^_]+)__/g,'<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g,'$1<i>$2</i>').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g,'<a href="$2">$1</a>');
  const L=String(md).replace(/\r\n?/g,'\n').split('\n'); let out='', i=0;
  const isTbl=(a,b)=>/^\s*\|.*\|\s*$/.test(a||'')&&/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(b||'')&&/-/.test(b||'');
  const cells=l=>l.trim().replace(/^\||\|$/g,'').split('|').map(c=>c.trim());
  while(i<L.length){ const l=L[i];
    if(/^\s*$/.test(l)){ i++; continue; }
    let m;
    if((m=/^```/.exec(l))){ let b=[]; i++; while(i<L.length&&!/^```/.test(L[i])) b.push(L[i++]); i++; out+='<pre>'+E(b.join('\n'))+'</pre>'; continue; }
    if((m=/^(#{1,6})\s+(.*)$/.exec(l))){ const n=m[1].length; out+=`<h${n}>${inl(m[2])}</h${n}>`; i++; continue; }
    if(/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(l)){ out+='<hr>'; i++; continue; }
    if(isTbl(l,L[i+1])){ const h=cells(l); i+=2; let rows=''; while(i<L.length&&/^\s*\|/.test(L[i])){ rows+='<tr>'+cells(L[i]).map(c=>'<td>'+inl(c)+'</td>').join('')+'</tr>'; i++; }
      out+='<table><thead><tr>'+h.map(c=>'<th>'+inl(c)+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table>'; continue; }
    if(/^\s*([-*+]|\d+[.)])\s+/.test(l)){ // ネスト対応のリスト
      const stack=[]; 
      while(i<L.length&&(m=/^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(L[i]))){ const lv=Math.floor(m[1].replace(/\t/g,'  ').length/2), tag=/\d/.test(m[2])?'ol':'ul';
        while(stack.length>lv+1){ out+='</li></'+stack.pop()+'>'; }
        if(stack.length===lv+1){ if(stack[lv]!==tag){ out+='</li></'+stack.pop()+'><'+tag+'><li>'; stack.push(tag); } else out+='</li><li>'; }
        else { while(stack.length<lv+1){ out+='<'+tag+'><li>'; stack.push(tag); } }
        out+=inl(m[3]); i++; }
      while(stack.length) out+='</li></'+stack.pop()+'>'; continue; }
    if(/^\s*>/.test(l)){ let b=[]; while(i<L.length&&/^\s*>/.test(L[i])) b.push(L[i++].replace(/^\s*>\s?/,'')); out+='<blockquote>'+mdToHtml(b.join('\n'))+'</blockquote>'; continue; }
    let p=[]; while(i<L.length&&!/^\s*$/.test(L[i])&&!/^(#{1,6}\s|```|\s*([-*+]|\d+[.)])\s+|\s*>)/.test(L[i])&&!isTbl(L[i],L[i+1])) p.push(inl(L[i++])); out+='<p>'+p.join('<br>')+'</p>';
  }
  return out;
}
const txtToHtml=t=>String(t).replace(/\r\n?/g,'\n').split(/\n{2,}/).map(p=>'<p>'+p.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])).replace(/\n/g,'<br>')+'</p>').join('');

/* ---------- 編集内容 → Word(.docx) ---------- */
async function htmlToDocx(srcEl){
  const JSZip=await LIB.jszip();
  const X=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const media=[]; let pid=0;
  const BLOCK=/^(P|DIV|H[1-6]|UL|OL|TABLE|BLOCKQUOTE|PRE|HR|SECTION|ARTICLE|DL)$/;
  const jc=n=>{ const a=(n.style&&n.style.textAlign)||n.getAttribute&&n.getAttribute('align')||''; return /^(center|right|both|justify)$/.test(a)?`<w:jc w:val="${a==='justify'?'both':a}"/>`:''; };
  function run(t,f){ const pr=(f.b?'<w:b/>':'')+(f.i?'<w:i/>':'')+(f.u?'<w:u w:val="single"/>':'')+(f.s?'<w:strike/>':'')+(f.col?`<w:color w:val="${f.col}"/>`:'')+(f.sup?'<w:vertAlign w:val="superscript"/>':f.sub?'<w:vertAlign w:val="subscript"/>':'')+(f.mono?'<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>':'');
    return `<w:r>${pr?'<w:rPr>'+pr+'</w:rPr>':''}<w:t xml:space="preserve">${X(t)}</w:t></w:r>`; }
  function img(n){ const m=/^data:image\/(png|jpe?g|gif|bmp);base64,(.*)$/i.exec(n.getAttribute('src')||''); if(!m) return '';
    const ext=m[1].toLowerCase().replace('jpg','jpeg'); const k=media.length+1; media.push({name:'image'+k+'.'+ext,b64:m[2]});
    let w=n.naturalWidth||+n.getAttribute('width')||300, h=n.naturalHeight||+n.getAttribute('height')||200; const max=600; if(w>max){ h=Math.round(h*max/w); w=max; }
    const cx=w*9525, cy=h*9525; pid++;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${pid}" name="Picture ${pid}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${pid}" name="image${k}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${k}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`; }
  function runs(node,f){ let o='';
    for(const n of node.childNodes){
      if(n.nodeType===3){ const t=n.nodeValue.replace(/[\t\n\r ]+/g,' '); if(t) o+=run(t,f); continue; }
      if(n.nodeType!==1) continue; const g=n.tagName;
      if(g==='BR'){ o+='<w:r><w:br/></w:r>'; continue; }
      if(g==='IMG'){ o+=img(n); continue; }
      if(BLOCK.test(g)){ o+=runs(n,f); continue; }
      const h=Object.assign({},f); if(g==='B'||g==='STRONG') h.b=1; if(g==='I'||g==='EM') h.i=1; if(g==='U') h.u=1; if(g==='S'||g==='STRIKE'||g==='DEL') h.s=1; if(g==='SUP') h.sup=1; if(g==='SUB') h.sub=1; if(g==='CODE') h.mono=1; if(g==='A'){ h.u=1; h.col='1155CC'; }
      o+=runs(n,h); }
    return o; }
  const P=(inner,ppr)=>`<w:p>${ppr?'<w:pPr>'+ppr+'</w:pPr>':''}${inner}</w:p>`;
  const hasBlock=n=>[...n.children].some(c=>BLOCK.test(c.tagName));
  function blocks(node,ctx){ ctx=ctx||{}; let o='', inline=[];
    const flush=()=>{ if(!inline.length) return; const tmp=document.createElement('span'); inline.forEach(x=>tmp.appendChild(x.cloneNode(true))); const r=runs(tmp,ctx.f||{}); if(r.replace(/<w:r><w:t xml:space="preserve"> <\/w:t><\/w:r>/g,'')) o+=P(r,ctx.ppr||''); inline=[]; };
    for(const n of node.childNodes){
      if(n.nodeType===3||(n.nodeType===1&&!BLOCK.test(n.tagName))){ inline.push(n); continue; }
      if(n.nodeType!==1) continue; flush(); const g=n.tagName;
      if(/^H[1-6]$/.test(g)) o+=P(runs(n,{}),`<w:pStyle w:val="Heading${Math.min(+g[1],4)}"/>`+jc(n));
      else if(g==='UL'||g==='OL') o+=list(n,0);
      else if(g==='TABLE') o+=table(n)+P('','<w:spacing w:after="0"/>');
      else if(g==='HR') o+=P('','<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr>');
      else if(g==='PRE') o+=P(n.textContent.split('\n').map((l,i)=>(i?'<w:r><w:br/></w:r>':'')+run(l,{mono:1})).join(''));
      else if(g==='BLOCKQUOTE') o+=blocks(n,{ppr:'<w:ind w:left="567"/>'});
      else if(hasBlock(n)) o+=blocks(n,ctx);
      else o+=P(runs(n,ctx.f||{}),(ctx.ppr||'')+jc(n));
    }
    flush(); return o; }
  function list(n,lv){ let o='', k=0;
    for(const li of n.children){ if(li.tagName!=='LI') continue; k++;
      const own=document.createElement('span'); const subs=[];
      for(const c of li.childNodes){ if(c.nodeType===1&&(c.tagName==='UL'||c.tagName==='OL')) subs.push(c); else own.appendChild(c.cloneNode(true)); }
      const mark=n.tagName==='OL'?k+'.':'・';
      o+=P(run(mark+' ',{})+runs(own,{}),`<w:ind w:left="${420*(lv+1)}" w:hanging="300"/>`);
      for(const s of subs) o+=list(s,lv+1); }
    return o; }
  function table(t){
    const rows=[...t.rows]; let cols=0; const occ=[];
    const grid=rows.map((tr,r)=>{ const out=[]; let c=0; occ[r]=occ[r]||[];
      for(const td of tr.cells){ while(occ[r][c]){ out.push({cont:occ[r][c]}); c+=occ[r][c].cs; }
        const cs=Math.max(1,+td.getAttribute('colspan')||1), rs=Math.max(1,+td.getAttribute('rowspan')||1); const cell={td,cs,rs}; out.push(cell);
        for(let k=1;k<rs;k++){ occ[r+k]=occ[r+k]||[]; occ[r+k][c]={cs,ref:cell}; } c+=cs; }
      while(occ[r][c]){ out.push({cont:occ[r][c]}); c+=occ[r][c].cs; }
      cols=Math.max(cols,c); return out; });
    const W=9600; let cwArr=Array.from({length:cols},()=>Math.floor(W/Math.max(cols,1)));
    const ref=grid.find(r=>r.length===cols&&r.every(x=>!x.cont&&x.cs===1)); // 画面上の列幅の比率を引き継ぐ
    if(ref){ const ws=ref.map(x=>x.td.offsetWidth||0), sum=ws.reduce((a,b)=>a+b,0); if(sum>0) cwArr=ws.map(w=>Math.max(1100,Math.round(W*w/sum))); }
    const cwAt=(c,n)=>cwArr.slice(c,c+n).reduce((a,b)=>a+b,0);
    let o=`<w:tbl><w:tblPr><w:tblW w:w="${W}" w:type="dxa"/><w:tblBorders>${['top','left','bottom','right','insideH','insideV'].map(s=>`<w:${s} w:val="single" w:sz="4" w:space="0" w:color="8FA9B3"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${cwArr.map(w=>`<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
    for(const row of grid){ o+='<w:tr>'; let c=0;
      for(const x of row){ const c0=c; c+=x.cont?x.cont.cs:x.cs;
        if(x.cont){ o+=`<w:tc><w:tcPr><w:tcW w:w="${cwAt(c0,x.cont.cs)}" w:type="dxa"/>${x.cont.cs>1?`<w:gridSpan w:val="${x.cont.cs}"/>`:''}<w:vMerge/></w:tcPr><w:p/></w:tc>`; continue; }
        const th=x.td.tagName==='TH'; const inner=hasBlock(x.td)?blocks(x.td,{f:th?{b:1}:{}}):P(runs(x.td,th?{b:1}:{}),jc(x.td));
        o+=`<w:tc><w:tcPr><w:tcW w:w="${cwAt(c0,x.cs)}" w:type="dxa"/>${x.cs>1?`<w:gridSpan w:val="${x.cs}"/>`:''}${x.rs>1?'<w:vMerge w:val="restart"/>':''}${th?'<w:shd w:val="clear" w:color="auto" w:fill="E3F1F5"/>':''}</w:tcPr>${inner||'<w:p/>'}</w:tc>`; }
      o+='</w:tr>'; }
    return o+'</w:tbl>'; }
  const body=blocks(srcEl)||'<w:p/>';
  const doc=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const hs=(n,sz)=>`<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${n-1}"/></w:pPr><w:rPr><w:b/><w:color w:val="144A5D"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  const styles=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Yu Gothic" w:hAnsi="Yu Gothic" w:eastAsia="游ゴシック" w:cs="Yu Gothic"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US" w:eastAsia="ja-JP"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${hs(1,32)}${hs(2,28)}${hs(3,24)}${hs(4,22)}</w:styles>`;
  const z=new JSZip();
  z.file('[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Default Extension="bmp" ContentType="image/bmp"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`);
  z.file('_rels/.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  z.file('word/_rels/document.xml.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${media.map((m,i)=>`<Relationship Id="rIdImg${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.name}"/>`).join('')}</Relationships>`);
  z.file('word/document.xml',doc); z.file('word/styles.xml',styles);
  for(const m of media) z.file('word/media/'+m.name,m.b64,{base64:true});
  return z.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}

/* ---------- Driveリンク → 埋め込みプレビューURL ---------- */
function drivePreview(link){
  let m;
  if((m=/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([\w-]+)/.exec(link))) return `https://docs.google.com/${m[1]}/d/${m[2]}/preview`;
  if((m=/drive\.google\.com\/file\/d\/([\w-]+)/.exec(link))) return `https://drive.google.com/file/d/${m[1]}/preview`;
  if((m=/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)/.exec(link))) return `https://drive.google.com/embeddedfolderview?id=${m[1]}#list`;
  return '';
}


/* ---------- ピンチ／ダブルタップ／Ctrl+ホイールで拡大縮小 ----------
   o.get()=現在の倍率, o.min/o.max, o.commit(新倍率, anchor) … anchor={cx,cy:拡大前の内容座標, sx,sy:画面座標} */
function attachPinch(el,target,o){
  let pt=null, lastTap=0, lastXY=null;
  const d2=e=>Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);
  const mid=e=>({x:(e.touches[0].clientX+e.touches[1].clientX)/2,y:(e.touches[0].clientY+e.touches[1].clientY)/2});
  const anchorAt=(x,y)=>{ const r=target.getBoundingClientRect(); return {cx:x-r.left,cy:y-r.top,sx:x,sy:y}; };
  el.addEventListener('touchstart',e=>{ if(e.touches.length===2){ const m=mid(e); pt=Object.assign({d:d2(e),z:o.get(),f:1},anchorAt(m.x,m.y)); } },{passive:true});
  el.addEventListener('touchmove',e=>{ if(pt&&e.touches.length===2){ e.preventDefault(); const f=Math.min(o.max/pt.z,Math.max(o.min/pt.z,d2(e)/pt.d)); pt.f=f; target.style.transformOrigin=pt.cx+'px '+pt.cy+'px'; target.style.transform='scale('+f+')'; } },{passive:false});
  const end=e=>{ if(pt&&e.touches.length<2){ const a=pt; pt=null; target.style.transform=''; target.style.transformOrigin=''; if(Math.abs(a.f-1)>0.02) o.commit(a.z*a.f,a); } };
  el.addEventListener('touchend',e=>{ end(e);
    if(e.changedTouches.length===1&&e.touches.length===0&&!pt){ const t=e.changedTouches[0], now=Date.now();
      if(now-lastTap<320&&lastXY&&Math.hypot(t.clientX-lastXY.x,t.clientY-lastXY.y)<30){ lastTap=0; const z=o.get(); const a=anchorAt(t.clientX,t.clientY); o.commit(z<1.5?Math.min(o.max,2.5):o.min,a); }
      else { lastTap=now; lastXY={x:t.clientX,y:t.clientY}; } } },{passive:true});
  el.addEventListener('touchcancel',e=>{ pt=null; target.style.transform=''; },{passive:true});
  el.addEventListener('wheel',e=>{ if(!e.ctrlKey) return; e.preventDefault(); const z=o.get(); const nz=Math.min(o.max,Math.max(o.min,z*(e.deltaY<0?1.15:1/1.15))); if(Math.abs(nz-z)>0.01) o.commit(nz,anchorAt(e.clientX,e.clientY)); },{passive:false});
}
function keepAnchor(a,ratio,hs,vs){ // 拡大後も同じ場所が指の下に来るようスクロールを補正
  const hr=hs.getBoundingClientRect(); hs.scrollLeft=Math.max(0,a.cx*ratio-(a.sx-hr.left)); vs.scrollTop+=a.cy*(ratio-1); }
const scroller=el=>el.closest('.detail')||document.scrollingElement;

/* ========== 本体 ========== */
function create(ctx){
  const {esc,toast}=ctx; const cache=new Map(); let cleanup=null;
  async function bytesOf(it){ if(cache.has(it.id)) return cache.get(it.id);
    const r=await fetch('data/docs/f/'+it.id+'.bin?t='+Date.now(),{cache:'no-store'}); if(!r.ok) throw new Error('ファイルが見つかりません（追加直後は1〜2分後に再度お試しください）');
    const b=await ctx.SC.decryptBytes(ctx.sess().key,await r.arrayBuffer()); if(cache.size>6) cache.delete(cache.keys().next().value); cache.set(it.id,b); return b; }
  async function encBytes(path){ const r=await fetch(path+'?t='+Date.now(),{cache:'no-store'}); if(!r.ok) throw new Error(path+' '+r.status); return ctx.SC.decryptBytes(ctx.sess().key,await r.arrayBuffer()); }
  const editedDocx=it=>!!(it.edited&&it.edited.fmt==='docx');
  const pdfPathOf=(it,useEdited)=>useEdited?(it.edited&&it.edited.pdf===it.edited.rev?'data/docs/p/'+it.id+'-e'+it.edited.rev+'.bin':''):(it.pdf?'data/docs/p/'+it.id+'.bin':'');
  async function editedOf(it){ if(!it.edited||editedDocx(it)) return null;
    try{ const env=await ctx.C.fetchJSON('data/docs/e/'+it.id+'.enc.json'); return await ctx.SC.decryptJSON(ctx.sess().key,env); }catch(e){ if(/ 404/.test(e.message)) return null; throw e; } }
  const lsKey=id=>'sd_doc_'+id;
  function dispose(){ if(cleanup){ try{cleanup()}catch(e){} cleanup=null; } }
  function topbar(it,mode){
    const ed=canEdit(it);
    return `<div class="dtop"><div class="inner">
      <button type="button" class="icon" id="vback" aria-label="戻る">←</button>
      <div class="vt"><div class="vtt">${esc(it.title)}</div><div class="vts">${mode==='edit'?'編集中':esc(it.type)+' ・ '+esc((fmtOf(it)==='link'?'Drive':fmtOf(it)==='min'?'議事録':fmtOf(it)).toUpperCase())}</div></div>
      ${mode==='view'&&ed?`<button type="button" class="vbtn" id="vedit">${esc(editLabel(it))}</button>`:''}
      <button type="button" class="icon" id="vinfo" aria-label="詳細">ⓘ</button>
    </div></div>`;
  }
  const draftBanner=it=>it.type==='下書き（記入例）'?`<div class="vban draft"><b>下書き（記入例）</b>　実際の会議記録ではありません。開催後に日付・出席者・内容を実際のものに書き換えてください。</div>`:'';
  /* ---- 表示 ---- */
  async function view(box,it,opt){ dispose(); opt=opt||{};
    const s=structured(it), f=fmtOf(it);
    if(s==='min'&&(f==='min'||it.hasMinutes)) return frame(box,it,'view');
    box.innerHTML=topbar(it,'view')+`<div class="vbody">${draftBanner(it)}<div id="vnote"></div><div id="vc" class="vc"><div class="vload">復号して表示しています…</div></div></div>`;
    bindTop(box,it);
    const vc=box.querySelector('#vc'), note=box.querySelector('#vnote');
    try{
      if(it.link){ return showLink(vc,note,it); }
      const useEd=!opt.original&&editedDocx(it);
      let ed=null;
      if(!opt.original&&it.edited&&!useEd){ ed=await editedOf(it); }
      if(ed){ note.innerHTML=`<div class="vban">ブラウザで編集した版を表示しています（${esc(fmtTime(ed.savedAt))}）。<button type="button" class="lnk" id="vorig">元のファイルを表示</button></div>`;
        note.querySelector('#vorig').onclick=()=>view(box,it,{original:true});
        vc.innerHTML=`<div class="docview">${sanitize(ed.html)}</div>`; return; }
      if(opt.original&&it.edited) { note.innerHTML=`<div class="vban">元のファイル（編集前）を表示しています。<button type="button" class="lnk" id="vedv">編集版に戻る</button></div>`; note.querySelector('#vedv').onclick=()=>view(box,it); }
      if(s==='tpl') note.insertAdjacentHTML('beforeend',`<div class="vban">議事録の統一書式です。「この書式で作成」を押すと、この画面の中で項目ごとに入力できます。</div>`);
      if(f==='docx'||f==='pptx') return await showOffice(box,vc,note,it,useEd);
      const b=await bytesOf(it);
      if(f==='pdf') await pdfView(vc,b);
      else if(f==='xlsx'||f==='xls'||f==='csv') await showSheet(vc,b,f);
      else if(f==='md') vc.innerHTML=`<div class="docview">${sanitize(mdToHtml(new TextDecoder().decode(b)))}</div>`;
      else if(f==='txt') vc.innerHTML=`<div class="docview">${sanitize(txtToHtml(new TextDecoder().decode(b)))}</div>`;
      else if(IMG.has(f)) { const u=URL.createObjectURL(new Blob([b],{type:MIME[f]})); vc.innerHTML=`<img class="vimg" src="${u}" alt="">`; cleanup=()=>URL.revokeObjectURL(u); }
      else if(f==='mp3'||f==='mp4'){ const u=URL.createObjectURL(new Blob([b],{type:MIME[f]})); vc.innerHTML=f==='mp3'?`<audio controls src="${u}" style="width:100%"></audio>`:`<video controls playsinline src="${u}" style="width:100%"></video>`; cleanup=()=>URL.revokeObjectURL(u); }
      else vc.innerHTML=`<div class="vban">この形式（${esc(f.toUpperCase())}）は画面内で表示できません。ⓘ から保存してください。</div>`;
    }catch(e){ console.error(e); vc.innerHTML=`<div class="vban err">表示できませんでした: ${esc(e.message)}</div>`; }
  }
  function fmtTime(s){ if(!s) return ''; const d=new Date(s); if(isNaN(d)) return s; return d.toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+' JST'; }
  function bindTop(box,it){
    box.querySelector('#vback').onclick=()=>ctx.go('');
    box.querySelector('#vinfo').onclick=()=>ctx.go('d/'+it.id);
    const e=box.querySelector('#vedit'); if(e) e.onclick=()=>ctx.go('e/'+it.id);
  }
  /* ---- Word / PowerPoint: 元ファイルそのままの見た目（LibreOfficeでPDF化したものをpdf.jsで表示）。PDFが無ければ簡易表示 ---- */
  async function showOffice(box,vc,note,it,useEd){
    const f=fmtOf(it); const pp=pdfPathOf(it,useEd);
    if(useEd){ note.insertAdjacentHTML('beforeend',`<div class="vban">ブラウザで編集した版を表示しています（${esc(fmtTime(it.edited.at))}）。元の書式のまま文字だけ差し替えたWordです。<br><button type="button" class="lnk" id="vorig">元のファイルを表示</button><button type="button" class="lnk" id="vword">Wordで保存</button>${pp?'':'<br><span class="muted">この版のPDF化は次回の反映時に行われます。それまでは簡易表示（元より字間・行間が少し違って見えます）です。</span>'}</div>`);
      note.querySelector('#vorig').onclick=()=>view(box,it,{original:true});
      note.querySelector('#vword').onclick=async()=>{ try{ const b=await encBytes('data/docs/e/'+it.id+'.docx.bin'); download(new Blob([b],{type:MIME_DOCX}),(it.title||'資料').replace(/[\\/:*?"<>|]/g,'_')+'（編集版）.docx'); }catch(e){ toast('保存できませんでした: '+e.message); } }; }
    if(pp){ try{ const b=await encBytes(pp); return await pdfView(vc,b); }catch(e){ console.warn('PDF表示に失敗。簡易表示に切り替えます',e); } }
    if(!useEd&&!pp) note.insertAdjacentHTML('beforeend',`<div class="vban"><span class="muted">この資料はまだPDF化されていないため簡易表示です（元のレイアウトに近いですが、字間・行間・ヘッダー/フッターが少し違うことがあります）。サイトの更新（deploy）時に自動でPDF化され、元ファイルそのままの表示になります。</span></div>`);
    const bytes=useEd?await encBytes('data/docs/e/'+it.id+'.docx.bin'):await bytesOf(it);
    if(f==='docx') await showDocxFixed(vc,bytes); else await showPptx(vc,bytes);
  }
  const MIME_DOCX='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  function download(blob,name){ const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),60000); }
  /* 拡大縮小バー（−／倍率／＋／幅に合わせる） */
  const zbar=(label)=>`<div class="pzbar"><span id="pgn">${label}</span><button type="button" data-z="-" aria-label="縮小">−</button><span id="pzv">100%</span><button type="button" data-z="+" aria-label="拡大">＋</button><button type="button" data-z="fit" class="fit">幅に合わせる</button></div>`;
  const ZMIN=1, ZMAX=5;
  async function pdfView(vc,b){
    const pdfjs=await LIB.pdf();
    const doc=await pdfjs.getDocument({data:b.slice(0),cMapUrl:V+'pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:V+'pdfjs/standard_fonts/',isEvalSupported:false}).promise;
    vc.innerHTML=zbar('1 / '+doc.numPages+' ページ')+'<div class="pdfwrap" id="pdfwrap"><div class="pdfinner" id="pw"></div></div>';
    const wrap=vc.querySelector('#pdfwrap'), pw=vc.querySelector('#pw'), vs=scroller(vc); let zoom=1, W0=0, io=null; const tasks=new Map(); let ratio=1.414;
    const slots=[]; const dpr=Math.min(window.devicePixelRatio||1,3);
    const first=await doc.getPage(1); const v1=first.getViewport({scale:1}); ratio=v1.height/v1.width;
    for(let i=1;i<=doc.numPages;i++){ const d=document.createElement('div'); d.className='pslot'; d.dataset.p=i; d.innerHTML=`<span class="pno">${i}</span>`; pw.appendChild(d); slots.push(d); }
    const layout=async()=>{ W0=Math.max(200,wrap.clientWidth||vc.clientWidth||360); const W=W0*zoom; pw.style.width=W+'px';
      for(const d of slots){ const pg=await doc.getPage(+d.dataset.p); const v=pg.getViewport({scale:1}); d.style.width=W+'px'; d.style.height=Math.round(W*v.height/v.width)+'px'; }
      vc.querySelector('#pzv').textContent=Math.round(zoom*100)+'%'; };
    const render=async d=>{ const key=zoom; if(d._z===key||d._busy===key) return; d._busy=key; const prev=tasks.get(d); if(prev){ try{prev.cancel()}catch(e){} }
      const pg=await doc.getPage(+d.dataset.p); const v0=pg.getViewport({scale:1}); const W=W0*zoom; const cssH=W*v0.height/v0.width; const maxPx=14e6; const out=Math.max(1,Math.min(dpr*1.25,Math.sqrt(maxPx/(W*cssH)))); // 画素数の上限（iOSのcanvas制限）
      const vp=pg.getViewport({scale:(W/v0.width)*out}); const cv=document.createElement('canvas'); cv.width=Math.floor(vp.width); cv.height=Math.floor(vp.height); cv.style.cssText='width:100%;height:100%;display:block;position:relative;z-index:1;background:#fff';
      const t=pg.render({canvasContext:cv.getContext('2d'),viewport:vp}); tasks.set(d,t);
      try{ await t.promise; if(zoom!==key){ d._busy=0; return; } d.querySelectorAll('canvas').forEach(c=>c.remove()); d.appendChild(cv); d._z=key; d._busy=0; }catch(e){ d._busy=0; } };
    const mkio=()=>{ if(io) io.disconnect(); io=new IntersectionObserver(es=>es.forEach(e=>{ if(e.isIntersecting) render(e.target); else if(e.target._z){ e.target.querySelectorAll('canvas').forEach(c=>c.remove()); e.target._z=0; } }),{rootMargin:'900px 0px'}); slots.forEach(s=>io.observe(s)); };
    const setZoom=async(nz,a)=>{ nz=Math.min(ZMAX,Math.max(ZMIN,nz)); if(Math.abs(nz-zoom)<0.005) return; const r=nz/zoom; zoom=nz; await layout(); if(a) keepAnchor(a,r,wrap,vs); else if(zoom===1) wrap.scrollLeft=0; mkio(); };
    await layout(); mkio();
    vc.querySelectorAll('[data-z]').forEach(bt=>bt.onclick=()=>{ const k=bt.dataset.z; const r=wrap.getBoundingClientRect(); const a={cx:wrap.scrollLeft+wrap.clientWidth/2,cy:Math.max(0,-pw.getBoundingClientRect().top)+Math.min(innerHeight,wrap.clientHeight)/2,sx:r.left+wrap.clientWidth/2,sy:innerHeight/2};
      if(k==='fit') setZoom(1,null); else setZoom(k==='+'?zoom*1.4:zoom/1.4,Object.assign(a,{cy:(innerHeight/2)-pw.getBoundingClientRect().top})); });
    attachPinch(wrap,pw,{get:()=>zoom,min:ZMIN,max:ZMAX,commit:(nz,a)=>setZoom(nz,a)});
    const upd=()=>{ const top=innerHeight*0.3; let cur=1; for(const d of slots){ if(d.getBoundingClientRect().bottom>top){ cur=+d.dataset.p; break; } } const e=vc.querySelector('#pgn'); if(e) e.textContent=cur+' / '+doc.numPages+' ページ'; };
    let tick=false; const onsc=()=>{ if(!tick){ tick=true; requestAnimationFrame(()=>{ tick=false; upd(); }); } }; vs.addEventListener('scroll',onsc,{passive:true});
    const onrs=()=>{ clearTimeout(onrs.t); onrs.t=setTimeout(async()=>{ if(!wrap.isConnected) return; const w=wrap.clientWidth; if(Math.abs(w-W0)>2){ await layout(); mkio(); } },250); }; window.addEventListener('resize',onrs);
    cleanup=()=>{ vs.removeEventListener('scroll',onsc); window.removeEventListener('resize',onrs); if(io) io.disconnect(); tasks.forEach(t=>{try{t.cancel()}catch(e){}}); try{doc.destroy()}catch(e){} };
  }
  /* PDF化前の簡易表示（docx-preview・固定ページ・幅に合わせて縮小、拡大可） */
  async function showDocxFixed(vc,b){
    const docx=await LIB.docx(); vc.innerHTML=zbar('')+'<div class="fxhost" id="fxh"><div class="fxinner" id="fxi"></div></div>';
    const fxh=vc.querySelector('#fxh'), fxi=vc.querySelector('#fxi'), vs=scroller(vc); const host=document.createElement('div'); fxi.appendChild(host);
    await docx.renderAsync(new Blob([b]),host,null,{className:'docx',inWrapper:true,ignoreWidth:false,ignoreHeight:false,breakPages:true,renderHeaders:true,renderFooters:true,useBase64URL:true,experimental:true});
    const wr=host.querySelector('.docx-wrapper'); if(wr){ wr.style.padding='0'; wr.style.background='transparent'; }
    const sec=host.querySelector('section.docx'); const natW=(sec&&sec.offsetWidth)||794; let zoom=1;
    const apply=()=>{ const fit=Math.max(100,fxh.clientWidth)/natW; const sc=fit*zoom; host.style.transformOrigin='0 0'; host.style.transform='scale('+sc+')'; host.style.width=natW+'px'; fxi.style.width=natW*sc+'px'; fxi.style.height=host.scrollHeight*sc+'px'; vc.querySelector('#pzv').textContent=Math.round(zoom*100)+'%'; };
    apply();
    const setZoom=(nz,a)=>{ nz=Math.min(ZMAX,Math.max(ZMIN,nz)); if(Math.abs(nz-zoom)<0.005) return; const r=nz/zoom; zoom=nz; apply(); if(a) keepAnchor(a,r,fxh,vs); else if(zoom===1) fxh.scrollLeft=0; };
    vc.querySelectorAll('[data-z]').forEach(bt=>bt.onclick=()=>{ const k=bt.dataset.z; const r=fxh.getBoundingClientRect(); const a={cx:fxh.scrollLeft+fxh.clientWidth/2,cy:innerHeight/2-fxi.getBoundingClientRect().top,sx:r.left+fxh.clientWidth/2,sy:innerHeight/2}; if(k==='fit') setZoom(1,null); else setZoom(k==='+'?zoom*1.4:zoom/1.4,a); });
    attachPinch(fxh,fxi,{get:()=>zoom,min:ZMIN,max:ZMAX,commit:(nz,a)=>setZoom(nz,a)});
    const onrs=()=>{ clearTimeout(onrs.t); onrs.t=setTimeout(()=>{ if(fxh.isConnected) apply(); },250); }; window.addEventListener('resize',onrs); cleanup=()=>window.removeEventListener('resize',onrs);
  }
  async function showPptx(vc,b){
    vc.innerHTML='<div class="vload">スライドを読み込んでいます…</div>';
    let ratio=9/16; try{ const JSZip=await LIB.jszip(); const z=await JSZip.loadAsync(b); const p=await z.file('ppt/presentation.xml').async('string'); const m=/<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(p); if(m) ratio=(+m[2])/(+m[1]); }catch(e){}
    try{ const PP=await LIB.pptx(); vc.innerHTML=''; const host=document.createElement('div'); host.className='pptxhost'; vc.appendChild(host);
      const W=Math.min(vc.clientWidth||360,960); const pv=PP.init(host,{width:W,height:Math.round(W*ratio),mode:'list'}); await pv.preview(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));
      cleanup=()=>{ try{pv.destroy()}catch(e){} };
    }catch(e){ console.warn('pptx-preview failed, fallback to text',e); await pptxText(vc,b); }
  }
  async function pptxText(vc,b){ const JSZip=await LIB.jszip(); const z=await JSZip.loadAsync(b);
    const names=Object.keys(z.files).filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>(+a.match(/\d+/)[0])-(+b.match(/\d+/)[0])); let h='<div class="vban">スライドの文字だけを表示しています（図やレイアウトは省略）。</div>';
    for(const [i,n] of names.entries()){ const x=await z.file(n).async('string'); const ps=x.split(/<\/a:p>/).map(p=>(p.match(/<a:t>([^<]*)<\/a:t>/g)||[]).map(t=>t.replace(/<\/?a:t>/g,'')).join('')).filter(Boolean);
      h+=`<div class="slide-txt"><div class="pno2">スライド ${i+1}</div>${ps.map(p=>'<p>'+esc(p)+'</p>').join('')}</div>`; }
    vc.innerHTML=h; }
  async function showSheet(vc,b,f){ const XLSX=await LIB.xlsx(); const wb=XLSX.read(b,{type:'array'});
    vc.innerHTML=`<div class="chips scroll" id="sht">${wb.SheetNames.map((n,i)=>`<button type="button" class="chip${i?'':' on'}" data-i="${i}">${esc(n)}</button>`).join('')}</div><div class="sheetwrap" id="shc"></div>`;
    const show=i=>{ vc.querySelector('#shc').innerHTML=sanitize(XLSX.utils.sheet_to_html(wb.Sheets[wb.SheetNames[i]],{editable:false})); vc.querySelectorAll('#sht .chip').forEach(c=>c.classList.toggle('on',+c.dataset.i===i)); };
    vc.querySelectorAll('#sht .chip').forEach(c=>c.onclick=()=>show(+c.dataset.i)); show(0); }
  function showLink(vc,note,it){ const u=drivePreview(it.link||'');
    note.innerHTML=`<div class="vban">Googleドライブの資料です。表示には、この端末のブラウザで資料を見られるGoogleアカウントにログインしている必要があります。編集はGoogle側の画面で行います。<div class="vacts"><a class="btn sub" href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">Googleで開く・編集</a></div></div>`;
    if(!u){ vc.innerHTML=''; return; }
    vc.innerHTML=`<iframe class="gframe" src="${esc(u)}" title="${esc(it.title)}" referrerpolicy="no-referrer" allow="autoplay"></iframe>`; }
  /* ---- 項目別エディタ（minutes.html）を画面内に ---- */
  function frame(box,it,mode){ dispose();
    box.innerHTML=topbar(it,mode==='view'?'frame':'edit')+`<div class="vframe">${draftBanner(it)}<iframe id="mf" src="${esc(minutesUrl(it))}" title="議事録の編集"></iframe></div>`;
    box.querySelector('#vback').onclick=()=>ctx.go(''); box.querySelector('#vinfo').onclick=()=>ctx.go('d/'+it.id);
    cleanup=()=>{ ctx.reloadIndex&&ctx.reloadIndex(); };
  }
  /* ---- Word(.docx) の編集：元のXMLに文字だけ書き戻す（書式は元のまま） ---- */
  const gzB64=async str=>{ try{ if(typeof CompressionStream==='undefined') return {z:0,d:str}; const r=new Response(new Blob([new TextEncoder().encode(str)]).stream().pipeThrough(new CompressionStream('gzip'))); return {z:1,d:ctx.SC.b64(new Uint8Array(await r.arrayBuffer()))}; }catch(e){ return {z:0,d:str}; } };
  const ungzB64=async o=>{ if(!o.z) return o.d; const r=new Response(new Blob([ctx.SC.ub64(o.d)]).stream().pipeThrough(new DecompressionStream('gzip'))); return new TextDecoder().decode(await r.arrayBuffer()); };
  async function editDocx(box,it){
    box.innerHTML=topbar(it,'edit')+`<div class="vbody ed">${draftBanner(it)}
      <div class="est" id="est">読み込み中…</div>
      <div class="vban warn">氏名など個人が特定できる情報は書かないでください（イニシャル・記号で）。</div>
      <div class="vban">元のWordの書式（書体・大きさ・色・罫線・表の幅・ヘッダー/フッター）はそのまま残り、<b>文字だけ</b>が差し替わります。ここでの欄の大きさ・色は目安です（仕上がりは保存後の表示で確認できます）。表の左端の「＋」はその行と同じ書式の行を下に足し、「−」は行を消します。欄を選ぶと「＋段落」「×」が出ます。ヘッダー・フッター・図は編集できません。</div>
      <div class="dxhost" id="dxhost"><div class="vload">編集欄を作っています…</div></div>
      <div class="ebar"><button type="button" id="esave">保存（暗号化してGitHubへ）</button><button type="button" class="sub" id="eword">Wordで書き出し</button><button type="button" class="sub" id="ereset">変更を破棄</button></div>
      <div id="ebox"></div>
      <p class="hint">元のファイルはそのまま残ります。保存すると、文字を差し替えた Word（.docx）が「編集版」として別に暗号化保存され、表示は編集版になります（ⓘ → 元のファイルを表示 で切り替え）。</p></div>`;
    box.querySelector('#vback').onclick=()=>ctx.go('v/'+it.id); box.querySelector('#vinfo').onclick=()=>ctx.go('d/'+it.id);
    const est=box.querySelector('#est'), host=box.querySelector('#dxhost'); const st=t=>{ est.textContent=t; };
    let DX, zip, dom, model, baseAt=(it.edited&&it.edited.at)||'', restored=false;
    try{
      DX=await LIB.dx(); const JSZip=root.JSZip;
      const bytes=editedDocx(it)?await encBytes('data/docs/e/'+it.id+'.docx.bin'):await bytesOf(it);
      const L=await DX.load(bytes,JSZip); zip=L.zip; dom=L.dom;
      try{ const o=JSON.parse(localStorage.getItem(lsKey(it.id))||'null'); if(o&&o.xml&&o.base===baseAt){ dom=DX.parseXml(await ungzB64(o.xml)); restored=true; } }catch(e){ console.warn('autosave restore failed',e); }
      host.innerHTML=''; let tm=null;
      const autosave=()=>{ clearTimeout(tm); tm=setTimeout(async()=>{ try{ model.apply(); const xml=await gzB64(DX.serialize(dom)); localStorage.setItem(lsKey(it.id),JSON.stringify({t:Date.now(),base:baseAt,xml})); st('この端末に自動保存しました（'+new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})+'）。GitHubへはまだ保存していません'); }catch(e){ st('この端末に自動保存できませんでした（容量超過の可能性）。早めに保存してください'); } },600); };
      model=DX.build(host,dom,{changed:autosave,toast});
      DX.autosize(host);
      st(restored?'この端末に自動保存されていた編集中の内容を表示しています（まだGitHubには保存していません）':(editedDocx(it)?'編集版を開きました':'元のファイルを開きました')); if(restored) toast('自動保存されていた内容を表示しています');
    }catch(e){ console.error(e); host.innerHTML=`<div class="vban err">開けませんでした: ${esc(e.message)}</div>`; st(''); return; }
    const toBlob=async()=>{ model.apply(); return new Blob([await DX.toBlob(zip,dom)],{type:MIME_DOCX}); };
    box.querySelector('#eword').onclick=async()=>{ try{ download(await toBlob(),(it.title||'資料').replace(/[\\/:*?"<>|]/g,'_')+'（編集版）.docx'); }catch(e){ toast('Wordを作れませんでした: '+e.message); } };
    box.querySelector('#ereset').onclick=()=>{ if(!confirm('この端末の未保存の変更を破棄して、保存済みの内容に戻しますか？')) return; localStorage.removeItem(lsKey(it.id)); edit(box,it); };
    box.querySelector('#esave').onclick=()=>save();
    async function save(){
      const eb=box.querySelector('#ebox');
      if(!localStorage.getItem('gh_pat')) return ctx.patBox(eb,save);
      const b=box.querySelector('#esave'); b.disabled=true; eb.innerHTML='<div class="muted">暗号化してコミットしています…</div>';
      try{ const blob=await toBlob(); const enc=await ctx.SC.encryptBytes(ctx.sess().key,new Uint8Array(await blob.arrayBuffer()));
        const ref=await ctx.gh('/git/ref/heads/'+ctx.cfg.branch); const head=ref.object.sha; const cur=await ctx.freshIndex(head);
        const ci=cur.items.find(x=>x.id===it.id); if(!ci) throw new Error('一覧にこの資料が見つかりません（削除された可能性）');
        if((ci.edited&&ci.edited.at||'')!==(baseAt||'')&&!confirm('ほかの端末で、この資料が先に保存されています。上書きしますか？')){ b.disabled=false; eb.innerHTML=''; return; }
        const now=new Date().toISOString(); const rev=((ci.edited&&ci.edited.rev)||0)+1;
        ci.edited={at:now,size:enc.length,rev,fmt:'docx'}; cur.updated=now; cur.v=1;
        const files={['data/docs/e/'+it.id+'.docx.bin']:{b64:ctx.SC.b64(enc)},'data/docs/index.enc.json':{text:JSON.stringify(await ctx.SC.encryptJSON(ctx.sess().key,cur))}};
        const sha=await ctx.commitFiles(head,files,'docs: edit '+it.id);
        ctx.setIndex(cur); Object.assign(it,ci); baseAt=now; localStorage.removeItem(lsKey(it.id));
        eb.innerHTML=`<p class="ok">✓ 暗号化して保存しました（${sha.slice(0,7)}）。公開への反映まで1〜2分かかることがあります。元のファイルはそのまま残っています。</p>`; st('保存済み'); toast('保存しました');
      }catch(e){ console.error(e); eb.innerHTML=`<p class="err">保存に失敗しました: ${esc(e.message)}${e.status===422||e.status===409?'（同時更新の可能性。もう一度お試しください）':''}<br>変更はこの端末に自動保存されています。</p>`; }
      finally{ b.disabled=false; }
    }
  }
  /* ---- 編集（docx・md・txt） ---- */
  async function edit(box,it){ dispose();
    if(!canEdit(it)) return view(box,it);
    if(structured(it)) return frame(box,it,'edit');
    if(fmtOf(it)==='docx') return editDocx(box,it);
    box.innerHTML=topbar(it,'edit')+`<div class="vbody ed">${draftBanner(it)}
      <div class="etool" id="etool">
        <button type="button" data-c="bold" title="太字"><b>B</b></button>
        <button type="button" data-c="h2" title="見出し">見出し</button>
        <button type="button" data-c="p" title="本文">本文</button>
        <button type="button" data-c="ul" title="箇条書き">・箇条</button>
        <button type="button" data-c="center" title="中央揃え">中央</button>
        <button type="button" data-c="rowAdd" title="表の行を追加">行＋</button>
        <button type="button" data-c="rowDel" title="表の行を削除">行−</button>
        <button type="button" data-c="undo" title="元に戻す">↶</button>
        <button type="button" data-c="redo" title="やり直す">↷</button>
      </div>
      <div class="est" id="est">読み込み中…</div>
      <div class="vban warn">氏名など個人が特定できる情報は書かないでください（イニシャル・記号で）。</div>
      <div class="docview edoc" id="edoc" contenteditable="false" spellcheck="false"><div class="vload">編集用に変換しています…</div></div>
      <div class="ebar">
        <button type="button" id="esave">保存（暗号化してGitHubへ）</button>
        <button type="button" class="sub" id="eword">Wordで書き出し</button>
        <button type="button" class="sub" id="ereset">変更を破棄</button>
      </div>
      <div id="ebox"></div>
      <p class="hint">元のファイルはそのまま残ります。保存すると「編集版」として別に暗号化保存され、表示は編集版になります（ⓘ → 元のファイルを表示 で切り替え）。</p>
    </div>`;
    box.querySelector('#vback').onclick=()=>ctx.go('v/'+it.id); box.querySelector('#vinfo').onclick=()=>ctx.go('d/'+it.id);
    const ed=box.querySelector('#edoc'), est=box.querySelector('#est');
    let remote=null, baseAt=it.edited&&it.edited.at||'', lossy='';
    try{
      remote=await editedOf(it);
      let html;
      if(remote){ html=remote.html; baseAt=remote.savedAt||baseAt; }
      else { const b=await bytesOf(it); const f=fmtOf(it);
        if(f==='docx'){ const mm=await LIB.mammoth(); const r=await mm.convertToHtml({arrayBuffer:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)},{styleMap:['p[style-name=\'Title\'] => h1:fresh','p[style-name=\'Subtitle\'] => h2:fresh']}); html=r.value; lossy='Wordの文字の大きさ・色・フォント・セルの色・ページ設定などは編集画面では省略されます。'; }
        else if(f==='md') html=mdToHtml(new TextDecoder().decode(b));
        else html=txtToHtml(new TextDecoder().decode(b)); }
      html=sanitize(html);
      let restored=false;
      try{ const o=JSON.parse(localStorage.getItem(lsKey(it.id))||'null'); if(o&&o.html&&o.base===(baseAt||'')&&o.html!==html){ html=sanitize(o.html); restored=true; } }catch(e){}
      ed.innerHTML=html||'<p><br></p>'; ed.contentEditable='true';
      st(restored?'この端末に自動保存されていた編集中の内容を表示しています（まだGitHubには保存していません）':(remote?'編集版を開きました':'元のファイルから編集用に変換しました')+(lossy?'。'+lossy:''));
      if(restored) toast('自動保存されていた内容を表示しています');
    }catch(e){ console.error(e); ed.innerHTML=`<div class="vban err">開けませんでした: ${esc(e.message)}</div>`; st(''); return; }
    function st(t){ est.textContent=t; }
    let tm=null, dirty=false;
    const autosave=()=>{ clearTimeout(tm); tm=setTimeout(()=>{ try{ localStorage.setItem(lsKey(it.id),JSON.stringify({t:Date.now(),base:baseAt||'',html:ed.innerHTML})); st('この端末に自動保存しました（'+new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})+'）。GitHubへはまだ保存していません'); }catch(e){ st('この端末に自動保存できませんでした（容量超過の可能性）。早めに保存してください'); } },500); };
    ed.addEventListener('input',()=>{ dirty=true; autosave(); });
    ed.addEventListener('paste',e=>{ const h=e.clipboardData&&e.clipboardData.getData('text/html'), t=e.clipboardData&&e.clipboardData.getData('text/plain'); if(!h&&!t) return; e.preventDefault(); document.execCommand('insertHTML',false,h?sanitize(h):txtToHtml(t)); });
    const cellRow=()=>{ const s=getSelection(); if(!s.rangeCount) return null; let n=s.anchorNode; if(n&&n.nodeType===3) n=n.parentNode; return n&&n.closest&&ed.contains(n)?n.closest('tr'):null; };
    box.querySelector('#etool').addEventListener('mousedown',e=>{ if(e.target.closest('button')) e.preventDefault(); });
    box.querySelectorAll('#etool [data-c]').forEach(b=>b.onclick=()=>{ const c=b.dataset.c; ed.focus();
      if(c==='bold') document.execCommand('bold'); else if(c==='h2') document.execCommand('formatBlock',false,'h2'); else if(c==='p') document.execCommand('formatBlock',false,'p');
      else if(c==='ul') document.execCommand('insertUnorderedList'); else if(c==='center') document.execCommand('justifyCenter');
      else if(c==='undo') document.execCommand('undo'); else if(c==='redo') document.execCommand('redo');
      else if(c==='rowAdd'||c==='rowDel'){ const tr=cellRow(); if(!tr){ toast('表の中にカーソルを置いてから押してください'); return; }
        if(c==='rowAdd'){ const n=tr.cloneNode(true); n.querySelectorAll('td,th').forEach(td=>{ td.removeAttribute('rowspan'); td.innerHTML='<p><br></p>'; }); tr.after(n); }
        else { if(tr.parentNode.rows.length<=1){ toast('最後の1行は削除できません'); return; } if(!confirm('この行を削除しますか？')) return; tr.remove(); } }
      dirty=true; autosave(); });
    box.querySelector('#eword').onclick=async()=>{ try{ const blob=await htmlToDocx(ed); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=(it.title||'資料').replace(/[\\/:*?"<>|]/g,'_')+'（編集版）.docx'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),60000); }catch(e){ toast('Wordを作れませんでした: '+e.message); } };
    box.querySelector('#ereset').onclick=()=>{ if(!confirm('この端末の未保存の変更を破棄して、保存済みの内容に戻しますか？')) return; localStorage.removeItem(lsKey(it.id)); edit(box,it); };
    box.querySelector('#esave').onclick=()=>save();
    async function save(){
      const eb=box.querySelector('#ebox');
      if(!localStorage.getItem('gh_pat')) return ctx.patBox(eb,save);
      const b=box.querySelector('#esave'); b.disabled=true; eb.innerHTML='<div class="muted">暗号化してコミットしています…</div>';
      try{ const ref=await ctx.gh('/git/ref/heads/'+ctx.cfg.branch); const head=ref.object.sha; const cur=await ctx.freshIndex(head);
        const ci=cur.items.find(x=>x.id===it.id); if(!ci) throw new Error('一覧にこの資料が見つかりません（削除された可能性）');
        if((ci.edited&&ci.edited.at||'')!==(baseAt||'')&&!confirm('ほかの端末で、この資料が先に保存されています。上書きしますか？')){ b.disabled=false; eb.innerHTML=''; return; }
        const now=new Date().toISOString(); const html=sanitize(ed.innerHTML);
        const env=JSON.stringify(await ctx.SC.encryptJSON(ctx.sess().key,{v:1,id:it.id,html,savedAt:now,from:fmtOf(it),rev:((ci.edited&&ci.edited.rev)||0)+1}));
        ci.edited={at:now,size:env.length,rev:((ci.edited&&ci.edited.rev)||0)+1}; cur.updated=now; cur.v=1;
        const files={['data/docs/e/'+it.id+'.enc.json']:{text:env},'data/docs/index.enc.json':{text:JSON.stringify(await ctx.SC.encryptJSON(ctx.sess().key,cur))}};
        const sha=await ctx.commitFiles(head,files,'docs: edit '+it.id);
        ctx.setIndex(cur); Object.assign(it,ci); baseAt=now; dirty=false; localStorage.removeItem(lsKey(it.id));
        eb.innerHTML=`<p class="ok">✓ 暗号化して保存しました（${sha.slice(0,7)}）。公開への反映まで1〜2分かかることがあります。元のファイルはそのまま残っています。</p>`; st('保存済み'); toast('保存しました');
      }catch(e){ console.error(e); eb.innerHTML=`<p class="err">保存に失敗しました: ${esc(e.message)}${e.status===422||e.status===409?'（同時更新の可能性。もう一度お試しください）':''}<br>変更はこの端末に自動保存されています。</p>`; }
      finally{ b.disabled=false; }
    }
  }
  return {view,edit,dispose,canEdit,editLabel,structured};
}
root.DocViewer={create,sanitize,mdToHtml,htmlToDocx,drivePreview,canEdit,structured};
})(this);
