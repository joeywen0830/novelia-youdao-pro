"""Runs on the Windows GitHub runner, after PyInstaller builds both EXEs."""
import hashlib, json, os, pathlib, queue, re, shutil, subprocess, threading, time, urllib.request, zipfile
ROOT=pathlib.Path(__file__).resolve().parent
APP=ROOT/"app"
DIST=ROOT/"dist"
VERSION=(APP/"VERSION.txt").read_text().strip()
assert re.fullmatch(r"\d+\.\d+\.\d+",VERSION)
assert json.loads((APP/"extension/manifest.json").read_text())["version"]==VERSION
def smoke():
    start=DIST/"NTM_Start.exe"
    subprocess.run([str(start),"--self-test"],check=True,timeout=90)
    subprocess.run([str(DIST/"NTM_Update.exe"),"--self-test"],check=True,timeout=90)
    # Launch the actual packaged Windows process and check the authenticated API.
    p=subprocess.Popen([str(start)],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding="utf-8",errors="replace",
        env={**os.environ,"LOCALAPPDATA":str(ROOT/"smoke-profile"),"PYTHONUTF8":"1"})
    lines=queue.Queue()
    def reader():
        for line in p.stdout:lines.put(line)
    threading.Thread(target=reader,daemon=True).start()
    try:
        end=time.monotonic()+60;token=None
        while time.monotonic()<end and p.poll() is None:
            try:line=lines.get(timeout=.5).strip()
            except queue.Empty:continue
            if re.fullmatch(r"[A-Za-z0-9_-]{43}",line):token=line;break
        if not token:raise RuntimeError("Packaged assistant did not print pairing token")
        req=urllib.request.Request("http://127.0.0.1:18766/status",data=b"{}",headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
        with urllib.request.urlopen(req,timeout=5) as r:
            d=json.load(r)
            assert d["dpapi"] and d["jobs"]==[]
        print("Packaged Windows loopback API smoke test OK")
    finally:
        # PyInstaller onefile can have parent and child processes.
        subprocess.run(["taskkill","/PID",str(p.pid),"/T","/F"],capture_output=True)
        try:p.wait(timeout=10)
        except subprocess.TimeoutExpired:p.kill()
def package():
    output=ROOT/"release";output.mkdir(exist_ok=True)
    file=f"NTM-Portable-v{VERSION}-win-x64.zip";out=output/file
    with zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED) as z:
        for n in ("NTM_Start.exe","NTM_Update.exe"):z.write(DIST/n,n)
        for n in ("Start.cmd","Update_NTM.cmd","Rollback_NTM.cmd","VERSION.txt","README.txt"):z.write(APP/n,n)
        for p in sorted((APP/"extension").rglob("*")):
            if p.is_file():z.write(p,p.relative_to(APP).as_posix())
    with zipfile.ZipFile(out) as z:assert z.testzip() is None
    manifest={"version":VERSION,"platform":"windows-x64","file":file,"sha256":hashlib.sha256(out.read_bytes()).hexdigest()}
    (output/"portable-manifest.json").write_text(json.dumps(manifest,indent=2)+"\n",encoding="utf-8")
    # Validate actual package with updater's policy before publishing.
    import sys
    sys.path.insert(0,str(APP));import update_portable
    update_portable.package_files(out.read_bytes(),VERSION)
    print("Portable release validated:",file)
if __name__=="__main__":smoke();package()
