"""Novelia Translation Manager: authenticated, loopback-only SSH companion."""
import sys, base64, hashlib, hmac, json, os, re, secrets, select, socket, socketserver, threading, time, uuid, ctypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
try:
    import paramiko
except ImportError:
    paramiko = None

PORT=18766
TOKEN=secrets.token_urlsafe(32)
LOCK=threading.RLock()
JOBS={}
KNOWN={}
PROFILES={}
PROFILE_FILE=Path(os.environ.get("LOCALAPPDATA",str(Path.home()/".local/share")))/"NoveliaTranslationManager"/"slots.json"
PATTERN=re.compile(r"ssh\s+(?:-p\s+(\d+)\s+([a-zA-Z0-9_.-]+)@([a-zA-Z0-9.-]+)|([a-zA-Z0-9_.-]+)@([a-zA-Z0-9.-]+)\s+-p\s+(\d+))",re.I)

def parse_command(command):
    if not isinstance(command,str) or len(command)>1000: raise ValueError("無效 SSH 指令")
    m=PATTERN.fullmatch(command.strip())
    if not m: raise ValueError("請貼上 AutoDL 原始 SSH 指令，例如 ssh -p 50562 root@connect.example.com")
    port,user,host=(m.group(1),m.group(2),m.group(3)) if m.group(1) else (m.group(6),m.group(4),m.group(5))
    if not 1<=int(port)<=65535 or host.startswith("-"): raise ValueError("SSH 連線資料無效")
    return host.lower(),int(port),user
def local_port(value):
    if isinstance(value,bool) or not re.fullmatch(r"\d+",str(value)): raise ValueError("本機端口必須是數字")
    n=int(value)
    if not 1024<=n<=65535 or n==PORT: raise ValueError("本機端口須介於 1024–65535，且不可使用 18766")
    return n
def command_hash(ssh): return hashlib.sha256(repr(ssh).encode()).hexdigest()
def fingerprint(key): return "SHA256:"+base64.b64encode(hashlib.sha256(key.asbytes()).digest()).decode().rstrip("=")
def dpapi(data, decrypt=False):
    if os.name!="nt": raise RuntimeError("只有 Windows 支援此版本的持久密碼保護")
    from ctypes import wintypes
    class BLOB(ctypes.Structure):
        _fields_=[("cbData",wintypes.DWORD),("pbData",ctypes.POINTER(ctypes.c_ubyte))]
    buf=ctypes.create_string_buffer(data)
    src=BLOB(len(data),ctypes.cast(buf,ctypes.POINTER(ctypes.c_ubyte)))
    dst=BLOB()
    crypt=ctypes.windll.crypt32
    func=crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    func.restype=wintypes.BOOL
    if not func(ctypes.byref(src),None,None,None,None,1,ctypes.byref(dst)): raise ctypes.WinError()
    try: return ctypes.string_at(dst.pbData,dst.cbData)
    finally: ctypes.windll.kernel32.LocalFree(ctypes.cast(dst.pbData,ctypes.c_void_p))
def load_profiles():
    try:
        raw=json.loads(PROFILE_FILE.read_text(encoding="utf-8"))
        if isinstance(raw,dict):
            for k,v in raw.items():
                try:
                    if isinstance(v,dict) and str(local_port(k))==k: PROFILES[k]=v
                except ValueError: pass
    except (OSError,ValueError): pass
def save_profiles():
    PROFILE_FILE.parent.mkdir(parents=True,exist_ok=True)
    tmp=PROFILE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(PROFILES,ensure_ascii=False,indent=2),encoding="utf-8")
    os.replace(tmp,PROFILE_FILE)
def get_profiles():
    with LOCK:
        return [{"port":int(k),"name":v.get("name",""),"command":v.get("command",""),"has_password":bool(v.get("secret")),
                 "rate":v.get("rate",0),"last_used":v.get("last_used",0),"remember_command":bool(v.get("command")),
                 "remember_password":bool(v.get("secret"))} for k,v in sorted(PROFILES.items(),key=lambda p:int(p[0]))]
def saved_password(port,ssh):
    with LOCK:
        p=PROFILES.get(str(port),{})
        if p.get("hash")!=command_hash(ssh) or not p.get("secret"): return None
        try: return dpapi(base64.b64decode(p["secret"]),True).decode()
        except Exception: return None
