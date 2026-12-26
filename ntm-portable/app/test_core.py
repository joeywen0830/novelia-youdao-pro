import unittest, tempfile, pathlib, json, urllib.request, urllib.error, threading, time
from unittest.mock import patch
import companion as c
class CoreTests(unittest.TestCase):
    def test_parse(self):
        expected=("connect.westc.gpuhub.com",50562,"root")
        self.assertEqual(c.parse_command("ssh -p 50562 root@connect.westc.gpuhub.com"),expected)
        self.assertEqual(c.parse_command("ssh root@connect.westc.gpuhub.com -p 50562"),expected)
    def test_reject_shell(self):
        for s in ["ssh -p 1 root@a; whoami","ssh -p 0 root@a","ssh -p 65536 root@a","ssh -p 123 root@-x","ssh -o ProxyCommand=x -p 123 root@x"]:
            with self.assertRaises(ValueError):c.parse_command(s)
    def test_ports(self):
        self.assertEqual(c.local_port("6007"),6007)
        for p in [0,65536,18766,True,"1;2",6006.2]:
            with self.assertRaises(ValueError):c.local_port(p)
    def test_saved_password_is_bound_to_command(self):
        old=c.PROFILES.copy(); c.PROFILES.clear()
        try:
            a=c.parse_command("ssh -p 50562 root@old.example.com")
            b=c.parse_command("ssh -p 50562 root@new.example.com")
            c.PROFILES["6006"]={"hash":c.command_hash(a),"secret":"c2VjcmV0"}
            with patch.object(c,"dpapi",return_value=b"secret"):
                self.assertEqual(c.saved_password(6006,a),"secret")
                self.assertIsNone(c.saved_password(6006,b))
                self.assertIsNone(c.saved_password(6007,a))
        finally:c.PROFILES.clear();c.PROFILES.update(old)
    def test_persistence_no_cleartext(self):
        old=c.PROFILES.copy(); c.PROFILES.clear()
        try:
            with tempfile.TemporaryDirectory() as d, patch.object(c,"PROFILE_FILE",pathlib.Path(d)/"slots.json"), patch.object(c,"dpapi",return_value=b"cipher"):
                job={"port":6006,"name":"AutoDL-1","rate":1.5,"ssh":("instance",1234,"root"),"command":"ssh -p 1234 root@instance","remember_command":True,"remember_password":True}
                c.remember(job,"do-not-store-plaintext")
                text=c.PROFILE_FILE.read_text()
                self.assertNotIn("do-not-store-plaintext",text)
                self.assertNotIn("secret",c.get_profiles()[0])
                self.assertTrue(c.get_profiles()[0]["has_password"])
                job["remember_password"]=False;c.remember(job,"do-not-store-plaintext")
                self.assertFalse(c.get_profiles()[0]["has_password"])
        finally:c.PROFILES.clear();c.PROFILES.update(old)
    def test_duplicate_slot_and_prepare_gate(self):
        c.JOBS.clear()
        def fake_run(j,p):
            j["state"]="ready";j["gpus"]=[{"name":"test"}];j["service"]={"ok":True}
            j["approve"].wait(2);j["done"].set()
        try:
            with patch.object(c,"run",fake_run):
                p={"command":"ssh -p 1234 root@instance","port":6006,"password":"test"}
                id=c.start(p)
                self.assertFalse(c.JOBS[id]["approve"].is_set())
                with self.assertRaises(ValueError):c.start(p)
                c.JOBS[id]["approve"].set();self.assertTrue(c.JOBS[id]["done"].wait(2))
        finally:c.JOBS.clear()
    def test_loopback_api_auth(self):
        server=c.ThreadingHTTPServer(("127.0.0.1",0),c.Handler)
        p=server.server_address[1];t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
        try:
            with patch.object(c,"PORT",p):
                url=f"http://127.0.0.1:{p}/status"
                def request(token,origin=None):
                    headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"}
                    if origin:headers["Origin"]=origin
                    return urllib.request.urlopen(urllib.request.Request(url,data=b"{}",headers=headers),timeout=3)
                with self.assertRaises(urllib.error.HTTPError) as bad:request("invalid")
                self.assertEqual(bad.exception.code,403)
                with self.assertRaises(urllib.error.HTTPError) as bad:request(c.TOKEN,"https://n.novelia.cc")
                self.assertEqual(bad.exception.code,403)
                with request(c.TOKEN) as r:self.assertIn("jobs",json.load(r))
        finally:server.shutdown();server.server_close();t.join()
if __name__=="__main__":unittest.main()
