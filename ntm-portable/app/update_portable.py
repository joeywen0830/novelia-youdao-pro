"""Update only the NTM program files from the renamed GitHub Pages project."""
import argparse, hashlib, io, json, os, pathlib, re, shutil, socket, sys, tempfile, time, urllib.request, urllib.parse, zipfile
ROOT=(pathlib.Path(sys.executable) if getattr(sys,"frozen",False) else pathlib.Path(__file__)).resolve().parent
REPO="joeywen0830/novelia-translation-manager"
API="https://api.github.com/repos/"+REPO+"/releases?per_page=50"
BASE="https://github.com/"+REPO+"/releases/download/"
MAX_BYTES=150*1024*1024
MANAGED_ROOT={"VERSION.txt","README.txt","Start.cmd","Update_NTM.cmd","Rollback_NTM.cmd","NTM_Start.exe","NTM_Update.exe"}
def version(value):
    if not isinstance(value,str) or not re.fullmatch(r"\d+\.\d+\.\d+",value):raise ValueError("invalid version")
    return tuple(map(int,value.split(".")))
def allowed(name):
    p=pathlib.PurePosixPath(name)
    if p.is_absolute() or "\\" in name or ".." in p.parts or not p.parts or str(p)!=name:return False
    return name in MANAGED_ROOT or (len(p.parts)>=2 and p.parts[0]=="extension" and all(re.fullmatch(r"[A-Za-z0-9_.-]+",q) and not q.startswith(".") for q in p.parts) and p.suffix in {".js",".json",".html",".css",".png",".svg",".txt"})
def safe_target(root,name):
    if not allowed(name):raise ValueError("Unexpected package path: "+name)
    p=root.joinpath(*pathlib.PurePosixPath(name).parts)
    if not p.resolve().is_relative_to(root.resolve()):raise ValueError("Path escapes installation: "+name)
    return p
HOSTS={"api.github.com","github.com","release-assets.githubusercontent.com","objects.githubusercontent.com","github-releases.githubusercontent.com"}
def trusted(url):
    p=urllib.parse.urlsplit(url)
    return p.scheme=="https" and p.hostname in HOSTS and not p.username and not p.password and p.port in (None,443)
class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not trusted(newurl):raise ValueError("Untrusted download redirect")
        return super().redirect_request(req,fp,code,msg,headers,newurl)
def download(url,limit=MAX_BYTES):
    if not trusted(url) or not (url==API or url.startswith(BASE)):raise ValueError("Unexpected source")
    req=urllib.request.Request(url,headers={"Cache-Control":"no-cache","User-Agent":"NTM-Portable-Updater/1.3","Accept":"application/vnd.github+json" if url==API else "*/*"})
    with urllib.request.build_opener(SafeRedirect()).open(req,timeout=60) as r:
        if not trusted(r.geturl()):raise ValueError("Unexpected redirect")
        data=r.read(limit+1)
    if len(data)>limit:raise ValueError("Download exceeds size limit")
    return data
def select_release(records):
    candidates=[]
    for r in records:
        if r.get("draft") or r.get("prerelease"):continue
        tag=r.get("tag_name","")
        if not re.fullmatch(r"ntm-v\d+\.\d+\.\d+",tag):continue
        v=tag[5:];expected=f"NTM-Portable-v{v}-win-x64.zip"
        names={x.get("name") for x in r.get("assets",[]) if x.get("state")=="uploaded"}
        if expected in names and "portable-manifest.json" in names:candidates.append((version(v),v))
    if not candidates:raise ValueError("No published portable release found")
    return max(candidates)[1]
def package_files(raw,expected_version):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        files={};total=0
        for i in z.infolist():
            if i.is_dir():continue
            if not allowed(i.filename) or i.filename in files:raise ValueError("Unexpected or duplicate ZIP path: "+i.filename)
            total+=i.file_size
            if total>MAX_BYTES:raise ValueError("Package too large")
            files[i.filename]=z.read(i)
        for n in ("VERSION.txt","extension/manifest.json","extension/dashboard.js","NTM_Start.exe","NTM_Update.exe","Start.cmd","Update_NTM.cmd","Rollback_NTM.cmd"):
            if n not in files:raise ValueError("Missing package component: "+n)
        if files["VERSION.txt"].decode().strip()!=expected_version or json.loads(files["extension/manifest.json"])["version"]!=expected_version:raise ValueError("Version mismatch")
    return files
def helper_running():
    try:
        with socket.create_connection(("127.0.0.1",18766),timeout=.4):return True
    except OSError:return False
