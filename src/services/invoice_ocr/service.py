"""Asenkron fatura ve fis OCR orkestratoru, guvenli dosya depolama ve ERP koprusu."""

from __future__ import annotations

import base64
import csv
import hashlib
import io
import re
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from .detector import create_default_detector
from .engines import EngineRegistry
from .models import OcrDatabaseManager
from .parser import TurkishInvoiceParser
from .preprocessor import DocumentPreprocessor
from .repository import InvoiceDocumentRepository
from .types import OcrResult

MAX_UPLOAD_BYTES = 12 * 1024 * 1024  # 12 MB guvenlik siniri
_SAFE_FILE_RE = re.compile(r"^[A-Za-z0-9._-]+$")


def _csv_safe(val: Any) -> str:
    s = str(val if val is not None else "")
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def detect_magic_mime(raw: bytes, filename: str = "") -> tuple[str, str]:
    """Dosya uzantisina degil sihirli baytlara bakarak gercek formati dogrular."""
    if not raw or len(raw) < 8:
        return "", ""
    if raw[:4] == b"%PDF":
        return "application/pdf", ".pdf"
    if raw[:3] == b"\xff\xd8\xff":
        return "image/jpeg", ".jpg"
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png", ".png"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp", ".webp"
    if raw[:4] in (b"II*\x00", b"MM\x00*"):
        return "image/tiff", ".tif"
    return "", ""


def decode_data_or_base64(payload: str) -> bytes:
    """Data URL (`data:image/jpeg;base64,...`) veya ham base64 icerigini cozer."""
    s = (payload or "").strip()
    if not s:
        return b""
    if s.startswith("data:") and "," in s:
        s = s.split(",", 1)[1]
    return base64.b64decode(s, validate=False)


