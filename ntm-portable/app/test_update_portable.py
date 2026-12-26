import io,json,pathlib,tempfile,unittest,zipfile
import update_portable as u
class UpdateTests(unittest.TestCase):
    def make_zip(self,extra=None):
        files={"VERSION.txt":b"1.3.0\n","extension/manifest.json":b'{"version":"1.3.0"}',"extension/dashboard.js":b"// test",
          "NTM_Start.exe":b"MZ assistant fixture","NTM_Update.exe":b"MZ updater fixture","Start.cmd":b"start","Update_NTM.cmd":b"update","Rollback_NTM.cmd":b"rollback"}
        if extra:files.update(extra)
        b=io.BytesIO()
        with zipfile.ZipFile(b,"w") as z:
            for name,data in files.items():z.writestr(name,data)
        return b.getvalue()
    def test_install_rollback(self):
        files=u.package_files(self.make_zip(),"1.3.0")
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);(root/"VERSION.txt").write_text("1.2.0");(root/"private.json").write_text("keep")
            back=u.install(files,root)
            self.assertEqual((root/"VERSION.txt").read_text().strip(),"1.3.0")
            self.assertEqual((root/"private.json").read_text(),"keep")
            u.restore(back,root)
            self.assertEqual((root/"VERSION.txt").read_text(),"1.2.0")
            self.assertFalse((root/"NTM_Start.exe").exists())
            self.assertEqual((root/"private.json").read_text(),"keep")
    def test_invalid_zip(self):
        for name in ("../evil.exe","slots.json","extension/../../evil.js"):
            with self.assertRaises(ValueError):u.package_files(self.make_zip({name:b"bad"}),"1.3.0")
        with self.assertRaises(ValueError):u.package_files(self.make_zip(),"1.4.0")
    def test_release_selection(self):
        def r(v,prerelease=False,asset=True):
            return {"tag_name":"ntm-v"+v,"prerelease":prerelease,"assets":[{"name":"NTM-Portable-v"+v+"-win-x64.zip","state":"uploaded"},{"name":"portable-manifest.json","state":"uploaded"}] if asset else []}
        self.assertEqual(u.select_release([r("1.3.0"),r("1.9.0",True),r("1.4.0",False,False),r("1.3.1")]),"1.3.1")
        self.assertFalse(u.trusted("https://github.com.evil.example/releases"))
        self.assertFalse(u.trusted("http://github.com/releases"))
if __name__=="__main__":unittest.main()
