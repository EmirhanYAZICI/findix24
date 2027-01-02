"""Fatura ve fis OCR veri sozlesmeleri (typed dataclasses)."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass(slots=True)
class BoundingBox:
    """Piksel tabanli dikdortgen sinir kutusu."""

    x: float
    y: float
    w: float
    h: float

    @property
    def y_center(self) -> float:
        return self.y + self.h * 0.5

    def to_dict(self) -> dict[str, float]:
        return {"x": round(self.x, 1), "y": round(self.y, 1), "w": round(self.w, 1), "h": round(self.h, 1)}


@dataclass(slots=True)
class OcrWord:
    """OCR motorundan donen tek kelime ve kutu koordinati."""

    text: str
    box: BoundingBox
    confidence: float = 0.88


@dataclass(slots=True)
class OcrLine:
    """Ayni yatay satirda yeniden siralanmis kelimeler."""

    text: str
    box: BoundingBox
    words: list[OcrWord] = field(default_factory=list)
    confidence: float = 0.88

    def to_dict(self) -> dict[str, Any]:
        return {
            "text": self.text,
            "box": self.box.to_dict(),
            "confidence": round(self.confidence, 3),
        }


@dataclass(slots=True)
class DetectedRegion:
    """YOLOv8 ONNX veya morfolojik duzen algilayicinin buldugu bolge."""

    label: str
    box: BoundingBox
    confidence: float
    source: str = "layout"

    def to_dict(self) -> dict[str, Any]:
        return {
            "label": self.label,
            "box": self.box.to_dict(),
            "confidence": round(self.confidence, 3),
            "source": self.source,
        }


@dataclass(slots=True)
class OcrResult:
    """Tek bir belgenin OCR motor ciktisi."""

    engine: str
    language: str
    raw_text: str
    lines: list[OcrLine] = field(default_factory=list)
    duration_ms: float = 0.0
    avg_confidence: float = 0.0
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "engine": self.engine,
            "language": self.language,
            "raw_text": self.raw_text,
            "lines": [ln.to_dict() for ln in self.lines],
            "duration_ms": round(self.duration_ms, 1),
            "avg_confidence": round(self.avg_confidence, 3),
            "warnings": list(self.warnings),
        }


@dataclass(slots=True)
class PreprocessReport:
    """OpenCV on isleme kalitesi ve uygulanan adimlar."""

    width: int
    height: int
    orig_width: int
    orig_height: int
    skew_angle: float = 0.0
    perspective_warped: bool = False
    sharpness_score: float = 0.0
    brightness_mean: float = 0.0
    stages_applied: list[str] = field(default_factory=list)
    duration_ms: float = 0.0
    mode: str = "auto"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class ParsedLineItem:
    """Fatura veya fis icinden ayristirilan kalem satiri."""

    description: str
    qty: float = 1.0
    unit_price: float = 0.0
    vat_rate: float = 20.0
    line_total: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "description": self.description,
            "qty": round(self.qty, 3),
            "unit_price": round(self.unit_price, 2),
            "vat_rate": round(self.vat_rate, 2),
            "line_total": round(self.line_total, 2),
        }


@dataclass(slots=True)
class FieldConfidence:
    """Ayristirilan her alanin guven skoru."""

    scores: dict[str, float] = field(default_factory=dict)

    @property
    def overall(self) -> float:
        if not self.scores:
            return 0.0
        return round(sum(self.scores.values()) / len(self.scores), 3)

    def to_dict(self) -> dict[str, float]:
        return {k: round(v, 3) for k, v in self.scores.items()}


@dataclass(slots=True)
class ParsedInvoice:
    """Ayristirilan yapilandirilmis Turkce fatura veya fis kaydi."""

    doc_type: str = "fis"  # "fatura" | "fis"
    direction: str = "expense"  # "expense" | "income"
    vendor_name: str = ""
    tax_id: str = ""
    tax_id_valid: bool = False
    tax_office: str = ""
    doc_no: str = ""
    ettn: str = ""
    issue_date: str = ""
    due_date: str = ""
    currency: str = "TRY"
    subtotal: float = 0.0
    vat_rate: float = 20.0
    vat_total: float = 0.0
    grand_total: float = 0.0
    math_consistent: bool = False
    payment_method: str = "Banka / EFT"
    category: str = "Genel"
    line_items: list[ParsedLineItem] = field(default_factory=list)
    confidence: FieldConfidence = field(default_factory=FieldConfidence)
    notes: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "doc_type": self.doc_type,
            "direction": self.direction,
            "vendor_name": self.vendor_name,
            "tax_id": self.tax_id,
            "tax_id_valid": self.tax_id_valid,
            "tax_office": self.tax_office,
            "doc_no": self.doc_no,
            "ettn": self.ettn,
            "issue_date": self.issue_date,
            "due_date": self.due_date,
            "currency": self.currency,
            "subtotal": round(self.subtotal, 2),
            "vat_rate": round(self.vat_rate, 2),
            "vat_total": round(self.vat_total, 2),
            "grand_total": round(self.grand_total, 2),
            "math_consistent": self.math_consistent,
            "payment_method": self.payment_method,
            "category": self.category,
            "line_items": [li.to_dict() for li in self.line_items],
            "field_confidence": self.confidence.to_dict(),
            "overall_confidence": self.confidence.overall,
            "notes": self.notes,
        }
