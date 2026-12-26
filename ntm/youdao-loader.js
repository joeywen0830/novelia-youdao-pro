/* NTM bookmarklet loader. Root Youdao manifest and versioned runtime remain compatible. */
(async()=>{
  "use strict";
  if(location.origin!=="https://n.novelia.cc"||!/^\/favorite\/local(?:\/|$)/.test(location.pathname)){alert("請先開啟 Novelia 本地收藏頁");return}
  const base="https://joeywen0830.github.io/novelia-translation-manager/";
  try{
    const response=await fetch(base+"manifest.json?ts="+Date.now(),{cache:"no-store"});
    if(!response.ok)throw Error("版本資訊 HTTP "+response.status);
    const m=await response.json();
    if(!/^\d+\.\d+\.\d+$/.test(m.version)||m.file!=="releases/runtime-"+m.version+".js"||!/^sha256-[A-Za-z0-9+/]{43}=$/.test(m.integrity))throw Error("版本資訊格式不符");
    const s=document.createElement("script");s.src=base+m.file;s.integrity=m.integrity;s.crossOrigin="anonymous";
    s.onerror=()=>{s.remove();alert("有道核心載入失敗：請確認 Pages 部署、SRI 與瀏覽器網站政策")};
    s.onload=()=>s.remove();document.head.append(s)
  }catch(e){alert("NTM 有道載入失敗："+e.message)}
})();
