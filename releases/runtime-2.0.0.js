(function NoveliaPro(initial, test) {
'use strict';
const defaults={autoScan:true,verify:true,phaseStrategy:true,tailThreshold:3,scanDelay:800,scanSteps:100,mode:'smart',parallel:5,initial:5,chapters:200,gap:3,poll:2,limit:0,minutes:0,endTime:'',order:'original',adaptive:true,timeout:5,busyWait:60,cooldown:60,retries:2,background:true,notify:true,collapse:false,logs:200,scope:'all',minMissing:1,maxMissing:0,query:'',exclude:'',onlySelected:false,follow:'off',scrollMotion:'smooth',theme:'green',accent:'#12664e',panelBg:'#ffffff',panelText:'#20332c'};
const enums={mode:['smart','parallel','batch','single'],order:['original','least','most','progress','new','random'],scope:['all','new','partial'],follow:['off','out','always'],scrollMotion:['smooth','instant'],theme:['green','blue','purple','orange','dark','custom']};
const ranges={tailThreshold:[1,20],scanDelay:[300,5000],scanSteps:[10,300],parallel:[1,20],initial:[1,20],chapters:[0,5000],gap:[1,300],poll:[1,60],limit:[0,1000],minutes:[0,1440],timeout:[1,120],busyWait:[5,600],cooldown:[30,1800],retries:[0,3],logs:[50,1000],minMissing:[1,10000],maxMissing:[0,10000]};
function normalize(x={}){
 const c={...defaults};if(!x||typeof x!=='object')return c;
 for(const k in c){let v=x[k];if(v===undefined)continue;
 if(enums[k]){if(enums[k].includes(v))c[k]=v}
 else if(ranges[k]){if(v!==''&&Number.isFinite(Number(v)))c[k]=Math.round(Math.max(ranges[k][0],Math.min(ranges[k][1],Number(v))))}
 else if(typeof c[k]==='boolean'){if(typeof v==='boolean')c[k]=v}
 else if(['accent','panelBg','panelText'].includes(k)){if(/^#[0-9a-f]{6}$/i.test(v))c[k]=v.toLowerCase()}
 else if(typeof v==='string')c[k]=v.slice(0,500);
 }c.initial=Math.min(c.initial,c.parallel);if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(c.endTime))c.endTime='';return c
}
const norm=t=>String(t||'').normalize('NFKC').replace(/\s+/g,' ').trim(), missing=r=>Math.max(0,r.total-r.done);
const pending=(journal)=>Object.values(journal).filter(j=>j.status==='pending'||j.status==='uncertain');
const blocked=(r,j)=>!!j&&!(j.status==='confirmed'&&r.total>j.total)&&j.status!=='released';
function eligible(r,c,journal,selected){
 const n=missing(r),s=norm(r.name).toLowerCase(),include=norm(c.query).toLowerCase(),ex=norm(c.exclude).toLowerCase().split(/[,，;；]+/).map(x=>x.trim()).filter(Boolean);
 return r.total>0&&r.done>=0&&r.done<r.total&&n>=c.minMissing&&(!c.maxMissing||n<=c.maxMissing)&&(!include||s.includes(include))&&!ex.some(x=>s.includes(x))&&(c.scope==='all'||(c.scope==='new'?r.done===0:r.done>0))&&(!c.onlySelected||selected.has(r.key))&&!blocked(r,journal[r.key]);
}
function suggest(rows,c,journal,selected,priority,random,cap,batchCount){
 const p=pending(journal),n=p.length,slot=c.mode==='single'?1:cap;
 if(n>=slot||c.mode==='batch'&&batchCount>=slot&&n>0)return null;
 const load=p.reduce((sum,j)=>sum+Math.max(1,j.total-j.done),0);
 const a=rows.filter(r=>eligible(r,c,journal,selected)&&!r.busy);
 a.sort((a,b)=>{
 const ap=priority.has(a.key)?priority.get(a.key):1e9,bp=priority.has(b.key)?priority.get(b.key):1e9;
 if(ap!==bp)return ap-bp;
 switch(c.order){case'least':return missing(a)-missing(b);case'most':return missing(b)-missing(a);case'progress':return b.done/b.total-a.done/a.total;case'new':return Number(b.done===0)-Number(a.done===0);case'random':return (random.get(a.key)||0)-(random.get(b.key)||0);default:return 0}
 });
 return a.find(r=>c.mode!=='smart'||!c.chapters||load+missing(r)<=c.chapters||(n===0&&missing(r)>c.chapters))||null
}
function summarize(rows){
 const valid=rows.filter(r=>r.total>0&&r.done>=0&&r.done<=r.total);
 const total=valid.reduce((a,r)=>a+r.total,0),done=valid.reduce((a,r)=>a+r.done,0);
 return {books:rows.length,complete:valid.filter(r=>r.done===r.total).length,new:valid.filter(r=>r.done===0).length,partial:valid.filter(r=>r.done>0&&r.done<r.total).length,unknown:rows.length-valid.length,total,done,remaining:total-done,percent:total?100*done/total:0}
}
function phaseFor(rows,c,journal,selected){
 const a=rows.filter(r=>eligible(r,c,journal,selected));
 if(!a.length)return pending(journal).length?'normal':'verify';
 if(a.length<=c.tailThreshold&&a.some(r=>r.done>0))return 'tail';
 if(a.some(r=>r.done===0))return 'initial';
 return 'normal'
}
function phaseConfig(c,phase){return c.phaseStrategy&&phase==='tail'?{...c,order:'least'}:c}
function verification(all,current,coverage,c,journal,selected){
 const m=summarize(all),unmounted=all.filter(r=>!current.some(x=>x.key===r.key)).length;
 const remaining=all.filter(r=>r.done<r.total).length,available=current.filter(r=>eligible(r,c,journal,selected)).length;
 const filtered=remaining-all.filter(r=>eligible(r,c,journal,selected)).length;
 const pendingCount=pending(journal).length;
 return {m,unmounted,remaining,available,filtered,pendingCount,verified:!!coverage&&m.books>0&&!m.unknown&&!unmounted&&!remaining&&!pendingCount}
}
function observedGain(before,after){
 let gain=0;for(const r of after){const b=before.get(r.key);if(b&&b.total===r.total&&r.done>=b.done&&r.done<=r.total)gain+=r.done-b.done}return gain
}
function reconcile(rows,journal,now){
 let changed=false,completed=0;
 for(const r of rows){const j=journal[r.key];if(!j||!['pending','uncertain'].includes(j.status))continue;
 if(r.done>r.total||r.total<j.total||r.done<j.done)continue;
 if(r.total!==j.total){j.total=r.total;changed=true}
 if(r.done>j.done){j.done=r.done;j.progressAt=now;changed=true}
 if(r.done===r.total){j.status='confirmed';j.progressAt=now;j.finishedAt=now;changed=true;completed++}
 }
 return {changed,completed}
}
function busyReasons(e,style){
 const out=[],attr=k=>e.getAttribute(k),tokens=String(e.getAttribute('class')||e.className||'').split(/\s+/);
 if(e.disabled===true||e.hasAttribute?.('disabled')||e.matches?.(':disabled'))out.push('原生 disabled');
 if(attr('aria-disabled')==='true'||e.closest?.('[aria-disabled="true"]'))out.push('ARIA 禁用');
 if(attr('aria-busy')==='true')out.push('ARIA 處理中');
 if(e.closest?.('[inert]'))out.push('inert 區域');
 if(style?.pointerEvents==='none')out.push('CSS 禁止點擊');
 if(tokens.some(t=>['disabled','is-disabled','n-button--disabled','el-button--disabled','ant-btn-disabled'].includes(t)))out.push('元件禁用狀態');
 if(tokens.some(t=>['loading','is-loading','n-button--loading','el-button--loading','ant-btn-loading'].includes(t)))out.push('元件載入狀態');
 if(e.getAttribute('data-disabled')==='true')out.push('明確禁用狀態');
 if(e.getAttribute('data-loading')==='true'||e.getAttribute('data-state')==='loading')out.push('明確載入狀態');
 return [...new Set(out)]
}
const themes={green:['#12664e','#ffffff','#20332c'],blue:['#2563eb','#ffffff','#172a42'],purple:['#7c3aed','#faf8ff','#2d2342'],orange:['#c65a12','#fffaf3','#3c2918'],dark:['#60a5fa','#18212e','#e7edf6']};
function luminance(hex){const z=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*z[0]+.7152*z[1]+.0722*z[2]}
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
const readable=bg=>contrast(bg,'#ffffff')>=contrast(bg,'#000000')?'#ffffff':'#000000';
function palette(c){const accent=c.accent,bg=c.panelBg,fg=contrast(c.panelText,bg)>=4.5?c.panelText:readable(bg);return {accent,bg,fg,onAccent:readable(accent),adjusted:fg!==c.panelText}}
function youdaoFault(value){
 const t=norm(value).replace(/\s+/g,'').toLowerCase();
 if(/无法访问有道rlog|無法訪問有道rlog|無法存取有道rlog/.test(t)||/rlogs\.youdao\.com/.test(t)&&/白名单|白名單|广告屏蔽|廣告屏蔽|无法访问|無法訪問|無法存取/.test(t))return '有道 rlog 連線異常（rlogs.youdao.com）：原站提示檢查廣告阻擋／白名單。請確認原因後再繼續。';
 if(/无法获得key[,，、]?使用默认值|無法獲得key[,，、]?使用默認值|無法取得key[,，、]?使用預設值/.test(t))return '有道 Key 取得異常（原站使用預設值）。請確認服務恢復後再繼續。';
 return ''
}
if(test)return {normalize,defaults,eligible,suggest,reconcile,pending,blocked,busyReasons,palette,contrast,themes,youdaoFault,summarize,phaseFor,phaseConfig,verification,observedGain};
const allowed=()=>location.origin==='https://n.novelia.cc'&&/^\/favorite\/local(?:\/|$)/.test(location.pathname);
if(!allowed()){alert('請先登入 Novelia 並開啟本地小說收藏頁。');return}
const id='novelia-youdao-pro',old=document.getElementById(id);
if(old){old.hidden=false;old.shadowRoot?.getElementById('body')?.removeAttribute('hidden');const f=old.shadowRoot?.getElementById('fold');if(f)f.textContent='−';return}
if(document.getElementById('novelia-youdao-assistant-v1')){alert('請先重新整理頁面，並勿同時使用 V1.0 與 Pro。');return}
const route=location.href,K='novelia.youdao.pro.v11.',J=K+'journal',S=K+'settings',P=K+'profiles',L=K+'logs',T=K+'lastscan',F=K+'folders',folder=location.pathname;
const read=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
const write=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}};
let cfg=normalize({...read(S,{}),...(initial||{})}),profiles=Object.assign(Object.create(null),read(P,{})),journal=Object.assign(Object.create(null),read(J,{})),logs=read(L,[]),rows=[],seen=new Map(),selected=new Set(),priority=new Map(),random=new Map(),known=new Set();
if(!Array.isArray(logs))logs=[];
let running=false,scanning=false,closed=false,epoch=0,release=null,observer=null,error='',nextAt=0,coolUntil=0,adaptiveCap=cfg.initial,batchCount=0,round=0,startAt=0,deadline=0,lastScan=read(T,0),draining=false,dirty=false,lastClicked='',restoreWatch=null;
let phase='idle',coverage=false,scanNote='尚未完整捲動掃描',baseline=new Map(),observed=0,finalCheck=null,parseIssues=0;
const host=document.createElement('div');host.id=id;document.body.append(host);const sh=host.attachShadow({mode:'open'});
const fields=[
 ['autoScan','開始時自動完整掃描','b'],['verify','結束前再次完整掃描','b'],['phaseStrategy','收尾優先缺少最少','b'],['tailThreshold','收尾門檻（本）','n'],['scanDelay','掃描等待（毫秒）','n'],['scanSteps','掃描最大步數','n'],
 ['mode','佇列模式','smart:智慧負載|parallel:固定並行|batch:固定分批|single:逐本更新'],
 ['parallel','最大並行本數','n'],['initial','起始並行本數','n'],['chapters','待翻章節目標上限（0 不限）','n'],['gap','點擊間隔（秒）','n'],['poll','檢查間隔（秒）','n'],['adaptive','依完成狀態調整並行量','b'],
 ['order','排序','original:原網頁順序|least:缺少最少優先|most:缺少最多優先|progress:完成率最高優先|new:未翻譯優先|random:隨機'],
 ['scope','範圍','all:所有未完成|new:完全未翻譯|partial:已部分翻譯'],['minMissing','最少缺少章數','n'],['maxMissing','最多缺少章數（0 不限）','n'],['query','包含關鍵字','t'],['exclude','排除關鍵字（逗號分隔）','t'],['onlySelected','只處理勾選項目','b'],
 ['limit','本輪點擊本數上限（0 不限）','n'],['minutes','執行分鐘上限（0 不限）','n'],['endTime','停止送出時間（本地時區）','time'],
 ['timeout','無進度逾時（分）','n'],['busyWait','按鈕暫不可用等待（秒）','n'],['cooldown','異常後最短冷卻（秒）','n'],['retries','人工確認重試上限','n'],['background','允許背景送出','b'],['follow','自動跟隨點擊','off:關閉|out:僅畫面外時|always:每次定位'],['scrollMotion','定位移動','smooth:平滑捲動|instant:立即定位'],['theme','主題配色','green:森林綠|blue:晴空藍|purple:薰衣草紫|orange:琥珀橘|dark:深色|custom:自訂'],['accent','主色（標題／按鈕）','color'],['panelBg','面板背景','color'],['panelText','文字色','color'],['notify','完成通知（需授權）','b'],['collapse','開始後收合','b'],['logs','保留紀錄筆數','n']
];
const esc=s=>String(s).replace(/[&<>"']/g,z=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[z]));
const fieldHtml=([k,name,t])=>'<label class="field"><span>'+name+'</span>'+(t==='b'?'<input type="checkbox" id="f-'+k+'">':t==='n'?'<input type="number" id="f-'+k+'" min="'+ranges[k][0]+'" max="'+ranges[k][1]+'">':t==='t'||t==='time'||t==='color'?'<input type="'+(t==='time'?'time':t==='color'?'color':'text')+'" id="f-'+k+'">':'<select id="f-'+k+'">'+t.split('|').map(s=>{const [v,l]=s.split(':');return '<option value="'+v+'">'+l+'</option>'}).join('')+'</select>')+'</label>';
sh.innerHTML=`<style>:host{all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;color:#20332c;font:13px system-ui,sans-serif}
:host([hidden]){display:none!important}*{box-sizing:border-box}#panel{background:#fff;border:1px solid #aacbbd;box-shadow:0 10px 36px #142f2555;border-radius:13px;width:min(480px,calc(100vw - 32px));overflow:hidden;resize:horizontal;min-width:min(330px,95vw);max-width:95vw}
header{display:flex;align-items:center;gap:6px;background:#12664e;color:white;padding:10px 12px;cursor:move;touch-action:none}header strong{flex:1;font-size:15px}header button{flex:none;background:transparent;border-color:#ffffff66;color:white;font-size:19px;line-height:1;padding:4px 9px}
#body{max-height:min(82vh,780px);overflow:auto;padding:12px}button,input,select{font:inherit}button{border:1px solid #b5cbbf;background:#fff;border-radius:7px;color:#204235;padding:7px 9px;cursor:pointer;flex:1}button:hover{background:#eaf4ef}button:disabled{opacity:.45;cursor:default}.primary{background:#12664e;color:white;border-color:#12664e}.primary:hover{background:#07523c}.row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:7px 0}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}.tile{background:#eef5f1;text-align:center;padding:8px;border-radius:8px}.tile b{display:block;font-size:20px;color:#11664e}.state{padding:9px;background:#e8f3ee;border-radius:7px;overflow-wrap:anywhere;margin:8px 0}progress{width:100%;accent-color:#128160;height:13px}small{color:#557165}details{margin:9px 0;border:1px solid #d8e5dc;border-radius:8px;padding:8px}summary{cursor:pointer;font-weight:650}#list{max-height:235px;overflow:auto;margin:7px 0;border-radius:6px;background:#f6f8f7}.item{display:flex;align-items:center;gap:5px;border-bottom:1px solid #e1e8e3;padding:6px}.item span{flex:1;overflow-wrap:anywhere}.item button{flex:none;font-size:12px;padding:3px 6px}.item small{display:block}.field{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:6px 0}.field span{flex:1}input:not([type=checkbox]),select{min-width:0;max-width:55%;border:1px solid #b5cbbf;padding:5px;border-radius:5px}input[type=number]{width:76px}input[type=text]{width:150px}#log{white-space:pre-wrap;overflow-wrap:anywhere;max-height:145px;overflow:auto;background:#f5f7f5;padding:7px;font-size:11px}#dirty{color:#a26500}#body[hidden]{display:none}
:host{color:var(--fg,#20332c);--line:color-mix(in srgb,var(--fg) 24%,var(--bg));--soft:color-mix(in srgb,var(--accent) 10%,var(--bg));--surface:color-mix(in srgb,var(--fg) 5%,var(--bg))}#panel{background:var(--bg,#fff);border-color:var(--line)}header,.primary{background:var(--accent,#12664e);color:var(--on-accent,#fff);border-color:var(--accent)}header button{color:inherit;border-color:currentColor}button{background:var(--bg);color:var(--fg);border-color:var(--line)}button:hover,.primary:hover{background:var(--soft);color:var(--fg)}header button:hover{background:var(--bg);color:var(--fg)}.tile,.state{background:var(--soft)}.tile b{color:var(--fg)}progress,input[type=checkbox]{accent-color:var(--accent)}small{color:var(--fg)}details,.item{border-color:var(--line)}#list,#log{background:var(--surface)}input:not([type=checkbox]),select{color:var(--fg);background:var(--bg);border-color:var(--line)}input[type=color]{width:68px;height:30px;padding:3px}#dirty{color:var(--fg);text-decoration:underline}</style>
<section id="panel"><header id="head"><strong>有道智慧更新 · Pro V2.0.0</strong><button title="收合／展開（不停止任務）" id="fold">−</button><button title="關閉並停止送出" id="close">×</button></header><div id="body">
<div class="stats"><div class="tile">已辨識<b id="total">0</b></div><div class="tile">已完成<b id="done">0</b></div><div class="tile">可排程<b id="todo">0</b></div><div class="tile">等待確認<b id="active">0</b></div><div class="tile">異常待確認<b id="failed">0</b></div><div class="tile">剩餘章節<b id="remaining">0</b></div></div>
<progress id="progress" max="100" value="0"></progress><small id="detail"></small><div class="state"><b id="phase">待命</b> · <span id="chapterStats"></span><br><small id="speed"></small><br><small id="coverage"></small></div><div id="state" class="state">掃描中</div>
<div class="row"><button id="scan">掃描</button><button id="scroll">捲動掃描</button><button id="start" class="primary">開始／繼續</button><button id="pause">暫停</button><button id="stop">停止</button></div>
<details open><summary>小說佇列及選取</summary><div class="row"><button id="selectAll">全選待翻</button><button id="selectNone">清除勾選</button><button id="selectOnly">僅翻勾選</button><button id="exportTasks">匯出</button><button id="diagnose">按鈕診斷</button><button id="locateLast">定位最近點擊</button></div><small>★ 優先。點擊鈕在開始前重新核對；異常不會自動重送。</small><div id="list"></div></details>
<details><summary>完成報告與收藏夾總覽</summary><div class="row"><button id="report">匯出完整報告</button><button id="folderSave">更新收藏夾快照</button></div><small>僅記錄已操作的收藏夾；點選連結後再開始。快照不是即時清單。</small><div id="folders"></div><div id="history"></div></details>
<details id="settings"><summary>設定中心 <span id="dirty"></span></summary>
<div class="row"><select id="profile" aria-label="設定檔"></select><button id="applyProfile">套用</button><button id="saveProfile">另存</button><button id="delProfile">刪除</button></div>
${fields.map(fieldHtml).join('')}<small id="colorHint"></small>
<div class="row"><button id="save" class="primary">儲存並套用</button><button id="defaults">恢復預設</button><button id="cancelSettings">取消修改</button></div>
<div class="row"><button id="exportSettings">匯出設定</button><button id="importSettings">匯入設定</button><button id="personal">同步設定備份</button></div><button id="notification">啟用瀏覽器通知</button></details>
<details><summary>執行紀錄／異常處理</summary><div class="row"><button id="retry">確認原任務已停止後重試</button><button id="clearLogs">清除紀錄</button></div><div id="log"></div><small>重新整理後會保存已送出紀錄；無法確認的任務仍佔用名額。請勿直接重送。</small></details>
</div></section>`;
const $=k=>sh.getElementById(k),state=t=>{$('state').textContent=t};
function log(t){logs.unshift(new Date().toLocaleTimeString('zh-TW')+' '+t);logs=logs.slice(0,cfg.logs);$('log').textContent=logs.join('\n');write(L,logs)}
function saveJournal(){if(!write(J,journal))throw Error('無法儲存防重複紀錄，已禁止送出')}
const pattern=/(?:总计|總計|总計|總计)\s*[:：]?\s*([\d,]+)\s*[/／|｜]\s*有道\s*[:：]?\s*([\d,]+)/g;
const btnSelector='button,[role="button"],input[type="button"]',visible=e=>e.isConnected&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none',label=e=>norm(e.tagName==='INPUT'?e.value:e.textContent);
const isUpdate=e=>/^(更新有道|更新有道翻[译譯])$/.test(label(e));
const reasons=e=>busyReasons(e,getComputedStyle(e));const disabled=e=>reasons(e).length>0;
function parse(){
 const found=[],counts=new Map();
 for(const b of document.querySelectorAll(btnSelector)){if(!isUpdate(b)||!visible(b))continue;
 for(let e=b.parentElement,depth=0;e&&e!==document.body&&depth<14;e=e.parentElement,depth++){
 const tx=norm(e.textContent),matches=[...tx.matchAll(pattern)],buttons=[...e.querySelectorAll(btnSelector)].filter(isUpdate);
 if(matches.length>1||buttons.length>1)break;if(matches.length!==1||buttons.length!==1||buttons[0]!==b)continue;
 const m=matches[0],total=Number(m[1].replace(/,/g,'')),done=Number(m[2].replace(/,/g,'')),name=tx.slice(0,m.index).trim();
 if(!name)continue;if(name.length>800||!Number.isSafeInteger(total)||!Number.isSafeInteger(done)||total<0||done<0)break;
 const link=[...e.querySelectorAll('a[href]')].find(a=>norm(a.textContent)===name),key=link?name+'|'+link.href:name;
 const why=reasons(b);found.push({key,name,total,done,b,e,busy:why.length>0,why});counts.set(key,(counts.get(key)||0)+1);break
 }}const unique=found.filter(r=>counts.get(r.key)===1);
 const buttons=[...document.querySelectorAll(btnSelector)].filter(b=>isUpdate(b)&&visible(b)).length;
 const stats=[...norm(document.body.textContent).matchAll(pattern)].length;
 parseIssues=Math.max(0,buttons-unique.length,stats-unique.length);
 return unique
}
function refresh(){
 rows=parse();for(const r of rows){seen.set(r.key,{key:r.key,name:r.name,total:r.total,done:r.done});if(!known.has(r.key)){known.add(r.key);if(!cfg.onlySelected)selected.add(r.key);random.set(r.key,Math.random())}}
 if(running){const x=reconcile(rows,journal,Date.now());if(x.changed)saveJournal();if(x.completed){if(cfg.adaptive)adaptiveCap=Math.min(cfg.parallel,adaptiveCap+x.completed);log('確認 '+x.completed+' 本完成')}}
 const all=[...seen.values()],p=pending(journal),m=summarize(all),wait=rows.filter(r=>eligible(r,cfg,journal,selected)&&!r.busy),waiting=rows.filter(r=>eligible(r,cfg,journal,selected)&&r.busy).length;
 $('total').textContent=all.length;$('done').textContent=m.complete;$('todo').textContent=wait.length;$('active').textContent=p.filter(j=>j.status==='pending').length;$('failed').textContent=p.filter(j=>j.status==='uncertain').length;$('remaining').textContent=all.reduce((a,r)=>a+missing(r),0);
 $('progress').value=m.percent;
 if(running){for(const r of all){if(!baseline.has(r.key))baseline.set(r.key,r)}observed=observedGain(baseline,all)}
 const elapsed=Math.max(0,(Date.now()-startAt)/60000),rate=running&&elapsed>=.25?observed/elapsed:0;
 $('phase').textContent=({idle:'待命',scan:'完整掃描',initial:'起始翻譯',normal:'動態補位',tail:'收尾補缺',verify:'最終複核',done:'已驗證完成',paused:'已停止／待續'}[phase]||phase);
 $('chapterStats').textContent=m.done+'/'+m.total+' 章（'+m.percent.toFixed(1)+'%）｜未翻 '+m.new+' 本／部分 '+m.partial+' 本';
 $('speed').textContent='本輪觀察新增 '+observed+' 章'+(rate>=.1?' ｜ 約 '+rate.toFixed(1)+' 章/分 ｜ 全部已辨識剩餘估計 '+Math.ceil(m.remaining/rate)+' 分':' ｜ ETA 資料不足');
 $('coverage').textContent=scanNote+' ｜ 掛載 '+rows.length+'/'+all.length+' ｜ 配對不明 '+parseIssues+' ｜ 數字待確認 '+m.unknown;
 
 $('detail').textContent=({smart:'智慧負載',parallel:'固定並行',batch:'固定分批',single:'逐本更新'}[cfg.mode])+' ｜ '+cfg.gap+' 秒 ｜ 按鈕暫不可用 '+waiting+' ｜ 本輪點擊 '+round+' ｜ 並行上限 '+(cfg.mode==='single'?1:cfg.adaptive?adaptiveCap:cfg.parallel)+' ｜ '+(lastScan?'上次掃描 '+new Date(lastScan).toLocaleTimeString('zh-TW'):'未掃描');
 renderList();
 return rows
}
let lastList='';function renderList(){
 const all=[...seen.values()];const data=all.map(r=>[r,selected.has(r.key),priority.has(r.key),journal[r.key]?.status,rows.find(x=>x.key===r.key)?.why||[],rows.some(x=>x.key===r.key),eligible(r,cfg,journal,selected)]);
 const key=JSON.stringify(data);$('selectOnly').textContent=cfg.onlySelected?'僅翻勾選：開':'僅翻勾選：關';if(key===lastList)return;lastList=key;
 const list=$('list');list.replaceChildren();
 for(const [r,checked,star,status,why,loaded,allowedByFilter] of data.filter(([r])=>r.done!==r.total||journal[r.key]?.status==='pending'||journal[r.key]?.status==='uncertain')){
 const el=document.createElement('div');el.className='item';const check=document.createElement('input');check.type='checkbox';check.checked=checked;check.onchange=()=>{if(check.checked)selected.add(r.key);else selected.delete(r.key);lastList='';refreshSafe()};el.append(check);
 const span=document.createElement('span'),sm=document.createElement('small');span.textContent=r.name;sm.textContent=r.done+'/'+r.total+' ｜ '+(r.done>r.total?'數字異常':status==='pending'?'等待確認':status==='uncertain'?'異常待確認':!loaded?'未掛載':why.length?'原站按鈕暫不可用：'+why.join('、'):status==='confirmed'&&blocked(r,journal[r.key])?'已送出':!allowedByFilter?'被篩選／不在本輪範圍':'待翻譯');span.append(sm);el.append(span);
 const b=document.createElement('button');b.textContent=star?'★':'☆';b.title='優先更新';b.onclick=()=>{if(priority.has(r.key))priority.delete(r.key);else priority.set(r.key,Date.now());lastList='';refreshSafe()};el.append(b);const locateBtn=document.createElement('button');locateBtn.textContent='定位';locateBtn.title='滑至此小說（不會更新）';locateBtn.disabled=!loaded;locateBtn.onclick=()=>locateKey(r.key);el.append(locateBtn);list.append(el)
 }
 if(!list.children.length)list.textContent='無待翻譯項目（以已辨識清單為準）'
}
function onScreen(e){if(!e?.isConnected||!e.getBoundingClientRect)return false;const r=e.getBoundingClientRect();let top=0,bottom=innerHeight,left=0,right=innerWidth;
 for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const st=getComputedStyle(p),box=p.getBoundingClientRect?.();if(!box)continue;if(/auto|scroll|hidden|clip/.test(st.overflowY||'')){top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom)}if(/auto|scroll|hidden|clip/.test(st.overflowX||'')){left=Math.max(left,box.left);right=Math.min(right,box.right)}}
 return r.top>=top&&r.bottom<=bottom&&r.left>=left&&r.right<=right}
function locate(r,manual=false){const target=r?.b?.isConnected?r.b:r?.e?.isConnected?r.e:null;if(!target||typeof target.scrollIntoView!=='function')return false;if(!manual&&(cfg.follow==='off'||document.hidden||cfg.follow==='out'&&onScreen(target)))return false;
 try{target.scrollIntoView({block:'center',inline:'nearest',behavior:cfg.scrollMotion==='smooth'?'smooth':'instant'});r.e?.animate?.([{outline:'3px solid '+cfg.accent,outlineOffset:'2px'},{outline:'3px solid transparent',outlineOffset:'2px'}],{duration:1800,easing:'ease-out'});return true}catch{return false}}
function locateKey(key){const r=parse().find(x=>x.key===key);if(!r){state('目前未掛載此小說，請先捲動載入。');return}if(locate(r,true))state('已定位：'+r.name+'（不會更新）');else state('目前無法定位此項目。')}
function paint(c){const p=palette(c);for(const [k,v] of Object.entries({accent:p.accent,bg:p.bg,fg:p.fg,'on-accent':p.onAccent}))host.style.setProperty('--'+k,v);$('colorHint').textContent=p.adjusted?'文字與背景對比不足，已自動使用黑／白文字。':'配色已預覽；儲存後保留。'}
function refreshSafe(){try{refresh()}catch(e){if(running)halt('安全停止：'+e.message);else state('檢查失敗：'+e.message)}}
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),still=g=>!closed&&epoch===g&&allowed()&&location.href===route;
function syncFields(){for(const [k,,t] of fields){if(t==='b')$('f-'+k).checked=cfg[k];else $('f-'+k).value=cfg[k]}dirty=false;$('dirty').textContent='';paint(cfg)}
function draft(){const x={};for(const [k,,t] of fields)x[k]=t==='b'?$('f-'+k).checked:$('f-'+k).value;return normalize(x)}
function markDirty(k){dirty=true;$('dirty').textContent='未儲存';if(k==='theme'){const p=themes[$('f-theme').value];if(p){$('f-accent').value=p[0];$('f-panelBg').value=p[1];$('f-panelText').value=p[2]}}else if(['accent','panelBg','panelText'].includes(k))$('f-theme').value='custom';if(['theme','accent','panelBg','panelText'].includes(k))paint(draft())}
function apply(c,persist=true){cfg=normalize(c);if(running&&startAt){deadline=stopDeadline(cfg.endTime,startAt);nextAt=Math.max(Date.now(),...Object.values(journal).map(j=>(j.at||0)+cfg.gap*1000))}if(persist&&!write(S,cfg)){state('設定儲存失敗，僅套用本頁')}adaptiveCap=Math.max(1,Math.min(adaptiveCap,cfg.parallel));if(!running)adaptiveCap=cfg.initial;syncFields();lastList='';refreshSafe()}
function profileList(){const opts={穩定優先:{...defaults,parallel:2,initial:2,gap:10,chapters:100},均衡模式:defaults,效率優先:{...defaults,parallel:8,initial:5,chapters:300},...profiles};$('profile').replaceChildren();for(const k of Object.keys(opts)){const o=document.createElement('option');o.value=k;o.textContent=k;$('profile').append(o)}return opts}
function download(name,content,type='text/plain'){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function notices(){return [...document.querySelectorAll('[role="alert"],[role="status"],[role="dialog"],.n-message,.n-notification,.n-dialog,.el-message,.ant-message-notice')].filter(visible).map(e=>norm(e.textContent)).filter(t=>t&&(youdaoFault(t)||/失败|失敗|错误|錯誤|限流|频繁|頻繁|稍后|稍後|超时|超時|429|rate limit|error|failed|too many|未登录|未登入|确认|確認/i.test(t)))}
function catchYoudao(t){const fault=youdaoFault(t);if(fault&&running){if(!error)error=fault;else if(!error.includes(fault))error+=' ｜ '+fault;return true}return false}
function watchYoudao(){
 // Only recognize two known messages; do not save or transmit other console contents.
 const c=globalThis.console,restores=[];
 if(c)for(const k of ['warn','error','log','info']){const fn=c[k];if(typeof fn!=='function')continue;const wrapper=function(...args){if(running){for(const a of args){if(typeof a==='string'||a instanceof Error)catchYoudao(typeof a==='string'?a:a.message)}catchYoudao(args.filter(a=>typeof a==='string').join(' '))}return Reflect.apply(fn,this,args)};try{c[k]=wrapper;if(c[k]===wrapper)restores.push(()=>{if(c[k]===wrapper)c[k]=fn})}catch{}}
 const handle=e=>{const v=e?.message??e?.reason;if(typeof v==='string'||v instanceof Error)catchYoudao(typeof v==='string'?v:v.message)};
 if(typeof globalThis.addEventListener==='function'){globalThis.addEventListener('error',handle);globalThis.addEventListener('unhandledrejection',handle);restores.push(()=>{globalThis.removeEventListener('error',handle);globalThis.removeEventListener('unhandledrejection',handle)})}
 return ()=>{for(const f of restores)try{f()}catch{}}
}
function readMutations(m){
 for(const x of m){if(host.contains(x.target))continue;
 if(x.type==='characterData')catchYoudao(x.target.textContent);
 // Include appended log elements or separate text nodes, but not the whole document.
 for(const n of x.addedNodes||[])if(n!==host)catchYoudao(n.textContent);
 if(x.type==='characterData'&&x.target.parentElement&&x.target.parentElement.textContent.length<1000)catchYoudao(x.target.parentElement.textContent)
 }
 monitor()
}
function monitor(){const n=notices();if(n.length&&!error)error=youdaoFault(n[0])||n[0]}
function controls(){$('start').disabled=running||scanning;$('scan').disabled=running||scanning;$('scroll').disabled=running||scanning;$('pause').disabled=!running&&!scanning;$('stop').disabled=!running&&!scanning;$('retry').disabled=running||scanning}
function halt(t){if(phase!=='done')phase='paused';epoch++;running=false;scanning=false;observer?.disconnect();observer=null;restoreWatch?.();restoreWatch=null;release?.();release=null;state(t);log(t);controls();refreshSafe()}
function scan(){coverage=false;scanNote='僅掃描目前掛載的清單';finalCheck=null;phase='idle';seen.clear();lastScan=Date.now();write(T,lastScan);refreshSafe();state(rows.length?'掃描完成，核對佇列後開始。'+(cfg.onlySelected?'（僅翻勾選模式，請選取小說）':''):'找不到唯一配對的小說；請確認列表已載入。');controls()}
async function sweep(g){
 coverage=false;finalCheck=null;scanNote='掃描中';seen.clear();refresh();let issues=parseIssues;
 let el=rows[0]?.e?.parentElement;while(el&&el!==document.body&&!(/auto|scroll/.test(getComputedStyle(el).overflowY)&&el.scrollHeight>el.clientHeight+10))el=el.parentElement;
 if(!el||el===document.body)el=document.scrollingElement;
 if(!el){scanNote='無法確認捲動容器，僅辨識掛載清單';return false}
 const initial=el.scrollTop;let last='',stable=0;
 try{
 el.scrollTop=0;await sleep(cfg.scanDelay);
 for(let i=0;i<cfg.scanSteps&&still(g)&&!error;i++){
 if(running)monitor();if(error||!navigator.onLine)break;
 refresh();issues=Math.max(issues,parseIssues);const mark=el.scrollHeight+'|'+seen.size;
 stable=el.scrollTop+el.clientHeight>=el.scrollHeight-4&&mark===last?stable+1:0;last=mark;
 state('完整掃描：'+seen.size+' 本（第 '+(i+1)+' 步）');if(stable>=3)break;
 el.scrollTop+=Math.max(200,el.clientHeight*.8);await sleep(cfg.scanDelay)
 }
 }finally{if(still(g))el.scrollTop=initial}
 if(!still(g))return false;
 await sleep(cfg.scanDelay);if(!still(g))return false;
 refresh();issues=Math.max(issues,parseIssues);
 coverage=stable>=3&&issues===0&&seen.size>0&&rows.length===seen.size;
 lastScan=Date.now();write(T,lastScan);scanNote=coverage?'完整捲動掃描已達底且全掛載':'掃描覆蓋未確認（懶載入、配對不明或步數上限）';refresh();saveFolder();return coverage
}
async function scrollScan(){
 if(running||scanning)return;scanning=true;phase='scan';error='';controls();const g=++epoch;
 try{await sweep(g);if(still(g)){phase='idle';state(scanNote+'；目前掛載 '+rows.length+' 本。');refresh()}}finally{if(still(g)){scanning=false;controls()}}
}
function saveFolder(){
 const f=read(F,{}),m=summarize([...seen.values()]);
 f[folder]={path:folder,at:Date.now(),...m,coverage,verified:!!finalCheck?.verified&&verification([...seen.values()],rows,coverage&&parseIssues===0,cfg,journal,selected).verified};
 const entries=Object.entries(f).filter(([k])=>/^\/favorite\/local(?:\/|$)/.test(k)).sort((a,b)=>b[1].at-a[1].at).slice(0,50);
 write(F,Object.fromEntries(entries));renderFolders()
}
function renderFolders(){
 const box=$('folders');box.replaceChildren();
 for(const [path,data] of Object.entries(read(F,{}))){
 if(!/^\/favorite\/local(?:\/|$)/.test(path))continue;
 const d=document.createElement('div'),a=document.createElement('button');
 a.textContent=(path===folder?'目前：':'切換：')+path.split('/').pop();a.disabled=path===folder;
 a.onclick=()=>{if(running||scanning){state('請先暫停，再切換收藏夾。');return}location.href=location.origin+path};
 d.append(a);const t=document.createElement('small');t.textContent=' '+data.complete+'/'+data.books+' 本，剩 '+data.remaining+' 章 ｜ '+(data.verified?'上次已驗證':'快照')+' ｜ '+new Date(data.at).toLocaleString('zh-TW');d.append(t);box.append(d)
 }
 const jobs=Object.values(journal).filter(j=>j.finishedAt&&j.at!=null).sort((a,b)=>b.finishedAt-a.finishedAt).slice(0,12);
 $('history').textContent=jobs.length?'最近確認完成（送出至觀察完成）：'+jobs.map(j=>j.name+' '+Math.max(0,Math.round((j.finishedAt-j.at)/1000))+'秒').join(' ｜ '):'尚無本版完成時間紀錄'
}
function finish(t){saveFolder();halt(t);if(phase==='done'&&cfg.notify&&typeof Notification!=='undefined'&&Notification.permission==='granted'){try{new Notification('Novelia 有道智慧更新',{body:t})}catch{}}}
async function acquire(g){
 if(!navigator.locks){halt('此瀏覽器不支援跨分頁安全鎖，為防重複未啟動。');return false}
 return new Promise(resolve=>{navigator.locks.request(K+'exclusive',{ifAvailable:true},lock=>{if(!lock||!still(g)){resolve(false);return}return new Promise(done=>{release=done;resolve(true)})}).catch(()=>resolve(false))})
}
function stopDeadline(t,start){if(!t)return 0;const [h,m]=t.split(':').map(Number),d=new Date(start);d.setHours(h,m,0,0);if(+d<=start)d.setDate(d.getDate()+1);return +d}
async function start(){
 if(running||scanning)return;if(dirty){state('請先儲存或取消未儲存設定。');return}
 coolUntil=Math.max(coolUntil,read(K+'coolUntil',0));if(Date.now()<coolUntil){state('仍在冷卻，請 '+Math.ceil((coolUntil-Date.now())/1000)+' 秒後再試');return}
 const alerts=notices();if(alerts.length){const fault=alerts.map(youdaoFault).find(Boolean);state(fault||'網站目前有錯誤或確認提示，處理後再開始。');return}
 running=true;controls();const g=++epoch;if(!await acquire(g)){if(still(g))halt('另一分頁正在執行或安全鎖不可用。');return}if(!still(g))return;
 try{
 journal=Object.assign(Object.create(null),read(J,{}));saveJournal();error='';round=0;batchCount=0;draining=false;startAt=Date.now();deadline=0;
 deadline=stopDeadline(cfg.endTime,startAt);
 adaptiveCap=Math.min(cfg.parallel,Math.max(1,adaptiveCap));nextAt=Math.max(Date.now(),...Object.values(journal).map(j=>(j.at||0)+cfg.gap*1000));restoreWatch=watchYoudao();observer=new MutationObserver(readMutations);observer.observe(document.body,{childList:true,subtree:true,characterData:true});
 baseline=new Map();observed=0;finalCheck=null;let verifiedAfterDispatch=false;phase='scan';if(cfg.autoScan){await sweep(g);if(!still(g))return}let busySince=null;if(cfg.collapse)$('body').hidden=true;log('開始排程');
 while(still(g)&&running){
 monitor();if(error){adaptiveCap=Math.max(1,Math.floor(adaptiveCap/2));coolUntil=Date.now()+cfg.cooldown*1000;write(K+'coolUntil',coolUntil);halt('網站異常，已暫停且不重試：'+error.slice(0,200));break}
 if(!navigator.onLine){halt('網路離線，請恢復後繼續');break}
 const current=refresh(),now=Date.now(),p=pending(journal);let expired=false;
 for(const j of p)if(j.status==='pending'&&now-j.progressAt>=cfg.timeout*60000){j.status='uncertain';expired=true;log('進度逾時：'+j.name)}
 if(expired){saveJournal();adaptiveCap=Math.max(1,Math.floor(adaptiveCap/2));coolUntil=now+cfg.cooldown*1000;write(K+'coolUntil',coolUntil);halt('有任務逾時，可能仍在處理；請核對原站，未確認前不釋放名額。');break}
 if(cfg.mode==='batch'&&!p.length)batchCount=0;
 if((cfg.limit&&round>=cfg.limit)||(cfg.minutes&&now-startAt>=cfg.minutes*60000)||(deadline&&now>=deadline))draining=true;
 phase=phaseFor(current,cfg,journal,selected);const effective=phaseConfig(cfg,phase);
 const cap=cfg.mode==='single'?1:cfg.adaptive?adaptiveCap:cfg.parallel;
 const candidate=draining?null:suggest(current,effective,journal,selected,priority,random,cap,batchCount);
 if(!candidate&&!p.length){
 if(draining){finish('已達停止條件；原站已確認任務結束。');break}
 const busyRows=current.filter(r=>eligible(r,cfg,journal,selected)&&r.busy);
 if(busyRows.length){
  if(busySince===null)busySince=now;
  if(now-busySince>=cfg.busyWait*1000){halt('按鈕仍暫不可用，已暫停（'+busyRows.length+' 本）：'+[...new Set(busyRows.flatMap(r=>r.why))].join('、')+'。請使用按鈕診斷。');break}
  state('等待原站按鈕可用：'+busyRows.length+' 本，剩餘 '+Math.ceil((cfg.busyWait*1000-(now-busySince))/1000)+' 秒。');await sleep(cfg.poll*1000);continue
 }
 if(cfg.verify&&!verifiedAfterDispatch){phase='verify';state('開始最終複核…');await sweep(g);if(!still(g))return;verifiedAfterDispatch=true;continue}
 finalCheck={...verification([...seen.values()],current,cfg.verify&&verifiedAfterDispatch&&coverage&&parseIssues===0,cfg,journal,selected),at:Date.now()};saveFolder();
 if(finalCheck.verified){phase='done';finish('全部已驗證完成：'+finalCheck.m.complete+' 本、'+finalCheck.m.total+' 章（本收藏夾已辨識範圍）。');break}
 if(finalCheck.unmounted){halt('尚有 '+finalCheck.unmounted+' 本未掛載，未宣告全部完成；請捲動後繼續。');break}
 if(finalCheck.remaining){halt('本輪無可排程項目；'+finalCheck.remaining+' 本未完成（篩選、已送出或未載入）。');break}
 finish('本輪無可排程項目；'+(cfg.verify?'完整覆蓋／數字尚未確認':'最終複核已關閉')+'，未宣告全部完成。');break
 }
 busySince=null;
 if(p.some(j=>j.status==='uncertain')&&!candidate){halt('仍有異常待確認的任務，為避免重疊已暫停。');break}
 if(document.hidden&&!cfg.background){state('背景分頁：暫不送出');await sleep(cfg.poll*1000);continue}
 if(candidate&&now>=nextAt&&still(g)){
 const fresh=parse(),r=suggest(fresh,effective,journal,selected,priority,random,cap,batchCount);
 monitor();if(r&&r.key===candidate.key&&!disabled(r.b)&&!error&&still(g)){
 const prior=journal[r.key];journal[r.key]={name:r.name,folder,initialDone:r.done,total:r.total,done:r.done,at:now,progressAt:now,status:'pending',attempts:prior?.status==='released'?(prior.attempts||0)+1:1};saveJournal();
 verifiedAfterDispatch=false;finalCheck=null;round++;batchCount++;nextAt=now+cfg.gap*1000;log('點擊 '+r.done+'/'+r.total+' '+r.name);lastClicked=r.key;r.b.click();locate(r)
 }}
 state((phase==='tail'?'收尾補缺':'排程中')+' · 已點擊 '+round+' ｜ 等待確認 '+p.length+' / '+cap+(draining?'（停止補入）':''));
 await sleep(cfg.poll*1000)
 }
 }catch(e){if(still(g))halt('安全停止：'+e.message)}
}
for(const [k] of fields){$('f-'+k).oninput=()=>markDirty(k);$('f-'+k).onchange=()=>markDirty(k)}
$('save').onclick=()=>{apply(draft());log('設定已套用')};$('cancelSettings').onclick=syncFields;$('defaults').onclick=()=>{if(confirm('恢復預設設定？'))apply(defaults)};
$('applyProfile').onclick=()=>{const v=profileListCache()[$('profile').value];if(v)apply(v)};
function profileListCache(){return {穩定優先:{...defaults,parallel:2,initial:2,gap:10,chapters:100},均衡模式:defaults,效率優先:{...defaults,parallel:8,initial:5,chapters:300},...profiles}}
$('saveProfile').onclick=()=>{const name=prompt('設定檔名稱');if(!name)return;if(['穩定優先','均衡模式','效率優先'].includes(name)){alert('請使用其他名稱');return}profiles[name.slice(0,80)]=draft();write(P,profiles);profileList()};
$('delProfile').onclick=()=>{const k=$('profile').value;if(Object.hasOwn(profiles,k)&&confirm('刪除設定檔 '+k+'？')){delete profiles[k];write(P,profiles);profileList()}};
$('exportSettings').onclick=()=>download('Novelia-Pro-settings.json',JSON.stringify({settings:cfg,profiles},null,2),'application/json');
$('importSettings').onclick=()=>{const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.onchange=async()=>{try{const f=input.files[0];if(!f||f.size>200000)throw Error('檔案太大或未選擇');const a=JSON.parse(await f.text());if(!a||typeof a.settings!=='object'||!a.settings)throw Error('缺少設定');if(a.profiles&&typeof a.profiles==='object'){profiles=Object.assign(Object.create(null),Object.fromEntries(Object.entries(a.profiles).slice(0,50).map(([k,v])=>[k.slice(0,80),normalize(v)])));write(P,profiles);profileList()}apply(a.settings)}catch(e){alert('匯入失敗：'+e.message)}};input.click()};
$('personal').onclick=()=>{download('Novelia-Pro-settings.json',JSON.stringify({settings:cfg,profiles},null,2),'application/json');state('已匯出個人設定。新版短書籤可同步；在其他裝置載入工具後匯入設定。')};
$('notification').onclick=async()=>{if(typeof Notification==='undefined'){state('瀏覽器不支援通知');return}state('通知權限：'+await Notification.requestPermission())};
$('locateLast').onclick=()=>{if(lastClicked)locateKey(lastClicked);else state('本頁尚未點擊小說。')};
$('selectAll').onclick=()=>{for(const r of seen.values())if(r.done<r.total)selected.add(r.key);lastList='';refreshSafe()};
$('selectNone').onclick=()=>{selected.clear();lastList='';refreshSafe()};
$('selectOnly').onclick=()=>apply({...cfg,onlySelected:!cfg.onlySelected});
$('exportTasks').onclick=()=>download('Novelia-Pro-tasks.json',JSON.stringify({rows:[...seen.values()],journal},null,2),'application/json');
$('diagnose').onclick=()=>{
 const buttons=parse(),groups=Object.create(null);
 for(const r of buttons){const b=r.b,style=getComputedStyle(b),info={tag:b.tagName,classes:String(b.getAttribute('class')||b.className||'').split(/\s+/).filter(t=>/^[a-zA-Z0-9_:\-\[\]\/.*]+$/.test(t)).slice(0,40),disabled:b.disabled===true,disabledAttr:!!b.hasAttribute?.('disabled'),ariaDisabled:b.getAttribute('aria-disabled'),ariaBusy:b.getAttribute('aria-busy'),pointerEvents:style.pointerEvents,reasons:r.why};const k=JSON.stringify(info);groups[k]=(groups[k]||0)+1}
 const report={version:'2.0.0',paired:buttons.length,waiting:buttons.filter(r=>r.done<r.total).length,busy:buttons.filter(r=>r.done<r.total&&r.busy).length,eligible:buttons.filter(r=>eligible(r,cfg,journal,selected)&&!r.busy).length,groups:Object.entries(groups).slice(0,30).map(([k,count])=>({count,...JSON.parse(k)}))};
 download('Novelia-Pro-button-diagnostic.json',JSON.stringify(report,null,2),'application/json');state('已產生按鈕診斷檔，不含小說名稱、帳號或登入資料。')
};
$('report').onclick=()=>{refreshSafe();const report={version:'2.0.0',folder,at:new Date().toISOString(),scanNote,coverage,parseIssues,summary:summarize([...seen.values()]),verification:finalCheck,observed,settings:cfg,rows:[...seen.values()],journal,folders:read(F,{})};download('Novelia-Pro-V2-report.json',JSON.stringify(report,null,2),'application/json');state('報告已產生（含小說名稱，請自行保管）。')};
$('folderSave').onclick=()=>{refreshSafe();saveFolder();state('收藏夾快照已更新。')};
$('clearLogs').onclick=()=>{logs=[];write(L,logs);$('log').textContent=''};
$('retry').onclick=async()=>{
 if(running||scanning||!navigator.locks)return;
 const k=prompt('輸入要重新排程的小說名稱（須完全一致）。請先確認原站該任務已終止。');if(!k)return;
 await navigator.locks.request(K+'exclusive',{ifAvailable:true},lock=>{if(!lock){state('另一分頁正在執行');return}journal=Object.assign(Object.create(null),read(J,{}));const jobs=Object.entries(journal).filter(([,j])=>j.name===k&&['pending','uncertain'].includes(j.status));if(jobs.length!==1){state('找不到唯一未確認任務');return}const [key,j]=jobs[0];if((j.attempts||1)>cfg.retries){state('已達重試上限');return}if(Date.now()<Math.max(coolUntil,read(K+'coolUntil',0))){state('冷卻時間尚未結束');return}if(!confirm('確定原站此任務已終止、沒有執行中的翻譯？'))return;j.status='released';try{saveJournal();log('已人工確認釋放：'+j.name);refreshSafe()}catch(e){state(e.message)}})
};
$('scan').onclick=scan;$('scroll').onclick=()=>scrollScan().catch(e=>halt('掃描中斷：'+e.message));$('start').onclick=start;$('pause').onclick=()=>halt('已暫停；原站已收到任務不會取消。');$('stop').onclick=()=>halt('已停止；保留未確認任務。');
$('fold').onclick=()=>{$('body').hidden=!$('body').hidden;$('fold').textContent=$('body').hidden?'+':'−'};
$('close').onclick=()=>{if(dirty&&!confirm('尚有未儲存設定，確定關閉？'))return;if(dirty)syncFields();halt('已關閉；原站已收到任務不會取消。');host.hidden=true};
$('head').onpointerdown=e=>{if(e.target.closest('button'))return;const r=host.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;$('head').setPointerCapture(e.pointerId);$('head').onpointermove=m=>{host.style.right='auto';host.style.bottom='auto';host.style.left=Math.max(0,Math.min(innerWidth-80,m.clientX-x))+'px';host.style.top=Math.max(0,Math.min(innerHeight-45,m.clientY-y))+'px'};$('head').onpointerup=$('head').onpointercancel=()=>{$('head').onpointermove=null}};
coolUntil=read(K+'coolUntil',0);syncFields();profileList();$('log').textContent=logs.join('\n');scan();renderFolders();
const timer=setInterval(()=>{if(location.href!==route||!allowed()||!host.isConnected){halt('頁面已切換');closed=true;clearInterval(timer);host.remove()}else if(!running&&!scanning&&!host.hidden){journal=Object.assign(Object.create(null),read(J,{}));refreshSafe()}},2000);
})();
