"use strict";
const $=id=>document.getElementById(id), WORKSPACE="https://n.novelia.cc/workspace/sakura-pipeline", FAVORITE="https://n.novelia.cc/favorite/local/default";
const defaults={precheck:true,monitor:true,interval:60,retries:2,testTimeout:30};
let prefs={...defaults},pairCode="",records=[],profiles=[],jobs=[],passwords=new Map(),siteBusy=false,cancelled=false,busy=false,activeScan=0,health=new Map();
const labels={connecting:"連線中",ready:"等待確認",connected:"已轉發",trust:"需核對指紋",error:"異常",stopped:"已停止",stopping:"停止中",reconnecting:"重連中"};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function btn(label,action,cls){const b=el("button",label,cls);b.type="button";b.addEventListener("click",()=>Promise.resolve(action()).catch(e=>{$("localStatus").textContent=e.message}));return b}
function parseCommand(s){const m=s.trim().match(/^ssh\s+(?:-p\s+(\d+)\s+([\w.-]+)@([\w.-]+)|([\w.-]+)@([\w.-]+)\s+-p\s+(\d+))$/i);if(!m)throw Error("請貼上 AutoDL 原始 SSH 指令");const [p,u,h]=m[1]?[m[1],m[2],m[3]]:[m[6],m[4],m[5]];if(+p<1||+p>65535||h.startsWith("-"))throw Error("SSH 指令無效");return [p,u,h]}
function preview(){try{const [p,u,h]=parseCommand($("command").value),port=Number($("port").value);if(!Number.isInteger(port)||port<1024||port>65535||port===18766)throw Error("本機端口無效");$("preview").textContent="ssh -N -L 127.0.0.1:"+port+":127.0.0.1:6006 -p "+p+" "+u+"@"+h+" → http://127.0.0.1:"+port}catch(e){$("preview").textContent=e.message}}
for(const id of ["command","port"])$(id).addEventListener("input",preview);
$("command").addEventListener("input",()=>{$("password").value=""});
$("showPassword").addEventListener("change",()=>$("password").type=$("showPassword").checked?"text":"password");
function view(name){for(const p of document.querySelectorAll("[data-panel]"))p.hidden=p.dataset.panel!==name;for(const b of document.querySelectorAll("[data-view]"))b.classList.toggle("primary",b.dataset.view===name);if(name==="youdao")scanYoudao()}
for(const b of document.querySelectorAll("[data-view]"))b.addEventListener("click",()=>view(b.dataset.view));
async function initSettings(){const p=await chrome.storage.local.get("ntmPrefs");prefs={...defaults,...p.ntmPrefs};for(const k of Object.keys(defaults)){if(typeof defaults[k]==="boolean")$(k).checked=!!prefs[k];else $(k).value=prefs[k]}}
$("saveSettings").addEventListener("click",async()=>{prefs={precheck:$("precheck").checked,monitor:$("monitor").checked,interval:Math.max(30,Math.min(600,Number($("interval").value)||60)),retries:Math.max(0,Math.min(5,Number($("retries").value)||0)),testTimeout:Math.max(5,Math.min(120,Number($("testTimeout").value)||30))};await chrome.storage.local.set({ntmPrefs:prefs});$("settingsStatus").textContent="已儲存。SSH 監測設定於下一次連線時生效。"});
function webpage(action,arg){
  if(location.origin!=="https://n.novelia.cc"||location.pathname.replace(/\/$/,"")!=="/workspace/sakura-pipeline")return {error:"不是 Sakura 工作區"};
  const list=document.querySelector('ul[aria-label="翻译器列表"]');if(!list)return {error:"找不到翻譯器列表"};
  const rows=Array.from(list.querySelectorAll(":scope > li"));
  const map=rows.map((row,i)=>{
    const title=row.querySelector("div.text-default"),source=Array.from(row.querySelectorAll("span")).find(s=>/^https?:\/\/[^\s]+$/.test(s.textContent.trim())),url=source?.textContent.trim()||"";
    const name=url&&title?title.textContent.split(url)[0].trim():"未辨識";
    const start=row.querySelector('button[aria-label="启动"]'),stop=row.querySelector('button[aria-label="停止"]'),toggle=start||stop;
    let group="other";try{const u=new URL(url);if(u.hostname==="sakura-share.one")group="share";else if(["127.0.0.1","localhost"].includes(u.hostname)&&/^autodl(?:\b|[-_\d])/i.test(name))group="auto"}catch{}
    return {i,name,url,group,state:stop?"running":start?"stopped":"unknown",count:(row.innerText.match(/\b\d+\s*\/\s*\d+\b/)||[])[0]||"",disabled:!toggle||toggle.disabled||toggle.getAttribute("aria-busy")==="true"||toggle.getAttribute("aria-disabled")==="true"}
  });
  if(action==="list")return {rows:map};
  if(!["start","stop","test","trial"].includes(action))return {error:"未知操作"};
  const t=map[arg.i];
  if(!t||t.name!==arg.name||t.url!==arg.url||!t.url||t.name==="未辨識")return {error:"列表已變動，請重新掃描"};
  if(action==="start"&&t.state==="running"||action==="stop"&&t.state==="stopped")return {ok:true,skipped:true};
  const label={start:"启动",stop:"停止",test:"测试",trial:"试译"}[action];
  const b=rows[arg.i].querySelector('button[aria-label="'+label+'"]');
  if(!b||b.disabled||b.getAttribute("aria-busy")==="true"||b.getAttribute("aria-disabled")==="true")return {error:"按鈕目前不可操作"};
  if(action!=="test"){b.click();return {ok:true}}
  // Only observe a newly appearing, explicitly test-related notification. No generic success guessing.
  return new Promise(resolve=>{
    const notifications=()=>Array.from(document.querySelectorAll('[role="status"],[role="alert"],[role="region"][aria-label*="通知"],[data-sonner-toast],[data-toast],[aria-live]')).filter(n=>!n.closest("ul[aria-label='翻译器列表']"));
    const before=new Set(notifications().map(n=>n.innerText?.trim()).filter(Boolean));
    let finished=false,timer,observer;
    const finish=(status,message)=>{if(finished)return;finished=true;clearTimeout(timer);observer.disconnect();resolve({ok:true,status,message:message.slice(0,250)})};
    const inspect=()=>{for(const n of notifications()){
      const txt=(n.innerText||n.textContent||"").trim();if(!txt||before.has(txt)||txt.length>300)continue;
      if(/(?:测试|測試|连接|連線|翻译器|翻譯器)/.test(txt)){
        if(/(?:失败|失敗|错误|錯誤|超时|逾時|无法|無法|拒绝|拒絕|不可用)/.test(txt))return finish("fail",txt);
        if(/(?:测试|測試|连接|連線)\s*(?:成功|正常|通过|通過)|(?:成功|正常)\s*(?:连接|連線)/.test(txt))return finish("pass",txt)
      }
    }};
    observer=new MutationObserver(inspect);observer.observe(document.body,{childList:true,subtree:true,characterData:true});
    timer=setTimeout(()=>finish("unknown","未辨識到明確測試通知；請在原站核對"),Math.max(5,Math.min(120,arg.timeout||30))*1000);
    b.click();inspect();
  });
}
async function page(action,arg,tabId){const id=Number(tabId||$("tabs").value);if(!id)throw Error("請先開啟 Sakura 工作區");const result=await chrome.scripting.executeScript({target:{tabId:id},func:webpage,args:[action,arg||null]});const d=result[0]?.result;if(!d||d.error)throw Error(d?.error||"無法讀取工作區");return d}
async function scanTabs(){const prev=$("tabs").value,ts=(await chrome.tabs.query({url:"https://n.novelia.cc/workspace/sakura-pipeline*"})).filter(t=>new URL(t.url).pathname.replace(/\/$/,"")==="/workspace/sakura-pipeline");$("tabs").replaceChildren();if(!ts.length){$("tabs").append(new Option("尚未開啟工作區",""));records=[];renderRows();$("siteStatus").textContent="請開啟 Sakura 工作區並登入。";return}
for(const t of ts)$("tabs").append(new Option(t.title+" · "+t.id,t.id));if(ts.some(t=>String(t.id)===prev))$("tabs").value=prev;await scanRows()}
function key(r,tid=$("tabs").value){return [tid,r.i,r.name,r.url].join("|")}
async function scanRows(){const seq=++activeScan,tid=$("tabs").value;try{const d=await page("list",null,tid);if(seq!==activeScan)return;records=d.rows;renderRows();renderJobs();$("siteStatus").textContent="共 "+records.length+" 列（共享 "+records.filter(x=>x.group==="share").length+"；AutoDL "+records.filter(x=>x.group==="auto").length+"）"}catch(e){if(seq!==activeScan)return;records=[];renderRows();$("siteStatus").textContent=e.message}}
function renderRows(){const box=$("translators");box.replaceChildren();for(const r of records){const row=el("div",undefined,"listrow"),info=el("div"),h=el("strong",r.name);h.append(el("span",r.state==="running"?"運作中":r.state==="stopped"?"停止":"未知","chip "+(r.state==="running"?"connected":"")));const s=health.get(key(r));info.append(h,el("small",r.url+" · "+r.count));if(s)info.append(el("small",({pass:"測試成功",fail:"測試失敗",unknown:"未確認",testing:"測試中"}[s.status]||s.status)+" · "+s.message));const a=el("div",undefined,"actions");for(const [act,title] of [["start",prefs.precheck?"健康檢查後啟動":"啟動"],["stop","停止"],["test","測試"],["trial","試譯"],["override","手動略過檢查啟動"]]){const b=btn(title,()=>siteAction([r],act));b.disabled=siteBusy||!r.url||r.name==="未辨識"||r.disabled||(["start","override"].includes(act)&&r.state==="running")||(act==="stop"&&r.state==="stopped");a.append(b)}row.append(info,a);box.append(row)}for(const b of document.querySelectorAll("[data-batch]"))b.disabled=siteBusy;$("cancelBatch").disabled=!siteBusy}
async function testRow(r,tid){health.set(key(r,tid),{status:"testing",message:"等待原站測試結果"});renderRows();let d;try{d=await page("test",{...r,timeout:prefs.testTimeout},tid)}catch(e){d={status:"fail",message:e.message}}health.set(key(r,tid),{status:d.status||"unknown",message:d.message||"原站未確認"});renderRows();return d.status==="pass"}
async function siteAction(rows,action){if(siteBusy)return;if(action==="override"&&!confirm("未經測試或尚未辨識到測試成功。確認仍要啟動？"))return;siteBusy=true;cancelled=false;renderRows();const tid=$("tabs").value;let sent=0,skipped=0,failed=0,verified=0;
try{for(const r of rows){if(cancelled)break;try{
    if(action==="test"){if(await testRow(r,tid))verified++;else failed++;sent++;continue}
    if(action==="start"&&r.state==="running"){skipped++;continue}
    if(action==="start"&&prefs.precheck&&!(await testRow(r,tid))){failed++;continue}
    if(cancelled)break;
    const act=action==="override"?"start":action,d=await page(act,r,tid);if(d.skipped){skipped++;continue}sent++;
    if(act==="trial"){await chrome.tabs.update(Number(tid),{active:true});continue}
    for(let i=0;i<8;i++){await sleep(350);const n=(await page("list",null,tid)).rows[r.i];if(!n||n.name!==r.name||n.url!==r.url)break;if(n.state===(act==="start"?"running":"stopped")){verified++;break}}
}catch{failed++}await sleep(400)}}finally{siteBusy=false;await scanRows();$("siteStatus").textContent="已送出 "+sent+"；確認 "+verified+"；略過 "+skipped+"；未通過／失敗 "+failed+(cancelled?"；已取消後續操作":"")}}
document.querySelectorAll("[data-batch]").forEach(b=>b.addEventListener("click",()=>{const [g,a]=b.dataset.batch.split(":");siteAction(records.filter(r=>r.group===g),a)}));$("cancelBatch").onclick=()=>{cancelled=true;$("siteStatus").textContent="等待本次操作結束，不再送出新的操作"};
$("scan").onclick=scanTabs;$("tabs").onchange=scanRows;$("openWorkspace").onclick=async()=>{await chrome.tabs.create({url:WORKSPACE});$("siteStatus").textContent="開啟後請登入並重新掃描"};
async function api(path,data={}){if(!pairCode)throw Error("請先輸入本機助手配對碼");let r;try{r=await fetch("http://127.0.0.1:18766/"+path,{method:"POST",headers:{"Authorization":"Bearer "+pairCode,"Content-Type":"application/json"},body:JSON.stringify(data),cache:"no-store",signal:AbortSignal.timeout(5000)})}catch{throw Error("無法連到本機助手，請確認 NTM_Start.exe 已開啟")}const d=await r.json();if(!r.ok)throw Error(d.error||"助手錯誤");return d}
function renderProfiles(){const prev=$("profiles").value;$("profiles").replaceChildren(new Option("自訂新槽位",""));for(const p of profiles)$("profiles").append(new Option(p.name+" · "+p.port+(p.has_password?" · 已安全記憶密碼":""),p.port));if(profiles.some(p=>String(p.port)===prev))$("profiles").value=prev}
async function refreshJobs(){if(!pairCode||busy)return;busy=true;try{const d=await api("status");jobs=d.jobs;profiles=d.profiles;renderProfiles();renderJobs();$("localStatus").textContent="助手已連線 · "+jobs.filter(j=>j.state==="connected").length+" 條轉發"+(d.dpapi?"":" · 此環境不支援 Windows DPAPI") }catch(e){$("localStatus").textContent=e.message;jobs=[];renderJobs()}finally{busy=false}}
$("pair").onclick=()=>{pairCode=$("token").value.trim();$("token").value="";refreshJobs()};
function pickProfile(p){$("name").value=p.name||"";$("port").value=p.port;$("command").value=p.command||"";$("password").value="";$("rate").value=p.rate||0;$("rememberCommand").checked=p.remember_command;$("rememberPassword").checked=p.remember_password;preview()}
$("profiles").onchange=()=>{const p=profiles.find(p=>p.port===Number($("profiles").value));if(p)pickProfile(p)};
function nextPort(){let p=6006;while(jobs.some(j=>j.port===p)||profiles.some(j=>j.port===p)||p===18766)p++;return p}
$("newSlot").onclick=()=>{$("profiles").value="";const n=nextPort();$("name").value="AutoDL-"+(n-6005);$("port").value=n;$("command").value="";$("password").value="";$("rate").value="0";$("rememberCommand").checked=true;$("rememberPassword").checked=true;preview()};
$("forget").onclick=async()=>{try{const port=Number($("port").value);if(!confirm("清除 "+port+" 槽位已儲存的 SSH 指令與密碼？不會停止租用實例。"))return;await api("forget",{port});for(const k of passwords.keys())if(k.startsWith(port+"|"))passwords.delete(k);$("command").value="";$("password").value="";preview();await refreshJobs()}catch(e){$("localStatus").textContent=e.message}};
const passKey=(p)=>p.port+"|"+p.command;
async function launch(p){const r=await api("start",p);for(const k of passwords.keys())if(k.startsWith(p.port+"|")&&k!==passKey(p))passwords.delete(k);if(p.password)passwords.set(passKey(p),p.password);return r}
function formData(){return {name:$("name").value,port:Number($("port").value),command:$("command").value.trim(),password:$("password").value,rate:Number($("rate").value),mode:$("mode").value,remember_command:$("rememberCommand").checked,remember_password:$("rememberPassword").checked,retries:prefs.retries,interval:prefs.interval,monitor:prefs.monitor}}
$("form").onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const p=formData();parseCommand(p.command);if(jobs.some(j=>j.port===p.port&&["connecting","connected","ready","reconnecting","stopping"].includes(j.state)))throw Error("此槽位仍在運作，請先停止舊 SSH，再貼上新指令");await launch(p);$("password").value="";await refreshJobs()}catch(err){$("localStatus").textContent=err.message}finally{b.disabled=false}};
async function retryJob(j,approved){try{await launch({...j,approved,password:passwords.get(passKey(j))||""});await refreshJobs()}catch(e){pickProfile({...j,remember_command:j.remember_command,remember_password:j.remember_password});$("password").focus();throw e}}
async function copy(t){await navigator.clipboard.writeText(t);$("localStatus").textContent="已複製 "+t}
function renderJobs(){const box=$("jobs");box.replaceChildren();for(const j of jobs){const row=el("div",undefined,"listrow"),info=el("div"),h=el("strong",j.name);h.append(el("span",labels[j.state]||j.state,"chip "+j.state));const url="http://127.0.0.1:"+j.port;info.append(h,el("small",url+" · "+j.message));
if(j.gpus?.length)for(const gpu of j.gpus)info.append(el("div",gpu.name+" · VRAM "+gpu.memory_used+"/"+gpu.memory_total+" MiB · GPU "+gpu.utilization+"%","details"));
else if(j.state==="ready")info.append(el("small","未取得 GPU 資訊，請自行核對"));
if(j.service)info.append(el("small",(j.service.ok?"HTTP 回應正常":"HTTP 檢查未通過")+" · "+j.service.message));
if(j.port_ok!==null)info.append(el("small",j.port_ok?"端口檢查通過":"端口被占用"));
if(j.rate>0)info.append(el("small","估計 ¥"+(Math.max(0,(Date.now()/1000-j.started)/3600)*j.rate).toFixed(2)+"（自檢查開始經過時間，非租用帳單）"));
if(j.save_warning)info.append(el("small",j.save_warning));
const a=el("div",undefined,"actions");a.append(btn("複製網址",()=>copy(url)));
if(j.state==="trust"){info.append(el("small","主機指紋："+j.fingerprint+(j.changed_key?"（金鑰已變更）":"")));a.append(btn("核對後信任",async()=>{if(confirm("請核對 AutoDL 實例 SSH 主機指紋：\n"+j.fingerprint+"\n確認正確才繼續"))await retryJob(j,j.fingerprint)},"primary"))}
if(j.state==="ready"){a.append(btn("確認並建立轉發",async()=>{let override=false;if(!j.service?.ok||!j.gpus?.length){override=confirm("健康檢查未完整通過。確定仍建立轉發？");if(!override)return}await api("approve",{id:j.id,override});await refreshJobs()},"primary"))}
if(j.state==="connected"){a.append(btn("重新檢查 HTTP",async()=>{await api("probe",{id:j.id});await refreshJobs()}));const matching=records.filter(r=>r.url.replace(/\/$/,"")===url||r.url.replace(/\/$/,"")==="http://localhost:"+j.port);if(matching.length){a.append(btn("測試網頁列",()=>{view("sakura");return siteAction(matching,"test")}));a.append(btn("啟動網頁列",()=>{view("sakura");return siteAction(matching,"start")},"primary"));a.append(btn("停止網頁列",()=>siteAction(matching,"stop")))}else info.append(el("small","尚未找到對應 Novelia 翻譯器；請新增此網址並重新掃描"))}
if(["connected","connecting","ready","reconnecting","stopping","trust"].includes(j.state)){const b=btn("停止 SSH",async()=>{if(confirm("僅停止本機 SSH，不會停止 AutoDL 計費。確定？")){await api("stop",{id:j.id});await refreshJobs()}});b.disabled=j.state==="stopping";a.append(b)}
if(["error","stopped"].includes(j.state))a.append(btn("重新檢查",()=>retryJob(j)));
a.append(btn("編輯／更換資料",()=>{pickProfile({...j,remember_command:j.remember_command,remember_password:j.remember_password});$("password").focus()}));
row.append(info,a);box.append(row)}}
$("approveAll").onclick=async()=>{try{const ready=jobs.filter(j=>j.state==="ready"&&j.service?.ok&&j.gpus?.length);if(!ready.length)throw Error("沒有完整通過檢查、等待確認的槽位");if(!confirm("確認建立 "+ready.length+" 條已通過預檢的 SSH 轉發？尚不開始 Novelia 翻譯。"))return;let n=0;for(const j of ready){try{await api("approve",{id:j.id});n++}catch{}}await refreshJobs();$("localStatus").textContent="已送出 "+n+" 條轉發確認。"}catch(e){$("localStatus").textContent=e.message}};
$("stopAll").onclick=async()=>{try{if(confirm("停止所有本機 SSH，AutoDL 實例仍可能計費。確定？")){await api("stop-all");await refreshJobs()}}catch(e){$("localStatus").textContent=e.message}};
async function scanYoudao(){const ts=await chrome.tabs.query({url:"https://n.novelia.cc/favorite/local*"});$("youdaoTabs").replaceChildren();for(const t of ts){if(/^\/favorite\/local(?:\/|$)/.test(new URL(t.url).pathname))$("youdaoTabs").append(new Option(t.title+" · "+t.id,t.id))}if(!$("youdaoTabs").options.length)$("youdaoTabs").append(new Option("請先開啟收藏頁",""))}
$("scanYoudao").onclick=scanYoudao;
$("openFavorite").onclick=()=>chrome.tabs.create({url:FAVORITE});
$("runYoudao").onclick=async()=>{try{const id=Number($("youdaoTabs").value);if(!id)throw Error("請先開啟收藏頁");await chrome.scripting.executeScript({target:{tabId:id},world:"MAIN",files:["youdao-runtime-2.0.0.js"]});await chrome.tabs.update(id,{active:true});$("youdaoStatus").textContent="已送出面板開啟指令，請在收藏頁確認。"}catch(e){$("youdaoStatus").textContent=e.message}};
setInterval(refreshJobs,2500);preview();initSettings();scanTabs();scanYoudao();


