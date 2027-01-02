"""OpenCV tabanli OOP belge on isleme hatti (Pipeline / Stage Pattern)."""

from __future__ import annotations

import io
import time
from abc import ABC, abstractmethod
from typing import Any

import numpy as np
from PIL import Image, ImageOps

from .types import PreprocessReport

try:
    import cv2  # type: ignore[import-not-found]
except Exception:  # pragma: no cover - optional headless fallback
    cv2 = None


def _order_quad_points(pts: np.ndarray) -> np.ndarray:
    """Dort kose noktasini (sol-ust, sag-ust, sag-alt, sol-alt) siralar."""
    rect = np.zeros((4, 2), dtype="float32")
    s = pts.sum(axis=1)
    rect[0] = pts[np.argmin(s)]
    rect[2] = pts[np.argmax(s)]
    diff = np.diff(pts, axis=1)
    rect[1] = pts[np.argmin(diff)]
    rect[3] = pts[np.argmax(diff)]
    return rect


class ImageStage(ABC):
    """Tek bir goruntu iyilestirme adimi icin soyut arayuz."""

    name: str = "stage"

    @abstractmethod
    def apply(self, img: np.ndarray, ctx: dict[str, Any]) -> np.ndarray:
        """BGR goruntuyu isleyip dondurur."""


class ResizeLimitStage(ImageStage):
    """Cok buyuk telefon fotograflarini bellek dostu ust sinira olcekler."""

    name = "resize_limit"

    def __init__(self, max_side: int = 2200) -> None:
        self.max_side = max_side

    def apply(self, img: np.ndarray, ctx: dict[str, Any]) -> np.ndarray:
        h, w = img.shape[:2]
        longest = max(h, w)
        if longest <= self.max_side or cv2 is None:
            return img
        scale = self.max_side / float(longest)
        nw = max(1, int(round(w * scale)))
        nh = max(1, int(round(h * scale)))
        ctx["stages"].append(self.name)
        return cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA)


