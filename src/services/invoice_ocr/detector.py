"""Istege bagli YOLOv8 ONNX bolge algilayici ve yerlesik morfolojik duzen analizcisi."""

from __future__ import annotations

import os
from abc import ABC, abstractmethod
from pathlib import Path

import numpy as np
from PIL import Image

from .types import BoundingBox, DetectedRegion

try:
    import cv2  # type: ignore[import-not-found]
except Exception:  # pragma: no cover
    cv2 = None


YOLO_DEFAULT_CLASSES = ("header", "vendor", "date", "tax_id", "doc_no", "table", "vat", "total")


class FieldDetector(ABC):
    """Belge uzerindeki anahtar bolgeleri tespit eden strateji arayuzu."""

    name: str = "base_detector"

    @abstractmethod
    def is_available(self) -> bool:
        """Algilayicinin kullanima hazir olup olmadigini bildirir."""

    @abstractmethod
    def detect(self, pil_img: Image.Image) -> list[DetectedRegion]:
        """Belgedeki tespit edilen dikdortgen bolgeleri dondurur."""


class YoloOnnxFieldDetector(FieldDetector):
    """OpenCV DNN (`cv2.dnn.readNetFromONNX`) ile harici agirliksiz YOLOv8 ONNX calistirici.

    Kullanici ozel egittigi `invoice_yolo.onnx` dosyasini `models/` altina koydugunda
    ekstra PyTorch/Ultralytics paketi gerektirmeden otomatik olarak etkinlesir.
    """

    name = "yolov8_onnx"

    def __init__(
        self,
        model_path: str | Path,
        *,
        classes: tuple[str, ...] = YOLO_DEFAULT_CLASSES,
        input_size: int = 640,
        conf_threshold: float = 0.35,
        nms_threshold: float = 0.45,
    ) -> None:
        self.model_path = Path(model_path)
        self.classes = classes
        self.input_size = input_size
        self.conf_threshold = conf_threshold
        self.nms_threshold = nms_threshold
        self._net = None
        self._load_error = ""

    def is_available(self) -> bool:
        return cv2 is not None and self.model_path.is_file() and os.path.getsize(self.model_path) > 1024

    def _ensure_net(self) -> bool:
        if self._net is not None:
            return True
        if not self.is_available():
            return False
        try:
            self._net = cv2.dnn.readNetFromONNX(str(self.model_path))
            return True
        except Exception as exc:
            self._load_error = str(exc)
            return False

    def detect(self, pil_img: Image.Image) -> list[DetectedRegion]:
        if not self._ensure_net() or cv2 is None:
            return []
        rgb = np.asarray(pil_img.convert("RGB"))
        orig_h, orig_w = rgb.shape[:2]
        blob = cv2.dnn.blobFromImage(
            rgb,
            scalefactor=1.0 / 255.0,
            size=(self.input_size, self.input_size),
            mean=(0, 0, 0),
            swapRB=False,
            crop=False,
        )
        self._net.setInput(blob)
        outputs = self._net.forward()
        arr = np.asarray(outputs)
        if arr.ndim == 3:
            arr = arr[0]
        # YOLOv8 cikisi genellikle [4 + num_classes, N] seklindedir
        if arr.shape[0] < arr.shape[1] and arr.shape[0] <= 128:
            arr = arr.T
        if arr.ndim != 2 or arr.shape[1] < 5:
            return []

        x_factor = orig_w / float(self.input_size)
        y_factor = orig_h / float(self.input_size)
        boxes: list[list[int]] = []
        scores: list[float] = []
        class_ids: list[int] = []
        for row in arr:
            cls_scores = row[4:]
            cls_id = int(np.argmax(cls_scores))
            conf = float(cls_scores[cls_id])
            if conf < self.conf_threshold:
                continue
            cx, cy, bw, bh = float(row[0]), float(row[1]), float(row[2]), float(row[3])
            left = max(0, int((cx - bw * 0.5) * x_factor))
            top = max(0, int((cy - bh * 0.5) * y_factor))
            width = max(1, min(orig_w - left, int(bw * x_factor)))
            height = max(1, min(orig_h - top, int(bh * y_factor)))
            boxes.append([left, top, width, height])
            scores.append(conf)
            class_ids.append(cls_id)

        if not boxes:
            return []
        idxs = cv2.dnn.NMSBoxes(boxes, scores, self.conf_threshold, self.nms_threshold)
        if len(idxs) == 0:
            return []
        regions: list[DetectedRegion] = []
        for i in np.asarray(idxs).flatten().tolist():
            bx, by, bw, bh = boxes[i]
            cid = class_ids[i]
            label = self.classes[cid] if 0 <= cid < len(self.classes) else f"field_{cid}"
            regions.append(
                DetectedRegion(
                    label=label,
                    box=BoundingBox(float(bx), float(by), float(bw), float(bh)),
                    confidence=scores[i],
                    source=self.name,
                )
            )
        return regions


class MorphologicalLayoutDetector(FieldDetector):
    """Agirlik dosyasi gerektirmeyen yerlesik OpenCV belge duzen algilayici."""

    name = "morphological_layout"

    def is_available(self) -> bool:
        return cv2 is not None

    def detect(self, pil_img: Image.Image) -> list[DetectedRegion]:
        if cv2 is None:
            return []
        rgb = np.asarray(pil_img.convert("RGB"))
        h, w = rgb.shape[:2]
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        thresh = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 21, 12)
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(12, w // 28), max(4, h // 120)))
        dilated = cv2.dilate(thresh, kernel, iterations=2)
        contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        regions: list[DetectedRegion] = []
        min_area = float(w * h) * 0.004
        for cnt in contours:
            bx, by, bw, bh = cv2.boundingRect(cnt)
            area = float(bw * bh)
            if area < min_area or bh < 12 or bw < 40:
                continue
            y_ratio = (by + bh * 0.5) / float(h)
            if y_ratio < 0.24:
                label = "header"
            elif y_ratio > 0.72:
                label = "total"
            elif bw > w * 0.55 and bh > h * 0.09:
                label = "table"
            else:
                label = "block"
            regions.append(
                DetectedRegion(
                    label=label,
                    box=BoundingBox(float(bx), float(by), float(bw), float(bh)),
                    confidence=0.68,
                    source=self.name,
                )
            )
        regions.sort(key=lambda r: (r.box.y, r.box.x))
        return regions[:24]


def create_default_detector(model_path: str | Path) -> FieldDetector:
    """`invoice_yolo.onnx` varsa YOLOv8 ONNX, yoksa yerlesik morfolojik algilayici secer."""
    yolo = YoloOnnxFieldDetector(model_path)
    if yolo.is_available():
        return yolo
    return MorphologicalLayoutDetector()