const RELEASE_REPO="joeywen0830/novelia-translation-manager";
let releaseUrl="";
$("currentVersion").textContent=chrome.runtime.getManifest().version;
function cmpVersion(a,b){const x=a.split(".").map(Number),y=b.split(".").map(Number);for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]-y[i]}return 0}
$("checkUpdate").onclick=async()=>{const b=$("checkUpdate");b.disabled=true;$("downloadUpdate").disabled=true;releaseUrl="";try{
 const r=await fetch("https://api.github.com/repos/"+RELEASE_REPO+"/releases?per_page=50",{cache:"no-store",signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error("HTTP "+r.status);const all=await r.json();
 const valid=all.filter(x=>!x.draft&&!x.prerelease&&/^ntm-v\d+\.\d+\.\d+$/.test(x.tag_name)&&x.assets?.some(a=>a.name==="NTM-Portable-v"+x.tag_name.slice(5)+"-win-x64.zip")&&x.assets?.some(a=>a.name==="portable-manifest.json")).sort((a,b)=>cmpVersion(b.tag_name.slice(5),a.tag_name.slice(5)));
 if(!valid.length)throw Error("沒有已完成的免安裝版 GitHub Release");
 const v=valid[0].tag_name.slice(5),newer=cmpVersion(v,chrome.runtime.getManifest().version)>0;
 $("updateStatus").textContent=newer?"發現新版 "+v+"；請使用 Update_NTM.cmd 安裝。":"目前已是最新免安裝版："+v;
 if(newer){releaseUrl="https://github.com/"+RELEASE_REPO+"/releases/tag/ntm-v"+v;$("downloadUpdate").disabled=false}
 }catch(e){$("updateStatus").textContent="檢查失敗："+e.message}finally{b.disabled=false}};
$("downloadUpdate").onclick=()=>{if(releaseUrl)chrome.tabs.create({url:releaseUrl})};