class DocumentWarpStage(ImageStage):
    """Kontur analiziyle 4 koseli belgeyi tespit edip perspektif duzeltme uygular."""

    name = "perspective_warp"

    def __init__(self, min_area_ratio: float = 0.22) -> None:
        self.min_area_ratio = min_area_ratio

    def apply(self, img: np.ndarray, ctx: dict[str, Any]) -> np.ndarray:
        if cv2 is None:
            return img
        h, w = img.shape[:2]
        img_area = float(h * w)
        # Hiz icin kucuk olcekte kontur ara
        ratio = h / 680.0 if h > 680 else 1.0
        small_w = max(1, int(w / ratio))
        small_h = max(1, int(h / ratio))
        small = cv2.resize(img, (small_w, small_h), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        blur = cv2.GaussianBlur(gray, (5, 5), 0)
        edged = cv2.Canny(blur, 55, 165)
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
        closed = cv2.morphologyEx(edged, cv2.MORPH_CLOSE, kernel)

        contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        contours = sorted(contours, key=cv2.contourArea, reverse=True)[:6]
        small_area = float(small_w * small_h)
        best_quad = None
        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area < small_area * self.min_area_ratio or area > small_area * 0.98:
                continue
            peri = cv2.arcLength(cnt, True)
            approx = cv2.approxPolyDP(cnt, 0.025 * peri, True)
            if len(approx) == 4 and cv2.isContourConvex(approx):
                best_quad = approx.reshape(4, 2).astype("float32") * ratio
                break

        if best_quad is None:
            return img

        rect = _order_quad_points(best_quad)
        (tl, tr, br, bl) = rect
        width_a = float(np.hypot(br[0] - bl[0], br[1] - bl[1]))
        width_b = float(np.hypot(tr[0] - tl[0], tr[1] - tl[1]))
        height_a = float(np.hypot(tr[0] - br[0], tr[1] - br[1]))
        height_b = float(np.hypot(tl[0] - bl[0], tl[1] - bl[1]))
        max_w = max(int(width_a), int(width_b))
        max_h = max(int(height_a), int(height_b))
        if max_w < 200 or max_h < 200 or (max_w * max_h) < img_area * 0.16:
            return img

        dst = np.array([[0, 0], [max_w - 1, 0], [max_w - 1, max_h - 1], [0, max_h - 1]], dtype="float32")
        mat = cv2.getPerspectiveTransform(rect, dst)
        warped = cv2.warpPerspective(img, mat, (max_w, max_h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        ctx["perspective_warped"] = True
        ctx["stages"].append(self.name)
        return warped


class ShadowNormalizeStage(ImageStage):
    """Telefon kamerasi golgelerini morfolojik arka plan bolme ile temizler."""

    name = "shadow_normalize"

    def apply(self, img: np.ndarray, ctx: dict[str, Any]) -> np.ndarray:
        if cv2 is None:
            return img
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        dilated = cv2.dilate(gray, cv2.getStructuringElement(cv2.MORPH_RECT, (9, 9)))
        bg = cv2.medianBlur(dilated, 21)
        diff = 255 - cv2.absdiff(gray, bg)
        norm = cv2.normalize(diff, None, alpha=0, beta=255, norm_type=cv2.NORM_MINMAX, dtype=cv2.CV_8U)
        ctx["stages"].append(self.name)
        return cv2.cvtColor(norm, cv2.COLOR_GRAY2BGR)


class ContrastBoostStage(ImageStage):
    """CLAHE ile dusuk kontrastli termal fis ve soluk baskilari belirginlestirir."""

    name = "clahe_contrast"

    def __init__(self, clip_limit: float = 2.0) -> None:
        self.clip_limit = clip_limit

    def apply(self, img: np.ndarray, ctx: dict[str, Any]) -> np.ndarray:
        if cv2 is None:
            return img
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        clahe = cv2.createCLAHE(clipLimit=self.clip_limit, tileGridSize=(8, 8))
        enhanced = clahe.apply(gray)
        ctx["stages"].append(self.name)
        return cv2.cvtColor(enhanced, cv2.COLOR_GRAY2BGR)


class DeskewStage(ImageStage):
    """Kucuk egim acilarini (-12..+12 derece) otomatik olarak duzeltir."""

    name = "deskew"

    def apply(self, img: np.ndarray, ctx: dict[str, Any]) -> np.ndarray:
        if cv2 is None:
            return img
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        thresh = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)[1]
        coords = np.column_stack(np.where(thresh > 0))
        if len(coords) < 250:
            return img
        # Buyuk goruntude ornekleme ile hizli aci tahmini
        if len(coords) > 40000:
            step = max(1, len(coords) // 40000)
            coords = coords[::step]
        angle = cv2.minAreaRect(coords[:, ::-1].astype("float32"))[-1]
        if angle > 45:
            angle -= 90
        elif angle < -45:
            angle += 90
        if abs(angle) < 0.6 or abs(angle) > 12.0:
            return img
        h, w = img.shape[:2]
        center = (w * 0.5, h * 0.5)
        rot = cv2.getRotationMatrix2D(center, float(angle), 1.0)
        rotated = cv2.warpAffine(img, rot, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        ctx["skew_angle"] = round(float(angle), 2)
        ctx["stages"].append(self.name)
        return rotated


class DenoiseSharpenStage(ImageStage):
    """Hafif bilateral gurultu giderme ve keskinlestirme."""

    name = "denoise_sharpen"

    def apply(self, img: np.ndarray, ctx: dict[str, Any]) -> np.ndarray:
        if cv2 is None:
            return img
        denoised = cv2.bilateralFilter(img, d=5, sigmaColor=24, sigmaSpace=24)
        blurred = cv2.GaussianBlur(denoised, (0, 0), 1.2)
        sharp = cv2.addWeighted(denoised, 1.32, blurred, -0.32, 0)
        ctx["stages"].append(self.name)
        return sharp


class DocumentPreprocessor:
    """Fatura ve fis fotograflarini OCR icin hazirlayan birlesik OpenCV hatti."""

    def __init__(self, mode: str = "auto") -> None:
        self.mode = mode if mode in ("auto", "receipt", "clean") else "auto"

    def _build_stages(self) -> list[ImageStage]:
        if self.mode == "clean":
            return [ResizeLimitStage(2200), ContrastBoostStage(1.6)]
        if self.mode == "receipt":
            return [
                ResizeLimitStage(2200),
                DocumentWarpStage(min_area_ratio=0.20),
                DeskewStage(),
                ShadowNormalizeStage(),
                ContrastBoostStage(2.4),
                DenoiseSharpenStage(),
            ]
        return [
            ResizeLimitStage(2200),
            DocumentWarpStage(min_area_ratio=0.24),
            DeskewStage(),
            ContrastBoostStage(1.9),
            DenoiseSharpenStage(),
        ]

    @staticmethod
    def load_pil_image(raw_bytes: bytes) -> Image.Image:
        """EXIF yonlendirmesini duzelterek RGB Pillow goruntusu acar."""
        img = Image.open(io.BytesIO(raw_bytes))
        img = ImageOps.exif_transpose(img)
        return img.convert("RGB")

    def process(self, raw_bytes: bytes) -> tuple[Image.Image, PreprocessReport]:
        """Ham goruntuyu isler, OCR icin hazir Pillow goruntu ve kalite raporu dondurur."""
        t0 = time.perf_counter()
        pil_in = self.load_pil_image(raw_bytes)
        orig_w, orig_h = pil_in.size

        if cv2 is None:
            dt = (time.perf_counter() - t0) * 1000.0
            return pil_in, PreprocessReport(
                width=orig_w,
                height=orig_h,
                orig_width=orig_w,
                orig_height=orig_h,
                stages_applied=["pil_exif_only"],
                duration_ms=dt,
                mode=self.mode,
            )

        arr_rgb = np.asarray(pil_in)
        bgr = cv2.cvtColor(arr_rgb, cv2.COLOR_RGB2BGR)
        ctx: dict[str, Any] = {"stages": [], "perspective_warped": False, "skew_angle": 0.0}

        for stage in self._build_stages():
            bgr = stage.apply(bgr, ctx)

        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        brightness = float(np.mean(gray))
        out_rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        out_pil = Image.fromarray(out_rgb)
        dt = (time.perf_counter() - t0) * 1000.0

        report = PreprocessReport(
            width=out_pil.width,
            height=out_pil.height,
            orig_width=orig_w,
            orig_height=orig_h,
            skew_angle=float(ctx["skew_angle"]),
            perspective_warped=bool(ctx["perspective_warped"]),
            sharpness_score=round(sharpness, 1),
            brightness_mean=round(brightness, 1),
            stages_applied=list(ctx["stages"]),
            duration_ms=round(dt, 1),
            mode=self.mode,
        )
        return out_pil, report

    @staticmethod
    def encode_preview_png(pil_img: Image.Image, max_side: int = 1280) -> bytes:
        """Onizleme icin kucultulmus PNG baytlari uretir."""
        copy = pil_img.copy()
        copy.thumbnail((max_side, max_side))
        buf = io.BytesIO()
        copy.save(buf, format="PNG", optimize=True)
        return buf.getvalue()
