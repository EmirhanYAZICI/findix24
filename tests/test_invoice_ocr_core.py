"""Unit tests for Invoice OCR core: VKN/TCKN, parser, OpenCV preprocessing, layout detector, WinRT OCR."""

from __future__ import annotations

import io
import unittest
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from src.services.invoice_ocr.detector import (
    MorphologicalLayoutDetector,
    YoloOnnxFieldDetector,
    create_default_detector,
)
from src.services.invoice_ocr.engines import (
    EngineRegistry,
    WinRtOcrEngine,
    group_words_into_lines,
)
from src.services.invoice_ocr.parser import (
    TurkishInvoiceParser,
    parse_localized_amount,
    validate_tckn,
    validate_turkish_tax_id,
    validate_vkn,
)
from src.services.invoice_ocr.preprocessor import DocumentPreprocessor
from src.services.invoice_ocr.types import BoundingBox, OcrWord


def _make_valid_vkn(first9: str = "123456789") -> str:
    nums = [int(c) for c in first9]
    total = 0
    for i in range(9):
        tmp = (nums[i] + (9 - i)) % 10
        val = 0 if tmp == 0 else ((tmp * (1 << (9 - i))) % 9 or 9)
        total += val
    return first9 + str((10 - (total % 10)) % 10)


def _make_valid_tckn(first9: str = "100000001") -> str:
    d = [int(c) for c in first9]
    d10 = ((sum(d[0:9:2]) * 7) - sum(d[1:8:2])) % 10
    d11 = (sum(d) + d10) % 10
    return first9 + str(d10) + str(d11)


def _synth_receipt_bytes(skew: float = 0.0, dark_border: bool = False) -> bytes:
    bg = (45, 45, 50) if dark_border else (255, 255, 255)
    canvas = Image.new("RGB", (820, 580), bg)
    sheet = Image.new("RGB", (720, 480), "white") if dark_border else canvas
    draw = ImageDraw.Draw(sheet)
    font_path = r"C:\Windows\Fonts\arial.ttf"
    font_b_path = r"C:\Windows\Fonts\arialbd.ttf"
    try:
        f = ImageFont.truetype(font_path, 24)
        fb = ImageFont.truetype(font_b_path, 28)
    except OSError:
        f = ImageFont.load_default()
        fb = f

    vkn = _make_valid_vkn("482910374")
    rows = [
        ("ATLAS KIRTASİYE A.S.", "", fb),
        (f"VKN: {vkn}", "", f),
        ("TARIH: 02.01.2027", "SAAT: 14:35", f),
        ("FIS NO: 0148", "", f),
        ("KAGIT A4 TOP 2 x 120,00", "240,00 TL", f),
        ("KALEM SETI 1 x 160,00", "160,00 TL", f),
        ("MATRAH:", "400,00 TL", f),
        ("TOPKDV %20:", "80,00 TL", f),
        ("TOPLAM:", "480,00 TL", fb),
        ("KREDI KARTI", "", f),
    ]
    y = 28
    for left, right, fnt in rows:
        draw.text((28, y), left, fill="black", font=fnt)
        if right:
            draw.text((480, y), right, fill="black", font=fnt)
        y += 42
    if dark_border:
        canvas.paste(sheet, (50, 50))
    if skew:
        canvas = canvas.rotate(skew, resample=Image.BICUBIC, fillcolor=bg)
    buf = io.BytesIO()
    canvas.save(buf, format="PNG")
    return buf.getvalue()


