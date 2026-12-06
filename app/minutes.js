/* 委員会議事録エディタ（合言葉で復号、GitHubへ暗号化保存） */
(async()=>{
'use strict';
const C=SalesCommon, SC=SalesCrypto, root=document.getElementById('root');
const cfg=await C.loadConfig();
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const toast=t=>{ const e=document.getElementById('toast'); e.innerHTML='<span>'+esc(t)+'</span>'; setTimeout(()=>e.innerHTML='',3500); };
const q=new URLSearchParams(location.search);
if(q.get('embed')){ document.body.classList.add('embed'); const bs=document.createElement('base'); bs.target='_top'; document.head.appendChild(bs); }
let sess=null, IDX={items:[]}, item=null, data=null, kind='', recId='', dirty=false, saving=false, lastLocal=0;
const META=MINUTES_META, TPL=MINUTES_TPL, SPECL=MINUTES_SPEC_LABELS, SPECC=MINUTES_SPEC_CHECKS, FOOT=MINUTES_FOOT;
const CAT={gyaku:'虐待防止委員会',kosoku:'身体拘束等適正化委員会',kansen:'感染症対策委員会',bcp:'BCP・緊急時対策委員会'};
const GH='https://api.github.com/repos/'+cfg.repo;
async function gh(p,opt={},raw){ const r=await fetch(p.startsWith('http')?p:GH+p,Object.assign({},opt,{cache:'no-store',headers:Object.assign({'Authorization':'Bearer '+localStorage.getItem('gh_pat'),'Accept':raw?'application/vnd.github.raw+json':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},opt.body?{'Content-Type':'application/json'}:{})}));
  if(!r.ok){ const t=await r.text(); const e=new Error('GitHub '+r.status+': '+t.slice(0,200)); e.status=r.status; throw e; } return raw?r.text():r.json(); }
async function commitFiles(parent,files,msg){
  const pc=await gh('/git/commits/'+parent); const tree=[];
  for(const [path,f] of Object.entries(files)){
    if(f.del){ tree.push({path,mode:'100644',type:'blob',sha:null}); continue; }
    const b=await gh('/git/blobs',{method:'POST',body:JSON.stringify(f.b64!=null?{content:f.b64,encoding:'base64'}:{content:f.text,encoding:'utf-8'})}); tree.push({path,mode:'100644',type:'blob',sha:b.sha}); }
  const t=await gh('/git/trees',{method:'POST',body:JSON.stringify({base_tree:pc.tree.sha,tree})});
  const c=await gh('/git/commits',{method:'POST',body:JSON.stringify({message:msg,tree:t.sha,parents:[parent]})});
  await gh('/git/refs/heads/'+cfg.branch,{method:'PATCH',body:JSON.stringify({sha:c.sha,force:false})}); return c.sha;
}
async function loadIndex(){ try{ const env=await C.fetchJSON('data/docs/index.enc.json'); IDX=await SC.decryptJSON(sess.key,env); }catch(e){ if(/ 404/.test(e.message)) IDX={v:1,items:[]}; else throw e; } if(!IDX.items) IDX.items=[]; }
async function freshIndex(head){ try{ const t=await gh('/contents/data/docs/index.enc.json?ref='+head,{},true); return await SC.decryptJSON(sess.key,JSON.parse(t)); }catch(e){ if(e.status===404) return {v:1,items:[]}; throw e; } }
function inferKind(it){ if(it&&it.kind) return it.kind; const c=it&&it.cat||''; for(const [k,v] of Object.entries(CAT)) if(c===v||c.indexOf(META[k]&&META[k].name||k)>=0) return k; const t=(it&&it.title)||''; if(/虐待/.test(t)) return 'gyaku'; if(/身体拘束|拘束等/.test(t)) return 'kosoku'; if(/感染/.test(t)) return 'kansen'; if(/BCP|緊急/.test(t)) return 'bcp'; return ''; }
function lsKey(){ return 'sd_min_'+(recId||('tpl_'+kind)); }
function clone(o){ return JSON.parse(JSON.stringify(o)); }
function blankCase(){ return {sym:'',how:'',body:'',reason:'',c1:'',c1why:'',c2:'',c2why:'',c3:'',c3why:'',agree:'',rec:'',end:''}; }
async function loadRemoteMinutes(id){ try{ const env=await C.fetchJSON('data/docs/m/'+id+'.enc.json'); return await SC.decryptJSON(sess.key,env); }catch(e){ if(/ 404/.test(e.message)) return null; throw e; } }

function val(id){ const e=document.getElementById(id); return e?e.value:''; }
function checked(name){ return [...document.querySelectorAll('input[name="'+name+'"]:checked')].map(x=>x.value); }
function isEx(s){ return /(?:^|\n)例[：:]/.test(s||''); }
function clsEx(s){ return isEx(s)?' ex':''; }

function collect(){
  if(!data) return data;
  const d=data;
  d.draftLabel=!!document.getElementById('draftLabel')?.checked;
  d.title=val('f_title'); d.year=val('f_year'); d.times=val('f_times');
  d.form=(checked('f_form')[0]||''); d.formWith=val('f_formWith');
  d.datetime=val('f_datetime'); d.method=checked('f_method');
  d.place=val('f_place'); d.chair=val('f_chair'); d.recorder=val('f_recorder'); d.confirmer=val('f_confirmer');
  d.agenda=val('f_agenda'); d.absent=val('f_absent'); d.change=val('f_change');
  d.attendees=[...document.querySelectorAll('#att_body tr')].map(tr=>({sec:tr.querySelector('[data-k=sec]').value,name:tr.querySelector('[data-k=name]').value,role:tr.querySelector('[data-k=role]').value,att:tr.querySelector('[data-k=att]').value}));
  d.rows=[...document.querySelectorAll('#row_body tr')].map(tr=>({no:tr.querySelector('[data-k=no]').value,topic:tr.querySelector('[data-k=topic]').value,body:tr.querySelector('[data-k=body]').value,decision:tr.querySelector('[data-k=decision]').value}));
  d.actions=[...document.querySelectorAll('#act_body tr')].map(tr=>({body:tr.querySelector('[data-k=body]').value,who:tr.querySelector('[data-k=who]').value,due:tr.querySelector('[data-k=due]').value}));
  const spec={}; for(const lab of (SPECL[kind]||[])){ const ta=document.querySelector('textarea[data-spec="'+CSS.escape(lab)+'"]'); const ch=checked('sp_'+lab); spec[lab]=(ch.length?ch.map(x=>'□'+x).join(' ').replace(/□/g,'□ ')+'\n':'')+(ta?ta.value:''); }
  d.spec=spec;
  if(kind==='kosoku'){ d.kosokuNoneCheck=(checked('f_knone')[0]||''); d.kosokuNoneNote=val('f_knot'); 
    d.kosokuCases=[...document.querySelectorAll('#case_body tr')].map(tr=>{ const o={}; for(const inp of tr.querySelectorAll('[data-k]')) o[inp.dataset.k]=inp.value; return o; }); }
  d.shareMethods=checked('f_share'); d.shareOther=val('f_shareOther'); d.shareText=val('f_shareText'); d.shareDetail=val('f_shareDetail');
  d.future=val('f_future'); d.nextDate=val('f_nextDate'); d.nextNote=val('f_nextNote');
  d.recSign=val('f_recSign'); d.recDate=val('f_recDate'); d.confSign=val('f_confSign'); d.confDate=val('f_confDate'); d.note=val('f_note');
  return d;
}
function mark(){ dirty=true; lastLocal=Date.now(); try{ collect(); localStorage.setItem(lsKey(),JSON.stringify({t:lastLocal,data})); }catch(e){} updStatus(); }
function updStatus(){ const el=document.getElementById('st'); if(!el) return; const a=dirty?'この端末に自動保存済み（未コミット）':'保存済み'; el.textContent=a+(recId?'　id:'+recId.slice(0,8):'　（新規）'); }

function ta(id,v,rows){ return `<textarea id="${id}" class="${clsEx(v).trim()}" rows="${rows||4}">${esc(v||'')}</textarea>`; }
function inp(id,v,ph){ return `<input type="text" id="${id}" class="${clsEx(v).trim()}" value="${esc(v||'')}" placeholder="${esc(ph||'')}">`; }
function boxes(name,items,sel){ const s=new Set(sel||[]); return `<div class="chk">`+items.map(i=>`<label><input type="checkbox" name="${esc(name)}" value="${esc(i)}"${s.has(i)?' checked':''}> ${esc(i)}</label>`).join('')+`</div>`; }

function attRow(a){ a=a||{sec:'',name:'',role:'',att:''}; return `<tr><td><input data-k="sec" value="${esc(a.sec)}"></td><td><input data-k="name" value="${esc(a.name)}" placeholder="（空欄）"></td><td><input data-k="role" class="${clsEx(a.role).trim()}" value="${esc(a.role)}"></td><td><input data-k="att" value="${esc(a.att)}" placeholder="出席／リモート／欠席"></td><td class="no-print"><button type="button" class="rowbtn dg" data-del>削除</button></td></tr>`; }
function topicRow(r){ r=r||{no:'',topic:'',body:'',decision:''}; return `<tr><td><input data-k="no" value="${esc(r.no)}" style="width:3em"></td><td><textarea data-k="topic" class="${clsEx(r.topic).trim()}">${esc(r.topic)}</textarea></td><td><textarea data-k="body" class="${clsEx(r.body).trim()}">${esc(r.body)}</textarea></td><td><textarea data-k="decision" class="${clsEx(r.decision).trim()}">${esc(r.decision)}</textarea></td><td class="no-print"><button type="button" class="rowbtn dg" data-del>削除</button></td></tr>`; }
function actRow(a){ a=a||{body:'',who:'',due:''}; return `<tr><td><textarea data-k="body" class="${clsEx(a.body).trim()}">${esc(a.body)}</textarea></td><td><input data-k="who" class="${clsEx(a.who).trim()}" value="${esc(a.who)}"></td><td><input data-k="due" class="${clsEx(a.due).trim()}" value="${esc(a.due)}"></td><td class="no-print"><button type="button" class="rowbtn dg" data-del>削除</button></td></tr>`; }
function caseRow(c,i){ c=c||blankCase(); const labs=[['sym','対象者（記号）'],['how','態様・時間'],['body','心身の状況'],['reason','緊急やむを得ない理由'],['c1','切迫性（満たす／満たさない）'],['c1why','切迫性の根拠'],['c2','非代替性'],['c2why','非代替性の根拠'],['c3','一時性'],['c3why','一時性の根拠'],['agree','本人・家族への説明と同意'],['rec','記録の充足'],['end','解除の検討・見直し日']];
  return `<tr><th class="no-print">${i+1}</th>`+labs.map(([k,lb])=>`<td><div class="fl">${esc(lb)}</div><textarea data-k="${k}" rows="2">${esc(c[k]||'')}</textarea></td>`).join('')+`<td class="no-print"><button type="button" class="rowbtn dg" data-del>削除</button></td></tr>`; }

function render(){
  const d=data, name=(META[kind]||{}).name||'委員会';
  const formSel=d.form?[d.form]:[]; const method=d.method||[];
  root.innerHTML=`
  <div class="bar no-print">
    <div class="st" id="st"></div>
    <button type="button" id="b_save">GitHubに保存</button>
    <button type="button" class="sub" id="b_new">新しい議事録として作成</button>
    <button type="button" class="sub" id="b_print">印刷</button>
    <button type="button" class="sub" id="b_docx">Wordをダウンロード</button>
    <button type="button" class="sub" id="b_jsondl">JSONを書き出す</button>
    <label class="sub" style="display:inline-block;padding:0 10px;line-height:40px;border:1px solid #2a3556;border-radius:10px;cursor:pointer">JSONを読み込む<input type="file" id="b_jsonup" accept="application/json,.json" style="display:none"></label>
  </div>
  <div class="banner">灰色（「例：」で始まる文）は過去資料を参考にした記入例です。開催後、実際の内容に書き換えてください。日時・氏名・署名は空欄のまま、開催時に記入します。</div>
  <div class="sheet-head">
    ${d.draftLabel?'<div class="print-only" style="color:#b55a1a;font-weight:700">【下書き（記入例）】</div>':''}
    <h1 id="h1">${esc(name)}　議　事　録</h1>
    <div class="sub">${esc(FOOT)}</div>
  </div>
  <div class="nf"><label class="no-print"><input type="checkbox" id="draftLabel"${d.draftLabel?' checked':''}> 「下書き（記入例）」の表示を付ける（自分で外すまで付けたまま）</label>
    <div class="fld" style="margin-top:8px"><label>タイトル</label>${inp('f_title',d.title)}</div></div>
  <div class="sec">基本情報</div>
  <div class="grid">
    <div class="fld"><label>年度</label>${inp('f_year',d.year,'令和　　年度')}</div>
    <div class="fld"><label>回数</label>${inp('f_times',d.times,'第　　回')}</div>
    <div class="fld" style="grid-column:1/-1"><label>開催形態</label>${boxes('f_form',['単独開催','他の委員会と一体開催'],formSel)}
      <div class="fld"><label>一体開催の場合（合同した委員会名）</label>${inp('f_formWith',d.formWith)}</div></div>
    <div class="fld"><label>開催日時</label>${inp('f_datetime',d.datetime,'令和　　年　　月　　日（　）　　：　　～')}</div>
    <div class="fld"><label>開催方法</label>${boxes('f_method',['対面','テレビ電話等（リモート）','対面とリモートの併用'],method)}</div>
    <div class="fld"><label>開催場所</label>${inp('f_place',d.place)}</div>
    <div class="fld"><label>司会（議長）</label>${inp('f_chair',d.chair)}</div>
    <div class="fld"><label>記録者（書記）</label>${inp('f_recorder',d.recorder)}</div>
    <div class="fld"><label>確認者（委員長）</label>${inp('f_confirmer',d.confirmer)}</div>
  </div>
  <div class="fld" style="margin-top:8px"><label>議題一覧</label>${ta('f_agenda',d.agenda,6)}</div>

  <div class="sec">1　出席者 <small>氏名は空欄可。行の追加・削除ができます</small></div>
  <div class="tblwrap"><table class="ed"><thead><tr><th>区分・部門</th><th>氏　名</th><th>役割</th><th>出欠</th><th class="no-print"></th></tr></thead><tbody id="att_body">${(d.attendees||[]).map(attRow).join('')}</tbody></table></div>
  <button type="button" class="rowbtn no-print" id="att_add">出席者の行を追加</button>
  <div class="fld"><label>欠席・代理出席の理由／外部専門家等の参加</label>${ta('f_absent',d.absent,2)}</div>

  <div class="sec">2　前回からの変更・前回決定事項の確認</div>
  <div class="fld"><label>確認した内容</label>${ta('f_change',d.change,4)}</div>

  <div class="sec">3　議題・報告・検討内容</div>
  <div class="tblwrap"><table class="ed"><thead><tr><th>No</th><th>議題（目的）</th><th>報告・検討内容</th><th>結論・決定事項</th><th class="no-print"></th></tr></thead><tbody id="row_body">${(d.rows||[]).map(topicRow).join('')}</tbody></table></div>
  <button type="button" class="rowbtn no-print" id="row_add">議題の行を追加</button>

  <div class="sec">4　${esc(name)}の確認事項（固有欄）</div>
  <div id="spec_box">${(SPECL[kind]||[]).map(lab=>{
    const raw=d.spec&&d.spec[lab]||'';
    const opts=SPECC[lab];
    let text=raw, sel=[];
    if(opts){ // split leading checkbox line if present
      const lines=raw.split('\n'); const head=lines[0]||'';
      sel=opts.filter(o=>head.includes(o));
      text=head.startsWith('□')||opts.some(o=>head.includes(o))?lines.slice(1).join('\n'):raw;
    }
    return `<div class="nf"><div class="fl">${esc(lab)}</div>${opts?boxes('sp_'+lab,opts,sel):''}${ta('x','',3).replace('id="x"',`data-spec="${esc(lab)}"` ).replace('></textarea',` class="${clsEx(text).trim()}">${esc(text)}</textarea`)}</div>`;
  }).join('')}</div>
  ${kind==='kosoku'?`
  <div class="nf"><div class="fl">身体拘束の有無（チェックは開催時に入れる）</div>${boxes('f_knone',['なし','あり（件数　　件）'],d.kosokuNoneCheck?[d.kosokuNoneCheck]:[])}
  ${ta('f_knot',d.kosokuNoneNote,2)}</div>
  <div class="sec">別表1　身体拘束の事例ごとの検討（「あり」の場合。対象は氏名でなく記号。記入例の事例は入れない）</div>
  <div class="tblwrap"><table class="ed"><tbody id="case_body">${(d.kosokuCases||[]).map((c,i)=>caseRow(c,i)).join('')}</tbody></table></div>
  <button type="button" class="rowbtn no-print" id="case_add">事例の行を追加</button>`:''}

  <div class="sec">5　決定事項・今後のアクション</div>
  <div class="tblwrap"><table class="ed"><thead><tr><th>決定事項・実施内容</th><th>担当者（役割名）</th><th>期限</th><th class="no-print"></th></tr></thead><tbody id="act_body">${(d.actions||[]).map(actRow).join('')}</tbody></table></div>
  <button type="button" class="rowbtn no-print" id="act_add">アクションの行を追加</button>

  <div class="sec">6　職員への周知</div>
  <div class="fl">周知の方法</div>
  ${boxes('f_share',['会議・朝礼で口頭','議事録の配布・回覧','共有フォルダ・クラウドに掲載','メール・チャット','研修の場で説明','その他'],d.shareMethods)}
  <div class="fld"><label>その他（内容）</label>${inp('f_shareOther',d.shareOther)}</div>
  <div class="fld"><label>補足（記入例）</label>${ta('f_shareText',d.shareText,3)}</div>
  <div class="fld"><label>周知した日・対象・記録の保管場所（日付は空欄可）</label>${ta('f_shareDetail',d.shareDetail,3)}</div>

  <div class="sec">7　今後の予定・次回開催</div>
  <div class="fld"><label>今後の予定・開催頻度</label>${ta('f_future',d.future,3)}</div>
  <div class="fld"><label>次回開催予定（日時・場所）</label>${inp('f_nextDate',d.nextDate,'令和　　年　　月　　日（　）　　：　　～　場所：')}</div>
  <div class="fld"><label>次回の主な議題案など</label>${ta('f_nextNote',d.nextNote,2)}</div>

  <div class="sec">8　記録・確認 <small>署名と日付は空欄のまま、開催後に記入</small></div>
  <div class="grid">
    <div class="fld"><label>記録者（署名）</label>${inp('f_recSign',d.recSign)}</div>
    <div class="fld"><label>記録日</label>${inp('f_recDate',d.recDate,'令和　　年　　月　　日')}</div>
    <div class="fld"><label>確認者（委員長）署名</label>${inp('f_confSign',d.confSign)}</div>
    <div class="fld"><label>確認日</label>${inp('f_confDate',d.confDate,'令和　　年　　月　　日')}</div>
  </div>
  <div class="fld" style="margin-top:8px"><label>備考</label>${ta('f_note',d.note,3)}</div>
  <div id="savebox" class="nf no-print"></div>`;
  bind(); updStatus();
}
function bind(){
  document.getElementById('lo').onclick=e=>{e.preventDefault();C.logout();location.href='docs.html'};
  root.onchange=mark; root.oninput=mark;
  const add=(id,html)=>{ const b=document.getElementById(id); if(b) b.onclick=()=>{ collect(); mark(); /* append via DOM */ const tb=b.previousElementSibling?.querySelector('tbody')||document.getElementById(id.replace('_add','_body')); if(!tb) return; tb.insertAdjacentHTML('beforeend',html); bindDel(); mark(); }; };
  document.getElementById('att_add').onclick=()=>{document.getElementById('att_body').insertAdjacentHTML('beforeend',attRow()); bindDel(); mark();};
  document.getElementById('row_add').onclick=()=>{const n=document.querySelectorAll('#row_body tr').length+1; document.getElementById('row_body').insertAdjacentHTML('beforeend',topicRow({no:String(n),topic:'',body:'',decision:''})); bindDel(); mark();};
  document.getElementById('act_add').onclick=()=>{document.getElementById('act_body').insertAdjacentHTML('beforeend',actRow()); bindDel(); mark();};
  const ca=document.getElementById('case_add'); if(ca) ca.onclick=()=>{const n=document.querySelectorAll('#case_body tr').length; document.getElementById('case_body').insertAdjacentHTML('beforeend',caseRow(blankCase(),n)); bindDel(); mark();};
  bindDel();
  document.getElementById('b_print').onclick=()=>{ collect(); window.print(); };
  document.getElementById('b_docx').onclick=()=>{ collect(); downloadDocx(); };
  document.getElementById('b_jsondl').onclick=()=>{ collect(); const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=(data.title||'議事録')+'.json'; a.click(); };
  document.getElementById('b_jsonup').onchange=async ev=>{ const f=ev.target.files[0]; if(!f) return; try{ const j=JSON.parse(await f.text()); if(!j||!j.kind) throw new Error('議事録のJSONではありません'); data=Object.assign(clone(TPL[j.kind]||TPL[kind]||{}),j); kind=data.kind||kind; render(); toast('読み込みました（まだGitHubには保存していません）'); }catch(e){ toast('読み込めませんでした: '+e.message); } ev.target.value=''; };
  document.getElementById('b_save').onclick=()=>saveGit(false);
  document.getElementById('b_new').onclick=()=>saveGit(true);
  document.getElementById('draftLabel').onchange=()=>{ collect(); const t=document.getElementById('f_title'); if(data.draftLabel && t && !/【下書き（記入例）】/.test(t.value)) t.value='【下書き（記入例）】'+t.value.replace(/^【下書き（記入例）】/,''); if(!data.draftLabel && t) t.value=t.value.replace(/^【下書き（記入例）】\s*/,''); mark(); };
}
function bindDel(){ root.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{ const tr=b.closest('tr'); if(tr&&tr.parentNode.rows.length>0){ tr.remove(); mark(); } }); }

function needPat(){ return !localStorage.getItem('gh_pat'); }
function patBox(box,then){
  box.innerHTML=`<b>GitHub アクセストークン</b><p class="muted">資料の追加と同じく、このリポジトリだけに書き込める Fine-grained token（Contents: Read and write）が必要です。トークンはこの端末のブラウザ内にだけ保存されます。保存した議事録は暗号化されるため、合言葉を知る人だけが読めます。</p>
  <input id="pat" type="password" placeholder="github_pat_..." autocomplete="off"><button id="ps" style="width:100%;margin-top:8px">保存して続ける</button><div id="pe" class="err"></div>`;
  document.getElementById('ps').onclick=async()=>{ const v=document.getElementById('pat').value.trim(); if(!v) return; localStorage.setItem('gh_pat',v);
    try{ const r=await gh(''); if(!r.permissions||!r.permissions.push) throw new Error('書き込み権限がありません'); box.innerHTML=''; then(); }catch(e){ localStorage.removeItem('gh_pat'); document.getElementById('pe').textContent='確認できませんでした: '+e.message; } };
}
async function saveGit(asNew){
  collect();
  if(asNew){ const y=val('f_year').trim(), t=val('f_times').trim();
    if(!y||!t){ toast('新しい議事録にするには、年度と回数を入れてください'); document.getElementById('f_year').focus(); return; } }
  const box=document.getElementById('savebox');
  if(needPat()) return patBox(box,()=>saveGit(asNew));
  const b=document.getElementById(asNew?'b_new':'b_save'); b.disabled=true; box.innerHTML='<div class="muted">暗号化してコミットしています…</div>';
  try{
    const ref=await gh('/git/ref/heads/'+cfg.branch); const head=ref.object.sha; const cur=await freshIndex(head);
    let id=recId; if(asNew||!id){ id=[...crypto.getRandomValues(new Uint8Array(8))].map(x=>x.toString(16).padStart(2,'0')).join(''); }
    data.kind=kind; data.savedAt=new Date().toISOString();
    const title=data.title||((data.draftLabel?'【下書き（記入例）】':'')+(META[kind]||{}).name+' 議事録');
    const date=((data.datetime||'').match(/令和?\s*\d+\s*年\s*\d+\s*月\s*\d+\s*日/)||[])[0] ? toIso(data.datetime) : (new Date().toISOString().slice(0,10));
    const note=data.draftLabel?'ブラウザで編集した下書き（記入例）。開催後、実際の内容に書き換えてください。':'ブラウザで編集・暗号化保存した議事録。';
    const typ=data.draftLabel?'下書き（記入例）':'議事録';
    const env=JSON.stringify(await SC.encryptJSON(sess.key,data));
    const files={['data/docs/m/'+id+'.enc.json']:{text:env}};
    const e={id,cat:CAT[kind]||'その他',type:typ,title,date,note,fmt:'min',src:'minutes',kind,size:env.length,name:title+'.json'};
    const ix=cur.items.findIndex(x=>x.id===id);
    if(ix>=0){ const prev=cur.items[ix], overlay=prev.fmt&&prev.fmt!=='min'&&!asNew; const prevFmt=prev.fmt, prevName=prev.name, prevSize=prev.size, prevGdoc=prev.gdoc, prevLink=prev.link, prevSrc=prev.src;
      Object.assign(prev,e);
      if(overlay){ prev.fmt=prevFmt; prev.name=prevName; prev.size=prevSize; prev.hasMinutes=true; if(prevGdoc) prev.gdoc=prevGdoc; if(prevLink) prev.link=prevLink; prev.src=prevSrc; }
    } else cur.items.push(e);
    cur.updated=new Date().toISOString(); cur.v=1;
    files['data/docs/index.enc.json']={text:JSON.stringify(await SC.encryptJSON(sess.key,cur))};
    const sha=await commitFiles(head,files,'minutes: '+(asNew?'new ':'save ')+id);
    recId=id; IDX=cur; dirty=false; try{ localStorage.setItem(lsKey(),JSON.stringify({t:Date.now(),data,sha})); }catch(er){}
    history.replaceState(null,'','minutes.html?id='+encodeURIComponent(id));
    box.innerHTML=`<p class="ok">✓ 暗号化して保存しました（${sha.slice(0,7)}）。公開への反映まで1〜2分かかることがあります。他の端末でも、合言葉で同じ内容を開けます。</p>`;
    toast('保存しました'); updStatus();
  }catch(e){ console.error(e); box.innerHTML=`<p class="err">保存に失敗しました: ${esc(e.message)}${e.status===422||e.status===409?'（同時更新の可能性。もう一度お試しください）':''}</p>`; }
  finally{ b.disabled=false; }
}
function toIso(s){ const m=/令和\s*(\d+)\s*年\s*(\d+)\s*月\s*(\d+)\s*日/.exec(s||''); if(!m) return new Date().toISOString().slice(0,10); const y=2018+(+m[1]); return y+'-'+String(+m[2]).padStart(2,'0')+'-'+String(+m[3]).padStart(2,'0'); }

/* ---- minimal ZIP + docx ---- */
function crc32(buf){ let c=~0; const t=crc32.t||(crc32.t=(()=>{ let a=new Uint32Array(256); for(let n=0;n<256;n++){ let x=n; for(let k=0;k<8;k++) x=x&1?0xedb88320^(x>>>1):x>>>1; a[n]=x; } return a; })());
  const u=buf instanceof Uint8Array?buf:new TextEncoder().encode(buf); for(let i=0;i<u.length;i++) c=t[(c^u[i])&255]^(c>>>8); return ~c>>>0; }
function u16(n){ return new Uint8Array([n&255,(n>>>8)&255]); }
function u32(n){ return new Uint8Array([n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255]); }
function concat(arr){ const n=arr.reduce((a,b)=>a+b.length,0), o=new Uint8Array(n); let p=0; for(const x of arr){ o.set(x,p); p+=x.length; } return o; }
function zip(files){ // {name: string|Uint8Array}
  const enc=new TextEncoder(), locals=[], cents=[], te=[]; let off=0;
  for(const [name,body] of Object.entries(files)){
    const n=enc.encode(name), data=typeof body==='string'?enc.encode(body):body, crc=crc32(data);
    const lh=concat([new Uint8Array([0x50,0x4b,0x03,0x04,0x14,0,0,0,0,0,0,0,0,0]),u32(crc),u32(data.length),u32(data.length),u16(n.length),u16(0),n,data]);
    const ch=concat([new Uint8Array([0x50,0x4b,0x01,0x02,0x14,0,0x14,0,0,0,0,0,0,0,0,0]),u32(crc),u32(data.length),u32(data.length),u16(n.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(off),n]);
    locals.push(lh); cents.push(ch); off+=lh.length;
  }
  const L=concat(locals), C=concat(cents), end=concat([new Uint8Array([0x50,0x4b,0x05,0x06,0,0,0,0]),u16(cents.length),u16(cents.length),u32(C.length),u32(L.length),u16(0)]);
  return concat([L,C,end]);
}
function xmlEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function wP(text,opts){ opts=opts||{}; const al=opts.al?`<w:jc w:val="${opts.al}"/>`:''; const sz=opts.sz||18; const b=opts.b?'<w:b/>':''; const col=opts.col?`<w:color w:val="${opts.col}"/>`:'';
  const lines=String(text==null?'':text).split('\n');
  return lines.map((ln,i)=>`<w:p><w:pPr>${al}${opts.keep?'<w:keepNext/>':''}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Yu Gothic" w:eastAsia="Yu Gothic"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>${b}${col}</w:rPr><w:t xml:space="preserve">${xmlEsc(ln)}</w:t></w:r></w:p>`).join(''); }
function wTc(text,opts,w){ return `<w:tc><w:tcPr><w:tcW w:w="${w||2000}" w:type="dxa"/>${opts&&opts.shd?`<w:shd w:val="clear" w:fill="${opts.shd}"/>`:''}<w:tcMar><w:l w:w="60"/><w:r w:w="60"/></w:tcMar></w:tcPr>${wP(text,opts)}</w:tc>`; }
function wTbl(rows,widths){ const grid=widths.map(w=>`<w:gridCol w:w="${w}"/>`).join('');
  const body=rows.map(r=>`<w:tr>`+r.map((c,i)=>wTc(c.t,c,widths[i]||2000)).join('')+`</w:tr>`).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a,b)=>a+b,0)}" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="8FA9B3"/><w:left w:val="single" w:sz="4" w:color="8FA9B3"/><w:bottom w:val="single" w:sz="4" w:color="8FA9B3"/><w:right w:val="single" w:sz="4" w:color="8FA9B3"/><w:insideH w:val="single" w:sz="4" w:color="8FA9B3"/><w:insideV w:val="single" w:sz="4" w:color="8FA9B3"/></w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`;
}
function L(t){ return {t,b:true,shd:'E3F1F5',col:'144A5D',sz:16}; }
function T(t){ return {t:t||'',sz:16,col:isEx(t)?'6A6A6A':undefined}; }
function sect(title,note){ return wP('■ '+title+(note?'　'+note:''),{b:true,col:'1F6F8B',sz:21,keep:true}); }
function ticks(items,sel){ const s=new Set(sel||[]); return items.map(i=>(s.has(i)?'☑ ':'□ ')+i).join('　'); }
function downloadDocx(){
  const d=data, name=(META[kind]||{}).name||'委員会';
  const W=[2800,6300,2800,6300], W2=[18200];
  let body='';
  if(d.draftLabel) body+=wP('【下書き（記入例）】',{al:'center',b:true,col:'B55A1A',sz:24});
  body+=wP(name+'　議　事　録',{al:'center',b:true,col:'144A5D',sz:32});
  body+=wP(FOOT,{al:'center',sz:16,col:'666666'});
  const rows=[
    [L('年度・回数'),T((d.year||'令和　　年度')+'　'+(d.times||'第　　回')),L('開催形態'),T(ticks(['単独開催','他の委員会と一体開催'],d.form?[d.form]:[])+(d.formWith?'\n（一体開催）'+d.formWith:''))],
    [L('開催日時'),T(d.datetime||''),L('開催方法'),T(ticks(['対面','テレビ電話等（リモート）','対面とリモートの併用'],d.method))],
    [L('開催場所'),T(d.place||''),L('司会（議長）'),T(d.chair||'')],
    [L('記録者（書記）'),T(d.recorder||''),L('確認者（委員長）'),T(d.confirmer||'')]
  ];
  body+=wTbl(rows,W);
  body+=wTbl([[L('議題一覧'),T(d.agenda)]],[3600,14600]);
  body+=sect('1　出席者','氏名は開催時に記入');
  body+=wTbl([[L('区分・部門'),L('氏　名'),L('役割'),L('出欠')]].concat((d.attendees||[]).map(a=>[T(a.sec),T(a.name),T(a.role),T(a.att)])),[3600,4000,5600,5000]);
  body+=wTbl([[L('欠席・代理等'),T(d.absent)]],[3600,14600]);
  body+=sect('2　前回からの変更・前回決定事項の確認');
  body+=wTbl([[L('確認した内容'),T(d.change)]],[3600,14600]);
  body+=sect('3　議題・報告・検討内容');
  body+=wTbl([[L('No'),L('議題（目的）'),L('報告・検討内容'),L('結論・決定事項')]].concat((d.rows||[]).map(r=>[T(r.no),T(r.topic),T(r.body),T(r.decision)])),[1000,4600,7600,5000]);
  body+=sect('4　'+name+'の確認事項（固有欄）');
  body+=wTbl((SPECL[kind]||[]).map(lab=>[L(lab),T(d.spec&&d.spec[lab]||'')]),[5000,13200]);
  if(kind==='kosoku'){
    body+=wTbl([[L('身体拘束の有無'),T(ticks(['なし','あり（件数　　件）'],d.kosokuNoneCheck?[d.kosokuNoneCheck]:[])+'\n'+(d.kosokuNoneNote||''))]],[5000,13200]);
    body+=sect('別表1　身体拘束の事例ごとの検討','対象は氏名でなく記号。この下書きには事例を記入していません');
    const labs=[['sym','対象者（記号）'],['how','態様・時間'],['body','心身の状況'],['reason','緊急やむを得ない理由'],['c1','切迫性'],['c1why','切迫性の根拠'],['c2','非代替性'],['c2why','非代替性の根拠'],['c3','一時性'],['c3why','一時性の根拠'],['agree','説明と同意'],['rec','記録の充足'],['end','解除・見直し']];
    const cs=d.kosokuCases||[];
    body+=wTbl([[L('項目')].concat(cs.map((_,i)=>L('事例'+(i+1))))].concat(labs.map(([k,lb])=>[L(lb)].concat(cs.map(c=>T(c[k]||''))))),[4400].concat(cs.map(()=>Math.floor(13800/Math.max(cs.length,1)))));
  }
  body+=sect('5　決定事項・今後のアクション');
  body+=wTbl([[L('決定事項・実施内容'),L('担当者'),L('期限')]].concat((d.actions||[]).map(a=>[T(a.body),T(a.who),T(a.due)])),[10200,4000,4000]);
  body+=sect('6　職員への周知');
  body+=wTbl([[L('周知の方法'),T(ticks(['会議・朝礼で口頭','議事録の配布・回覧','共有フォルダ・クラウドに掲載','メール・チャット','研修の場で説明','その他'],d.shareMethods)+(d.shareOther?'\n'+d.shareOther:'')+'\n'+(d.shareText||''))],[L('周知した日・対象・保管場所'),T(d.shareDetail)]],[5000,13200]);
  body+=sect('7　今後の予定・次回開催');
  body+=wTbl([[L('今後の予定・開催頻度'),T(d.future)],[L('次回開催予定'),T((d.nextDate||'令和　　年　　月　　日（　）　　：　　～　場所：')+'\n'+(d.nextNote||''))]],[5000,13200]);
  body+=sect('8　記録・確認');
  body+=wTbl([[L('記録者（署名）'),T(d.recSign),L('記録日'),T(d.recDate||'令和　　年　　月　　日')],[L('確認者（委員長）署名'),T(d.confSign),L('確認日'),T(d.confDate||'令和　　年　　月　　日')]],W);
  body+=wTbl([[L('備考'),T(d.note)]],[3600,14600]);
  body+=wP(FOOT,{al:'center',sz:16,col:'666666'});
  const doc=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>`;
  const ctypes=`<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rels=`<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const wrels='<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  const blob=new Blob([zip({
    '[Content_Types].xml':ctypes,
    '_rels/.rels':rels,
    'word/_rels/document.xml.rels':wrels,
    'word/document.xml':doc
  })],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=(d.title||name+' 議事録')+'.docx'; document.body.appendChild(a); a.click(); a.remove();
}

/* ---- start ---- */
async function start(){
  root.innerHTML='<div class="s">資料を読み込んでいます…</div>';
  await loadIndex();
  recId=(q.get('id')||'').trim();
  if(recId) item=IDX.items.find(x=>x.id===recId)||null;
  kind=(q.get('kind')||inferKind(item)||'').trim();
  if(!recId && !kind){
    const saved=IDX.items.filter(i=>i.fmt==='min'||i.hasMinutes||i.type==='下書き（記入例）');
    root.innerHTML=`<div class="card"><p>編集する議事録を選んでください。</p>
      <div class="sec">下書き（記入例）から始める</div>
      ${Object.keys(TPL).map(k=>`<p><a class="btn" href="minutes.html?kind=${k}">${esc((META[k]||{}).name||k)} の下書きを開く</a></p>`).join('')}
      <div class="sec">一覧にあるもの</div>
      ${saved.length?saved.map(i=>`<p><a href="minutes.html?id=${esc(i.id)}">${esc(i.title)}</a> <span class="muted">${esc(i.type)}／${esc(i.date||'')}</span></p>`).join(''):'<p class="muted">まだ保存した議事録はありません。</p>'}
      <p><a href="docs.html">研修・委員会の一覧へ</a></p></div>`;
    return;
  }
  let remote=null;
  if(recId) remote=await loadRemoteMinutes(recId);
  const base=clone(TPL[kind]||null);
  if(!base && !remote){ root.innerHTML='<div class="card err">開く議事録が分かりません。研修・委員会の一覧から「編集」を押してください。<p><a href="docs.html">一覧へ戻る</a></p></div>'; return; }
  data=remote||clone(item&&item.hasMinutes?base:base)||clone(base);
  if(remote) kind=remote.kind||kind;
  if(!kind) kind=data.kind||inferKind(item);
  if(!data.kind) data.kind=kind;
  // local overlay
  try{
    const raw=localStorage.getItem(lsKey());
    if(raw){ const o=JSON.parse(raw); if(o&&o.data){ const newer=!remote||(o.t && (!remote.savedAt || o.t>Date.parse(remote.savedAt)));
      if(newer && JSON.stringify(o.data)!==JSON.stringify(data)){
        data=o.data; kind=data.kind||kind; toast('この端末に自動保存されていた内容を表示しています');
      } } }
  }catch(e){}
  render();
  if(q.get('print')==='1') setTimeout(()=>window.print(),400);
}
document.getElementById('lo').onclick=e=>{e.preventDefault();C.logout();location.href='docs.html'};
try{ sess=await C.resume(); }catch(e){}
if(sess) start().catch(e=>{root.innerHTML='<div class="card err">読み込みエラー: '+esc(e.message)+'</div>'});
else C.loginForm(root,cfg,s=>{sess=s;start().catch(e=>{root.innerHTML='<div class="card err">読み込みエラー: '+esc(e.message)+'</div>'})},'委員会議事録の編集');
})();
