"""SQLAlchemy 2.x ORM modelleri ve yerel veritabani oturum yoneticisi."""

from __future__ import annotations

import datetime
import json
from contextlib import contextmanager
from typing import Any, Iterator

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    create_engine,
    event,
)
from sqlalchemy.orm import (
    DeclarativeBase,
    Mapped,
    Session,
    mapped_column,
    relationship,
    sessionmaker,
)
from sqlalchemy.pool import NullPool


def _utcnow() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)


class OcrBase(DeclarativeBase):
    """Tum fatura/fis ORM modelleri icin temel sinif."""


class InvoiceDocument(OcrBase):
    """Taranan fatura veya fis kaydinin ORM varligi."""

    __tablename__ = "erp_scanned_documents"
    __table_args__ = (
        Index("idx_scan_doc_status", "status", "id"),
        Index("idx_scan_doc_sha", "file_sha256"),
        Index("idx_scan_doc_dedup", "tax_id", "doc_no", "grand_total"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    doc_type: Mapped[str] = mapped_column(String(24), default="fis", nullable=False)
    direction: Mapped[str] = mapped_column(String(16), default="expense", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="review", nullable=False)
    # status: processing | review | posted | error

    vendor_name: Mapped[str] = mapped_column(String(240), default="", nullable=False)
    tax_id: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    tax_id_valid: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    tax_office: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    doc_no: Mapped[str] = mapped_column(String(80), default="", nullable=False)
    ettn: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    issue_date: Mapped[str] = mapped_column(String(24), default="", nullable=False)
    due_date: Mapped[str] = mapped_column(String(24), default="", nullable=False)

    currency: Mapped[str] = mapped_column(String(8), default="TRY", nullable=False)
    subtotal: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    vat_rate: Mapped[float] = mapped_column(Float, default=20.0, nullable=False)
    vat_total: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    grand_total: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    math_consistent: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    payment_method: Mapped[str] = mapped_column(String(64), default="Banka / EFT", nullable=False)
    category: Mapped[str] = mapped_column(String(80), default="Genel", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)

    # OCR / CV metadata
    engine_used: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    overall_confidence: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    field_confidence_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    preprocess_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    regions_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    raw_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    duration_ms: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)

    # Dosya bilgileri (logs/invoice_scans/ altinda guvenli goreli ad)
    original_filename: Mapped[str] = mapped_column(String(240), default="", nullable=False)
    stored_orig_name: Mapped[str] = mapped_column(String(180), default="", nullable=False)
    stored_proc_name: Mapped[str] = mapped_column(String(180), default="", nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    file_sha256: Mapped[str] = mapped_column(String(64), default="", nullable=False)

    # ERP baglantisi (tekil muhasebe kaydi icin)
    duplicate_of_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    posted_invoice_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    posted_finance_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    posted_ref: Mapped[str] = mapped_column(String(80), default="", nullable=False)
    posted_at: Mapped[str] = mapped_column(String(32), default="", nullable=False)

    created_by: Mapped[str] = mapped_column(String(80), default="", nullable=False)
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=_utcnow, nullable=False)
    updated_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=_utcnow, onupdate=_utcnow, nullable=False)

    line_items: Mapped[list[InvoiceLineItem]] = relationship(
        "InvoiceLineItem",
        back_populates="document",
        cascade="all, delete-orphan",
        lazy="selectin",
    )

    def to_dict(self, include_raw: bool = False) -> dict[str, Any]:
        try:
            field_conf = json.loads(self.field_confidence_json or "{}")
        except json.JSONDecodeError:
            field_conf = {}
        try:
            prep = json.loads(self.preprocess_json or "{}")
        except json.JSONDecodeError:
            prep = {}
        try:
            regions = json.loads(self.regions_json or "[]")
        except json.JSONDecodeError:
            regions = []
        data: dict[str, Any] = {
            "id": self.id,
            "doc_type": self.doc_type,
            "direction": self.direction,
            "status": self.status,
            "vendor_name": self.vendor_name,
            "tax_id": self.tax_id,
            "tax_id_valid": bool(self.tax_id_valid),
            "tax_office": self.tax_office,
            "doc_no": self.doc_no,
            "ettn": self.ettn,
            "issue_date": self.issue_date,
            "due_date": self.due_date,
            "currency": self.currency,
            "subtotal": round(float(self.subtotal or 0), 2),
            "vat_rate": round(float(self.vat_rate or 0), 2),
            "vat_total": round(float(self.vat_total or 0), 2),
            "grand_total": round(float(self.grand_total or 0), 2),
            "math_consistent": bool(self.math_consistent),
            "payment_method": self.payment_method,
            "category": self.category,
            "notes": self.notes,
            "engine_used": self.engine_used,
            "overall_confidence": round(float(self.overall_confidence or 0), 3),
            "field_confidence": field_conf,
            "preprocess": prep,
            "regions": regions,
            "duration_ms": round(float(self.duration_ms or 0), 1),
            "original_filename": self.original_filename,
            "has_orig_image": bool(self.stored_orig_name),
            "has_proc_image": bool(self.stored_proc_name),
            "mime_type": self.mime_type,
            "file_size_bytes": self.file_size_bytes,
            "file_sha256": self.file_sha256,
            "duplicate_of_id": self.duplicate_of_id,
            "posted_invoice_id": self.posted_invoice_id,
            "posted_finance_id": self.posted_finance_id,
            "posted_ref": self.posted_ref,
            "posted_at": self.posted_at,
            "created_by": self.created_by,
            "created_at": self.created_at.strftime("%Y-%m-%d %H:%M:%S") if self.created_at else "",
            "updated_at": self.updated_at.strftime("%Y-%m-%d %H:%M:%S") if self.updated_at else "",
            "line_items": [li.to_dict() for li in (self.line_items or [])],
        }
        if include_raw:
            data["raw_text"] = self.raw_text
        return data


