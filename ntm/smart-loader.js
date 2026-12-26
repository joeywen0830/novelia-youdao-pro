/* One bookmarklet, both official Novelia workspace routes. */
(async()=>{
"use strict";
const base="https://joeywen0830.github.io/novelia-translation-manager/";
if(location.origin!=="https://n.novelia.cc"){alert("請先開啟 Novelia 網站");return}
const p=location.pathname.replace(/\/$/,""),isYoudao=/^\/favorite\/local(?:\/|$)/.test(p),isSakura=p==="/workspace/sakura-pipeline";
if(!isYoudao&&!isSakura){alert("請切換到本地小說收藏頁（有道）或 Sakura 工作區");return}
try{
 const r=await fetch(base+(isYoudao?"manifest.json":"ntm/bookmarklet-manifest.json")+"?t="+Date.now(),{cache:"no-store"});
 if(!r.ok)throw Error("版本資訊 HTTP "+r.status);
 const m=await r.json();
 const expected=isYoudao?"releases/runtime-"+m.version+".js":"ntm/releases/sakura-runtime-"+m.version+".js";
 if(!/^\d+\.\d+\.\d+$/.test(m.version)||m.file!==expected||!/^sha256-[A-Za-z0-9+/]{43}=$/.test(m.integrity))throw Error("版本資訊格式不符");
 const s=document.createElement("script");s.src=base+m.file;s.integrity=m.integrity;s.crossOrigin="anonymous";
 s.onload=()=>s.remove();s.onerror=()=>{s.remove();alert("NTM 核心載入失敗，請確認 GitHub Pages、SRI 或網站政策")};document.head.append(s)
}catch(e){alert("NTM 智慧書籤載入失敗："+e.message)}
})();