def remember(job,password):
    with LOCK:
        p={"name":job["name"],"rate":job["rate"],"last_used":time.time(),"hash":command_hash(job["ssh"])}
        if job["remember_command"]: p["command"]=job["command"]
        if job["remember_password"]:
            try: p["secret"]=base64.b64encode(dpapi(password.encode())).decode()
            except Exception: job["save_warning"]="密碼未能以 Windows DPAPI 儲存，僅本次工作階段可用"
        PROFILES[str(job["port"])]=p
        try: save_profiles()
        except OSError: job["save_warning"]="設定未能儲存到本機檔案"
class TrustRequired(Exception): pass
if paramiko:
    class TrustPolicy(paramiko.MissingHostKeyPolicy):
        def __init__(self,job): self.job=job
        def missing_host_key(self,client,hostname,key):
            fp=fingerprint(key)
            with LOCK:
                remembered=KNOWN.get(hostname)
                if remembered!=fp and self.job.get("approved")!=fp:
                    self.job["fingerprint"]=fp
                    self.job["changed_key"]=bool(remembered)
                    raise TrustRequired("主機指紋已變更，請重新核對" if remembered else "首次連線，請先核對主機指紋")
                KNOWN[hostname]=fp

class ForwardServer(socketserver.ThreadingTCPServer):
    daemon_threads=True
    allow_reuse_address=False
class ForwardHandler(socketserver.BaseRequestHandler):
    def handle(self):
        ch=None
        try:
            ch=self.server.transport.open_channel("direct-tcpip",("127.0.0.1",6006),self.client_address,timeout=10)
            if ch is None:return
            while not self.server.stop_event.is_set():
                r,_,_=select.select([self.request,ch],[],[],1)
                if self.request in r:
                    data=self.request.recv(65536)
                    if not data:break
                    ch.sendall(data)
                if ch in r:
                    data=ch.recv(65536)
                    if not data:break
                    self.request.sendall(data)
        except Exception:pass
        finally:
            if ch is not None:ch.close()
def update(job,state,message):
    with LOCK: job.update(state=state,message=message)
def gpu_probe(client):
    # Fixed read-only command; never interpolate user data.
    channel=client.get_transport().open_session(timeout=8)
    channel.settimeout(8)
    try:
        channel.exec_command("nvidia-smi --query-gpu=name,memory.total,memory.used,utilization.gpu --format=csv,noheader,nounits")
        end=time.monotonic()+10; chunks=[]; size=0
        while time.monotonic()<end:
            if channel.recv_ready():
                raw=channel.recv(4096); size+=len(raw); chunks.append(raw)
                if size>32768:break
            elif channel.exit_status_ready():break
            else:time.sleep(.1)
        import csv
        rows=[]
        for row in csv.reader(b"".join(chunks).decode(errors="replace").splitlines()):
            if len(row)==4 and len(row[0])<200:
                rows.append(dict(name=row[0].strip(),memory_total=row[1].strip(),memory_used=row[2].strip(),utilization=row[3].strip()))
        return rows[:32]
    finally:channel.close()
def service_probe(transport):
    ch=None
    try:
        ch=transport.open_channel("direct-tcpip",("127.0.0.1",6006),("127.0.0.1",0),timeout=5)
        ch.settimeout(5);ch.sendall(b"GET / HTTP/1.1\r\nHost: 127.0.0.1:6006\r\nConnection: close\r\n\r\n")
        data=ch.recv(4096)
        m=re.match(rb"HTTP/\d(?:\.\d)?\s+(\d{3})",data)
        return {"ok":bool(m),"status":int(m.group(1)) if m else None,"message":"HTTP 有回應（不等於試譯成功）" if m else "未收到有效 HTTP 回應"}
    except Exception:return {"ok":False,"status":None,"message":"遠端 6006 未能回應 HTTP；請檢查 Sakura 服務"}
    finally:
        if ch:ch.close()
def port_available(port):
    try:
        with socket.socket() as s: s.bind(("127.0.0.1",port))
        return True
    except OSError:return False
def connect(job,password):
    c=paramiko.SSHClient(); c.set_missing_host_key_policy(TrustPolicy(job))
    try:
        host,port,user=job["ssh"]
        c.connect(host,port=port,username=user,password=password,timeout=12,banner_timeout=15,auth_timeout=15,look_for_keys=False,allow_agent=False)
        c.get_transport().set_keepalive(20)
        return c
    except Exception:
        c.close();raise
