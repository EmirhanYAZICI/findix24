"""ORM tabanli InvoiceDocumentRepository ve OCR is kuyrugu depolama katmani."""

from __future__ import annotations

import datetime
import json
from typing import Any

from sqlalchemy import desc, or_, select

from .models import InvoiceDocument, InvoiceLineItem, OcrDatabaseManager, OcrScanJob
from .types import DetectedRegion, OcrResult, ParsedInvoice, PreprocessReport


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        num = float(str(val).replace(",", ".").strip()) if val not in (None, "") else default
        return num if num == num else default
    except (TypeError, ValueError):
        return default


class InvoiceDocumentRepository:
    """Fatura/fis dokumanlari ve tarama isleri icin CRUD + mukerrer kontrol."""

    def __init__(self, db_manager: OcrDatabaseManager) -> None:
        self.db_manager = db_manager

    # ── Scan Jobs ────────────────────────────────────────────────────
    def create_job(self, job_id: str, filename: str, engine_requested: str, created_by: str) -> dict[str, Any]:
        with self.db_manager.session_scope() as session:
            job = OcrScanJob(
                job_id=job_id,
                status="queued",
                original_filename=filename[:240],
                engine_requested=(engine_requested or "auto")[:32],
                created_by=(created_by or "")[:80],
            )
            session.add(job)
            session.flush()
            return job.to_dict()

    def update_job(
        self,
        job_id: str,
        *,
        status: str,
        document_id: int | None = None,
        engine_used: str | None = None,
        duration_ms: float | None = None,
        error_message: str | None = None,
    ) -> dict[str, Any] | None:
        with self.db_manager.session_scope() as session:
            job = session.scalar(select(OcrScanJob).where(OcrScanJob.job_id == job_id))
            if not job:
                return None
            job.status = status
            if document_id is not None:
                job.document_id = document_id
            if engine_used is not None:
                job.engine_used = engine_used[:64]
            if duration_ms is not None:
                job.duration_ms = float(duration_ms)
            if error_message is not None:
                job.error_message = error_message[:1000]
            if status in ("completed", "failed"):
                job.finished_at = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
            session.flush()
            return job.to_dict()

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        with self.db_manager.session_scope() as session:
            job = session.scalar(select(OcrScanJob).where(OcrScanJob.job_id == job_id))
            return job.to_dict() if job else None

    # ── Duplicate Detection ──────────────────────────────────────────
    def find_duplicate_id(
        self,
        *,
        file_sha256: str = "",
        tax_id: str = "",
        doc_no: str = "",
        grand_total: float = 0.0,
        issue_date: str = "",
        exclude_id: int | None = None,
    ) -> int | None:
        with self.db_manager.session_scope() as session:
            if file_sha256:
                q = select(InvoiceDocument.id).where(InvoiceDocument.file_sha256 == file_sha256)
                if exclude_id is not None:
                    q = q.where(InvoiceDocument.id != exclude_id)
                hit = session.scalar(q.order_by(InvoiceDocument.id.asc()).limit(1))
                if hit:
                    return int(hit)

            clean_no = (doc_no or "").strip().upper()
            clean_tax = (tax_id or "").strip()
            if clean_tax and clean_no and grand_total > 0:
                q = select(InvoiceDocument.id).where(
                    InvoiceDocument.tax_id == clean_tax,
                    InvoiceDocument.doc_no == clean_no,
                )
                if exclude_id is not None:
                    q = q.where(InvoiceDocument.id != exclude_id)
                rows = session.execute(q.add_columns(InvoiceDocument.grand_total, InvoiceDocument.issue_date)).all()
                for rid, rtotal, rdate in rows:
                    if abs(float(rtotal or 0) - float(grand_total)) <= 0.05:
                        if not issue_date or not rdate or rdate == issue_date:
                            return int(rid)
            return None

    # ── Documents CRUD ───────────────────────────────────────────────
    def create_from_scan(
        self,
        *,
        parsed: ParsedInvoice,
        ocr: OcrResult,
        prep: PreprocessReport | None,
        regions: list[DetectedRegion],
        original_filename: str,
        stored_orig_name: str,
        stored_proc_name: str,
        mime_type: str,
        file_size_bytes: int,
        file_sha256: str,
        created_by: str,
        direction: str = "expense",
    ) -> dict[str, Any]:
        dup_id = self.find_duplicate_id(
            file_sha256=file_sha256,
            tax_id=parsed.tax_id,
            doc_no=parsed.doc_no,
            grand_total=parsed.grand_total,
            issue_date=parsed.issue_date,
        )
        total_ms = (prep.duration_ms if prep else 0.0) + ocr.duration_ms
        with self.db_manager.session_scope() as session:
            doc = InvoiceDocument(
                doc_type=parsed.doc_type,
                direction=direction if direction in ("expense", "income") else parsed.direction,
                status="review",
                vendor_name=parsed.vendor_name[:240],
                tax_id=parsed.tax_id[:20],
                tax_id_valid=bool(parsed.tax_id_valid),
                tax_office=parsed.tax_office[:120],
                doc_no=parsed.doc_no.upper()[:80],
                ettn=parsed.ettn[:64],
                issue_date=parsed.issue_date[:24],
                due_date=parsed.due_date[:24],
                currency=parsed.currency[:8],
                subtotal=round(float(parsed.subtotal or 0), 2),
                vat_rate=round(float(parsed.vat_rate or 0), 2),
                vat_total=round(float(parsed.vat_total or 0), 2),
                grand_total=round(float(parsed.grand_total or 0), 2),
                math_consistent=bool(parsed.math_consistent),
                payment_method=parsed.payment_method[:64],
                category=parsed.category[:80],
                notes=parsed.notes,
                engine_used=ocr.engine[:64],
                overall_confidence=parsed.confidence.overall,
                field_confidence_json=json.dumps(parsed.confidence.to_dict(), ensure_ascii=False),
                preprocess_json=json.dumps(prep.to_dict() if prep else {}, ensure_ascii=False),
                regions_json=json.dumps([r.to_dict() for r in regions], ensure_ascii=False),
                raw_text=ocr.raw_text[:25000],
                duration_ms=round(total_ms, 1),
                original_filename=original_filename[:240],
                stored_orig_name=stored_orig_name[:180],
                stored_proc_name=stored_proc_name[:180],
                mime_type=mime_type[:64],
                file_size_bytes=int(file_size_bytes),
                file_sha256=file_sha256[:64],
                duplicate_of_id=dup_id,
                created_by=(created_by or "")[:80],
            )
            for item in parsed.line_items:
                doc.line_items.append(
                    InvoiceLineItem(
                        description=item.description[:240],
                        qty=float(item.qty or 1),
                        unit_price=float(item.unit_price or 0),
                        vat_rate=float(item.vat_rate or 20),
                        line_total=float(item.line_total or 0),
                    )
                )
            session.add(doc)
            session.flush()
            return doc.to_dict(include_raw=True)

    def get_document(self, doc_id: int, include_raw: bool = True) -> dict[str, Any] | None:
        with self.db_manager.session_scope() as session:
            doc = session.get(InvoiceDocument, int(doc_id))
            return doc.to_dict(include_raw=include_raw) if doc else None

    def get_document_files(self, doc_id: int) -> tuple[str, str, str] | None:
        with self.db_manager.session_scope() as session:
            doc = session.get(InvoiceDocument, int(doc_id))
            if not doc:
                return None
            return doc.stored_orig_name, doc.stored_proc_name, doc.mime_type

    def list_documents(
        self,
        *,
        status: str = "",
        doc_type: str = "",
        search: str = "",
        limit: int = 200,
    ) -> list[dict[str, Any]]:
        with self.db_manager.session_scope() as session:
            stmt = select(InvoiceDocument)
            if status in ("processing", "review", "posted", "error"):
                stmt = stmt.where(InvoiceDocument.status == status)
            if doc_type in ("fatura", "fis"):
                stmt = stmt.where(InvoiceDocument.doc_type == doc_type)
            clean_q = (search or "").strip()
            if clean_q:
                like = f"%{clean_q}%"
                stmt = stmt.where(
                    or_(
                        InvoiceDocument.vendor_name.ilike(like),
                        InvoiceDocument.doc_no.ilike(like),
                        InvoiceDocument.tax_id.ilike(like),
                        InvoiceDocument.category.ilike(like),
                        InvoiceDocument.notes.ilike(like),
                    )
                )
            stmt = stmt.order_by(desc(InvoiceDocument.id)).limit(max(1, min(limit, 500)))
            rows = session.scalars(stmt).all()
            return [d.to_dict(include_raw=False) for d in rows]

    def update_document(self, doc_id: int, data: dict[str, Any]) -> tuple[bool, str, dict[str, Any] | None]:
        with self.db_manager.session_scope() as session:
            doc = session.get(InvoiceDocument, int(doc_id))
            if not doc:
                return False, "Belge bulunamadi.", None
            for str_field in (
                "vendor_name",
                "tax_id",
                "tax_office",
                "doc_no",
                "ettn",
                "issue_date",
                "due_date",
                "currency",
                "payment_method",
                "category",
                "notes",
            ):
                if str_field in data and data[str_field] is not None:
                    val = str(data[str_field]).strip()
                    if str_field in ("doc_no", "currency"):
                        val = val.upper()
                    setattr(doc, str_field, val)
            if "doc_type" in data and data["doc_type"] in ("fatura", "fis"):
                doc.doc_type = data["doc_type"]
            if "direction" in data and data["direction"] in ("expense", "income"):
                doc.direction = data["direction"]
            if "subtotal" in data:
                doc.subtotal = max(0.0, round(_safe_float(data["subtotal"]), 2))
            if "vat_rate" in data:
                doc.vat_rate = max(0.0, min(100.0, round(_safe_float(data["vat_rate"], 20.0), 2)))
            if "vat_total" in data:
                doc.vat_total = max(0.0, round(_safe_float(data["vat_total"]), 2))
            if "grand_total" in data:
                doc.grand_total = max(0.0, round(_safe_float(data["grand_total"]), 2))

            doc.math_consistent = (
                doc.grand_total > 0 and abs((doc.subtotal + doc.vat_total) - doc.grand_total) <= 1.0
            )
            if "tax_id" in data:
                from .parser import validate_turkish_tax_id

                doc.tax_id_valid = validate_turkish_tax_id(doc.tax_id)

            if isinstance(data.get("line_items"), list):
                doc.line_items.clear()
                for raw_li in data["line_items"][:100]:
                    if not isinstance(raw_li, dict):
                        continue
                    desc_txt = str(raw_li.get("description") or "").strip()
                    if not desc_txt:
                        continue
                    doc.line_items.append(
                        InvoiceLineItem(
                            description=desc_txt[:240],
                            qty=max(0.0, _safe_float(raw_li.get("qty"), 1.0)),
                            unit_price=max(0.0, _safe_float(raw_li.get("unit_price"), 0.0)),
                            vat_rate=max(0.0, min(100.0, _safe_float(raw_li.get("vat_rate"), doc.vat_rate))),
                            line_total=max(0.0, _safe_float(raw_li.get("line_total"), 0.0)),
                        )
                    )

            session.flush()
            return True, "Belge guncellendi.", doc.to_dict(include_raw=True)

    def mark_posted(
        self,
        doc_id: int,
        *,
        posted_invoice_id: int | None = None,
        posted_finance_id: int | None = None,
        posted_ref: str = "",
    ) -> dict[str, Any] | None:
        with self.db_manager.session_scope() as session:
            doc = session.get(InvoiceDocument, int(doc_id))
            if not doc:
                return None
            doc.status = "posted"
            if posted_invoice_id is not None:
                doc.posted_invoice_id = posted_invoice_id
            if posted_finance_id is not None:
                doc.posted_finance_id = posted_finance_id
            doc.posted_ref = posted_ref[:80]
            doc.posted_at = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            session.flush()
            return doc.to_dict(include_raw=True)

    def delete_document(self, doc_id: int) -> tuple[bool, tuple[str, str]]:
        with self.db_manager.session_scope() as session:
            doc = session.get(InvoiceDocument, int(doc_id))
            if not doc:
                return False, ("", "")
            files = (doc.stored_orig_name, doc.stored_proc_name)
            session.delete(doc)
            return True, files

    def get_kpis(self) -> dict[str, Any]:
        with self.db_manager.session_scope() as session:
            rows = session.scalars(select(InvoiceDocument)).all()
        total_amount = round(sum(float(r.grand_total or 0) for r in rows), 2)
        total_vat = round(sum(float(r.vat_total or 0) for r in rows), 2)
        review_cnt = sum(1 for r in rows if r.status == "review")
        posted_cnt = sum(1 for r in rows if r.status == "posted")
        dup_cnt = sum(1 for r in rows if r.duplicate_of_id is not None)
        fatura_cnt = sum(1 for r in rows if r.doc_type == "fatura")
        fis_cnt = sum(1 for r in rows if r.doc_type == "fis")
        avg_conf = round(sum(float(r.overall_confidence or 0) for r in rows) / len(rows), 3) if rows else 0.0
        cat_map: dict[str, float] = {}
        for r in rows:
            cat = r.category or "Genel"
            cat_map[cat] = round(cat_map.get(cat, 0.0) + float(r.grand_total or 0), 2)
        return {
            "total_docs": len(rows),
            "review_count": review_cnt,
            "posted_count": posted_cnt,
            "duplicate_count": dup_cnt,
            "fatura_count": fatura_cnt,
            "fis_count": fis_cnt,
            "total_amount": total_amount,
            "total_vat": total_vat,
            "avg_confidence": avg_conf,
            "by_category": dict(sorted(cat_map.items(), key=lambda kv: kv[1], reverse=True)[:8]),
        }
