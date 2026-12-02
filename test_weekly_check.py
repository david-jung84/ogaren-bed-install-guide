import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

import _weekly_check as weekly


class GuideScanTest(unittest.TestCase):
    def setUp(self):
        self.inv = weekly.read_json(weekly.ROOT / "_inventory.json")
        self.pub = weekly.read_json(weekly.ROOT / "_published_sources.json")
        self.tracked = self.inv["tracked"]
        self.scan = {"scanned_at": "2026-12-02T09:00:00+09:00", "complete": True,
                     "drive_root": self.inv["_meta"]["drive_root"], "errors": [], "files": []}
        self.files = {}
        for slug, item in self.tracked.items():
            primary = item.get("drive_file_id")
            for fid in filter(None, [primary, *item.get("alternate_file_ids", [])]):
                row = {"id": fid, "title": item["drive_title"], "modifiedTime": item["last_modified"],
                       "mimeType": "application/pdf"}
                if slug == "robin":
                    row["mimeType"] = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
                if fid in self.pub:
                    row.update({k: self.pub[fid][k] for k, _ in weekly.DIGESTS})
                self.files[fid] = row
        self.scan["files"] = list(self.files.values())
        self.odd = self.tracked["odd"]["drive_file_id"]
        self.parts, = self.tracked["odd"]["alternate_file_ids"]

    def rows(self):
        return weekly.classify(self.scan, self.inv, self.pub)

    def test_full_inventory(self):
        rows = self.rows()
        self.assertEqual(len(self.files), sum(len(rows[k]) for k in ("same", "legacy", "alternate")))
        self.assertEqual(len(self.pub), len(rows["same"]))
        self.assertIn("curve", rows["manual"])
        self.assertIn("dear", rows["manual"])
        self.assertFalse(any(rows[k] for k in weekly.ACTION))

    def test_rename_or_move(self):
        self.files[self.odd].update(title="새 이름", parentTitle="새 폴더", modifiedTime="2026-12-01T00:00:00Z")
        self.assertIn("odd / " + self.odd, self.rows()["same"])

    def test_byte_change_with_same_mtime_and_conflicting_digests(self):
        self.files[self.odd].update(md5Checksum="1" * 32)
        self.assertIn("odd / " + self.odd, self.rows()["review"])
        self.files[self.odd].pop("sha256Checksum")
        self.assertIn("odd / " + self.odd, self.rows()["changed"])

    def test_missing_and_malformed_digest(self):
        file = self.files[self.odd]
        for key, _ in weekly.DIGESTS:
            file.pop(key)
        self.assertIn("odd / " + self.odd, self.rows()["review"])
        file["md5Checksum"] = "broken"
        self.assertIn("odd / " + self.odd, self.rows()["review"])

    def test_legacy_rename_or_native_type(self):
        fid = self.tracked["lund"]["drive_file_id"]
        self.files[fid].update(modifiedTime="2026-12-01T06:50:35Z", md5Checksum="f" * 32)
        self.assertIn("lund / " + fid, self.rows()["review"])
        self.files[self.odd]["mimeType"] = "application/vnd.google-apps.document"
        self.assertIn("odd / " + self.odd, self.rows()["review"])

    def test_required_and_optional_alternates(self):
        self.scan["files"].remove(self.files[self.parts])
        self.assertIn("odd / " + self.parts, self.rows()["missing"])
        self.scan["files"].remove(self.files[self.odd])
        self.assertEqual(2, len(self.rows()["missing"]))
        self.assertEqual(1, len(self.rows()["alternate"]))

    def test_missing_primary_with_optional_alternate_present(self):
        fid = self.tracked["lund-library"]["drive_file_id"]
        self.scan["files"].remove(self.files[fid])
        self.assertIn("lund-library / " + fid, self.rows()["missing"])

    def test_completely_unrelated_files_require_scope_check(self):
        self.scan["files"] = [{"id":"stranger", "name":"작업.PDF", "mimeType":"application/pdf"}]
        with self.assertRaises(ValueError):
            self.rows()

    def test_native_replacement_of_legacy_pdf(self):
        fid = self.tracked["lund"]["drive_file_id"]
        self.files[fid]["mimeType"] = "application/vnd.google-apps.document"
        self.assertIn("lund / " + fid, self.rows()["review"])

    def test_duplicate_inventory_id(self):
        self.tracked["lund"]["alternate_file_ids"] = [self.odd]
        self.assertEqual(1, len(self.rows()["review"]))
        self.assertNotIn("odd / " + self.odd, self.rows()["same"])

    def test_new_pdf(self):
        self.scan["files"].append({"id":"new","name":"새 조립 가이드","mimeType":"application/pdf"})
        self.assertEqual(1, len(self.rows()["new"]))

    def test_wrong_root_partial_empty_or_legacy_scan(self):
        for change in ({"complete":False},{"complete":"true"},{"drive_root":"wrong"},{"files":[]},
                       {"errors":["read failed"]},{"nextPageToken":"next"},{"incompleteSearch":True},
                       {"scanned_at":"yesterday"},{"files":self.scan["files"] * 2}):
            with self.subTest(change=next(iter(change))), self.assertRaises(ValueError):
                weekly.classify({**self.scan, **change}, self.inv, self.pub)
        with self.assertRaises(ValueError):
            weekly.classify({"files":self.scan["files"]}, self.inv, self.pub)

    def test_apply_never_advances_unpublished_changes_even_on_retry(self):
        self.files[self.odd].update(md5Checksum="1" * 32, sha256Checksum="2" * 64)
        with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(io.StringIO()):
            root = Path(d)
            baseline = {"_inventory.json":self.inv, "_published_sources.json":self.pub}
            for name, data in baseline.items():
                (root / name).write_text(json.dumps(data), encoding="utf-8")
            path = root / "scan.json"
            def call():
                path.write_text(json.dumps(self.scan), encoding="utf-8")
                return weekly.main(["--scan", str(path), "--apply"], root=root)
            self.assertEqual((1,1), (call(),call()))
            self.assertIn("배포 PDF와 내용 다름 (검토 대상) (1)", (root / "_change_report.md").read_text(encoding="utf-8"))
            self.scan["complete"] = False
            self.assertEqual(2, call())
            outcome = (root / "_change_report.md").read_text(encoding="utf-8")
            self.assertIn("조회 불완전", outcome)
            self.assertNotIn("찾지 못한 원본", outcome)
            for name, value in baseline.items():
                self.assertEqual(json.dumps(value).encode(), (root / name).read_bytes())