def run(job,password):
    client=server=None
    try:
        if not paramiko:raise RuntimeError("缺少 Paramiko")
        client=connect(job,password)
        if job["stop"].is_set():return
        remember(job,password)
        try:gpu=gpu_probe(client)
        except Exception:gpu=[]
        svc=service_probe(client.get_transport())
        available=port_available(job["port"])
        with LOCK:
            job.update(gpus=gpu,service=svc,port_ok=available,checked=time.time())
        if not available:raise ValueError("本機端口已被占用")
        if job["mode"]=="confirm":
            update(job,"ready","等待確認：SSH 已登入，尚未開啟本機轉發")
            expiry=time.monotonic()+600
            while not job["approve"].wait(.25):
                if job["stop"].is_set():return
                if time.monotonic()>expiry or not client.get_transport().is_active():raise ValueError("等待確認逾時或 SSH 中斷，請重新檢查")
        elif not svc["ok"]:raise ValueError("快速模式：Sakura HTTP 未通過健康檢查")
        if job["stop"].is_set():return
        retries=0
        while not job["stop"].is_set():
            server=ForwardServer(("127.0.0.1",job["port"]),ForwardHandler)
            server.stop_event=job["stop"];server.transport=client.get_transport();server.timeout=.5
            update(job,"connected","SSH 轉發已建立；仍需 Novelia 原站測試")
            with LOCK:job["connected_at"]=time.time()
            last_check=0
            while not job["stop"].is_set() and client.get_transport().is_active():
                server.handle_request()
                if job["probe"].is_set() or (job["monitor"] and time.monotonic()-last_check>=job["interval"]):
                    job["probe"].clear()
                    with LOCK:job["checking"]=True
                    svc=service_probe(client.get_transport())
                    with LOCK:job.update(service=svc,checked=time.time(),checking=False)
                    last_check=time.monotonic()
            server.server_close();server=None
            client.close();client=None
            if job["stop"].is_set():return
            if retries>=job["retries"]:raise ValueError("SSH 中斷，已達重新連線上限")
            retries+=1;update(job,"reconnecting",f"SSH 中斷，重連 {retries}/{job['retries']}")
            while not job["stop"].wait(min(15,3*retries)):
                try:
                    client=connect(job,password)
                    break
                except TrustRequired:raise
                except Exception:
                    if retries>=job["retries"]:raise ValueError("SSH 重新連線失敗")
                    retries+=1;update(job,"reconnecting",f"重連 {retries}/{job['retries']}")
            if job["stop"].is_set():return
            if not client:raise ValueError("SSH 重新連線失敗")
    except TrustRequired as e:update(job,"trust",str(e))
    except Exception as e:
        if paramiko and isinstance(e,paramiko.AuthenticationException): msg="SSH 登入失敗，請核對登入資料"
        elif isinstance(e,ValueError):msg=str(e)
        else:msg="連線失敗："+type(e).__name__
        update(job,"error",msg)
    finally:
        password=None
        if client:client.close()
        if server:server.server_close()
        with LOCK:job["checking"]=False
        if job["stop"].is_set():update(job,"stopped","本機連線已停止，租用實例仍可能計費")
        job["done"].set()

def start(payload):
    ssh=parse_command(payload["command"]);port=local_port(payload["port"])
    password=payload.get("password") or saved_password(port,ssh)
    if not isinstance(password,str) or not password or len(password)>4096:raise ValueError("請輸入密碼；原有密碼僅能供相同 SSH 指令使用")
    try:rate=float(payload.get("rate") or 0)
    except (ValueError,TypeError):raise ValueError("費率無效")
    if not 0<=rate<=10000:raise ValueError("費率無效")
    mode=payload.get("mode","confirm")
    if mode not in ("confirm","quick"):raise ValueError("未知啟動模式")
    retries=max(0,min(5,int(payload.get("retries",2))))
    interval=max(30,min(600,int(payload.get("interval",60))))
    with LOCK:
        for old in JOBS.values():
            if old["port"]==port and not old["done"].is_set():raise ValueError("此端口的舊連線仍在運作，請先停止")
        for key in list(JOBS):
            if JOBS[key]["port"]==port:del JOBS[key]
        job=dict(id=uuid.uuid4().hex,name=str(payload.get("name") or f"AutoDL-{port}")[:100],ssh=ssh,command=payload["command"].strip(),port=port,
          rate=rate,mode=mode,remember_command=bool(payload.get("remember_command",True)),remember_password=bool(payload.get("remember_password",True)),
          retries=retries,interval=interval,monitor=bool(payload.get("monitor",True)),state="connecting",message="SSH 登入中",stop=threading.Event(),approve=threading.Event(),probe=threading.Event(),done=threading.Event(),
          approved=payload.get("approved"),fingerprint="",changed_key=False,started=time.time(),connected_at=0,gpus=[],service=None,port_ok=None,checked=0,checking=False,save_warning="")
        JOBS[job["id"]]=job;threading.Thread(target=run,args=(job,password),daemon=True).start()
    return job["id"]
