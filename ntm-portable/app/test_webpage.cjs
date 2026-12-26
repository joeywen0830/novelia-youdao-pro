const fs=require("fs"),vm=require("vm"),assert=require("node:assert/strict");
const script=fs.readFileSync("extension/dashboard.js","utf8");
const src=script.slice(script.indexOf("function webpage("),script.indexOf("async function page("));
function row(name,url,state="stopped"){
  const buttons={},mk=key=>({disabled:false,getAttribute:()=>null,click:()=>clicks.push(key)});
  buttons[state==="running"?"停止":"启动"]=mk(state==="running"?"停止":"启动");
  buttons["测试"]=mk("测试");buttons["试译"]=mk("试译");
  return {innerText:name+" "+url+" 0 / 1",querySelectorAll:()=>[{textContent:url}],querySelector:s=>s==="div.text-default"?{textContent:name+" "+url+" 0 / 1"}:(buttons[s.match(/aria-label="([^"]+)"/)?.[1]]||null)};
}
const clicks=[],rows=[row("共享1","https://sakura-share.one"),row("AutoDL-1","http://127.0.0.1:6006"),row("本机","http://127.0.0.1:8080")];
const sandbox={URL,location:{origin:"https://n.novelia.cc",pathname:"/workspace/sakura-pipeline"},document:{querySelector:()=>({querySelectorAll:()=>rows})}};
vm.createContext(sandbox);vm.runInContext(src,sandbox);
const list=sandbox.webpage("list",null).rows;
assert.equal(list[0].group,"share");assert.equal(list[1].group,"auto");assert.equal(list[2].group,"other");
assert.equal(sandbox.webpage("start",list[1]).ok,true);assert.deepEqual(clicks,["启动"]);
assert.ok(sandbox.webpage("start",{...list[0],name:"wrong"}).error);assert.deepEqual(clicks,["启动"]);
assert.equal(sandbox.webpage("stop",list[0]).skipped,true);
sandbox.location.pathname="/favorite/local/default";assert.ok(sandbox.webpage("start",list[0]).error);
console.log("Sakura DOM fixture: classification, targeting, skip, and wrong-page checks passed");
(async()=>{
  sandbox.location.pathname="/workspace/sakura-pipeline";
  let notifications=[],cb;
  sandbox.document.querySelectorAll=()=>notifications;sandbox.document.body={};
  sandbox.MutationObserver=class{constructor(f){cb=f}observe(){}disconnect(){}};
  sandbox.setTimeout=(f)=>setTimeout(f,8);sandbox.clearTimeout=clearTimeout;
  const setNotice=t=>{notifications=[{innerText:t,closest:()=>null}];cb()};
  let check=sandbox.webpage("test",{...list[0],timeout:5});
  setNotice("测试成功");assert.equal((await check).status,"pass");
  check=sandbox.webpage("test",{...list[0],timeout:5});
  setNotice("测试失败：连接超时");assert.equal((await check).status,"fail");
  check=sandbox.webpage("test",{...list[0],timeout:5});
  setNotice("已保存设置");assert.equal((await check).status,"unknown");
  console.log("Sakura notification fixture: pass, fail, and unknown fail-closed checks passed");
})().catch(e=>{console.error(e);process.exitCode=1});
