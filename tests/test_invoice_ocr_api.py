"""Integration tests for Invoice OCR ORM repository, async queue, security guards, ERP posting, and HTTP API."""

from __future__ import annotations

import base64
import io
import json
import os
import tempfile
import unittest
import urllib.error
import urllib.request

from PIL import Image, ImageDraw, ImageFont

from src.database.db_core import Database
from src.services.invoice_ocr.service import detect_magic_mime
from src.web.server import Findix24Server


def _sample_invoice_png() -> bytes:
    img = Image.new("RGB", (760, 480), "white")
    draw = ImageDraw.Draw(img)
    try:
        f = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 24)
        fb = ImageFont.truetype(r"C:\Windows\Fonts\arialbd.ttf", 28)
    except OSError:
        f = ImageFont.load_default()
        fb = f
    y = 28
    for left, right, fnt in [
        ("ACME OFIS LTD. STI.", "", fb),
        ("TARIH: 02.01.2027", "", f),
        ("FIS NO: 0991", "", f),
        ("MATRAH:", "500,00 TL", f),
        ("TOPKDV %20:", "100,00 TL", f),
        ("TOPLAM:", "600,00 TL", fb),
        ("KREDI KARTI", "", f),
    ]:
        draw.text((28, y), left, fill="black", font=fnt)
        if right:
            draw.text((460, y), right, fill="black", font=fnt)
        y += 50
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


class TestInvoiceOcrApi(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.db = Database(db_path=os.path.join(self._tmp.name, "ocr_api.db"))
        self.srv = Findix24Server(target_db=self.db)
        self.port = self.srv.start(host="127.0.0.1", port=0)
        self.base = f"http://127.0.0.1:{self.port}"

    def tearDown(self) -> None:
        self.srv.stop()
        self._tmp.cleanup()

    def _get_json(self, path: str) -> dict:
        with urllib.request.urlopen(self.base + path, timeout=8) as r:
            self.assertEqual(r.status, 200)
            return json.loads(r.read().decode("utf-8"))

    def _post_json(self, path: str, body: dict) -> tuple[int, dict]:
        req = urllib.request.Request(
            self.base + path,
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                return r.status, json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read().decode("utf-8"))

    def test_magic_byte_guard_rejects_fake_executable(self) -> None:
        self.assertEqual(detect_magic_mime(b"MZ\x90\x00\x03\x00\x00\x00"), ("", ""))
        b64 = base64.b64encode(b"MZ\x90\x00\x03\x00\x00\x00not_an_image").decode("ascii")
        code, res = self._post_json("/api/erp/ocr/scan", {"file_base64": b64, "filename": "fake.jpg", "sync": True})
        self.assertEqual(code, 400)
        self.assertFalse(res["ok"])

    def test_scan_duplicate_update_post_export_and_delete(self) -> None:
        caps = self._get_json("/api/erp/ocr/engines")
        self.assertIn("engines", caps)
        self.assertIn("detector", caps)

        png_bytes = _sample_invoice_png()
        data_url = "data:image/png;base64," + base64.b64encode(png_bytes).decode("ascii")

        # 1. Scan first document synchronously
        code1, res1 = self._post_json(
            "/api/erp/ocr/scan",
            {"file_base64": data_url, "filename": "fis_0991.png", "preprocess_mode": "auto", "lang": "tr", "direction": "expense", "sync": True},
        )
        self.assertEqual(code1, 200)
        self.assertTrue(res1["ok"])
        doc1 = res1["document"]
        self.assertIsNone(doc1["duplicate_of_id"])
        self.assertEqual(doc1["status"], "review")

        # Verify stored preview serves with nosniff header
        with urllib.request.urlopen(f"{self.base}/api/erp/ocr/image?id={doc1['id']}&variant=proc", timeout=5) as img_r:
            self.assertEqual(img_r.status, 200)
            self.assertEqual(img_r.headers.get("X-Content-Type-Options"), "nosniff")
            self.assertTrue(img_r.read().startswith(b"\x89PNG"))

        # 2. Re-uploading identical bytes flags duplicate_of_id
        code2, res2 = self._post_json(
            "/api/erp/ocr/scan",
            {"file_base64": data_url, "filename": "fis_0991_kopya.png", "sync": True},
        )
        self.assertEqual(code2, 200)
        doc2 = res2["document"]
        self.assertEqual(doc2["duplicate_of_id"], doc1["id"])

        # 3. Update with formula-injection payload & verify safe export
        upd_code, upd_res = self._post_json(
            "/api/erp/ocr/documents/update",
            {
                "id": doc1["id"],
                "vendor_name": "=HYPERLINK('http://bad')",
                "subtotal": 500.0,
                "vat_rate": 20.0,
                "vat_total": 100.0,
                "grand_total": 600.0,
                "doc_no": "0991",
            },
        )
        self.assertEqual(upd_code, 200)
        self.assertTrue(upd_res["document"]["math_consistent"])

        # 4. Post to ERP cashbook & verify double-post prevention
        post_code, post_res = self._post_json("/api/erp/ocr/documents/post", {"id": doc1["id"], "target": "finance"})
        self.assertEqual(post_code, 200)
        self.assertEqual(post_res["document"]["status"], "posted")
        self.assertEqual(post_res["erp"]["kpis"]["total_expense"], 600.0)

        dup_post_code, dup_post_res = self._post_json("/api/erp/ocr/documents/post", {"id": doc1["id"], "target": "finance"})
        self.assertEqual(dup_post_code, 400)
        self.assertFalse(dup_post_res["ok"])

        # 5. Export CSV & XLSX (formula sanitized)
        with urllib.request.urlopen(f"{self.base}/api/erp/ocr/export.csv", timeout=5) as csv_r:
            csv_txt = csv_r.read().decode("utf-8-sig")
            self.assertIn("'=HYPERLINK", csv_txt)
        with urllib.request.urlopen(f"{self.base}/api/erp/ocr/export.xlsx", timeout=5) as x_r:
            self.assertEqual(x_r.status, 200)
            self.assertTrue(x_r.read().startswith(b"PK\x03\x04"))
        with urllib.request.urlopen(f"{self.base}/api/erp/export/finance.xlsx", timeout=5) as fx_r:
            self.assertEqual(fx_r.status, 200)
            self.assertTrue(fx_r.read().startswith(b"PK\x03\x04"))

        # 6. Delete both docs cleanly
        self.assertEqual(self._post_json("/api/erp/ocr/documents/delete", {"id": doc1["id"]})[0], 200)
        self.assertEqual(self._post_json("/api/erp/ocr/documents/delete", {"id": doc2["id"]})[0], 200)
        self.assertEqual(self._get_json("/api/erp/ocr/documents")["kpis"]["total_docs"], 0)


if __name__ == "__main__":
    unittest.main()