class TestInvoiceOcrCore(unittest.TestCase):
    def test_vkn_and_tckn_checksum_validation(self) -> None:
        vkn_ok = _make_valid_vkn("482910374")
        self.assertTrue(validate_vkn(vkn_ok))
        self.assertTrue(validate_turkish_tax_id(vkn_ok))
        self.assertFalse(validate_vkn(vkn_ok[:-1] + str((int(vkn_ok[-1]) + 1) % 10)))

        tckn_ok = _make_valid_tckn("100000001")
        self.assertTrue(validate_tckn(tckn_ok))
        self.assertTrue(validate_turkish_tax_id(tckn_ok))
        self.assertFalse(validate_tckn("01234567890"))

    def test_localized_amount_parsing(self) -> None:
        self.assertEqual(parse_localized_amount("1.234,56 TL"), 1234.56)
        self.assertEqual(parse_localized_amount("1,234.56 USD"), 1234.56)
        self.assertEqual(parse_localized_amount("480,00"), 480.0)
        self.assertEqual(parse_localized_amount("99.50"), 99.5)
        self.assertIsNone(parse_localized_amount("no-digits"))

    def test_turkish_receipt_and_invoice_parsing(self) -> None:
        vkn_ok = _make_valid_vkn("482910374")
        parser = TurkishInvoiceParser()
        sample = (
            "ATLAS KIRTASIYE TIC. LTD. STI.\n"
            f"VKN: {vkn_ok}\n"
            "TARIH: 02.01.2027\n"
            "FIS NO: 0148\n"
            "KAGIT A4 TOP  2 x 120,00  240,00\n"
            "MATRAH: 400,00 TL\n"
            "TOPKDV %20: 80,00 TL\n"
            "GENEL TOPLAM: 480,00 TL\n"
            "KREDI KARTI\n"
        )
        p = parser.parse(sample)
        self.assertEqual(p.doc_type, "fis")
        self.assertEqual(p.tax_id, vkn_ok)
        self.assertTrue(p.tax_id_valid)
        self.assertEqual(p.doc_no, "0148")
        self.assertEqual(p.issue_date, "2027-01-02")
        self.assertEqual(p.currency, "TRY")
        self.assertEqual(p.subtotal, 400.0)
        self.assertEqual(p.vat_rate, 20.0)
        self.assertEqual(p.vat_total, 80.0)
        self.assertEqual(p.grand_total, 480.0)
        self.assertTrue(p.math_consistent)
        self.assertEqual(p.payment_method, "Kredi Kartı")
        self.assertEqual(p.category, "Kırtasiye & Ofis")
        self.assertEqual(len(p.line_items), 1)
        self.assertGreater(p.confidence.overall, 0.8)

        inv_txt = (
            "E-FATURA\n"
            "BULUT YAZILIM A.S.\n"
            "ETTN: 11111111-2222-3333-4444-555555555555\n"
            "FATURA NO: GIB202700000123\n"
            "TARIH: 2027-01-02\n"
            "ARA TOPLAM: 1.000,00 EUR\n"
            "KDV %20: 200,00 EUR\n"
            "ODENECEK: 1.200,00 EUR\n"
        )
        inv = parser.parse(inv_txt)
        self.assertEqual(inv.doc_type, "fatura")
        self.assertEqual(inv.ettn, "11111111-2222-3333-4444-555555555555")
        self.assertEqual(inv.doc_no, "GIB202700000123")
        self.assertEqual(inv.currency, "EUR")
        self.assertEqual(inv.category, "Yazılım & Bulut")
        self.assertEqual(inv.grand_total, 1200.0)
        self.assertTrue(inv.math_consistent)

    def test_word_grouping_reconstructs_multicolumn_rows(self) -> None:
        words = [
            OcrWord("400,00", BoundingBox(400, 100, 60, 18)),
            OcrWord("MATRAH:", BoundingBox(20, 102, 80, 18)),
            OcrWord("TL", BoundingBox(470, 101, 24, 18)),
            OcrWord("80,00", BoundingBox(400, 140, 50, 18)),
            OcrWord("KDV:", BoundingBox(20, 141, 50, 18)),
        ]
        lines = group_words_into_lines(words)
        self.assertEqual(len(lines), 2)
        self.assertEqual(lines[0].text, "MATRAH: 400,00 TL")
        self.assertEqual(lines[1].text, "KDV: 80,00")

    def test_opencv_preprocessor_and_detector_fallback(self) -> None:
        raw = _synth_receipt_bytes(skew=3.2, dark_border=True)
        prep = DocumentPreprocessor(mode="receipt")
        out_img, report = prep.process(raw)
        self.assertGreater(out_img.width, 200)
        self.assertGreater(out_img.height, 200)
        self.assertGreater(report.sharpness_score, 0)
        self.assertIn("clahe_contrast", report.stages_applied)
        self.assertIn("shadow_normalize", report.stages_applied)

        yolo = YoloOnnxFieldDetector(Path("nonexistent_models/invoice_yolo.onnx"))
        self.assertFalse(yolo.is_available())
        det = create_default_detector(Path("nonexistent_models/invoice_yolo.onnx"))
        self.assertIsInstance(det, MorphologicalLayoutDetector)
        regions = det.detect(out_img)
        self.assertGreater(len(regions), 0)

    def test_winrt_turkish_ocr_end_to_end_when_available(self) -> None:
        eng = WinRtOcrEngine()
        if not eng.is_available():
            self.skipTest("WinRT OCR unavailable on this platform")
        raw = _synth_receipt_bytes(skew=0.0, dark_border=False)
        proc_img, _ = DocumentPreprocessor(mode="auto").process(raw)
        res = eng.recognize(image=proc_img, lang="tr")
        self.assertIn("480", res.raw_text)
        parsed = TurkishInvoiceParser().parse(res.raw_text, res.lines)
        self.assertEqual(parsed.grand_total, 480.0)
        self.assertEqual(parsed.vat_total, 80.0)
        self.assertTrue(parsed.math_consistent)

        reg = EngineRegistry()
        caps = reg.list_engines()
        self.assertTrue(any(e["id"] == "pypdf" and e["available"] for e in caps))


if __name__ == "__main__":
    unittest.main()