def install(files,root=ROOT):
    root=root.resolve();backup=root/".ntm-backups"/(time.strftime("%Y%m%d-%H%M%S")+"-"+str(time.time_ns()))
    backup.mkdir(parents=True)
    entries=[]
    for name in files:
        p=safe_target(root,name)
        if p.exists() and not p.is_file():raise ValueError("Unexpected existing path: "+name)
        entries.append({"name":name,"exists":p.exists()})
        if p.exists():
            dest=backup/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,dest)
    (backup/"inventory.json").write_text(json.dumps(entries),encoding="utf-8")
    (backup/"status.txt").write_text("pending")
    changed=[]
    try:
        for name,data in files.items():
            p=safe_target(root,name);p.parent.mkdir(parents=True,exist_ok=True)
            tmp=p.with_name(p.name+".ntm-tmp")
            try:
                tmp.write_bytes(data);os.replace(tmp,p);changed.append(name)
            finally:
                if tmp.exists():tmp.unlink()
    except Exception:
        restore(backup,root,set(changed));raise
    (backup/"status.txt").write_text("installed")
    return backup
def restore(backup,root=ROOT,only=None):
    entries=json.loads((backup/"inventory.json").read_text())
    # Validate the complete backup before applying any changes.
    targets=[]
    for e in entries:
        n=e["name"];p=safe_target(root,n);b=safe_target(backup,n)
        if e["exists"] and not b.is_file():raise ValueError("Missing backup file: "+n)
        if only is None or n in only:targets.append((p,b,e["exists"]))
    for p,b,exists in targets:
        if exists:
            p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(b,p)
        elif p.is_file():p.unlink()
    (backup/"status.txt").write_text("restored")
def self_test():
    assert select_release([{"tag_name":"ntm-v1.3.0","assets":[{"name":"NTM-Portable-v1.3.0-win-x64.zip","state":"uploaded"},{"name":"portable-manifest.json","state":"uploaded"}]}])=="1.3.0"
    assert not allowed("../bad.exe") and allowed("NTM_Start.exe")
    assert trusted("https://release-assets.githubusercontent.com/example") and not trusted("https://example.com/file")
    print("NTM updater self-test OK")
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--self-test",action="store_true")
    parser.add_argument("--root")
    parser.add_argument("--rollback",action="store_true")
    args=parser.parse_args()
    if args.self_test:self_test();return
    if not args.root:raise ValueError("Run Update_NTM.cmd or Rollback_NTM.cmd to allow safe replacement of the updater.")
    root=pathlib.Path(args.root).resolve()
    if not (root/"VERSION.txt").is_file() or not (root/"extension/manifest.json").is_file() or not (root/"NTM_Start.exe").is_file():raise ValueError("Not an NTM Portable installation")
    if getattr(sys,"frozen",False) and pathlib.Path(sys.executable).resolve().is_relative_to(root):raise ValueError("Use Update_NTM.cmd; updater must run from a temporary copy.")
    if helper_running():raise RuntimeError("Close NTM_Start.exe / stop SSH before updating. AutoDL billing is separate.")
    if args.rollback:
        candidates=sorted((root/".ntm-backups").glob("*/status.txt"),reverse=True)
        b=next((x.parent for x in candidates if x.read_text().strip() in ("installed","pending")),None)
        if not b:raise ValueError("No available backup")
        restore(b,root);print("Restored:",b.name);return
    current=(root/"VERSION.txt").read_text().strip()
    target=select_release(json.loads(download(API,2_000_000)))
    if version(target)<=version(current):print("Already current:",current);return
    remote=BASE+"ntm-v"+target+"/"
    manifest=json.loads(download(remote+"portable-manifest.json",100000))
    expected=f"NTM-Portable-v{target}-win-x64.zip"
    if manifest["version"]!=target or manifest["platform"]!="windows-x64" or manifest["file"]!=expected or not re.fullmatch(r"[0-9a-f]{64}",manifest["sha256"]):raise ValueError("Invalid release manifest")
    raw=download(remote+expected)
    if hashlib.sha256(raw).hexdigest()!=manifest["sha256"]:raise ValueError("SHA256 mismatch; no changes made")
    files=package_files(raw,target)
    b=install(files,root);print("Updated to",target,"Backup:",b.name)
if __name__=="__main__":
    try:main();print("Reload the extension in chrome://extensions.")
    except Exception as e:print("ERROR:",e);sys.exit(1)