def snapshot():
    fields=("id","name","command","port","rate","mode","remember_command","remember_password","retries","interval","monitor","state","message","fingerprint","changed_key","started","connected_at","gpus","service","port_ok","checked","checking","save_warning")
    with LOCK:return [{k:j[k] for k in fields} for j in JOBS.values()]
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def reply(self,code,body):
        data=json.dumps(body,ensure_ascii=False).encode();self.send_response(code)
        origin=self.headers.get("Origin","")
        if re.fullmatch(r"chrome-extension://[a-p]{32}",origin):self.send_header("Access-Control-Allow-Origin",origin);self.send_header("Vary","Origin")
        self.send_header("Content-Type","application/json; charset=utf-8");self.send_header("Cache-Control","no-store");self.send_header("Content-Length",str(len(data)));self.end_headers();self.wfile.write(data)
    def valid_host(self):return self.headers.get("Host")==f"127.0.0.1:{PORT}"
    def do_OPTIONS(self):
        origin=self.headers.get("Origin","")
        if not self.valid_host() or not re.fullmatch(r"chrome-extension://[a-p]{32}",origin):return self.reply(403,{"error":"Forbidden"})
        self.send_response(204);self.send_header("Access-Control-Allow-Origin",origin);self.send_header("Access-Control-Allow-Methods","POST, OPTIONS");self.send_header("Access-Control-Allow-Headers","Authorization, Content-Type");self.end_headers()
    def do_POST(self):
        origin=self.headers.get("Origin","")
        if not self.valid_host() or (origin and not re.fullmatch(r"chrome-extension://[a-p]{32}",origin)) or not hmac.compare_digest(self.headers.get("Authorization",""),"Bearer "+TOKEN):return self.reply(403,{"error":"配對碼驗證失敗"})
        try:
            n=int(self.headers.get("Content-Length","0"))
            if not 0<=n<=16384:raise ValueError("請求過大")
            p=json.loads(self.rfile.read(n) or b"{}");result={"ok":True}
            if self.path=="/status":result={"jobs":snapshot(),"profiles":get_profiles(),"dpapi":os.name=="nt"}
            elif self.path=="/start":result={"id":start(p)}
            elif self.path=="/forget":
                port=local_port(p["port"])
                with LOCK:
                    v=PROFILES.get(str(port),{})
                    for key in ("command","secret","hash"):v.pop(key,None)
                    if v:PROFILES[str(port)]=v
                    save_profiles()
            elif self.path=="/stop-all":
                with LOCK:
                    for j in JOBS.values():j["stop"].set();update(j,"stopped" if j["done"].is_set() else "stopping","停止本機 SSH")
            elif self.path in ("/approve","/stop","/probe"):
                with LOCK:
                    j=JOBS.get(p.get("id"))
                    if not j:raise ValueError("找不到連線")
                    if self.path=="/approve":
                        if j["state"]!="ready":raise ValueError("此連線未在等待確認")
                        if (not j["service"] or not j["service"]["ok"] or not j["gpus"]) and not p.get("override"):raise ValueError("健康檢查尚未通過")
                        j["approve"].set()
                    elif self.path=="/probe":
                        if j["state"]!="connected":raise ValueError("尚未建立轉發")
                        j["probe"].set()
                    else:j["stop"].set();update(j,"stopped" if j["done"].is_set() else "stopping","停止本機 SSH")
            else:return self.reply(404,{"error":"未知操作"})
            self.reply(200,result)
        except (ValueError,TypeError,KeyError,AttributeError) as e:self.reply(400,{"error":str(e)[:250]})
        except Exception:self.reply(500,{"error":"本機助手發生錯誤"})
def main():
    if not paramiko:print("Paramiko missing. Use Start.cmd.");return
    load_profiles()
    server=ThreadingHTTPServer(("127.0.0.1",PORT),Handler)
    print("\nNovelia Translation Manager 1.3.0\nKeep this window open. Pairing code:\n"+TOKEN+"\n",flush=True)
    print("Closing SSH does NOT stop AutoDL billing.",flush=True)
    try:server.serve_forever()
    except KeyboardInterrupt:pass
    finally:
        for j in list(JOBS.values()):j["stop"].set()
        server.server_close()
if __name__=="__main__":
    if "--self-test" in sys.argv:
        import cryptography, bcrypt, nacl
        assert paramiko is not None
        assert parse_command("ssh -p 50562 root@connect.example.com")==("connect.example.com",50562,"root")
        if os.name=="nt":
            data=b"NTM DPAPI self test"; assert dpapi(dpapi(data),True)==data
        print("NTM portable self-test OK")
    else:main()
