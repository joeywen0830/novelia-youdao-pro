(function SakuraBookmarklet() {
"use strict";
const VERSION="1.2.0", ID="ntm-sakura-bookmarklet";
const allowed=()=>location.origin==="https://n.novelia.cc"&&location.pathname.replace(/\/$/,"")==="/workspace/sakura-pipeline";
if(!allowed()){alert("請開啟 Sakura 工作區");return}
const previous=document.getElementById(ID);
if(previous){previous.hidden=false;previous.dispatchEvent(new Event("ntm-reopen"));return}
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

const host=document.createElement("div");host.id=ID;
Object.assign(host.style,{position:"fixed",right:"18px",bottom:"18px",zIndex:"2147483646",width:"min(540px,calc(100vw - 36px))",maxHeight:"min(84vh,780px)"});
document.documentElement.append(host);
const shadow=host.attachShadow({mode:"open"});
const style=document.createElement("style");
style.textContent=":host{all:initial;font:14px/1.5 system-ui,sans-serif;color:#173f45}.panel{background:#fff;border:1px solid #9bbab5;border-radius:14px;box-shadow:0 6px 30px #0003;overflow:hidden;display:flex;flex-direction:column;max-height:min(84vh,780px)}.head{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:#136d61;color:white;gap:8px}.head b{font-size:16px}.head>div{display:flex;gap:5px}.body{overflow:auto;padding:12px;background:#fff;color:#173f45}.bar{display:flex;gap:5px;flex-wrap:wrap;margin:8px 0}button{font:inherit;border:1px solid #b4c7c3;border-radius:6px;padding:5px 8px;background:#fff;color:#164b46;cursor:pointer}button:disabled{opacity:.45;cursor:default}button.primary{background:#146e60;color:#fff;border-color:#146e60}.head button{padding:2px 7px}.row{border-top:1px solid #e2e9e8;padding:8px 0;display:flex;gap:9px;align-items:flex-start}.info{min-width:0;flex:1}.info strong,.info small{display:block;overflow-wrap:anywhere}.info small{color:#52696b}.mark{font-size:12px;margin-left:6px;color:#185f52}.bad{color:#a4311e}.status{font-size:13px;color:#385c62;background:#edf5f3;padding:7px;border-radius:6px}.note{font-size:12px;color:#526d70;margin:8px 0}.checks{display:flex;gap:12px;align-items:center;flex-wrap:wrap}label{display:flex;align-items:center;gap:5px}select{font:inherit;padding:5px;border:1px solid #b4c7c3;border-radius:6px;color:#164b46;background:white}input[type=checkbox]{accent-color:#146e60} [hidden]{display:none!important}";
shadow.append(style);
const panel=document.createElement("div");panel.className="panel";shadow.append(panel);
const make=(tag,t,cls)=>{const n=document.createElement(tag);if(t!==undefined)n.textContent=t;if(cls)n.className=cls;return n};
const button=(t,fn,cls)=>{const b=make("button",t,cls);b.type="button";b.addEventListener("click",fn);return b};
const head=make("div",undefined,"head"),heading=make("b","NTM Sakura 智慧書籤 "+VERSION),headBtns=make("div"),body=make("div",undefined,"body");
headBtns.append(button("收合",()=>{body.hidden=!body.hidden;headBtns.firstChild.textContent=body.hidden?"展開":"收合"}),button("關閉",()=>{cancel=true;closed=true;clearInterval(timer);host.remove()}));
head.append(heading,headBtns);panel.append(head,body);
const status=make("div","等待掃描","status"),toolbar=make("div",undefined,"bar"),checks=make("div",undefined,"checks"),list=make("div"),note=make("div","只操作現有網頁翻譯器。AutoDL 必須先透過本機助手建立 SSH 轉發。本工具不租卡、不刪除翻譯器、不繞過共享服務限制。","note");
const filter=make("select");for(const [v,t] of [["share","共享"],["auto","AutoDL 網頁列"],["other","其他"],["all","全部"]]){const o=make("option",t);o.value=v;filter.append(o)}
const label=make("label","顯示");label.append(filter);
const preLabel=make("label"),pre=document.createElement("input");pre.type="checkbox";pre.checked=true;
try{pre.checked=localStorage.getItem("ntm.sakura.bookmarklet.precheck")!=="false"}catch{}
pre.onchange=()=>{try{localStorage.setItem("ntm.sakura.bookmarklet.precheck",String(pre.checked))}catch{}};
preLabel.append(pre,document.createTextNode("啟動前測試"));
checks.append(label,preLabel);body.append(status,checks,toolbar,list,note);
let records=[],selected=new Set(),health=new Map(),busy=false,cancel=false,closed=false;
const route=location.href;
const key=r=>[r.i,r.name,r.url].join("|"),visible=()=>records.filter(r=>filter.value==="all"||r.group===filter.value);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function scan(announce=true){if(closed||!allowed()||location.href!==route){dispose();return}const d=webpage("list");if(d.error){records=[];status.textContent=d.error;render();return}records=d.rows;const keys=new Set(records.map(key));for(const k of selected)if(!keys.has(k))selected.delete(k);if(announce)status.textContent="掃描 "+records.length+" 列 · 共享 "+records.filter(r=>r.group==="share").length+" · AutoDL "+records.filter(r=>r.group==="auto").length;render()}
const batchButtons=[];
function addBatch(t,fn,cls){const b=button(t,fn,cls);batchButtons.push(b);toolbar.append(b)}
addBatch("重新掃描",()=>scan());addBatch("全選顯示項目",()=>{for(const r of visible())selected.add(key(r));render()});
addBatch("取消勾選",()=>{selected.clear();render()});
addBatch("測試所選",()=>action(visible().filter(r=>selected.has(key(r))),"test"));
addBatch("啟動所選",()=>action(visible().filter(r=>selected.has(key(r))),"start"),"primary");
addBatch("停止所選",()=>action(visible().filter(r=>selected.has(key(r))),"stop"));
addBatch("啟動全部共享",()=>action(records.filter(r=>r.group==="share"),"start"),"primary");
addBatch("停止全部共享",()=>action(records.filter(r=>r.group==="share"),"stop"));
const cancelBtn=button("取消後續操作",()=>{cancel=true;status.textContent="停止送出後續操作，等待目前測試結束"});toolbar.append(cancelBtn);
function render(){if(closed)return;list.replaceChildren();for(const r of visible()){
 const line=make("div",undefined,"row"),check=document.createElement("input");check.type="checkbox";check.checked=selected.has(key(r));check.disabled=busy;check.setAttribute("aria-label","選擇 "+r.name);check.onchange=()=>{if(check.checked)selected.add(key(r));else selected.delete(key(r))};
 const info=make("div",undefined,"info"),title=make("strong",r.name);title.append(make("span",r.state==="running"?"運作中":r.state==="stopped"?"已停止":"未知","mark"));info.append(title,make("small",r.url+"   "+r.count));const h=health.get(key(r));if(h)info.append(make("small",({pass:"測試成功",fail:"測試失敗",unknown:"未確認",testing:"測試中"}[h.status]||"")+" · "+h.message,h.status==="fail"?"bad":""));
 const controls=make("div",undefined,"bar");controls.style.margin="4px 0 0";
 for(const [a,t] of [["test","測試"],["trial","試譯"],["start","啟動"],["stop","停止"],["override","略過檢查"]]){
  const b=button(t,()=>action([r],a),a==="start"?"primary":"");b.disabled=busy||r.disabled||!r.url||r.name==="未辨識"||(["start","override"].includes(a)&&r.state==="running")||(a==="stop"&&r.state==="stopped");controls.append(b)}
 info.append(controls);line.append(check,info);list.append(line)
 }for(const b of batchButtons)b.disabled=busy;cancelBtn.disabled=!busy;filter.disabled=busy;pre.disabled=busy}
async function test(r){health.set(key(r),{status:"testing",message:"等待原站測試通知"});render();let d;try{d=await webpage("test",{...r,timeout:30})}catch(e){d={status:"fail",message:e.message}}
 const h={status:d.status||"unknown",message:d.message||d.error||"無明確測試結果"};health.set(key(r),h);render();return h.status==="pass"}
async function action(rows,act){
 if(busy||closed||!allowed())return;if(!rows.length){status.textContent="請先勾選翻譯器";return}
 if(act==="override"&&!confirm("未經測試或未取得明確結果，仍然啟動？"))return;
 busy=true;cancel=false;render();let sent=0,ok=0,skipped=0,errors=0;
 try{for(const r of rows){if(cancel||closed||!allowed()||location.href!==route)break;
   try{if(act==="test"){if(await test(r))ok++;else errors++;sent++;continue}
   if(act==="start"&&r.state==="running"||act==="stop"&&r.state==="stopped"){skipped++;continue}
   if(act==="start"&&pre.checked&&!(await test(r))){errors++;continue}
   if(cancel||closed||location.href!==route)break;
   const operation=act==="override"?"start":act,d=await webpage(operation,r);
   if(d.error){errors++;continue}if(d.skipped){skipped++;continue}sent++;
   if(operation==="trial"){body.hidden=true;headBtns.firstChild.textContent="展開";break}
   for(let i=0;i<8;i++){await sleep(350);if(closed||!allowed()||location.href!==route)break;const current=webpage("list").rows?.[r.i];if(!current||current.name!==r.name||current.url!==r.url)break;if(current.state===(operation==="start"?"running":"stopped")){ok++;break}}
   }catch{errors++}
   await sleep(400)
 }}finally{busy=false;if(!closed){scan(false);status.textContent="已送出 "+sent+" · 已確認 "+ok+" · 略過 "+skipped+" · 未通過／失敗 "+errors+(cancel?" · 已取消後續操作":"")}}
}
filter.onchange=render;
function dispose(){closed=true;cancel=true;clearInterval(timer);host.remove()}
host.addEventListener("ntm-reopen",()=>{body.hidden=false;headBtns.firstChild.textContent="收合";if(!busy)scan()});
const timer=setInterval(()=>{if(!allowed()||location.href!==route||!host.isConnected){dispose();return}if(!busy)scan(false)},3000);
scan();
})();
