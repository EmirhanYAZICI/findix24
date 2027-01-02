"""Takilabilir OCR motor stratejisi (WinRT TR, dijital PDF ve istege bagli RapidOCR)."""

from __future__ import annotations

import io
import statistics
import time
from abc import ABC, abstractmethod
from typing import Any

from PIL import Image

from .types import BoundingBox, OcrLine, OcrResult, OcrWord

try:
    import winocr  # type: ignore[import-not-found]
except Exception:  # pragma: no cover - platform dependent
    winocr = None

try:
    from pypdf import PdfReader  # type: ignore[import-not-found]
except Exception:  # pragma: no cover
    PdfReader = None

try:
    from rapidocr_onnxruntime import RapidOCR  # type: ignore[import-not-found]
except Exception:  # pragma: no cover - optional plugin
    RapidOCR = None


def group_words_into_lines(words: list[OcrWord]) -> list[OcrLine]:
    """Kelimeleri `(y, x)` kutu koordinatlarina gore yatay satirlara yeniden dizer.

    Cok sutunlu Turkce fatura ve fislerde etiketlerle tutarlarin ayni satirda
    kalmasini saglar (`MATRAH: 400,00 TL`, `TOPLAM: 480,00 TL`).
    """
    clean = [w for w in words if (w.text or "").strip()]
    if not clean:
        return []
    heights = [max(6.0, w.box.h) for w in clean]
    med_h = statistics.median(heights)
    tol_y = max(8.0, med_h * 0.58)

    # Once dikey merkeze gore sirala
    clean.sort(key=lambda w: (w.box.y_center, w.box.x))
    rows: list[list[OcrWord]] = []
    row_centers: list[float] = []

    for w in clean:
        yc = w.box.y_center
        placed = False
        for idx, rc in enumerate(row_centers):
            if abs(yc - rc) <= tol_y:
                rows[idx].append(w)
                row_centers[idx] = (rc * (len(rows[idx]) - 1) + yc) / len(rows[idx])
                placed = True
                break
        if not placed:
            rows.append([w])
            row_centers.append(yc)

    out_lines: list[OcrLine] = []
    for rw in rows:
        rw.sort(key=lambda w: w.box.x)
        x0 = min(w.box.x for w in rw)
        y0 = min(w.box.y for w in rw)
        x1 = max(w.box.x + w.box.w for w in rw)
        y1 = max(w.box.y + w.box.h for w in rw)
        avg_c = sum(w.confidence for w in rw) / len(rw)
        text = " ".join(w.text.strip() for w in rw if w.text.strip())
        out_lines.append(
            OcrLine(
                text=text,
                box=BoundingBox(x0, y0, max(1.0, x1 - x0), max(1.0, y1 - y0)),
                words=rw,
                confidence=avg_c,
            )
        )
    out_lines.sort(key=lambda ln: (ln.box.y, ln.box.x))
    return out_lines


class OcrEngine(ABC):
    """Tum OCR motorlari icin ortak strateji arayuzu."""

    name: str = "base"
    display_name: str = "Base OCR"
    supports_pdf: bool = False
    supports_image: bool = True

    @abstractmethod
    def is_available(self) -> bool:
        """Motorun mevcut sistemde calisabilir olup olmadigini bildirir."""

    @abstractmethod
    def recognize(self, *, image: Image.Image | None = None, pdf_bytes: bytes | None = None, lang: str = "tr") -> OcrResult:
        """Verilen gorsel veya PDF uzerinde OCR / metin cikarma uygular."""

    def describe(self) -> dict[str, Any]:
        return {
            "id": self.name,
            "name": self.display_name,
            "available": self.is_available(),
            "supports_pdf": self.supports_pdf,
            "supports_image": self.supports_image,
        }


class PdfTextEngine(OcrEngine):
    """Dijital e-Fatura / e-Arsiv PDF dosyalarindan dogrudan metin cikarir."""

    name = "pypdf"
    display_name = "PDF Metin Motoru (pypdf)"
    supports_pdf = True
    supports_image = False

    def is_available(self) -> bool:
        return PdfReader is not None

    def recognize(self, *, image: Image.Image | None = None, pdf_bytes: bytes | None = None, lang: str = "tr") -> OcrResult:
        t0 = time.perf_counter()
        if not pdf_bytes or PdfReader is None:
            return OcrResult(engine=self.name, language=lang, raw_text="", warnings=["PDF verisi veya pypdf yok."])
        reader = PdfReader(io.BytesIO(pdf_bytes))
        pages_text: list[str] = []
        lines: list[OcrLine] = []
        y_cursor = 0.0
        for page in reader.pages[:8]:
            txt = (page.extract_text() or "").strip()
            if txt:
                pages_text.append(txt)
                for raw_ln in txt.splitlines():
                    cleaned = raw_ln.strip()
                    if cleaned:
                        lines.append(
                            OcrLine(
                                text=cleaned,
                                box=BoundingBox(0.0, y_cursor, 600.0, 14.0),
                                confidence=0.98,
                            )
                        )
                        y_cursor += 18.0
        dt = (time.perf_counter() - t0) * 1000.0
        joined = "\n".join(pages_text)
        return OcrResult(
            engine=self.name,
            language=lang,
            raw_text=joined,
            lines=lines,
            duration_ms=round(dt, 1),
            avg_confidence=0.98 if joined.strip() else 0.0,
        )