class InvoiceOcrService:
    """Fatura ve fis fotograflarini arka planda isleyip ERP'ye baglayan ana servis."""

    def __init__(
        self,
        *,
        db_path: str,
        storage_dir: str | Path,
        yolo_model_path: str | Path,
        erp_module: Any = None,
        max_workers: int = 2,
    ) -> None:
        self.db_manager = OcrDatabaseManager(db_path)
        self.repo = InvoiceDocumentRepository(self.db_manager)
        self.registry = EngineRegistry()
        self.parser = TurkishInvoiceParser()
        self.detector = create_default_detector(yolo_model_path)
        self.storage_dir = Path(storage_dir).resolve()
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        self.yolo_model_path = Path(yolo_model_path)
        self.erp = erp_module
        self._executor = ThreadPoolExecutor(max_workers=max(1, min(max_workers, 3)), thread_name_prefix="fx-ocr")

    def shutdown(self) -> None:
        self._executor.shutdown(wait=False, cancel_futures=False)
        self.db_manager.dispose()

    def get_capabilities(self) -> dict[str, Any]:
        return {
            "engines": self.registry.list_engines(),
            "detector": {
                "active": self.detector.name,
                "yolo_onnx_present": self.yolo_model_path.is_file(),
                "yolo_model_path": str(self.yolo_model_path.name),
            },
            "max_upload_mb": MAX_UPLOAD_BYTES // (1024 * 1024),
            "accepted_formats": ["JPG", "PNG", "WEBP", "TIFF", "PDF"],
            "preprocess_modes": ["auto", "receipt", "clean"],
        }

    def _safe_store(self, stem: str, ext: str, data: bytes) -> str:
        safe_name = f"{stem}{ext}"
        if not _SAFE_FILE_RE.match(safe_name):
            raise ValueError("Gecersiz dosya adi.")
        target = (self.storage_dir / safe_name).resolve()
        if target.parent != self.storage_dir:
            raise ValueError("Gecersiz dosya yolu.")
        target.write_bytes(data)
        return safe_name

    def resolve_stored_file(self, doc_id: int, variant: str = "proc") -> tuple[Path, str] | None:
        rec = self.repo.get_document_files(doc_id)
        if not rec:
            return None
        orig_name, proc_name, orig_mime = rec
        chosen = proc_name if (variant == "proc" and proc_name) else orig_name
        if not chosen or not _SAFE_FILE_RE.match(chosen):
            return None
        path = (self.storage_dir / chosen).resolve()
        if path.parent != self.storage_dir or not path.is_file():
            return None
        mime = "image/png" if chosen.endswith(".png") else (orig_mime or "application/octet-stream")
        return path, mime

    def _remove_file_quiet(self, name: str) -> None:
        if not name or not _SAFE_FILE_RE.match(name):
            return
        try:
            p = (self.storage_dir / name).resolve()
            if p.parent == self.storage_dir and p.is_file():
                p.unlink()
        except OSError:
            pass

    def _process_payload_sync(
        self,
        *,
        raw_bytes: bytes,
        filename: str,
        mime: str,
        ext: str,
        engine_name: str,
        preprocess_mode: str,
        lang: str,
        direction: str,
        operator: str,
    ) -> dict[str, Any]:
        t0 = time.perf_counter()
        sha = hashlib.sha256(raw_bytes).hexdigest()
        token = uuid.uuid4().hex[:14]
        is_pdf = mime == "application/pdf"

        stored_orig = self._safe_store(f"orig_{token}", ext, raw_bytes)
        stored_proc = ""
        prep_report = None
        regions = []
        ocr_res: OcrResult

        if is_pdf:
            engine = self.registry.pick_for(is_pdf=True, preferred=engine_name)
            if engine is None:
                ocr_res = OcrResult(engine="none", language=lang, raw_text="", warnings=["PDF metin motoru bulunamadi."])
            else:
                ocr_res = engine.recognize(pdf_bytes=raw_bytes, lang=lang)
        else:
            preproc = DocumentPreprocessor(mode=preprocess_mode)
            proc_img, prep_report = preproc.process(raw_bytes)
            preview_png = preproc.encode_preview_png(proc_img)
            stored_proc = self._safe_store(f"proc_{token}", ".png", preview_png)
            if self.detector.is_available():
                regions = self.detector.detect(proc_img)
            engine = self.registry.pick_for(is_pdf=False, preferred=engine_name)
            if engine is None:
                ocr_res = OcrResult(engine="none", language=lang, raw_text="", warnings=["Kullanilabilir OCR motoru bulunamadi."])
            else:
                ocr_res = engine.recognize(image=proc_img, lang=lang)

        parsed = self.parser.parse(ocr_res.raw_text, ocr_res.lines)
        if not parsed.notes and ocr_res.warnings:
            parsed.notes = " | ".join(ocr_res.warnings)

        doc = self.repo.create_from_scan(
            parsed=parsed,
            ocr=ocr_res,
            prep=prep_report,
            regions=regions,
            original_filename=(filename or f"scan{ext}")[:200],
            stored_orig_name=stored_orig,
            stored_proc_name=stored_proc,
            mime_type=mime,
            file_size_bytes=len(raw_bytes),
            file_sha256=sha,
            created_by=operator,
            direction=direction,
        )
        doc["total_elapsed_ms"] = round((time.perf_counter() - t0) * 1000.0, 1)
        return doc

    def submit_scan(
        self,
        *,
        file_base64: str,
        filename: str = "upload.jpg",
        engine: str = "auto",
        preprocess_mode: str = "auto",
        lang: str = "tr",
        direction: str = "expense",
        operator: str = "operator",
        sync: bool = False,
    ) -> tuple[bool, str, dict[str, Any]]:
        """Goruntu veya PDF dosyasini dogrulayip asenkron (veya sync) taramaya alir."""
        try:
            raw_bytes = decode_data_or_base64(file_base64)
        except Exception:
            return False, "Gecersiz dosya verisi (base64 cozulemedi).", {}

        if not raw_bytes:
            return False, "Dosya verisi bos.", {}
        if len(raw_bytes) > MAX_UPLOAD_BYTES:
            return False, "Dosya boyutu 12 MB sinirini asiyor.", {}

        mime, ext = detect_magic_mime(raw_bytes, filename)
        if not mime:
            return False, "Desteklenmeyen dosya turu. Yalnizca JPG, PNG, WEBP, TIFF veya PDF yukleyin.", {}

        job_id = f"ocr_{uuid.uuid4().hex[:12]}"
        self.repo.create_job(job_id, filename, engine, operator)

        def _worker() -> dict[str, Any]:
            t0 = time.perf_counter()
            self.repo.update_job(job_id, status="running")
            try:
                doc = self._process_payload_sync(
                    raw_bytes=raw_bytes,
                    filename=filename,
                    mime=mime,
                    ext=ext,
                    engine_name=engine,
                    preprocess_mode=preprocess_mode,
                    lang=lang,
                    direction=direction,
                    operator=operator,
                )
                self.repo.update_job(
                    job_id,
                    status="completed",
                    document_id=int(doc["id"]),
                    engine_used=str(doc.get("engine_used") or ""),
                    duration_ms=(time.perf_counter() - t0) * 1000.0,
                )
                return doc
            except Exception as exc:
                self.repo.update_job(
                    job_id,
                    status="failed",
                    error_message=str(exc),
                    duration_ms=(time.perf_counter() - t0) * 1000.0,
                )
                raise

        if sync:
            try:
                doc = _worker()
                return True, "Belge basariyla tarandi.", {"job_id": job_id, "status": "completed", "document": doc}
            except Exception as exc:
                return False, f"Tarama hatasi: {exc}", {"job_id": job_id, "status": "failed"}

        self._executor.submit(lambda: _safe_run(_worker))
        return True, "Tarama kuyruga alindi.", {"job_id": job_id, "status": "queued"}

    def get_job_status(self, job_id: str) -> dict[str, Any] | None:
        job = self.repo.get_job(job_id)
        if not job:
            return None
        if job.get("status") == "completed" and job.get("document_id"):
            job["document"] = self.repo.get_document(int(job["document_id"]), include_raw=True)
        return job

    def list_state(self, *, status: str = "", doc_type: str = "", search: str = "") -> dict[str, Any]:
        return {
            "kpis": self.repo.get_kpis(),
            "documents": self.repo.list_documents(status=status, doc_type=doc_type, search=search),
            "capabilities": self.get_capabilities(),
        }

    def post_document_to_erp(
        self,
        doc_id: int,
        *,
        target: str = "auto",
        operator: str = "operator",
    ) -> tuple[bool, str, dict[str, Any] | None]:
        """Onaylanan taramayi cift kayit olmadan ERP faturalarina veya kasa hareketine isler."""
        if self.erp is None:
            return False, "ERP modulu bagli degil.", None
        doc = self.repo.get_document(doc_id, include_raw=False)
        if not doc:
            return False, "Belge bulunamadi.", None
        if doc.get("status") == "posted":
            return False, "Bu belge zaten muhasebelestirilmis.", doc

        mode = target
        if mode == "auto":
            mode = "invoice" if (doc.get("doc_type") == "fatura" and doc.get("direction") == "income") else "finance"

        posted_inv_id = None
        posted_fin_id = None
        posted_ref = ""
        vendor = doc.get("vendor_name") or "Bilinmeyen Cari"
        grand = float(doc.get("grand_total") or 0)
        if grand <= 0:
            return False, "Islenmeden once gecerli bir toplam tutar girin.", doc

        if mode == "invoice":
            ok, msg, inv = self.erp.create_invoice(
                {
                    "customer_name": vendor,
                    "tax_id": doc.get("tax_id", ""),
                    "currency": doc.get("currency", "TRY"),
                    "subtotal": float(doc.get("subtotal") or 0),
                    "vat_rate": float(doc.get("vat_rate") or 20),
                    "vat_total": float(doc.get("vat_total") or 0),
                    "grand_total": grand,
                    "status": "Kesildi",
                    "issue_date": doc.get("issue_date") or "",
                    "due_date": doc.get("due_date") or "",
                    "notes": f"Taranan belge ({doc.get('doc_no') or f'#{doc_id}'})",
                },
                operator=operator,
            )
            if not ok or not inv:
                return False, msg, doc
            posted_inv_id = int(inv["id"])
            posted_ref = str(inv["invoice_no"])
        else:
            etype = "income" if doc.get("direction") == "income" else "expense"
            ref = doc.get("doc_no") or f"SCAN-{doc_id:04d}"
            desc = (
                f"{'Fatura' if doc.get('doc_type') == 'fatura' else 'Fiş'} | "
                f"KDV %{int(doc.get('vat_rate') or 0)}: {float(doc.get('vat_total') or 0):.2f} {doc.get('currency', 'TRY')}"
            )
            ok, msg, ent = self.erp.create_finance_entry(
                {
                    "entry_date": doc.get("issue_date") or "",
                    "entry_type": etype,
                    "category": doc.get("category") or "Genel",
                    "account_method": doc.get("payment_method") or "Banka / EFT",
                    "party_name": vendor,
                    "ref_no": ref,
                    "amount": grand,
                    "currency": doc.get("currency", "TRY"),
                    "description": desc,
                },
                operator=operator,
            )
            if not ok or not ent:
                return False, msg, doc
            posted_fin_id = int(ent["id"])
            posted_ref = ref

        updated = self.repo.mark_posted(
            doc_id,
            posted_invoice_id=posted_inv_id,
            posted_finance_id=posted_fin_id,
            posted_ref=posted_ref,
        )
        return True, f"Belge ERP'ye islendi ({posted_ref}).", updated

    def delete_document(self, doc_id: int) -> bool:
        ok, (orig, proc) = self.repo.delete_document(doc_id)
        if ok:
            self._remove_file_quiet(orig)
            self._remove_file_quiet(proc)
        return ok

    def export_csv(self) -> bytes:
        rows = self.repo.list_documents(limit=500)
        buf = io.StringIO()
        w = csv.writer(buf, delimiter=";")
        w.writerow(["ID", "Tur", "Yon", "Durum", "Tarih", "BelgeNo", "Satici", "VKN", "Matrah", "KDV_Oran", "KDV_Tutar", "Toplam", "ParaBirimi", "Odeme", "Kategori", "Guven", "ERP_Ref"])
        for r in rows:
            w.writerow([
                r["id"],
                _csv_safe(r["doc_type"]),
                _csv_safe(r["direction"]),
                _csv_safe(r["status"]),
                _csv_safe(r["issue_date"]),
                _csv_safe(r["doc_no"]),
                _csv_safe(r["vendor_name"]),
                _csv_safe(r["tax_id"]),
                f"{float(r['subtotal'] or 0):.2f}",
                f"{float(r['vat_rate'] or 0):.0f}",
                f"{float(r['vat_total'] or 0):.2f}",
                f"{float(r['grand_total'] or 0):.2f}",
                _csv_safe(r["currency"]),
                _csv_safe(r["payment_method"]),
                _csv_safe(r["category"]),
                f"{float(r['overall_confidence'] or 0):.2f}",
                _csv_safe(r["posted_ref"]),
            ])
        return ("\ufeff" + buf.getvalue()).encode("utf-8")

    def export_xlsx(self) -> bytes:
        from openpyxl import Workbook

        rows = self.repo.list_documents(limit=500)
        wb = Workbook()
        ws = wb.active
        ws.title = "Faturalar_ve_Fisler"
        headers = ["ID", "Tur", "Yon", "Durum", "Tarih", "Belge No", "Satici", "VKN / TCKN", "Matrah", "KDV %", "KDV Tutar", "Genel Toplam", "Para Birimi", "Odeme", "Kategori", "Guven %", "ERP Ref"]
        ws.append(headers)
        for r in rows:
            ws.append([
                r["id"],
                _csv_safe(r["doc_type"]),
                _csv_safe(r["direction"]),
                _csv_safe(r["status"]),
                _csv_safe(r["issue_date"]),
                _csv_safe(r["doc_no"]),
                _csv_safe(r["vendor_name"]),
                _csv_safe(r["tax_id"]),
                round(float(r["subtotal"] or 0), 2),
                round(float(r["vat_rate"] or 0), 0),
                round(float(r["vat_total"] or 0), 2),
                round(float(r["grand_total"] or 0), 2),
                _csv_safe(r["currency"]),
                _csv_safe(r["payment_method"]),
                _csv_safe(r["category"]),
                round(float(r["overall_confidence"] or 0) * 100.0, 1),
                _csv_safe(r["posted_ref"]),
            ])
        for col in ws.columns:
            max_len = max((len(str(c.value or "")) for c in col), default=8)
            ws.column_dimensions[col[0].column_letter].width = min(40, max(10, max_len + 3))
        out = io.BytesIO()
        wb.save(out)
        return out.getvalue()


def _safe_run(fn) -> None:
    try:
        fn()
    except Exception:
        pass
