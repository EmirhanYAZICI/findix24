"""Hafif, moduler OOP + ORM fatura ve fis OCR alt sistemi."""

from __future__ import annotations

from .types import (
    BoundingBox,
    DetectedRegion,
    FieldConfidence,
    OcrLine,
    OcrResult,
    OcrWord,
    ParsedInvoice,
    ParsedLineItem,
    PreprocessReport,
)

__all__ = [
    "BoundingBox",
    "DetectedRegion",
    "FieldConfidence",
    "OcrLine",
    "OcrResult",
    "OcrWord",
    "ParsedInvoice",
    "ParsedLineItem",
    "PreprocessReport",
]