class WinRtOcrEngine(OcrEngine):
    """Windows yerlesik WinRT OCR motoru (cevrimdisi, sifir model yuku, TR/EN)."""

    name = "winrt_ocr"
    display_name = "Windows Yerel OCR (TR/EN)"
    supports_pdf = False
    supports_image = True

    def is_available(self) -> bool:
        return winocr is not None

    def recognize(self, *, image: Image.Image | None = None, pdf_bytes: bytes | None = None, lang: str = "tr") -> OcrResult:
        t0 = time.perf_counter()
        if image is None or winocr is None:
            return OcrResult(engine=self.name, language=lang, raw_text="", warnings=["WinRT OCR kullanilamiyor."])

        warnings: list[str] = []
        chosen_lang = "tr" if (lang or "tr").lower().startswith("tr") else "en-US"
        res = None
        try:
            res = winocr.recognize_pil_sync(image, lang=chosen_lang)
        except Exception as exc:
            if chosen_lang != "en-US":
                warnings.append(f"Turkce WinRT OCR yedek dile gecti: {exc}")
                chosen_lang = "en-US"
                res = winocr.recognize_pil_sync(image, lang=chosen_lang)
            else:
                raise

        words: list[OcrWord] = []
        raw_lines = res.get("lines", []) if isinstance(res, dict) else (getattr(res, "lines", []) or [])
        for rln in raw_lines:
            rwords = rln.get("words", []) if isinstance(rln, dict) else (getattr(rln, "words", []) or [])
            for rw in rwords:
                txt = rw.get("text", "") if isinstance(rw, dict) else getattr(rw, "text", "")
                br = rw.get("bounding_rect", {}) if isinstance(rw, dict) else getattr(rw, "bounding_rect", None)
                if isinstance(br, dict):
                    bx = float(br.get("x", 0.0))
                    by = float(br.get("y", 0.0))
                    bw = float(br.get("width", 1.0))
                    bh = float(br.get("height", 10.0))
                elif br is not None:
                    bx = float(getattr(br, "x", 0.0))
                    by = float(getattr(br, "y", 0.0))
                    bw = float(getattr(br, "width", 1.0))
                    bh = float(getattr(br, "height", 10.0))
                else:
                    bx, by, bw, bh = 0.0, 0.0, 1.0, 10.0
                if txt:
                    words.append(OcrWord(text=str(txt), box=BoundingBox(bx, by, max(1.0, bw), max(1.0, bh)), confidence=0.88))

        lines = group_words_into_lines(words)
        reconstructed = "\n".join(ln.text for ln in lines) if lines else (
            res.get("text", "") if isinstance(res, dict) else str(getattr(res, "text", ""))
        )
        dt = (time.perf_counter() - t0) * 1000.0
        return OcrResult(
            engine=self.name,
            language=chosen_lang,
            raw_text=reconstructed,
            lines=lines,
            duration_ms=round(dt, 1),
            avg_confidence=0.88 if reconstructed.strip() else 0.0,
            warnings=warnings,
        )


class RapidOnnxOcrEngine(OcrEngine):
    """Istege bagli RapidOCR (ONNX Runtime) yedek motor adaptoru."""

    name = "rapidocr_onnx"
    display_name = "RapidOCR (ONNX, istege bagli)"
    supports_pdf = False
    supports_image = True

    def __init__(self) -> None:
        self._instance = None

    def is_available(self) -> bool:
        return RapidOCR is not None

    def recognize(self, *, image: Image.Image | None = None, pdf_bytes: bytes | None = None, lang: str = "tr") -> OcrResult:
        t0 = time.perf_counter()
        if image is None or RapidOCR is None:
            return OcrResult(engine=self.name, language=lang, raw_text="", warnings=["RapidOCR kurulu degil."])
        import numpy as np

        if self._instance is None:
            self._instance = RapidOCR()
        arr = np.asarray(image.convert("RGB"))
        result, _elapse = self._instance(arr)
        words: list[OcrWord] = []
        if result:
            for item in result:
                pts, txt, score = item[0], str(item[1]), float(item[2])
                xs = [p[0] for p in pts]
                ys = [p[1] for p in pts]
                words.append(
                    OcrWord(
                        text=txt,
                        box=BoundingBox(min(xs), min(ys), max(1.0, max(xs) - min(xs)), max(1.0, max(ys) - min(ys))),
                        confidence=score,
                    )
                )
        lines = group_words_into_lines(words)
        reconstructed = "\n".join(ln.text for ln in lines)
        avg_conf = (sum(ln.confidence for ln in lines) / len(lines)) if lines else 0.0
        dt = (time.perf_counter() - t0) * 1000.0
        return OcrResult(
            engine=self.name,
            language=lang,
            raw_text=reconstructed,
            lines=lines,
            duration_ms=round(dt, 1),
            avg_confidence=round(avg_conf, 3),
        )


class EngineRegistry:
    """Kullanilabilir OCR motorlarini yonetir ve en uygun zinciri secer."""

    def __init__(self) -> None:
        self._engines: list[OcrEngine] = [
            PdfTextEngine(),
            WinRtOcrEngine(),
            RapidOnnxOcrEngine(),
        ]

    def list_engines(self) -> list[dict[str, Any]]:
        return [e.describe() for e in self._engines]

    def get(self, name: str) -> OcrEngine | None:
        for e in self._engines:
            if e.name == name and e.is_available():
                return e
        return None

    def pick_for(self, *, is_pdf: bool, preferred: str = "auto") -> OcrEngine | None:
        if preferred and preferred != "auto":
            cand = self.get(preferred)
            if cand and ((is_pdf and cand.supports_pdf) or (not is_pdf and cand.supports_image)):
                return cand
        if is_pdf:
            return self.get("pypdf")
        for ename in ("winrt_ocr", "rapidocr_onnx"):
            cand = self.get(ename)
            if cand:
                return cand
        return None