class InvoiceLineItem(OcrBase):
    """Fatura veya fis kalem satiri ORM varligi."""

    __tablename__ = "erp_scanned_line_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("erp_scanned_documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    description: Mapped[str] = mapped_column(String(240), default="", nullable=False)
    qty: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    vat_rate: Mapped[float] = mapped_column(Float, default=20.0, nullable=False)
    line_total: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)

    document: Mapped[InvoiceDocument] = relationship("InvoiceDocument", back_populates="line_items")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "description": self.description,
            "qty": round(float(self.qty or 0), 3),
            "unit_price": round(float(self.unit_price or 0), 2),
            "vat_rate": round(float(self.vat_rate or 0), 2),
            "line_total": round(float(self.line_total or 0), 2),
        }


class OcrScanJob(OcrBase):
    """Asenkron tarama is kuyrugu takip kaydi."""

    __tablename__ = "erp_ocr_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[str] = mapped_column(String(48), unique=True, nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(24), default="queued", nullable=False)
    # status: queued | running | completed | failed
    document_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    engine_requested: Mapped[str] = mapped_column(String(32), default="auto", nullable=False)
    engine_used: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    original_filename: Mapped[str] = mapped_column(String(240), default="", nullable=False)
    error_message: Mapped[str] = mapped_column(Text, default="", nullable=False)
    duration_ms: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    created_by: Mapped[str] = mapped_column(String(80), default="", nullable=False)
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=_utcnow, nullable=False)
    finished_at: Mapped[datetime.datetime | None] = mapped_column(DateTime, nullable=True)

    def to_dict(self) -> dict[str, Any]:
        return {
            "job_id": self.job_id,
            "status": self.status,
            "document_id": self.document_id,
            "engine_requested": self.engine_requested,
            "engine_used": self.engine_used,
            "original_filename": self.original_filename,
            "error_message": self.error_message,
            "duration_ms": round(float(self.duration_ms or 0), 1),
            "created_by": self.created_by,
            "created_at": self.created_at.strftime("%Y-%m-%d %H:%M:%S") if self.created_at else "",
            "finished_at": self.finished_at.strftime("%Y-%m-%d %H:%M:%S") if self.finished_at else "",
        }


class OcrDatabaseManager:
    """SQLAlchemy engine ve oturum yasam dongusunu guvenle yonetir."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        url = f"sqlite:///{db_path.replace(chr(92), '/')}"
        self.engine = create_engine(
            url,
            future=True,
            poolclass=NullPool,
            connect_args={"check_same_thread": False, "timeout": 15},
        )

        @event.listens_for(self.engine, "connect")
        def _set_pragmas(dbapi_conn, _conn_record) -> None:
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL;")
            cur.execute("PRAGMA synchronous=NORMAL;")
            cur.execute("PRAGMA busy_timeout=15000;")
            cur.execute("PRAGMA foreign_keys=ON;")
            cur.close()

        self._session_factory = sessionmaker(bind=self.engine, expire_on_commit=False, future=True)
        OcrBase.metadata.create_all(self.engine)

    @contextmanager
    def session_scope(self) -> Iterator[Session]:
        """Hata aninda otomatik rollback yapan transaction baglami."""
        session = self._session_factory()
        try:
            yield session
            session.commit()
        except Exception:
            session.rollback()
            raise
        finally:
            session.close()

    def dispose(self) -> None:
        self.engine.dispose()
