(function(){
'use strict';
const own=document.currentScript,base=new URL('.',own.src);
if(location.origin!=='https://n.novelia.cc'||!/^\/favorite\/local(?:\/|$)/.test(location.pathname))return;
const flag='novelia-pro-github-loading';
if(document.getElementById(flag))return;
const marker=document.createElement('div');marker.id=flag;marker.textContent='Novelia Pro 載入中…';marker.style.cssText='position:fixed;bottom:20px;right:20px;z-index:2147483647;background:white;color:#12664e;padding:12px;border:1px solid #12664e;border-radius:8px;font:14px system-ui';document.body.append(marker);
const timer=setTimeout(()=>{marker.textContent='載入逾時，請重新整理後重試。'},18000);
const fail=e=>{clearTimeout(timer);marker.textContent='Novelia Pro 載入失敗：'+e.message+'（請確認 Pages 已發布、網路及網站安全政策）';setTimeout(()=>marker.remove(),12000)};
(async()=>{
 const res=await fetch(new URL('manifest.json',base),{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
 if(!res.ok)throw Error('版本清單 HTTP '+res.status);
 const m=await res.json();
 if(!/^\d+\.\d+\.\d+$/.test(m.version)||m.file!=='releases/runtime-'+m.version+'.js'||!/^sha256-[A-Za-z0-9+/]{43}=$/.test(m.integrity))throw Error('版本清單格式不正確');
 const runtime=new URL(m.file,base);if(runtime.origin!==base.origin||!runtime.pathname.startsWith(base.pathname+'releases/'))throw Error('不支援外部程式來源');
 const script=document.createElement('script');script.src=runtime.href;script.crossOrigin='anonymous';script.integrity=m.integrity;script.referrerPolicy='no-referrer';script.async=true;
 script.onload=()=>{clearTimeout(timer);marker.remove();script.remove()};script.onerror=()=>{script.remove();fail(Error('版本檔載入或完整性驗證失敗'))};document.head.append(script)
})().catch(fail)
})();
