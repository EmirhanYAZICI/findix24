"""Local HTTP server and REST API for the Findix365 ERP/CRM workstation."""

from __future__ import annotations

import base64
import csv
import gc
import hashlib
import html as html_lib
import io
import json
import mimetypes
import os
import re
import threading
import time
import urllib.parse
import urllib.request
from collections import OrderedDict
from datetime import datetime
from http import cookies
from http.server import BaseHTTPRequestHandler
from pathlib import Path

from src.web.http_perf import (
    FastThreadingHTTPServer,
    StaticAssetCache,
    TTLCache,
    accepts_gzip,
    etag_matches,
    get_process_memory_mb,
    maybe_gzip,
)

from src.core import config as app_config
from src.core.logger import get_logger
from src.core.paths import get_data_path, get_resource_path
from src.database.db_core import Database, db as default_db
from src.services.ai_orchestrator import ai_orchestrator
from src.services.cache import maps_cache
from src.services.exporter import ExporterService
from src.services.invoice_ocr.service import InvoiceOcrService
from src.services.imap_service import imap_service
from src.services.lead_scoring import calculate_lead_score, lead_label
from src.services.mailer import (
    MAIL_PROVIDER_PRESETS,
    MailerService,
    resolve_mail_defaults,
    send_verification_code_email,
)
from src.services.integrations_catalog import get_integrations_catalog, send_webhook_test
from src.services.map_server import (
    OPENFREEMAP_STYLES,
    compute_nearest_route,
    geocode_address_cached,
    map_server,
)
from src.services.osm_scraper import OsmScraper
from src.services.overpass_scraper import OverpassScraper, geocode_world_place
from src.services.outbox_queue import (
    OutboxQueueManager,
    analyze_spam_risk,
    calculate_delivery_plan,
    check_domain_deliverability_dns,
    outbox_manager as default_outbox_manager,
)
from src.services.pdf_factory import generate_competitor_pdf
from src.services.quote_pdf import generate_quote_pdf
from src.services.erp_module import ErpModule
from src.services.ai_assistant import OperationalAIAssistant
from src.services.seo_tracker import SeoSiteTracker
from src.services.gsc_service import (
    export_gsc_csv,
    fetch_gsc_search_analytics,
    get_gsc_config,
    get_gsc_dashboard_summary,
    parse_gsc_csv_import,
    save_gsc_config,
    save_gsc_rows,
)
from src.services.keyword_planner import (
    delete_keyword_plan,
    expand_keyword_ideas,
    export_keyword_plan_csv,
    list_keyword_plans,
    save_keyword_plan,
)
from src.services.scraper import (
    GoogleMapsScraper,
    fetch_html_limited,
    normalize_and_validate_url,
)
from src.services.seo_engine import seo_engine
from src.services.templates import (
    MAIL_FORMATS,
    MAIL_TEMPLATE,
    SECTOR_TEMPLATES,
    build_plain_text_template,
    generate_subject,
    personalize_template,
    render_html_template,
    reset_template_default,
    save_template_json,
)


def _ics_escape(val: str) -> str:
    return (
        str(val or "")
        .replace("\\", "\\\\")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
        .replace("\r", "\\n")
        .replace(",", "\\,")
        .replace(";", "\\;")
    )


def _build_tasks_ics(tasks: list[dict]) -> str:
    """Build an RFC 5545 iCalendar (.ics) file for Google, Outlook, and Apple Calendar import."""
    import datetime as _dt
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Findix365//CRM Calendar//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
    ]
    now_stamp = _dt.datetime.utcnow().strftime("%Y%m%dT%H%M%SZ")
    rrule_map = {"daily": "DAILY", "weekly": "WEEKLY", "monthly": "MONTHLY"}
    for t in tasks or []:
        raw_d = str(t.get("due_date") or "").strip()[:10]
        if not raw_d:
            continue
        try:
            d_obj = _dt.date.fromisoformat(raw_d)
        except ValueError:
            continue
        st = str(t.get("start_time") or "").strip()[:5]
        et = str(t.get("end_time") or "").strip()[:5]
        lines.append("BEGIN:VEVENT")
        lines.append(f"UID:findix365-task-{t.get('id', 0)}@findix365.local")
        lines.append(f"DTSTAMP:{now_stamp}")
        if st:
            try:
                sdt = _dt.datetime.strptime(f"{raw_d} {st}", "%Y-%m-%d %H:%M")
                if et:
                    try:
                        edt = _dt.datetime.strptime(f"{raw_d} {et}", "%Y-%m-%d %H:%M")
                        if edt <= sdt:
                            edt = sdt + _dt.timedelta(minutes=45)
                    except ValueError:
                        edt = sdt + _dt.timedelta(minutes=45)
                else:
                    edt = sdt + _dt.timedelta(minutes=45)
                lines.append(f"DTSTART:{sdt.strftime('%Y%m%dT%H%M%S')}")
                lines.append(f"DTEND:{edt.strftime('%Y%m%dT%H%M%S')}")
            except ValueError:
                lines.append(f"DTSTART;VALUE=DATE:{d_obj.strftime('%Y%m%d')}")
                lines.append(f"DTEND;VALUE=DATE:{(d_obj + _dt.timedelta(days=1)).strftime('%Y%m%d')}")
        else:
            lines.append(f"DTSTART;VALUE=DATE:{d_obj.strftime('%Y%m%d')}")
            lines.append(f"DTEND;VALUE=DATE:{(d_obj + _dt.timedelta(days=1)).strftime('%Y%m%d')}")
        lines.append(f"SUMMARY:{_ics_escape(t.get('title') or 'Findix365 Task')}")
        desc_parts = []
        if t.get("activity_type"):
            desc_parts.append(f"Type: {t.get('activity_type')}")
        if t.get("owner_user"):
            desc_parts.append(f"Owner: @{str(t.get('owner_user')).lstrip('@')}")
        if t.get("group_name"):
            desc_parts.append(f"Group: #{t.get('group_name')}")
        if t.get("lead_name"):
            desc_parts.append(f"Lead: {t.get('lead_name')}")
        if t.get("participants"):
            desc_parts.append(f"Participants: {t.get('participants')}")
        if t.get("meeting_url"):
            desc_parts.append(f"Meeting URL: {t.get('meeting_url')}")
            lines.append(f"URL:{t.get('meeting_url')}")
        if t.get("note"):
            desc_parts.append("")
            desc_parts.append(str(t.get("note")))
        if desc_parts:
            lines.append(f"DESCRIPTION:{_ics_escape(chr(10).join(desc_parts))}")
        if t.get("location"):
            lines.append(f"LOCATION:{_ics_escape(t.get('location'))}")
        rec = str(t.get("recurrence") or "none").lower()
        if rec in rrule_map:
            lines.append(f"RRULE:FREQ={rrule_map[rec]}")
        rem = int(t.get("reminder_minutes") or 0)
        if rem > 0:
            lines.append("BEGIN:VALARM")
            lines.append(f"TRIGGER:-PT{rem}M")
            lines.append("ACTION:DISPLAY")
            lines.append(f"DESCRIPTION:{_ics_escape(t.get('title') or 'Reminder')}")
            lines.append("END:VALARM")
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"
from src.services.traffic_engine import traffic_engine
from src.services.inventory_sync import (
    build_logo_rest_item_payload,
    check_website_channel,
    delete_channel_secret,
    get_channel_secret,
    import_from_logo_rest,
    map_logo_items_to_inventory,
    mask_channel_secret,
    parse_logo_xml_or_csv_records,
    push_hepsiburada_inventory,
    push_n11_inventory,
    push_shopier_inventory,
    push_trendyol_inventory,
    set_channel_secret,
    test_integration_connection,
)
from src.services.team_chat import (
    build_single_source_dispatch,
    parse_chat_command,
    provision_auto_groups,
    run_channel_health_check,
    slugify_channel,
    validate_wa_group_link,
)
from src.services.whatsapp import wa_service

logger = get_logger("WebServer")

CRM_STAGES = [
    "New",
    "Interested",
    "In Discussion",
    "Proposal Sent",
    "Follow-Up",
    "Won",
    "Lost",
]

STAGE_COLORS = {
    "New": "#6b7d96",
    "Interested": "#4a73ab",
    "In Discussion": "#38bdf8",
    "Proposal Sent": "#7c72d8",
    "Follow-Up": "#6e90c9",
    "Won": "#5b7cfa",
    "Lost": "#a35b6d",
}

SECTOR_LABELS = {
    "architecture": "Architecture & Interior Design",
    "construction": "Construction & Contracting",
    "hospitality": "Hotels & Hospitality",
    "restaurant": "Restaurants & Cafes",
    "real_estate": "Real Estate & Property",
    "general": "General B2B Introduction",
    "followup": "Gentle Follow-Up",
    "competitor_switch": "Alternative Supplier Proposal",
}


def _svg_monogram_logo(company_name: str, color: str = "#0f4fb8") -> bytes:
    """Generate a clean vector SVG monogram fallback for a company profile."""
    clean_name = (company_name or "F24").strip()
    words = [w for w in re.split(r"[^A-Za-z0-9]+", clean_name) if w]
    if len(words) >= 2:
        initials = (words[0][0] + words[1][0]).upper()
    elif words:
        initials = words[0][:2].upper()
    else:
        initials = "F2"
    safe_color = color if re.match(r"^#[0-9A-Fa-f]{6}$", str(color or "")) else "#0f4fb8"
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">'
        f'<rect width="96" height="96" rx="18" fill="{safe_color}"/>'
        f'<text x="48" y="61" text-anchor="middle" '
        f'font-family="Segoe UI, Arial, sans-serif" font-size="36" font-weight="700" '
        f'fill="#ffffff">{html_lib.escape(initials)}</text>'
        f"</svg>"
    )
    return svg.encode("utf-8")


def _optimize_logo_bytes(img_bytes: bytes, ext: str, max_px: int = 384) -> tuple[bytes, str, dict]:
    """Strip metadata, resize raster logos to <=384px, and compress cleanly to keep RAM/disk tiny."""
    orig_bytes = len(img_bytes)
    if ext == ".svg":
        txt = img_bytes.decode("utf-8", errors="ignore")
        if re.search(
            r"<\s*script\b|javascript\s*:|on[a-z]+\s*=|<\s*foreignObject\b|<\s*iframe\b",
            txt,
            flags=re.IGNORECASE,
        ):
            raise ValueError("SVG logo contains disallowed active script or event attributes.")
        # Compact SVG comments & redundant whitespace safely
        txt = re.sub(r"<!--.*?-->", "", txt, flags=re.DOTALL)
        txt = re.sub(r">\s+<", "><", txt).strip()
        out = txt.encode("utf-8")
        return out, ".svg", {
            "orig_bytes": orig_bytes,
            "saved_bytes": len(out),
            "width": 0,
            "height": 0,
            "format": "SVG",
            "saved_pct": round(max(0.0, (1.0 - len(out) / max(1, orig_bytes)) * 100.0), 1),
        }
    try:
        from PIL import Image, ImageOps
        with Image.open(io.BytesIO(img_bytes)) as im:
            im = ImageOps.exif_transpose(im)
            has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
            if has_alpha:
                im = im.convert("RGBA")
            else:
                im = im.convert("RGB")
            im.thumbnail((max_px, max_px), Image.Resampling.LANCZOS)
            w, h = im.size
            buf = io.BytesIO()
            if has_alpha or ext == ".png":
                im.save(buf, format="PNG", optimize=True, compress_level=9)
                out_ext = ".png"
                fmt = "PNG"
            elif ext == ".webp":
                im.save(buf, format="WEBP", quality=86, method=6)
                out_ext = ".webp"
                fmt = "WEBP"
            else:
                im.save(buf, format="JPEG", quality=86, optimize=True, progressive=True)
                out_ext = ".jpg"
                fmt = "JPEG"
            out = buf.getvalue()
            if len(out) > orig_bytes and max(w, h) <= max_px and ext == out_ext:
                out = img_bytes
            return out, out_ext, {
                "orig_bytes": orig_bytes,
                "saved_bytes": len(out),
                "width": w,
                "height": h,
                "format": fmt,
                "saved_pct": round(max(0.0, (1.0 - len(out) / max(1, orig_bytes)) * 100.0), 1),
            }
    except Exception:
        return img_bytes, ext, {
            "orig_bytes": orig_bytes,
            "saved_bytes": orig_bytes,
            "width": 0,
            "height": 0,
            "format": ext.lstrip(".").upper(),
            "saved_pct": 0.0,
        }


def _mask_secret(value: str) -> str:
    """Return a non-reversible hint for UI display without leaking secret values."""
    val = (value or "").strip()
    if not val:
        return ""
    if len(val) <= 6:
        return "configured"
    return f"configured (...{val[-4:]})"


class Findix24Server:
    """Threaded local HTTP server backing the Findix365 browser workstation."""

    def __init__(self, target_db: Database | None = None):
        self.db = target_db or default_db
        self.outbox = (
            OutboxQueueManager(target_db=self.db)
            if target_db is not None
            else default_outbox_manager
        )
        self.erp = ErpModule(self.db)
        ocr_storage = (
            Path(self.db.db_path).resolve().parent / "invoice_scans"
            if target_db is not None
            else Path(get_data_path("logs/invoice_scans"))
        )
        ocr_yolo_path = Path(get_data_path("models/invoice_yolo.onnx"))
        self.invoice_ocr = InvoiceOcrService(
            db_path=str(self.db.db_path),
            storage_dir=ocr_storage,
            yolo_model_path=ocr_yolo_path,
            erp_module=self.erp,
            max_workers=2,
        )
        self.assistant = OperationalAIAssistant(self.db)
        self.seo_tracker = SeoSiteTracker(self.db)
        self.host = app_config.APP_SETTINGS["host"]
        self.port = 0
        self.url = ""
        self._httpd: FastThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()
        self._active_scraper = None
        self._static_cache = StaticAssetCache(max_entries=48)
        self._ttl_cache = TTLCache(max_entries=128)
        self._logo_cache: OrderedDict[str, tuple[bytes, str, str]] = OrderedDict()
        self._logo_cache_lock = threading.Lock()
        self._auto_groups_ready = False
        try:
            auto_opt = (self.db.get_setting("perf_auto_optimize_on_start", "false") or "false").strip().lower()
            if auto_opt in ("1", "true", "yes", "on"):
                self.db.optimize_memory(vacuum=False)
                gc.collect()
        except Exception:
            pass
        self._presets_json_bytes = json.dumps(
            {"presets": list(MAIL_PROVIDER_PRESETS.values())}, ensure_ascii=False
        ).encode("utf-8")
        self._catalog_json_bytes = json.dumps(
            get_integrations_catalog(), ensure_ascii=False
        ).encode("utf-8")

        self._scrape_state = {
            "running": False,
            "engine": "maps",
            "status": "Idle",
            "progress": 0,
            "total": 0,
            "items": [],
            "error": "",
            "started_at": "",
        }
        self._bulk_mail_stop = threading.Event()
        self._bulk_mail_state = {
            "running": False,
            "sent": 0,
            "failed": 0,
            "skipped": 0,
            "total": 0,
            "current": "",
            "status": "Idle",
        }
        self._competitor_state = {
            "running": False,
            "query": "",
            "city": "",
            "status": "Idle",
            "items": [],
            "last_pdf": "",
            "error": "",
        }
        self._chat_sites: dict[str, dict] = {}
        self._last_route_coords: list[dict] = []
        self._login_attempts: dict[str, list[float]] = {}

    @staticmethod
    def _extract_session_token(headers) -> str:
        """Read findix365_session (or legacy findix24_session) cookie or Bearer token."""
        auth_hdr = (headers.get("Authorization") or "").strip()
        if auth_hdr.lower().startswith("bearer "):
            return auth_hdr[7:].strip()
        raw_cookie = headers.get("Cookie") or ""
        if not raw_cookie:
            return ""
        jar = cookies.SimpleCookie()
        try:
            jar.load(raw_cookie)
        except Exception:
            return ""
        morsel = jar.get("findix365_session") or jar.get("findix24_session")
        return morsel.value if morsel else ""

    def _auth_state(self, token: str = "") -> dict:
        """Return safe workspace operator auth metadata and seat/plan status."""
        required = self.db.is_auth_required()
        users = self.db.list_users()
        user = self.db.validate_session(token) if token else None
        return {
            "auth_required": required,
            "authenticated": bool(user) if required else True,
            "signed_in_user": user,
            "has_users": len(users) > 0,
            "users": users if (not required or user) else [],
            "registration_mode": self.db.get_registration_mode(),
            "email_only_auth": self.db.is_email_only_auth(),
            "authorized_emails": self.db.list_authorized_emails() if (not required or (user and user.get("role") == "admin")) else [],
            "plan": self.db.get_plan_state(),
        }

    def start(self, host: str = "127.0.0.1", port: int = 0) -> int:
        """Start the local HTTP server on loopback and return the bound port."""
        bind_host = (host or "127.0.0.1").strip()
        if bind_host not in ("127.0.0.1", "localhost", "::1"):
            logger.warning("Restricting server bind host %s to 127.0.0.1 for local-first safety.", bind_host)
            bind_host = "127.0.0.1"

        static_dir = Path(get_resource_path("src/web/static"))
        server_ref = self

        class RequestHandler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format, *args):
                return

            def _timing_headers(self, start_t: float | None) -> dict[str, str]:
                if start_t is None:
                    return {}
                dur_ms = (time.perf_counter() - start_t) * 1000.0
                return {
                    "X-Response-Time-Ms": f"{dur_ms:.2f}",
                    "Server-Timing": f"app;dur={dur_ms:.2f}",
                }

            def _send_bytes(
                self,
                code: int,
                content_type: str,
                data: bytes,
                extra_headers: dict | None = None,
                allow_gzip: bool = True,
                cache_control: str = "no-store",
                start_t: float | None = None,
            ):
                body = data
                hdrs: dict[str, str] = {}
                if extra_headers:
                    hdrs.update(extra_headers)
                if allow_gzip and "Content-Encoding" not in hdrs:
                    body, is_gz = maybe_gzip(data, content_type, self.headers)
                    if is_gz:
                        hdrs["Content-Encoding"] = "gzip"
                        hdrs["Vary"] = "Accept-Encoding"
                hdrs.update(self._timing_headers(start_t))
                self.send_response(code)
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", cache_control)
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("X-Frame-Options", "SAMEORIGIN")
                self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
                self.send_header("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
                for hk, hv in hdrs.items():
                    self.send_header(hk, hv)
                self.end_headers()
                self.wfile.write(body)

            def _send_json(self, code: int, payload: dict, extra_headers: dict | None = None, start_t: float | None = None):
                raw = json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8")
                self._send_bytes(code, "application/json; charset=utf-8", raw, extra_headers=extra_headers, start_t=start_t)

            def _serve_file(
                self,
                file_path: Path,
                default_type: str,
                start_t: float | None = None,
                cache_control: str = "no-cache",
                extra_headers: dict | None = None,
            ):
                entry = server_ref._static_cache.get(file_path, default_type)
                if entry is None:
                    self._send_json(404, {"error": f"Static asset not found: {file_path.name}"}, start_t=start_t)
                    return
                etag = entry["etag"]
                if_none = (self.headers.get("If-None-Match") or "").strip()
                if if_none and etag_matches(if_none, etag):
                    self.send_response(304)
                    self.send_header("ETag", etag)
                    self.send_header("Cache-Control", cache_control)
                    self.send_header("X-Content-Type-Options", "nosniff")
                    self.send_header("X-Frame-Options", "SAMEORIGIN")
                    self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
                    self.send_header("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
                    if extra_headers:
                        for hk, hv in extra_headers.items():
                            self.send_header(hk, hv)
                    for hk, hv in self._timing_headers(start_t).items():
                        self.send_header(hk, hv)
                    self.end_headers()
                    return
                use_gz = bool(entry["gz"]) and accepts_gzip(self.headers)
                payload = entry["gz"] if use_gz else entry["raw"]
                extra = {"ETag": etag, "Vary": "Accept-Encoding"}
                if extra_headers:
                    extra.update(extra_headers)
                if use_gz:
                    extra["Content-Encoding"] = "gzip"
                self._send_bytes(
                    200,
                    entry["content_type"],
                    payload,
                    extra_headers=extra,
                    allow_gzip=False,
                    cache_control=cache_control,
                    start_t=start_t,
                )

            def do_OPTIONS(self):
                self.send_response(204)
                self.send_header("Allow", "GET, POST, OPTIONS")
                self.end_headers()

            def do_GET(self):
                t0 = time.perf_counter()
                parsed = urllib.parse.urlparse(self.path)
                path = parsed.path
                query = urllib.parse.parse_qs(parsed.query)
                sess_tok = server_ref._extract_session_token(self.headers)
                auth_info = server_ref._auth_state(sess_tok)
                signed_user = auth_info.get("signed_in_user")

                try:
                    if path in ("/", "/index.html"):
                        spa_csp = (
                            "default-src 'self'; "
                            "script-src 'self'; "
                            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
                            "font-src 'self' https://fonts.gstatic.com; "
                            "img-src 'self' data: https:; "
                            "frame-src 'self' data: blob:; "
                            "connect-src 'self'; "
                            "object-src 'none'; "
                            "base-uri 'self'; "
                            "form-action 'self'"
                        )
                        self._serve_file(
                            static_dir / "index.html",
                            "text/html; charset=utf-8",
                            start_t=t0,
                            extra_headers={"Content-Security-Policy": spa_csp},
                        )
                    elif path == "/styles.css":
                        self._serve_file(static_dir / "styles.css", "text/css; charset=utf-8", start_t=t0)
                    elif path == "/i18n.js":
                        self._serve_file(static_dir / "i18n.js", "application/javascript; charset=utf-8", start_t=t0)
                    elif path == "/world_dots.js":
                        self._serve_file(static_dir / "world_dots.js", "application/javascript; charset=utf-8", start_t=t0)
                    elif path == "/app.js":
                        self._serve_file(static_dir / "app.js", "application/javascript; charset=utf-8", start_t=t0)
                    elif path in (
                        "/fonts/Outfit-300.ttf",
                        "/fonts/Outfit-400.ttf",
                        "/fonts/Outfit-700.ttf",
                        "/fonts/Outfit-800.ttf",
                    ):
                        font_name = path.rsplit("/", 1)[-1]
                        self._serve_file(
                            Path(get_resource_path(f"assets/fonts/{font_name}")),
                            "font/ttf",
                            start_t=t0,
                            cache_control="public, max-age=86400",
                        )
                    elif path == "/map-viewer":
                        viewer_path = Path(get_resource_path("assets/map_viewer/index.html"))
                        self._serve_file(viewer_path, "text/html; charset=utf-8", start_t=t0)
                    elif path == "/api/auth/status":
                        self._send_json(200, auth_info, start_t=t0)
                    elif path == "/api/bootstrap":
                        self._send_json(200, server_ref.get_bootstrap(token=sess_tok), start_t=t0)
                    elif path == "/api/brand-logo":
                        logo_p = Path(get_resource_path("assets/brand/findix365-logo.png"))
                        self._serve_file(logo_p, "image/png", start_t=t0, cache_control="private, max-age=300")
                    elif path.startswith("/api/integration-logo/"):
                        raw_name = path[len("/api/integration-logo/"):]
                        m_logo = re.fullmatch(r"([a-z0-9_]{1,32})\.png", raw_name)
                        if not m_logo:
                            self._send_json(400, {"error": "Invalid integration logo id"}, start_t=t0)
                            return
                        int_logo_p = Path(get_resource_path(f"assets/integrations/{m_logo.group(1)}.png"))
                        if not int_logo_p.is_file():
                            self._send_json(404, {"error": "Integration logo not found"}, start_t=t0)
                            return
                        self._serve_file(int_logo_p, "image/png", start_t=t0, cache_control="private, max-age=3600")
                    elif path == "/api/brand-banner":
                        theme = query.get("theme", ["light"])[0]
                        fname = "findix365-logo-dark.png" if theme == "dark" else "findix365-logo-light.png"
                        self._serve_file(
                            Path(get_resource_path(f"assets/brand/{fname}")),
                            "image/png",
                            start_t=t0,
                            cache_control="private, max-age=300",
                        )
                    elif path == "/favicon.ico":
                        ico_p = Path(get_resource_path("assets/brand/findix365-v60.ico"))
                        if not ico_p.is_file():
                            ico_p = Path(get_resource_path("assets/brand/findix365.ico"))
                        if ico_p.is_file():
                            self._serve_file(ico_p, "image/x-icon", start_t=t0, cache_control="private, max-age=300")
                        else:
                            data, ctype, etag = server_ref.get_company_logo_entry(None)
                            self._send_bytes(200, ctype, data, {"ETag": etag}, cache_control="private, max-age=300", start_t=t0)
                    elif path == "/api/company-logo":
                        comp = query.get("company", [None])[0]
                        data, ctype, etag = server_ref.get_company_logo_entry(comp)
                        csp_hdrs = {
                            "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
                            "ETag": etag,
                        }
                        if etag_matches(self.headers.get("If-None-Match", ""), etag):
                            self.send_response(304)
                            self.send_header("ETag", etag)
                            self.send_header("Cache-Control", "private, max-age=300")
                            self.end_headers()
                            return
                        self._send_bytes(
                            200,
                            ctype,
                            data,
                            csp_hdrs,
                            cache_control="private, max-age=300",
                            start_t=t0,
                        )
                    elif path.startswith("/api/") and auth_info["auth_required"] and not auth_info["signed_in_user"]:
                        self._send_json(401, {"error": "Operator authentication required.", "auth_required": True}, start_t=t0)
                    elif path == "/api/db/health":
                        force = query.get("fresh", ["0"])[0] == "1"
                        self._send_json(200, server_ref._get_db_health_cached(force=force), start_t=t0)
                    elif path == "/api/leads":
                        self._send_json(200, {"leads": server_ref.db.get_leads()}, start_t=t0)
                    elif path == "/api/leads/search":
                        q_str = query.get("q", [""])[0]
                        self._send_json(200, {"leads": server_ref.db.search_leads_fts(q_str)}, start_t=t0)
                    elif path == "/api/db/backups":
                        self._send_json(200, {"backups": server_ref.db.list_rolling_backups()}, start_t=t0)
                    elif path == "/api/worktime/me":
                        uname = (signed_user or {}).get("username") or "operator"
                        self._send_json(200, server_ref.db.get_my_worktime(uname), start_t=t0)
                    elif path == "/api/worktime/admin":
                        if auth_info["auth_required"] and (not signed_user or signed_user.get("role") != "admin"):
                            self._send_json(403, {"error": "Admin privileges required."}, start_t=t0)
                        else:
                            dkey = (query.get("date", [""])[0] or "").strip()
                            self._send_json(200, server_ref.db.get_admin_worktime_overview(dkey), start_t=t0)
                    elif path == "/api/assistant/state":
                        self._send_json(
                            200,
                            {
                                "config": server_ref.assistant.get_public_config(),
                                "usage": server_ref.assistant.get_usage_stats(),
                                "documents": server_ref.assistant.list_documents(),
                                "actions": server_ref.assistant.list_actions(25),
                            },
                            start_t=t0,
                        )
                    elif path == "/api/seo/sites":
                        self._send_json(200, {"sites": server_ref.seo_tracker.list_sites()}, start_t=t0)
                    elif path == "/api/seo/sites/history":
                        sid = app_config._safe_int(query.get("site_id", [0])[0], 0)
                        self._send_json(200, {"history": server_ref.seo_tracker.get_history(sid, limit=25)}, start_t=t0)
                    elif path == "/api/gsc/summary":
                        prop_q = query.get("property_url", [""])[0]
                        self._send_json(200, get_gsc_dashboard_summary(server_ref.db, property_url=prop_q), start_t=t0)
                    elif path == "/api/gsc/export.csv":
                        prop_q = query.get("property_url", [""])[0]
                        raw_csv = export_gsc_csv(server_ref.db, property_url=prop_q).encode("utf-8-sig")
                        self._send_bytes(
                            200, "text/csv; charset=utf-8", raw_csv,
                            {"Content-Disposition": 'attachment; filename="findix365_gsc_report.csv"'},
                            start_t=t0,
                        )
                    elif path == "/api/keywords/plans":
                        self._send_json(200, {"plans": list_keyword_plans(server_ref.db, limit=30)}, start_t=t0)
                    elif path == "/api/keywords/export.csv":
                        pid = app_config._safe_int(query.get("plan_id", [0])[0], 0) or None
                        raw_csv = export_keyword_plan_csv(server_ref.db, plan_id=pid).encode("utf-8-sig")
                        self._send_bytes(
                            200, "text/csv; charset=utf-8", raw_csv,
                            {"Content-Disposition": 'attachment; filename="findix365_keyword_plan.csv"'},
                            start_t=t0,
                        )
                    elif path == "/api/leads/timeline":
                        bname = query.get("business_name", [""])[0]
                        self._send_json(200, {"timeline": server_ref.db.get_timeline(bname)}, start_t=t0)
                    elif path == "/api/tasks":
                        status_f = query.get("status", ["All"])[0]
                        self._send_json(
                            200,
                            {
                                "tasks": server_ref.db.get_tasks(status_f),
                                "task_links": server_ref.db.get_task_links(),
                                "open_count": server_ref.db.open_task_count(),
                            },
                            start_t=t0,
                        )
                    elif path == "/api/tasks/reminders":
                        self._send_json(
                            200,
                            {"reminders": server_ref.db.get_due_reminders()},
                            start_t=t0,
                        )
                    elif path == "/api/tasks/export.ics":
                        only_id = query.get("id", [""])[0].strip()
                        all_t = server_ref.db.get_tasks("All")
                        if only_id.isdigit():
                            all_t = [t for t in all_t if int(t.get("id") or 0) == int(only_id)]
                        ics_bytes = _build_tasks_ics(all_t).encode("utf-8")
                        fname = f"findix365_event_{only_id}.ics" if only_id.isdigit() else "findix365_calendar.ics"
                        self._send_bytes(
                            200, "text/calendar; charset=utf-8", ics_bytes,
                            {"Content-Disposition": f'attachment; filename="{fname}"'},
                            start_t=t0,
                        )
                    elif path == "/api/scrape/status":
                        self._send_json(200, server_ref.get_scrape_status())
                    elif path == "/api/mail/bulk-status":
                        with server_ref._lock:
                            self._send_json(200, dict(server_ref._bulk_mail_state))
                    elif path == "/api/mail/queue/status":
                        self._send_json(200, server_ref.outbox.get_status())
                    elif path == "/api/mail/queue/next-manual":
                        raw_id = query.get("item_id", [None])[0] or query.get("id", [None])[0]
                        item_id = int(raw_id) if raw_id and raw_id.isdigit() else None
                        prof = app_config.active_profile()
                        preview = server_ref.outbox.prepare_item_preview(
                            item_id=item_id,
                            logo_data_uri=server_ref._preview_logo_data_uri(prof),
                        )
                        if not preview:
                            self._send_json(200, {"item": None})
                        else:
                            self._send_json(200, {"item": preview})
                    elif path == "/api/mail/queue/eml":
                        raw_id = query.get("item_id", [None])[0] or query.get("id", [None])[0]
                        item_id = int(raw_id) if raw_id and raw_id.isdigit() else None
                        res = server_ref.outbox.build_eml_draft_bytes(item_id=item_id)
                        if not res:
                            self._send_json(404, {"error": "No pending queue item found for .eml export."})
                            return
                        fname, eml_bytes = res
                        self._send_bytes(
                            200,
                            "message/rfc822",
                            eml_bytes,
                            {"Content-Disposition": f'attachment; filename="{fname}"'},
                        )
                    elif path == "/api/imap/status":
                        self._send_json(200, imap_service.get_status())
                    elif path == "/api/competitors/status":
                        with server_ref._lock:
                            self._send_json(200, dict(server_ref._competitor_state))
                    elif path == "/api/competitors/pdf-download":
                        code, payload_or_bytes, fname = server_ref._build_competitor_pdf_download()
                        if code != 200:
                            self._send_json(code, payload_or_bytes)
                        else:
                            self._send_bytes(
                                200,
                                "application/pdf",
                                payload_or_bytes,
                                {"Content-Disposition": f'attachment; filename="{fname}"'},
                            )
                    elif path in ("/api/map/state.geojson", "/api/state.geojson"):
                        mode = query.get("mode", [None])[0]
                        payload = server_ref._build_map_state(mode=mode)
                        self._send_json(200, payload)
                    elif path == "/api/auth/allowlist":
                        if auth_info["auth_required"] and (not signed_user or signed_user.get("role") != "admin"):
                            self._send_json(403, {"error": "Admin privileges required."})
                        else:
                            self._send_json(200, {
                                "email_only_auth": server_ref.db.is_email_only_auth(),
                                "authorized_emails": server_ref.db.list_authorized_emails(),
                            }, start_t=t0)
                    elif path == "/api/export/crm.xlsx":
                        grp = (query.get("group", [""])[0] or "").strip()
                        code, data_or_err = server_ref._export_crm_excel_bytes(group_filter=grp)
                        if code != 200:
                            self._send_json(code, data_or_err)
                        else:
                            self._send_bytes(
                                200,
                                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                                data_or_err,
                                {"Content-Disposition": 'attachment; filename="findix365_crm_leads.xlsx"'},
                            )
                    elif path == "/api/export/crm.csv":
                        grp = (query.get("group", [""])[0] or "").strip()
                        code, data_or_err = server_ref._export_crm_csv_bytes(group_filter=grp)
                        if code != 200:
                            self._send_json(code, data_or_err)
                        else:
                            self._send_bytes(
                                200,
                                "text/csv; charset=utf-8",
                                data_or_err,
                                {"Content-Disposition": 'attachment; filename="findix365_crm_leads.csv"'},
                            )
                    elif path == "/api/export/crm.json":
                        code, data_or_err = server_ref._export_crm_json_bytes()
                        if code != 200:
                            self._send_json(code, data_or_err)
                        else:
                            self._send_bytes(
                                200,
                                "application/json; charset=utf-8",
                                data_or_err,
                                {"Content-Disposition": 'attachment; filename="findix365_crm_snapshot.json"'},
                            )
                    elif path == "/api/export/contacts.vcf":
                        code, data_or_err = server_ref._export_contacts_vcf_bytes()
                        if code != 200:
                            self._send_json(code, data_or_err)
                        else:
                            self._send_bytes(
                                200,
                                "text/vcard; charset=utf-8",
                                data_or_err,
                                {"Content-Disposition": 'attachment; filename="findix365_contacts.vcf"'},
                            )
                    elif path == "/api/export/database.db":
                        if auth_info["auth_required"] and (not signed_user or signed_user.get("role") != "admin"):
                            self._send_json(403, {"error": "Admin role required to export the full database backup."})
                            return
                        code, data_or_err = server_ref._export_database_backup_bytes()
                        if code != 200:
                            self._send_json(code, data_or_err)
                        else:
                            self._send_bytes(
                                200,
                                "application/x-sqlite3",
                                data_or_err,
                                {"Content-Disposition": f'attachment; filename="findix365_backup_{datetime.now().strftime("%Y%m%d")}.db"'},
                            )
                    elif path == "/api/export/ads.csv":
                        code, data_or_err = server_ref._export_ads_csv_bytes()
                        if code != 200:
                            self._send_json(code, data_or_err)
                        else:
                            self._send_bytes(
                                200,
                                "text/csv; charset=utf-8",
                                data_or_err,
                                {"Content-Disposition": 'attachment; filename="findix365_audience_emails.csv"'},
                            )
                    elif path == "/api/cache/stats":
                        self._send_json(200, maps_cache.stats(), start_t=t0)
                    elif path == "/api/system/performance":
                        self._send_json(200, server_ref.get_performance_stats(), start_t=t0)
                    elif path == "/api/ui/prefs":
                        self._send_json(200, server_ref._ui_prefs(), start_t=t0)
                    elif path == "/api/mail/presets":
                        self._send_bytes(200, "application/json; charset=utf-8", server_ref._presets_json_bytes, start_t=t0)
                    elif path == "/api/integrations/catalog":
                        self._send_bytes(200, "application/json; charset=utf-8", server_ref._catalog_json_bytes, start_t=t0)
                    elif path == "/api/integrations/statuses":
                        self._send_json(200, server_ref._integration_statuses(), start_t=t0)
                    elif path == "/api/quotes":
                        self._send_json(200, {"quotes": server_ref.db.list_quotes()}, start_t=t0)
                    elif path == "/api/erp/summary":
                        self._send_json(200, server_ref.erp.get_summary(), start_t=t0)
                    elif path == "/api/erp/export/finance.csv":
                        csv_bytes = server_ref.erp.export_finance_csv()
                        self._send_bytes(
                            200,
                            "text/csv; charset=utf-8",
                            csv_bytes,
                            {"Content-Disposition": 'attachment; filename="findix365_finance_ledger.csv"'},
                            start_t=t0,
                        )
                    elif path == "/api/erp/export/finance.xlsx":
                        xlsx_bytes = server_ref.erp.export_finance_xlsx()
                        self._send_bytes(
                            200,
                            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                            xlsx_bytes,
                            {"Content-Disposition": 'attachment; filename="findix365_finance_ledger.xlsx"'},
                            start_t=t0,
                        )
                    elif path == "/api/erp/ocr/engines":
                        self._send_json(200, server_ref.invoice_ocr.get_capabilities(), start_t=t0)
                    elif path == "/api/erp/ocr/documents":
                        st = (query.get("status", [""])[0] or "").strip()
                        dt = (query.get("doc_type", [""])[0] or "").strip()
                        srch = (query.get("q", [""])[0] or "").strip()
                        did = app_config._safe_int(query.get("id", [0])[0], 0)
                        if did:
                            doc = server_ref.invoice_ocr.repo.get_document(did, include_raw=True)
                            if not doc:
                                self._send_json(404, {"ok": False, "error": "Document not found."})
                            else:
                                self._send_json(200, {"ok": True, "document": doc}, start_t=t0)
                        else:
                            self._send_json(200, server_ref.invoice_ocr.list_state(status=st, doc_type=dt, search=srch), start_t=t0)
                    elif path == "/api/erp/ocr/jobs":
                        jid = (query.get("job_id", [""])[0] or "").strip()
                        job = server_ref.invoice_ocr.get_job_status(jid)
                        if not job:
                            self._send_json(404, {"ok": False, "error": "Job not found."})
                        else:
                            self._send_json(200, {"ok": True, "job": job}, start_t=t0)
                    elif path == "/api/erp/ocr/image":
                        did = app_config._safe_int(query.get("id", [0])[0], 0)
                        variant = (query.get("variant", ["proc"])[0] or "proc").strip().lower()
                        resolved = server_ref.invoice_ocr.resolve_stored_file(did, variant=variant)
                        if not resolved:
                            self._send_json(404, {"ok": False, "error": "Scan image not found."})
                        else:
                            fpath, fmime = resolved
                            self._send_bytes(
                                200,
                                fmime,
                                fpath.read_bytes(),
                                {"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=300"},
                                start_t=t0,
                            )
                    elif path == "/api/erp/ocr/export.csv":
                        self._send_bytes(
                            200,
                            "text/csv; charset=utf-8",
                            server_ref.invoice_ocr.export_csv(),
                            {"Content-Disposition": 'attachment; filename="findix365_taranan_faturalar.csv"'},
                            start_t=t0,
                        )
                    elif path == "/api/erp/ocr/export.xlsx":
                        self._send_bytes(
                            200,
                            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                            server_ref.invoice_ocr.export_xlsx(),
                            {"Content-Disposition": 'attachment; filename="findix365_taranan_faturalar.xlsx"'},
                            start_t=t0,
                        )
                    elif path == "/api/quotes/pdf":
                        qid = app_config._safe_int(query.get("id", [0])[0], 0)
                        q = server_ref.db.get_quote(qid)
                        if not q:
                            self._send_json(404, {"error": "Quote not found."})
                            return
                        prof = app_config.COMPANY_PROFILES.get(q.get("company") or "") or app_config.active_profile()
                        out_dir = Path(get_data_path("exports"))
                        out_dir.mkdir(parents=True, exist_ok=True)
                        safe_no = re.sub(r"[^A-Za-z0-9_-]+", "_", q["quote_no"])
                        out_path = out_dir / f"teklif_{safe_no}.pdf"
                        ok_pdf = generate_quote_pdf(q, prof, str(out_path))
                        if not ok_pdf:
                            self._send_json(500, {"error": "Failed to generate quote PDF."})
                            return
                        self._send_bytes(
                            200,
                            "application/pdf",
                            out_path.read_bytes(),
                            {"Content-Disposition": f'attachment; filename="teklif_{safe_no}.pdf"'},
                        )
                    elif path == "/api/team/state":
                        ch = query.get("channel", ["general"])[0]
                        ensure = not server_ref.db.get_team_channels()
                        self._send_json(200, server_ref._team_state(channel_slug=ch, ensure_groups=ensure), start_t=t0)
                    elif path == "/api/team/messages":
                        ch = query.get("channel", ["general"])[0]
                        lim = app_config._safe_int(query.get("limit", [120])[0], 120)
                        self._send_json(200, {"channel": ch, "messages": server_ref.db.get_team_messages(ch, limit=lim)}, start_t=t0)
                    elif path == "/api/team/health":
                        rep = run_channel_health_check(server_ref.db)
                        self._send_json(200, {"ok": rep["ok"], "report": rep, "team": server_ref._team_state()}, start_t=t0)
                    elif path == "/api/inventory/state":
                        self._send_json(200, server_ref._inventory_state(), start_t=t0)
                    elif path == "/api/export/inventory.csv":
                        code, data_or_err = server_ref._export_inventory_csv_bytes()
                        if code != 200:
                            self._send_json(code, data_or_err)
                        else:
                            self._send_bytes(
                                200,
                                "text/csv; charset=utf-8",
                                data_or_err,
                                {"Content-Disposition": 'attachment; filename="findix365_inventory.csv"'},
                            )
                    elif path == "/api/export/inventory.xlsx":
                        code, data_or_err = server_ref._export_inventory_excel_bytes()
                        if code != 200:
                            self._send_json(code, data_or_err)
                        else:
                            self._send_bytes(
                                200,
                                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                                data_or_err,
                                {"Content-Disposition": 'attachment; filename="findix365_inventory.xlsx"'},
                            )
                    elif path == "/api/export/stock-movements.csv":
                        code, data_or_err = server_ref._export_stock_movements_csv_bytes()
                        if code != 200:
                            self._send_json(code, data_or_err)
                        else:
                            self._send_bytes(
                                200,
                                "text/csv; charset=utf-8",
                                data_or_err,
                                {"Content-Disposition": 'attachment; filename="findix365_stock_movements.csv"'},
                            )
                    elif path == "/api/export/logo-items.xml":
                        code, data_or_err = server_ref._export_logo_xml_bytes()
                        if code != 200:
                            self._send_json(code, data_or_err)
                        else:
                            self._send_bytes(
                                200,
                                "application/xml; charset=utf-8",
                                data_or_err,
                                {"Content-Disposition": 'attachment; filename="findix365_logo_items.xml"'},
                            )
                    else:
                        self._send_json(404, {"error": f"Unknown GET endpoint: {path}"})
                except Exception as exc:
                    logger.error("GET %s failed: %s", path, exc, exc_info=True)
                    self._send_json(500, {"error": "Internal server error."})

            def _check_same_origin_post(self, path: str, content_length: int) -> tuple[bool, int, str]:
                if path == "/api/webhooks/channel-order":
                    return True, 200, ""
                allowed_hosts = ("127.0.0.1", "localhost", "::1")
                sec_fetch = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
                if sec_fetch == "cross-site":
                    return False, 403, "Cross-origin POST requests are forbidden."
                raw_origin = self.headers.get("Origin")
                if raw_origin is not None:
                    orig = raw_origin.strip()
                    if not orig or orig.lower() == "null":
                        return False, 403, "Cross-origin POST requests are forbidden."
                    p_orig = urllib.parse.urlparse(orig)
                    if p_orig.scheme.lower() not in ("http", "https") or (p_orig.hostname or "").lower() not in allowed_hosts:
                        return False, 403, "Cross-origin POST requests are forbidden."
                else:
                    raw_ref = self.headers.get("Referer")
                    if raw_ref is not None:
                        ref = raw_ref.strip()
                        p_ref = urllib.parse.urlparse(ref)
                        if p_ref.scheme.lower() not in ("http", "https") or (p_ref.hostname or "").lower() not in allowed_hosts:
                            return False, 403, "Cross-origin POST requests are forbidden."
                if content_length > 0:
                    ctype = (self.headers.get("Content-Type") or "").strip().lower()
                    if not ctype.startswith("application/json"):
                        return False, 403, "POST requests must use Content-Type: application/json."
                return True, 200, ""

            def do_POST(self):
                parsed = urllib.parse.urlparse(self.path)
                path = parsed.path
                sess_tok = server_ref._extract_session_token(self.headers)
                try:
                    length = int(self.headers.get("Content-Length", "0") or 0)
                    max_len = 18 * 1024 * 1024 if path == "/api/erp/ocr/scan" else 6 * 1024 * 1024
                    if length > max_len:
                        mb = max_len // (1024 * 1024)
                        self._send_json(413, {"error": f"Request body exceeds {mb} MB limit."})
                        return
                    csrf_ok, csrf_code, csrf_err = self._check_same_origin_post(path, length)
                    if not csrf_ok:
                        self._send_json(csrf_code, {"error": csrf_err})
                        return
                    raw_body = self.rfile.read(length) if length > 0 else b"{}"
                    body = json.loads(raw_body.decode("utf-8")) if raw_body.strip() else {}
                    if not isinstance(body, dict):
                        self._send_json(400, {"error": "JSON body must be an object."})
                        return
                except Exception as exc:
                    self._send_json(400, {"error": f"Invalid JSON payload: {exc}"})
                    return

                try:
                    if path == "/api/webhooks/channel-order":
                        hdr_tok = (self.headers.get("X-Findix-Token") or "").strip()
                        if not hdr_tok:
                            auth_hdr = (self.headers.get("Authorization") or "").strip()
                            if auth_hdr.lower().startswith("bearer "):
                                hdr_tok = auth_hdr[7:].strip()
                        tok = hdr_tok or str(body.get("token") or "").strip()
                        w_code, w_res = server_ref._handle_channel_order_webhook(tok, body)
                        if w_code == 200:
                            server_ref._ttl_cache.invalidate("db_health")
                        self._send_json(w_code, w_res)
                        return

                    auth_info = server_ref._auth_state(sess_tok)
                    signed_user = auth_info.get("signed_in_user")
                    public_post = path in (
                        "/api/auth/login",
                        "/api/auth/register",
                        "/api/auth/logout",
                        "/api/auth/email/request-code",
                        "/api/auth/email/verify-code",
                    )
                    if not public_post and auth_info["auth_required"] and not signed_user:
                        self._send_json(401, {"error": "Operator authentication required.", "auth_required": True})
                        return
                    if path == "/api/auth/email/request-code":
                        raw_em = str(body.get("email") or "").strip().lower()
                        ok, msg, code = server_ref.db.create_email_verification_code(raw_em)
                        if not ok or not code:
                            status_c = 429 if msg.startswith("COOLDOWN:") else (403 if msg.startswith("UNAUTHORIZED_EMAIL:") else 400)
                            self._send_json(status_c, {"ok": False, "error": msg})
                            return
                        prof = app_config.active_profile()
                        sent_ok, sent_msg = send_verification_code_email(
                            to_email=raw_em,
                            code=code,
                            company_name=prof.get("display_name") or app_config.ACTIVE_COMPANY,
                            profile=prof,
                        )
                        if sent_ok:
                            self._send_json(200, {"ok": True, "smtp_sent": True, "message": sent_msg})
                        else:
                            self._send_json(200, {"ok": False, "smtp_sent": False, "code": "SMTP_NOT_READY", "error": sent_msg, "message": sent_msg})
                        return
                    if path == "/api/auth/email/verify-code":
                        ok, msg, usr = server_ref.db.verify_email_code(
                            email=str(body.get("email") or ""),
                            code=str(body.get("code") or ""),
                            new_password=str(body.get("password") or ""),
                        )
                        if not ok or not usr:
                            self._send_json(401, {"ok": False, "error": msg})
                            return
                        provision_auto_groups(server_ref.db)
                        new_tok = server_ref.db.create_session(usr["username"])
                        self._send_json(
                            200,
                            {"ok": True, "message": msg, "user": usr, "bootstrap": server_ref.get_bootstrap(token=new_tok)},
                            extra_headers={"Set-Cookie": f"findix365_session={new_tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000"},
                        )
                        return
                    if path == "/api/auth/login":
                        uname_key = str(body.get("username") or "").strip().lower()
                        now_ts = time.time()
                        with server_ref._lock:
                            hist = [t for t in server_ref._login_attempts.get(uname_key, []) if now_ts - t < 60.0]
                            if len(hist) >= 5:
                                self._send_json(429, {"ok": False, "error": "Too many failed login attempts. Wait 60 seconds and try again."})
                                return
                        ok, user = server_ref.db.authenticate_user(body.get("username", ""), body.get("password", ""))
                        if not ok or not user:
                            with server_ref._lock:
                                hist.append(now_ts)
                                server_ref._login_attempts[uname_key] = hist
                            self._send_json(401, {"ok": False, "error": "Invalid username or password."})
                            return
                        with server_ref._lock:
                            server_ref._login_attempts.pop(uname_key, None)
                        new_tok = server_ref.db.create_session(user["username"])
                        self._send_json(
                            200,
                            {"ok": True, "user": user, "bootstrap": server_ref.get_bootstrap(token=new_tok)},
                            extra_headers={"Set-Cookie": f"findix365_session={new_tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000"},
                        )
                        return
                    if path == "/api/auth/register":
                        if server_ref.db.is_email_only_auth():
                            if not signed_user or signed_user.get("role") != "admin":
                                self._send_json(403, {"ok": False, "error": "Admin email-verification mode is active. Sign in with an authorized email and 6-digit code."})
                                return
                        reg_mode = server_ref.db.get_registration_mode()
                        if auth_info["has_users"] and (auth_info["auth_required"] or reg_mode == "admin_only"):
                            if not signed_user or signed_user.get("role") != "admin":
                                self._send_json(403, {"ok": False, "error": "Only admin operators can add new users under the current registration policy."})
                                return
                        req_role = str(body.get("role") or "member").strip().lower()
                        can_assign_admin = (not auth_info["has_users"]) or bool(signed_user and signed_user.get("role") == "admin")
                        if req_role == "admin" and not can_assign_admin:
                            safe_role = "member"
                        else:
                            safe_role = req_role if req_role in ("admin", "member") else "member"
                        ok, msg, usr = server_ref.db.create_user(
                            username=body.get("username", ""),
                            password=body.get("password", ""),
                            display_name=body.get("display_name", ""),
                            email=body.get("email", ""),
                            role=safe_role,
                            phone=body.get("phone", ""),
                            department=body.get("department", "General"),
                        )
                        if not ok or not usr:
                            if msg.startswith("SEAT_LIMIT_REACHED:"):
                                plan = server_ref.db.get_plan_state()
                                self._send_json(402, {
                                    "ok": False,
                                    "code": "SEAT_LIMIT_REACHED",
                                    "error": f"Free plan limit reached ({plan['seats_used']}/{plan['seat_limit']} active seats). Upgrade to Pro to add more employees.",
                                    "plan": plan,
                                })
                                return
                            self._send_json(400, {"ok": False, "error": msg})
                            return
                        provision_auto_groups(server_ref.db)
                        # Preserve an already signed-in admin session instead of switching to the new member
                        if signed_user:
                            self._send_json(
                                200,
                                {"ok": True, "message": msg, "user": usr, "bootstrap": server_ref.get_bootstrap(token=sess_tok)},
                            )
                        else:
                            new_tok = server_ref.db.create_session(usr["username"])
                            self._send_json(
                                200,
                                {"ok": True, "message": msg, "user": usr, "bootstrap": server_ref.get_bootstrap(token=new_tok)},
                                extra_headers={"Set-Cookie": f"findix365_session={new_tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000"},
                            )
                        return
                    if path == "/api/auth/change-password":
                        op_uname = (signed_user or {}).get("username", "")
                        uname = (body.get("username") or op_uname or "").strip()
                        if not uname:
                            self._send_json(400, {"ok": False, "error": "Username is required."})
                            return
                        if signed_user and signed_user.get("role") != "admin" and uname.lower() != op_uname.lower():
                            self._send_json(403, {"ok": False, "error": "Only admin operators can change another operator's password."})
                            return
                        ok, msg = server_ref.db.change_user_password(uname, body.get("old_password", ""), body.get("new_password", ""))
                        if not ok:
                            self._send_json(400, {"ok": False, "message": msg, "error": msg})
                            return
                        extra_hdrs = None
                        active_tok = sess_tok
                        if signed_user and uname.lower() == op_uname.lower():
                            active_tok = server_ref.db.create_session(op_uname)
                            extra_hdrs = {"Set-Cookie": f"findix365_session={active_tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000"}
                        self._send_json(200, {"ok": True, "message": msg, "auth": server_ref._auth_state(active_tok)}, extra_headers=extra_hdrs)
                        return
                    if path == "/api/auth/logout":
                        server_ref.db.revoke_session(sess_tok)
                        self._send_json(
                            200,
                            {"ok": True, "bootstrap": server_ref.get_bootstrap(token="")},
                            extra_headers={"Set-Cookie": "findix365_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"},
                        )
                        return

                    t_post = time.perf_counter()
                    status_code, resp = server_ref.handle_post(
                        path,
                        body,
                        current_user=signed_user,
                        session_token=sess_tok,
                    )
                    if status_code == 200 and path not in ("/api/ui/prefs", "/api/integrations/webhook-test", "/api/mail/preview", "/api/mail/spam-check", "/api/mail/health-check"):
                        server_ref._ttl_cache.invalidate("db_health")
                    if status_code == 200 and path in ("/api/profiles/create", "/api/profiles/save", "/api/team/operators/update", "/api/team/auto-group"):
                        server_ref._auto_groups_ready = False
                    self._send_json(status_code, resp, start_t=t_post)
                except Exception as exc:
                    logger.error("POST %s failed: %s", path, exc, exc_info=True)
                    self._send_json(500, {"error": "Internal server error."})

        self._httpd = FastThreadingHTTPServer((bind_host, int(port)), RequestHandler)
        self.host = bind_host
        self.port = int(self._httpd.server_address[1])
        self.url = f"http://{self.host}:{self.port}/"
        self._thread = threading.Thread(
            target=self._httpd.serve_forever,
            name="Findix365WebServer",
            daemon=True,
        )
        self._thread.start()
        logger.info("Findix365 HTTP server started on %s", self.url)
        return self.port

    def stop(self) -> None:
        """Stop any running background scraper/workers, shut down HTTP server, and close pooled DB connections."""
        self._bulk_mail_stop.set()
        if self._active_scraper is not None:
            try:
                self._active_scraper.stop()
            except Exception:
                pass
        if self._httpd is not None:
            try:
                self._httpd.shutdown()
                self._httpd.server_close()
            except Exception:
                pass
            self._httpd = None
        try:
            self.invoice_ocr.shutdown()
        except Exception:
            pass
        try:
            self.db.close_connections()
        except Exception:
            pass

    def _get_db_health_cached(self, force: bool = False) -> dict:
        return self._ttl_cache.get_or_compute("db_health", 15.0, self.db.get_db_health, force=force)

    def _masked_profiles(self) -> dict[str, dict]:
        masked = {}
        for cname, p in app_config.COMPANY_PROFILES.items():
            copy_p = dict(p)
            has_pw = bool(copy_p.get("smtp_password"))
            copy_p["has_smtp_password"] = has_pw
            copy_p["smtp_password"] = ""
            copy_p["smtp_password_hint"] = _mask_secret(p.get("smtp_password", ""))
            logo_local = (p.get("logo_local") or "").strip()
            has_logo = False
            if logo_local:
                cand = Path(logo_local)
                if not cand.is_absolute():
                    cand = Path(get_data_path(logo_local))
                has_logo = cand.is_file() and cand.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".svg")
            copy_p["has_custom_logo"] = has_logo
            masked[cname] = copy_p
        return masked

    def _masked_api_keys(self) -> dict[str, dict]:
        masked = {}
        for role, info in app_config.API_KEYS.items():
            raw_key = (info.get("key") or "").strip()
            masked[role] = {
                "model": info.get("model", ""),
                "key": "",
                "has_key": bool(raw_key),
                "key_hint": _mask_secret(raw_key),
            }
        return masked

    def _integration_enabled_map(self) -> dict[str, bool]:
        """Return persisted enable/disable state per integration id (defaults to enabled)."""
        raw = self.db.get_setting("integrations_disabled_json", "[]")
        try:
            disabled_list = json.loads(raw) if raw else []
        except Exception:
            disabled_list = []
        disabled = {str(x).strip().lower() for x in disabled_list if str(x).strip()}
        items = get_integrations_catalog().get("items") or []
        return {it["id"]: (it["id"].lower() not in disabled) for it in items}

    def _set_integration_enabled(self, cid: str, enabled: bool) -> dict[str, bool]:
        """Persist enabling/disabling of a catalog integration id in SQLite workspace_settings."""
        cid_clean = str(cid or "").strip().lower()
        raw = self.db.get_setting("integrations_disabled_json", "[]")
        try:
            disabled = {str(x).strip().lower() for x in (json.loads(raw) if raw else []) if str(x).strip()}
        except Exception:
            disabled = set()
        if enabled:
            disabled.discard(cid_clean)
        else:
            disabled.add(cid_clean)
        self.db.set_setting("integrations_disabled_json", json.dumps(sorted(disabled), ensure_ascii=False))
        return self._integration_enabled_map()

    def _integration_statuses(self) -> dict[str, dict]:
        """Return safe masked configuration and enabled status for every catalog integration."""
        prof = app_config.active_profile()
        has_mail = bool((prof.get("smtp_email") or "").strip() and (prof.get("smtp_password") or "").strip())
        smtp_host_low = str(prof.get("smtp_host") or "").lower()
        mail_hint = _mask_secret(str(prof.get("smtp_password") or ""))
        configured_ai_roles = [r for r, v in app_config.API_KEYS.items() if bool((v.get("key") or "").strip())]
        any_ai_key = len(configured_ai_roles) > 0
        role_models = {r: str(v.get("model") or "") for r, v in app_config.API_KEYS.items()}
        seo_model = role_models.get("seo", "")
        enabled_map = self._integration_enabled_map()
        mail_defaults = {
            "zoho_mail": ("smtp.zoho.eu", 465, "imap.zoho.eu"),
            "google_gmail": ("smtp.gmail.com", 587, "imap.gmail.com"),
            "office365": ("smtp.office365.com", 587, "outlook.office365.com"),
        }
        statuses: dict[str, dict] = {}
        cat = get_integrations_catalog().get("items") or []
        for it in cat:
            cid = it["id"]
            is_enabled = bool(enabled_map.get(cid, True))
            if cid in mail_defaults:
                def_smtp, def_port, def_imap = mail_defaults[cid]
                if cid == "zoho_mail":
                    matches = "zoho" in smtp_host_low
                elif cid == "google_gmail":
                    matches = "gmail" in smtp_host_low
                else:
                    matches = any(k in smtp_host_low for k in ("office365", "outlook", "microsoft"))
                ok = has_mail and matches
                statuses[cid] = {
                    "configured": ok,
                    "enabled": is_enabled,
                    "hint": mail_hint if ok else "",
                    "smtp_email": prof.get("smtp_email", "") if matches else "",
                    "smtp_host": prof.get("smtp_host", "") if matches else def_smtp,
                    "smtp_port": prof.get("smtp_port", def_port) if matches else def_port,
                    "imap_host": prof.get("imap_host", "") if matches else def_imap,
                    "preset_defaults": {"smtp_host": def_smtp, "smtp_port": def_port, "imap_host": def_imap},
                }
            elif cid in ("chatgpt", "claude", "gemini", "deepseek", "grok", "perplexity"):
                hint_txt = f"OpenRouter ({', '.join(configured_ai_roles)})" if any_ai_key else ""
                statuses[cid] = {
                    "configured": any_ai_key,
                    "enabled": is_enabled,
                    "hint": hint_txt,
                    "model": seo_model,
                    "role_models": role_models,
                    "configured_roles": configured_ai_roles,
                }
            else:
                m = mask_channel_secret(f"int_{cid}")
                statuses[cid] = {
                    "configured": bool(m.get("has_credentials") or m.get("pixel_id") or m.get("webhook_url_set")),
                    "enabled": is_enabled,
                    "hint": m.get("credential_hint") if m.get("has_credentials") else (m.get("webhook_url_hint") or m.get("pixel_id") or ""),
                    "seller_id": m.get("seller_id", ""),
                    "base_url": m.get("base_url", ""),
                    "pixel_id": m.get("pixel_id", ""),
                    "webhook_url_set": m.get("webhook_url_set", False),
                }
        return statuses

    def _sector_templates_payload(self) -> dict[str, dict]:
        out = {}
        for skey, tpl in SECTOR_TEMPLATES.items():
            out[skey] = {
                "key": skey,
                "label": SECTOR_LABELS.get(skey, skey.replace("_", " ").title()),
                "title": tpl.get("title", ""),
                "intro": tpl.get("intro", ""),
                "bullets": list(tpl.get("bullets", [])),
                "closing": tpl.get("closing", ""),
            }
        return out

    def _inventory_state(self) -> dict:
        """Build inventory items, custom schema, masked channel connectors, and recent movement ledger."""
        raw_channels = self.db.get_sales_channels()
        channels = []
        for ch in raw_channels:
            c_copy = dict(ch)
            raw_wh = str(c_copy.get("webhook_token") or "")
            c_copy["has_webhook_token"] = bool(raw_wh)
            c_copy["webhook_token"] = _mask_secret(raw_wh)
            c_copy.update(mask_channel_secret(ch.get("slug", "")))
            channels.append(c_copy)
        items = self.db.get_inventory_items()
        movements = self.db.get_stock_movements(limit=150)
        low_count = sum(1 for it in items if it.get("low_stock"))
        pending_syncs = sum(int(c.get("pending_syncs") or 0) for c in channels)
        return {
            "custom_fields": self.db.get_inventory_custom_fields(),
            "items": items,
            "channels": channels,
            "movements": movements,
            "summary": {
                "total_skus": len(items),
                "total_units": sum(int(it.get("quantity") or 0) for it in items),
                "low_stock_skus": low_count,
                "active_channels": sum(1 for c in channels if c.get("is_active")),
                "pending_syncs": pending_syncs,
            },
        }

    def _handle_channel_order_webhook(self, token: str, body: dict) -> tuple[int, dict]:
        """Authenticate an external storefront/marketplace webhook and deduct stock atomically."""
        ch = self.db.get_sales_channel_by_token(token)
        if not ch:
            return 401, {"ok": False, "error": "Invalid or missing channel webhook token."}
        if not int(ch.get("auto_deduct", 1) or 0):
            return 200, {"ok": True, "skipped": True, "reason": "auto_deduct disabled on channel", "channel": ch["slug"]}
        order_ref = (body.get("order_ref") or body.get("order_id") or f"WH-{int(time.time())}").strip()
        raw_lines = body.get("items") if isinstance(body.get("items"), list) else None
        if raw_lines is None and body.get("sku"):
            raw_lines = [{"sku": body.get("sku"), "qty": body.get("qty") or body.get("quantity") or 1}]
        if not raw_lines:
            return 400, {"ok": False, "error": "Provide sku or items list with qty."}

        processed: list[dict] = []
        for line in raw_lines:
            sku = str(line.get("sku") or "").strip().upper()
            try:
                q = abs(int(line.get("qty") or line.get("quantity") or 1))
            except (TypeError, ValueError):
                q = 0
            if not sku or q <= 0:
                return 400, {"ok": False, "error": f"Invalid webhook order line: {line}"}
            ok, msg, res = self.db.record_channel_stock_movement(
                sku=sku,
                delta_qty=-q,
                channel_slug=ch["slug"],
                movement_type="WEBSITE_ORDER" if ch.get("channel_type") in ("website", "woocommerce", "shopify") else "TRENDYOL_ORDER",
                order_ref=order_ref,
                operator=f"webhook:{ch['slug']}",
                note=str(body.get("note") or f"External order via {ch['name']}").strip(),
                allow_negative=bool(body.get("allow_negative", False)),
            )
            if not ok:
                return 409, {"ok": False, "error": msg, "partial": processed}
            processed.append(res)
        return 200, {"ok": True, "channel": ch["slug"], "order_ref": order_ref, "processed": len(processed), "inventory": self._inventory_state()}

    def _export_inventory_csv_bytes(self) -> tuple[int, bytes | dict]:
        items = self.db.get_inventory_items()
        cfields = self.db.get_inventory_custom_fields()
        out_dir = Path(get_data_path("exports"))
        out_dir.mkdir(parents=True, exist_ok=True)
        temp_path = out_dir / f"inventory_{int(time.time() * 1000)}.csv"
        headers = ["SKU", "Barcode", "Name", "Category", "Warehouse", "Quantity", "Unit", "Cost Price", "Sale Price", "List Price", "Logo Code"] + [f["label"] for f in cfields]
        rows = [
            [
                it.get("sku", ""), it.get("barcode", ""), it.get("name", ""), it.get("category", ""),
                it.get("warehouse", ""), it.get("quantity", 0), it.get("unit", "PCS"),
                it.get("cost_price", 0), it.get("sale_price", 0), it.get("list_price", 0), it.get("logo_code", ""),
            ] + [((it.get("attributes") or {}).get(f["key"], "")) for f in cfields]
            for it in items
        ]
        ok, msg = ExporterService.export_crm_csv(str(temp_path), rows, headers)
        if not ok or not temp_path.is_file():
            return 500, {"error": msg}
        data = temp_path.read_bytes()
        try:
            temp_path.unlink()
        except OSError:
            pass
        return 200, data

    def _export_inventory_excel_bytes(self) -> tuple[int, bytes | dict]:
        items = self.db.get_inventory_items()
        cfields = self.db.get_inventory_custom_fields()
        out_dir = Path(get_data_path("exports"))
        out_dir.mkdir(parents=True, exist_ok=True)
        temp_path = out_dir / f"inventory_{int(time.time() * 1000)}.xlsx"
        headers = ["SKU", "Barcode", "Name", "Category", "Warehouse", "Quantity", "Unit", "Sale Price", "Logo Code"] + [f["label"] for f in cfields]
        rows = [
            [
                it.get("sku", ""), it.get("barcode", ""), it.get("name", ""), it.get("category", ""),
                it.get("warehouse", ""), it.get("quantity", 0), it.get("unit", "PCS"),
                it.get("sale_price", 0), it.get("logo_code", ""),
            ] + [((it.get("attributes") or {}).get(f["key"], "")) for f in cfields]
            for it in items
        ]
        ok, msg = ExporterService.export_to_excel(str(temp_path), rows, headers)
        if not ok or not temp_path.is_file():
            return 500, {"error": msg}
        data = temp_path.read_bytes()
        try:
            temp_path.unlink()
        except OSError:
            pass
        return 200, data

    def _export_stock_movements_csv_bytes(self) -> tuple[int, bytes | dict]:
        moves = self.db.get_stock_movements(limit=500)
        out_dir = Path(get_data_path("exports"))
        out_dir.mkdir(parents=True, exist_ok=True)
        temp_path = out_dir / f"stock_movements_{int(time.time() * 1000)}.csv"
        headers = ["ID", "Timestamp", "SKU", "Channel", "Movement", "Delta", "Before", "After", "Order Ref", "Operator", "Note"]
        rows = [
            [m.get("id"), m.get("created_at"), m.get("sku"), m.get("channel_slug"), m.get("movement_type"), m.get("delta_qty"), m.get("balance_before"), m.get("balance_after"), m.get("order_ref"), m.get("operator"), m.get("note")]
            for m in moves
        ]
        ok, msg = ExporterService.export_crm_csv(str(temp_path), rows, headers)
        if not ok or not temp_path.is_file():
            return 500, {"error": msg}
        data = temp_path.read_bytes()
        try:
            temp_path.unlink()
        except OSError:
            pass
        return 200, data

    def _export_logo_xml_bytes(self) -> tuple[int, bytes | dict]:
        items = [build_logo_rest_item_payload(it) for it in self.db.get_inventory_items()]
        out_dir = Path(get_data_path("exports"))
        out_dir.mkdir(parents=True, exist_ok=True)
        temp_path = out_dir / f"logo_items_{int(time.time() * 1000)}.xml"
        ok, msg = ExporterService.export_logo_xml(str(temp_path), items)
        if not ok or not temp_path.is_file():
            return 500, {"error": msg}
        data = temp_path.read_bytes()
        try:
            temp_path.unlink()
        except OSError:
            pass
        return 200, data

    def _team_state(self, channel_slug: str = "general", ensure_groups: bool = False) -> dict:
        """Build internal team channels, active messages, and sanitized operator directory."""
        channels = self.db.get_team_channels()
        if (ensure_groups and not self._auto_groups_ready) or not channels:
            provision_auto_groups(self.db)
            self._auto_groups_ready = True
            channels = self.db.get_team_channels()
        slugs = {c["slug"] for c in channels}
        active_slug = (channel_slug or "general").strip().lower()
        if active_slug not in slugs:
            active_slug = channels[0]["slug"] if channels else "general"
        return {
            "channels": channels,
            "active_channel": active_slug,
            "messages": self.db.get_team_messages(active_slug, limit=150),
            "operators": self.db.list_users(),
        }

    def _ui_prefs(self) -> dict:
        lang = (self.db.get_setting("ui_lang", "tr") or "tr").strip().lower()
        if lang not in ("tr", "en"):
            lang = "tr"
        tour_raw = (self.db.get_setting("ui_tour_completed", "false") or "false").strip().lower()
        def _flag(key: str, default: bool = False) -> bool:
            raw = (self.db.get_setting(key, "true" if default else "false") or "").strip().lower()
            return raw in ("1", "true", "yes", "on")
        return {
            "lang": lang,
            "tour_completed": tour_raw in ("1", "true", "yes", "on"),
            "perf_prefs": {
                "low_memory_mode": _flag("perf_low_memory_mode", False),
                "compact_tables": _flag("perf_compact_tables", False),
                "disable_animations": _flag("perf_disable_animations", False),
                "auto_optimize_on_start": _flag("perf_auto_optimize_on_start", False),
            },
        }

    def get_performance_stats(self) -> dict:
        """Collect real process RAM, Python GC, SQLite health, cache, and logo storage metrics."""
        mem = get_process_memory_mb()
        db_h = self._get_db_health_cached(force=True)
        static_s = self._static_cache.stats()
        ttl_s = self._ttl_cache.stats()
        maps_s = maps_cache.stats()
        with self._logo_cache_lock:
            logo_mem_b = sum(len(v[0]) for v in self._logo_cache.values())
            logo_mem_n = len(self._logo_cache)
        logos_dir = Path(get_data_path("logos"))
        logo_disk_b = 0
        logo_files = 0
        if logos_dir.is_dir():
            for f in logos_dir.iterdir():
                if f.is_file():
                    logo_files += 1
                    logo_disk_b += f.stat().st_size
        return {
            "memory": {
                "rss_mb": mem["rss_mb"],
                "peak_mb": mem["peak_mb"],
                "gc_objects": len(gc.get_objects()),
                "gc_counts": list(gc.get_count()),
            },
            "db": {
                "size_kb": db_h.get("size_kb", 0),
                "wal_kb": db_h.get("wal_kb", 0),
                "freelist_count": db_h.get("freelist_count", 0),
                "page_count": db_h.get("page_count", 0),
                "page_size": db_h.get("page_size", 4096),
                "journal_mode": db_h.get("journal_mode", "wal"),
                "pool_idle": db_h.get("pool_idle", 0),
                "pool_max": db_h.get("pool_max", 4),
            },
            "caches": {
                "static": static_s,
                "ttl": ttl_s,
                "maps": maps_s,
                "logos": {
                    "mem_entries": logo_mem_n,
                    "mem_kb": round(logo_mem_b / 1024.0, 1),
                    "disk_files": logo_files,
                    "disk_kb": round(logo_disk_b / 1024.0, 1),
                },
            },
            "perf_prefs": self._ui_prefs()["perf_prefs"],
        }

    def _invalidate_logo_cache(self, company: str | None = None) -> None:
        with self._logo_cache_lock:
            if company:
                self._logo_cache.pop(company, None)
            else:
                self._logo_cache.clear()

    def get_bootstrap(self, token: str = "") -> dict:
        """Build initial state payload for the browser SPA; strips sensitive records when locked."""
        auth = self._auth_state(token)
        ui_prefs = self._ui_prefs()
        if auth["auth_required"] and not auth["signed_in_user"]:
            return {
                "auth": auth,
                "ui_prefs": ui_prefs,
                "active_company": app_config.ACTIVE_COMPANY,
                "app_settings": {
                    "default_city": app_config.APP_SETTINGS["default_city"],
                    "default_phone_code": app_config.APP_SETTINGS["default_phone_code"],
                },
            }
        leads = self.db.get_leads()
        tasks = self.db.get_tasks("All")
        team_state = self._team_state(channel_slug="general", ensure_groups=True)
        return {
            "auth": auth,
            "ui_prefs": ui_prefs,
            "mail_provider_presets": list(MAIL_PROVIDER_PRESETS.values()),
            "integrations_catalog": get_integrations_catalog(),
            "integration_statuses": self._integration_statuses(),
            "db_health": self._get_db_health_cached(),
            "active_company": app_config.ACTIVE_COMPANY,
            "profiles": self._masked_profiles(),
            "api_keys": self._masked_api_keys(),
            "stages": list(CRM_STAGES),
            "stage_colors": dict(STAGE_COLORS),
            "mail_formats": list(MAIL_FORMATS),
            "sector_templates": self._sector_templates_payload(),
            "current_template": {
                "title": MAIL_TEMPLATE.get("title", ""),
                "intro": MAIL_TEMPLATE.get("intro", ""),
                "bullets": list(MAIL_TEMPLATE.get("bullets", [])),
                "closing": MAIL_TEMPLATE.get("closing", ""),
            },
            "leads": leads,
            "tasks": tasks,
            "task_links": self.db.get_task_links(),
            "quotes": self.db.list_quotes(),
            "team": team_state,
            "inventory": self._inventory_state(),
            "open_task_count": self.db.open_task_count(),
            "sent_today": self.db.sent_today_count(),
            "sent_last_hour": self.db.sent_last_hour_count(),
            "scrape_status": self.get_scrape_status(),
            "bulk_mail_status": dict(self._bulk_mail_state),
            "queue_status": self.outbox.get_status(),
            "imap_status": imap_service.get_status(),
            "competitor_status": dict(self._competitor_state),
            "openfreemap_styles": list(OPENFREEMAP_STYLES.keys()),
            "cache_stats": maps_cache.stats(),
            "app_settings": {
                "default_city": app_config.APP_SETTINGS["default_city"],
                "default_phone_code": app_config.APP_SETTINGS["default_phone_code"],
                "search_lang": app_config.APP_SETTINGS["search_lang"],
                "search_country": app_config.APP_SETTINGS["search_country"],
            },
        }

    def get_company_logo_entry(self, company: str | None = None) -> tuple[bytes, str, str]:
        """Return cached (bytes, mime, etag) for a company profile logo."""
        key = (company or app_config.ACTIVE_COMPANY or "").strip()
        with self._logo_cache_lock:
            hit = self._logo_cache.get(key)
            if hit is not None:
                self._logo_cache.move_to_end(key)
                return hit

        prof = app_config.COMPANY_PROFILES.get(company or "") or app_config.active_profile()
        logo_local = (prof.get("logo_local") or "").strip()
        data: bytes | None = None
        mime = "image/png"
        if logo_local:
            candidate = Path(logo_local)
            if not candidate.is_absolute():
                candidate = Path(get_data_path(logo_local))
            if candidate.is_file() and candidate.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".svg"):
                guessed, _ = mimetypes.guess_type(str(candidate))
                mime = guessed or "image/png"
                data = candidate.read_bytes()

        if data is None:
            comp_name = prof.get("display_name") or company or app_config.ACTIVE_COMPANY
            data = _svg_monogram_logo(comp_name, prof.get("color", "#0f4fb8"))
            mime = "image/svg+xml"

        etag = f'"{hashlib.sha1(data).hexdigest()[:20]}"'
        entry = (data, mime, etag)
        with self._logo_cache_lock:
            self._logo_cache[key] = entry
            self._logo_cache.move_to_end(key)
            while len(self._logo_cache) > 16:
                self._logo_cache.popitem(last=False)
        return entry

    def get_company_logo_bytes(self, company: str | None = None) -> tuple[bytes, str]:
        """Return safe image bytes and MIME type for a company profile logo."""
        data, mime, _ = self.get_company_logo_entry(company)
        return data, mime

    def _preview_logo_data_uri(self, profile: dict) -> str:
        comp_name = profile.get("display_name") or app_config.ACTIVE_COMPANY
        raw_bytes, mime = self.get_company_logo_bytes(comp_name)
        b64 = base64.b64encode(raw_bytes).decode("ascii")
        return f"data:{mime};base64,{b64}"

    def get_scrape_status(self) -> dict:
        with self._lock:
            return dict(self._scrape_state)

    def _build_map_state(self, mode: str | None = None) -> dict:
        """Build OpenFreeMap GeoJSON + route payload synced with this server's database."""
        if self.db is not default_db:
            leads = self.db.get_leads()
            map_server.set_scrape_points(
                [
                    {
                        "name": row.get("business_name", ""),
                        "lat": row.get("lat"),
                        "lng": row.get("lng"),
                        "address": row.get("address", ""),
                        "phone": row.get("phone", ""),
                        "email": row.get("email", ""),
                        "rating": row.get("rating", 0),
                        "stage": row.get("stage", "New"),
                        "score": row.get("score", 0),
                        "estimated_value": row.get("estimated_value", 0),
                        "group_name": row.get("group_name", ""),
                    }
                    for row in leads
                    if row.get("lat") is not None and row.get("lng") is not None
                ]
            )
            payload = map_server.build_state_payload(mode="scrape" if mode is None else mode)
        else:
            payload = map_server.build_state_payload(mode=mode)
        if self._last_route_coords:
            payload["route"] = list(self._last_route_coords)
        return payload

    def _export_crm_excel_bytes(self, group_filter: str = "") -> tuple[int, bytes | dict]:
        leads = self.db.get_leads()
        if group_filter and group_filter != "All":
            leads = [l for l in leads if (l.get("group_name") or "").strip() == group_filter]
        if not leads:
            return 400, {"error": "No CRM leads available to export."}
        out_dir = Path(get_data_path("exports"))
        out_dir.mkdir(parents=True, exist_ok=True)
        temp_path = out_dir / f"crm_export_{int(time.time() * 1000)}.xlsx"
        col_map = [
            ("Business Name", "business_name"),
            ("Stage", "stage"),
            ("Score", "score"),
            ("Email", "email"),
            ("Phone", "phone"),
            ("Website", "website"),
            ("Rating", "rating"),
            ("Address", "address"),
            ("Group", "group_name"),
            ("Notes", "notes"),
            ("Assigned Company", "company"),
            ("Last Emailed", "last_emailed_at"),
        ]
        headers = [hdr for hdr, _k in col_map]
        rows = [[lead.get(key, "") for _hdr, key in col_map] for lead in leads]
        ok, msg = ExporterService.export_to_excel(str(temp_path), rows, headers)
        if not ok or not temp_path.is_file():
            return 500, {"error": msg}
        data = temp_path.read_bytes()
        try:
            temp_path.unlink()
        except OSError:
            pass
        return 200, data

    def _export_crm_csv_bytes(self, group_filter: str = "") -> tuple[int, bytes | dict]:
        leads = self.db.get_leads()
        if group_filter and group_filter != "All":
            leads = [l for l in leads if (l.get("group_name") or "").strip() == group_filter]
        if not leads:
            return 400, {"error": "No CRM leads available to export."}
        out_dir = Path(get_data_path("exports"))
        out_dir.mkdir(parents=True, exist_ok=True)
        temp_path = out_dir / f"crm_export_{int(time.time() * 1000)}.csv"
        col_map = [
            ("Business Name", "business_name"),
            ("Stage", "stage"),
            ("Score", "score"),
            ("Email", "email"),
            ("Phone", "phone"),
            ("Website", "website"),
            ("Rating", "rating"),
            ("Address", "address"),
            ("Group", "group_name"),
            ("Notes", "notes"),
            ("Assigned Company", "company"),
            ("Owner", "owner_user"),
            ("Tags", "tags"),
            ("Est. Value", "estimated_value"),
            ("Last Emailed", "last_emailed_at"),
        ]
        headers = [hdr for hdr, _k in col_map]
        rows = [[lead.get(key, "") for _hdr, key in col_map] for lead in leads]
        ok, msg = ExporterService.export_crm_csv(str(temp_path), rows, headers)
        if not ok or not temp_path.is_file():
            return 500, {"error": msg}
        data = temp_path.read_bytes()
        try:
            temp_path.unlink()
        except OSError:
            pass
        return 200, data

    def _export_crm_json_bytes(self) -> tuple[int, bytes | dict]:
        bundle = self.db.export_snapshot_bundle()
        if bundle.get("error"):
            return 500, {"error": bundle["error"]}
        out_dir = Path(get_data_path("exports"))
        out_dir.mkdir(parents=True, exist_ok=True)
        temp_path = out_dir / f"crm_snapshot_{int(time.time() * 1000)}.json"
        ok, msg = ExporterService.export_crm_json(str(temp_path), bundle)
        if not ok or not temp_path.is_file():
            return 500, {"error": msg}
        data = temp_path.read_bytes()
        try:
            temp_path.unlink()
        except OSError:
            pass
        return 200, data

    def _export_contacts_vcf_bytes(self) -> tuple[int, bytes | dict]:
        leads = self.db.get_leads()
        if not leads:
            return 400, {"error": "No CRM leads available for vCard export."}
        out_dir = Path(get_data_path("exports"))
        out_dir.mkdir(parents=True, exist_ok=True)
        temp_path = out_dir / f"contacts_{int(time.time() * 1000)}.vcf"
        ok, msg = ExporterService.export_contacts_vcf(str(temp_path), leads)
        if not ok or not temp_path.is_file():
            return 500, {"error": msg}
        data = temp_path.read_bytes()
        try:
            temp_path.unlink()
        except OSError:
            pass
        return 200, data

    def _export_database_backup_bytes(self) -> tuple[int, bytes | dict]:
        out_dir = Path(get_data_path("exports"))
        out_dir.mkdir(parents=True, exist_ok=True)
        temp_path = out_dir / f"db_backup_{int(time.time() * 1000)}.db"
        ok, msg = self.db.create_backup(str(temp_path))
        if not ok or not temp_path.is_file():
            return 500, {"error": msg}
        data = temp_path.read_bytes()
        try:
            temp_path.unlink()
        except OSError:
            pass
        return 200, data

    def _export_ads_csv_bytes(self) -> tuple[int, bytes | dict]:
        leads = self.db.get_leads()
        emails = [{"Email": (row.get("email") or "").strip()} for row in leads if (row.get("email") or "").strip()]
        if not emails:
            return 400, {"error": "No leads with email addresses found for CSV export."}
        out_dir = Path(get_data_path("exports"))
        out_dir.mkdir(parents=True, exist_ok=True)
        temp_path = out_dir / f"ads_audience_{int(time.time() * 1000)}.csv"
        ok, msg = ExporterService.export_ads_csv(str(temp_path), emails)
        if not ok or not temp_path.is_file():
            return 500, {"error": msg}
        data = temp_path.read_bytes()
        try:
            temp_path.unlink()
        except OSError:
            pass
        return 200, data

    def _build_competitor_pdf_download(self) -> tuple[int, bytes | dict, str]:
        with self._lock:
            items = list(self._competitor_state.get("items") or [])
            city = self._competitor_state.get("city") or app_config.APP_SETTINGS["default_city"]
            last_pdf = self._competitor_state.get("last_pdf") or ""
        if last_pdf and Path(last_pdf).is_file():
            p = Path(last_pdf)
            return 200, p.read_bytes(), p.name
        if not items:
            return 400, {"error": "Run a regional competitor analysis before downloading the PDF."}, ""
        out_dir = Path(get_data_path("exports"))
        out_dir.mkdir(parents=True, exist_ok=True)
        fname = f"findix365_competitors_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf"
        out_path = out_dir / fname
        ok = generate_competitor_pdf(items, city, app_config.active_profile(), str(out_path))
        if not ok or not out_path.is_file():
            return 500, {"error": "Failed to generate competitor PDF report."}, ""
        with self._lock:
            self._competitor_state["last_pdf"] = str(out_path)
        return 200, out_path.read_bytes(), fname

    def _start_scrape_job(
        self,
        queries: list[str],
        quotas: list[int],
        engine: str = "maps",
        viewbox: list | tuple | None = None,
        auto_save: bool = True,
    ) -> tuple[int, dict]:
        with self._lock:
            if self._scrape_state["running"]:
                return 409, {"error": "A discovery job is already running. Stop it before starting a new one."}
            self._scrape_state = {
                "running": True,
                "engine": engine,
                "status": "Initializing discovery engine...",
                "progress": 0,
                "total": sum(quotas),
                "items": [],
                "error": "",
                "started_at": datetime.now().strftime("%H:%M:%S"),
            }

        def worker():
            scraper = None
            try:
                if engine == "overpass":
                    scraper = OverpassScraper(headless=True)
                elif engine == "osm":
                    scraper = OsmScraper(headless=True)
                else:
                    scraper = GoogleMapsScraper(headless=True)
                with self._lock:
                    self._active_scraper = scraper

                def _cb(msg, color="blue"):
                    with self._lock:
                        self._scrape_state["status"] = str(msg)

                if engine in ("osm", "overpass") and viewbox and len(viewbox) == 4:
                    targets = scraper.collect_search_urls(queries, quotas, ui_callback_status=_cb, viewbox=tuple(viewbox))
                else:
                    targets = scraper.collect_search_urls(queries, quotas, ui_callback_status=_cb)

                with self._lock:
                    self._scrape_state["total"] = max(len(targets), 1)
                    self._scrape_state["status"] = f"Collected {len(targets)} candidate records. Extracting details..."

                collected = []
                for idx, target in enumerate(targets, 1):
                    if scraper._stop.is_set():
                        break
                    details = scraper.fetch_place_details(target)
                    if not details or not (details.get("name") or "").strip():
                        continue
                    score = calculate_lead_score(
                        details.get("rating", 0),
                        details.get("email", ""),
                        details.get("phone", ""),
                        details.get("website", ""),
                    )
                    item = {
                        "business_name": details.get("name", ""),
                        "phone": details.get("phone", ""),
                        "email": details.get("email", ""),
                        "website": details.get("website", ""),
                        "rating": float(details.get("rating") or 0),
                        "address": details.get("address", ""),
                        "score": score,
                        "label": lead_label(score),
                        "group_name": details.get("group_name") or (queries[0] if queries else "Discovery"),
                        "notes": details.get("notes") or "",
                        "lat": details.get("lat"),
                        "lng": details.get("lng"),
                    }
                    collected.append(item)
                    if auto_save:
                        self.db.upsert_lead(
                            {
                                "business_name": item["business_name"],
                                "phone": item["phone"],
                                "email": item["email"],
                                "website": item["website"],
                                "rating": item["rating"],
                                "address": item["address"],
                                "score": item["score"],
                                "group_name": item["group_name"],
                                "notes": item.get("notes", ""),
                                "stage": "New",
                                "company": app_config.ACTIVE_COMPANY,
                                "lat": item["lat"],
                                "lng": item["lng"],
                            }
                        )
                    with self._lock:
                        self._scrape_state["progress"] = idx
                        self._scrape_state["items"] = list(collected)
                        self._scrape_state["status"] = f"Processed {idx}/{len(targets)}: {item['business_name']}"
                    if item.get("lat") is not None and item.get("lng") is not None:
                        map_server.set_scrape_points(
                            [
                                {
                                    "name": it["business_name"],
                                    "lat": it["lat"],
                                    "lng": it["lng"],
                                    "address": it["address"],
                                    "phone": it["phone"],
                                    "email": it["email"],
                                    "rating": it["rating"],
                                    "score": it["score"],
                                    "stage": "New",
                                }
                                for it in collected
                                if it.get("lat") is not None and it.get("lng") is not None
                            ]
                        )

                map_server.set_scrape_points(
                    [
                        {
                            "name": it["business_name"],
                            "lat": it["lat"],
                            "lng": it["lng"],
                            "address": it["address"],
                            "phone": it["phone"],
                            "email": it["email"],
                            "rating": it["rating"],
                            "score": it["score"],
                            "stage": "New",
                        }
                        for it in collected
                        if it.get("lat") is not None and it.get("lng") is not None
                    ]
                )
                stopped_early = bool(scraper is not None and scraper._stop.is_set())
                with self._lock:
                    self._scrape_state["running"] = False
                    self._scrape_state["status"] = (
                        f"Durduruldu: {len(collected)} kayıt çıkarıldı."
                        if stopped_early
                        else f"Tamamlandı: {len(collected)} işletme çıkarıldı."
                    )
            except Exception as exc:
                logger.error("Discovery worker error: %s", exc, exc_info=True)
                with self._lock:
                    self._scrape_state["running"] = False
                    self._scrape_state["error"] = str(exc)
                    self._scrape_state["status"] = f"Failed: {exc}"
            finally:
                self._active_scraper = None
                if scraper is not None:
                    try:
                        scraper.close()
                    except Exception:
                        pass

        threading.Thread(target=worker, daemon=True, name="Findix365Scrape").start()
        return 200, {"started": True, "status": self.get_scrape_status()}

    def _start_bulk_mail_job(self, body: dict) -> tuple[int, dict]:
        with self._lock:
            if self._bulk_mail_state["running"]:
                return 409, {"error": "A bulk mailing job is already running."}

        prof = app_config.active_profile()
        if not prof.get("smtp_email") or not prof.get("smtp_password"):
            return 400, {"error": "SMTP credentials are incomplete for the active company profile."}

        targets = body.get("items") or []
        if not targets:
            filter_mode = body.get("filter", "all")
            for lead in self.db.get_leads():
                em = (lead.get("email") or "").strip()
                if not em:
                    continue
                if filter_mode == "hot" and int(lead.get("score") or 0) < 70:
                    continue
                targets.append(lead)

        if not targets:
            return 400, {"error": "No recipients with valid email addresses matched the selection."}

        subject_Tpl = (body.get("subject") or "").strip()
        custom_text = body.get("body_text") or ""
        mail_format = body.get("mail_format") or prof.get("default_mail_format") or "clean_logo"
        attach_logo = bool(body.get("attach_logo", True))
        personalize = bool(body.get("personalize", True))
        delay_sec = max(2, min(int(body.get("delay_sec") or 8), 120))

        self._bulk_mail_stop.clear()
        with self._lock:
            self._bulk_mail_state = {
                "running": True,
                "sent": 0,
                "failed": 0,
                "skipped": 0,
                "total": len(targets),
                "current": "",
                "status": "Starting SMTP bulk delivery...",
            }

        def runner():
            mailer = MailerService()
            smtp = None
            try:
                smtp, conn_err = mailer.connect_smtp()
                if not smtp:
                    with self._lock:
                        self._bulk_mail_state["running"] = False
                        self._bulk_mail_state["status"] = f"SMTP connection failed: {conn_err}"
                    return
                for item in targets:
                    if self._bulk_mail_stop.is_set():
                        break
                    bname = item.get("business_name") or item.get("name") or "Partner"
                    to_addr = (item.get("email") or "").strip()
                    with self._lock:
                        self._bulk_mail_state["current"] = bname
                    try:
                        msg = mailer.prepare_email(
                            business_name=bname,
                            email_addr=to_addr,
                            query=item.get("group_name") or "general",
                            custom_plain_text=custom_text or None,
                            mail_format=mail_format,
                            attach_logo=attach_logo,
                            personalize=personalize,
                            subject_override=subject_Tpl or None,
                        )
                        smtp.sendmail(prof["smtp_email"], [to_addr], msg.as_string())
                        self.db.mark_email_sent(bname)
                        self.db.add_campaign_log(bname, to_addr, "MAIL", "SENT", app_config.ACTIVE_COMPANY)
                        with self._lock:
                            self._bulk_mail_state["sent"] += 1
                            self._bulk_mail_state["status"] = f"Sent to {bname} ({to_addr})"
                    except Exception as exc:
                        self.db.add_campaign_log(bname, to_addr, "MAIL", "BOUNCE", app_config.ACTIVE_COMPANY)
                        with self._lock:
                            self._bulk_mail_state["failed"] += 1
                            self._bulk_mail_state["status"] = f"Failed for {bname}: {exc}"
                    if self._bulk_mail_stop.wait(timeout=delay_sec):
                        break
                with self._lock:
                    self._bulk_mail_state["running"] = False
                    self._bulk_mail_state["status"] = (
                        "Stopped by user."
                        if self._bulk_mail_stop.is_set()
                        else f"Finished: {self._bulk_mail_state['sent']} sent."
                    )
            except Exception as exc:
                with self._lock:
                    self._bulk_mail_state["running"] = False
                    self._bulk_mail_state["status"] = f"SMTP connection failed: {exc}"
            finally:
                if smtp is not None:
                    try:
                        smtp.quit()
                    except Exception:
                        pass

        threading.Thread(target=runner, daemon=True, name="Findix365BulkMail").start()
        return 200, {"started": True, "status": dict(self._bulk_mail_state)}

    def _start_competitor_job(self, query: str, city: str, limit: int = 6) -> tuple[int, dict]:
        with self._lock:
            if self._competitor_state["running"]:
                return 409, {"error": "A regional competitor audit is already in progress."}
            self._competitor_state = {
                "running": True,
                "query": query,
                "city": city,
                "status": f"Auditing competitors for '{query}' in {city}...",
                "items": [],
                "last_pdf": "",
                "error": "",
            }

        def worker():
            try:
                res = seo_engine.discover_and_audit_competitors(query, city=city, limit=limit)
                items = res.get("analysis") or res.get("items") or []
                raw_points = res.get("map_points") or []
                points = []
                if raw_points:
                    for idx, pt in enumerate(raw_points):
                        if pt.get("lat") is not None and pt.get("lng") is not None:
                            points.append(
                                {
                                    "name": pt.get("name") or pt.get("company") or f"Competitor {idx + 1}",
                                    "lat": pt.get("lat"),
                                    "lng": pt.get("lng"),
                                    "address": pt.get("address", ""),
                                    "rating": pt.get("rating", 0),
                                    "website": pt.get("website", ""),
                                    "is_competitor": True,
                                }
                            )
                else:
                    for idx, it in enumerate(items):
                        lat = it.get("lat")
                        lng = it.get("lng")
                        if lat is not None and lng is not None:
                            points.append(
                                {
                                    "name": it.get("company") or f"Competitor {idx + 1}",
                                    "lat": lat,
                                    "lng": lng,
                                    "address": it.get("address", ""),
                                    "rating": it.get("rating", 0),
                                    "website": it.get("website", ""),
                                    "is_competitor": True,
                                }
                            )
                center = res.get("center")
                if not center and points:
                    center = {
                        "lat": round(sum(float(p["lat"]) for p in points) / len(points), 6),
                        "lng": round(sum(float(p["lng"]) for p in points) / len(points), 6),
                        "name": city,
                    }
                if points:
                    map_server.set_competitor_data(center, points)

                with self._lock:
                    self._competitor_state["running"] = False
                    self._competitor_state["items"] = items
                    self._competitor_state["status"] = f"Audited {len(items)} regional competitors in {city}."
            except Exception as exc:
                logger.error("Competitor audit error: %s", exc, exc_info=True)
                with self._lock:
                    self._competitor_state["running"] = False
                    self._competitor_state["error"] = str(exc)
                    self._competitor_state["status"] = f"Audit failed: {exc}"

        threading.Thread(target=worker, daemon=True, name="Findix365CompetitorAudit").start()
        return 200, {"started": True, "status": dict(self._competitor_state)}

    def handle_post(
        self,
        path: str,
        body: dict,
        current_user: dict | None = None,
        session_token: str = "",
    ) -> tuple[int, dict]:
        """Dispatch POST API calls cleanly and return (http_status, response_dict)."""
        op_user = (current_user or {}).get("username", "")

        # --- Workspace Auth Lock ---
        if path == "/api/auth/lock":
            enable = bool(body.get("enabled", False))
            if enable and not self.db.list_users():
                return 400, {"ok": False, "error": "Create at least one operator account before enabling workspace lock."}
            if current_user and current_user.get("role") != "admin":
                return 403, {"ok": False, "error": "Only admin operators can change workspace lock settings."}
            if not enable and self.db.is_auth_required():
                if not current_user or current_user.get("role") != "admin":
                    return 403, {"ok": False, "error": "Only admin operators can disable workspace lock."}
            self.db.set_auth_required(enable)
            return 200, {"ok": True, "auth": self._auth_state(session_token)}

        # --- Multi-User Operator Seat Management & Pro Plan ---
        if path == "/api/operators/status":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to change operator status."}
            uname = str(body.get("username") or "").strip().lower()
            is_act = bool(body.get("is_active", True))
            ok, msg, usr = self.db.set_user_active(uname, is_act)
            if not ok:
                if msg.startswith("SEAT_LIMIT_REACHED:"):
                    plan = self.db.get_plan_state()
                    return 402, {"ok": False, "code": "SEAT_LIMIT_REACHED", "error": f"Free plan limit reached ({plan['seats_used']}/{plan['seat_limit']} active seats). Upgrade to Pro to reactivate.", "plan": plan}
                return 400, {"ok": False, "error": msg}
            return 200, {"ok": True, "message": msg, "user": usr, "auth": self._auth_state(session_token)}

        if path == "/api/operators/reset-password":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to reset another operator's password."}
            ok, msg = self.db.admin_reset_password(str(body.get("username") or ""), str(body.get("new_password") or ""))
            return (200 if ok else 400), {"ok": ok, "message": msg, "error": "" if ok else msg}

        if path == "/api/operators/role":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to change operator roles."}
            ok, msg, usr = self.db.set_user_role(str(body.get("username") or ""), str(body.get("role") or ""))
            return (200 if ok else 400), {"ok": ok, "message": msg, "error": "" if ok else msg, "user": usr, "auth": self._auth_state(session_token)}

        if path == "/api/operators/delete":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to delete an operator."}
            ok, msg = self.db.delete_user(str(body.get("username") or ""))
            return (200 if ok else 400), {"ok": ok, "message": msg, "error": "" if ok else msg, "auth": self._auth_state(session_token)}

        if path == "/api/auth/registration-mode":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to change registration policy."}
            new_mode = self.db.set_registration_mode(str(body.get("mode") or "open"))
            return 200, {"ok": True, "registration_mode": new_mode, "auth": self._auth_state(session_token)}

        if path == "/api/auth/email-mode":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to change email-verification policy."}
            enabled = self.db.set_email_only_auth(bool(body.get("enabled", False)))
            return 200, {"ok": True, "email_only_auth": enabled, "auth": self._auth_state(session_token)}

        if path == "/api/auth/allowlist/add":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to authorize emails."}
            ok, msg, item = self.db.add_authorized_email(
                email=str(body.get("email") or ""),
                display_name=str(body.get("display_name") or ""),
                department=str(body.get("department") or "General"),
                role=str(body.get("role") or "member"),
                invited_by=op_user or "admin",
            )
            if not ok:
                if msg.startswith("SEAT_LIMIT_REACHED:"):
                    return 402, {"ok": False, "code": "SEAT_LIMIT_REACHED", "error": msg, "plan": self.db.get_plan_state()}
                return 400, {"ok": False, "error": msg}
            return 200, {"ok": True, "message": msg, "item": item, "auth": self._auth_state(session_token)}

        if path == "/api/auth/allowlist/status":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to modify authorized email status."}
            ok, msg, item = self.db.set_authorized_email_status(
                str(body.get("email") or ""),
                str(body.get("status") or ""),
            )
            return (200 if ok else 400), {"ok": ok, "message": msg, "error": "" if ok else msg, "item": item, "auth": self._auth_state(session_token)}

        if path == "/api/auth/allowlist/delete":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to remove authorized emails."}
            ok = self.db.delete_authorized_email(str(body.get("email") or ""))
            return (200 if ok else 404), {"ok": ok, "auth": self._auth_state(session_token)}

        if path == "/api/plan/activate":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to activate a workspace license."}
            ok, msg, plan = self.db.activate_pro_plan(str(body.get("license_key") or ""))
            return (200 if ok else 400), {"ok": ok, "message": msg, "error": "" if ok else msg, "plan": plan, "auth": self._auth_state(session_token)}

        def _safe_float(raw_v, default: float = 0.0) -> float:
            try:
                if raw_v is None or str(raw_v).strip() == "":
                    return default
                return float(str(raw_v).strip().replace(",", "."))
            except (TypeError, ValueError):
                return default

        # --- Leads / CRM ---
        if path == "/api/leads":
            bname = (body.get("business_name") or "").strip()
            if not bname:
                return 400, {"error": "Business name is required."}
            score = calculate_lead_score(
                body.get("rating", 0),
                body.get("email", ""),
                body.get("phone", ""),
                body.get("website", ""),
            )
            stage = body.get("stage") or "New"
            if stage not in CRM_STAGES:
                stage = "New"
            self.db.upsert_lead(
                {
                    "business_name": bname,
                    "phone": (body.get("phone") or "").strip(),
                    "email": (body.get("email") or "").strip(),
                    "website": (body.get("website") or "").strip(),
                    "rating": _safe_float(body.get("rating"), 0.0),
                    "address": (body.get("address") or "").strip(),
                    "score": score,
                    "group_name": (body.get("group_name") or "Manual Entry").strip(),
                    "notes": (body.get("notes") or "").strip(),
                    "stage": stage,
                    "company": body.get("company") or app_config.ACTIVE_COMPANY,
                    "owner_user": (body.get("owner_user") or op_user).strip(),
                    "source": (body.get("source") or "manual").strip(),
                    "tags": (body.get("tags") or "").strip(),
                    "estimated_value": body.get("estimated_value") or 0,
                    "lat": body.get("lat"),
                    "lng": body.get("lng"),
                }
            )
            self.db.log_timeline(bname, "CRM_ADDED", f"Created with stage: {stage}")
            return 200, {"ok": True, "leads": self.db.get_leads()}

        if path == "/api/leads/stage":
            bname = (body.get("business_name") or "").strip()
            stage = (body.get("stage") or "").strip()
            if not bname or stage not in CRM_STAGES:
                return 400, {"error": "Valid business_name and CRM stage are required."}
            self.db.update_crm_stage(bname, stage)
            self.db.log_timeline(bname, "STAGE_CHANGE", f"Moved to {stage}")
            return 200, {"ok": True, "leads": self.db.get_leads()}

        if path == "/api/leads/bulk-stage":
            names = body.get("names") or []
            stage = (body.get("stage") or "").strip()
            if not names or stage not in CRM_STAGES:
                return 400, {"error": "Select leads and a valid target stage."}
            for bname in names:
                self.db.update_crm_stage(bname, stage)
                self.db.log_timeline(bname, "STAGE_CHANGE", f"Bulk updated to {stage}")
            return 200, {"ok": True, "updated": len(names), "leads": self.db.get_leads()}

        if path == "/api/leads/bulk-group":
            group_name = (body.get("group_name") or "").strip()
            names = [str(n).strip() for n in (body.get("names") or []) if str(n).strip()]
            raw_items = body.get("items") or []
            if not group_name:
                return 400, {"error": "Provide a valid group name."}
            if not names and not raw_items:
                return 400, {"error": "Select at least one record to group."}
            by_name = {
                str(it.get("business_name") or "").strip(): it
                for it in raw_items
                if isinstance(it, dict) and str(it.get("business_name") or "").strip()
            }
            existing_map = {str(l.get("business_name") or "").strip(): l for l in self.db.get_leads()}
            updated = 0
            target_names = names or list(by_name.keys())
            for bname in target_names:
                src_item = by_name.get(bname) or existing_map.get(bname) or {}
                email = str(src_item.get("email") or "").strip()
                phone = str(src_item.get("phone") or "").strip()
                website = str(src_item.get("website") or "").strip()
                rating = _safe_float(src_item.get("rating"), 0.0)
                score = int(src_item.get("score") or calculate_lead_score(rating, email, phone, website))
                self.db.upsert_lead(
                    {
                        "business_name": bname,
                        "phone": phone,
                        "email": email,
                        "website": website,
                        "rating": rating,
                        "address": str(src_item.get("address") or "").strip(),
                        "score": score,
                        "group_name": group_name,
                        "notes": str(src_item.get("notes") or "").strip(),
                        "stage": str(src_item.get("stage") or "New").strip() or "New",
                        "company": src_item.get("company") or app_config.ACTIVE_COMPANY,
                        "lat": src_item.get("lat"),
                        "lng": src_item.get("lng"),
                    }
                )
                self.db.log_timeline(bname, "GROUP_CHANGE", f"Grouped into {group_name}")
                updated += 1
            return 200, {"ok": True, "updated": updated, "group_name": group_name, "leads": self.db.get_leads()}

        if path == "/api/leads/update":
            bname = (body.get("business_name") or "").strip()
            if not bname:
                return 400, {"error": "business_name is required."}
            stage = body.get("stage") or "New"
            if stage not in CRM_STAGES:
                stage = "New"
            notes = body.get("notes", "")
            comp = body.get("company")
            owner_upd = body.get("owner_user")
            self.db.update_crm(bname, stage, notes, company=comp, owner_user=owner_upd)
            # Also update contact fields if supplied
            existing = next((l for l in self.db.get_leads() if l.get("business_name") == bname), None)
            if existing and any(k in body for k in ("email", "phone", "website", "address", "rating", "tags", "estimated_value", "owner_user")):
                email = (body.get("email") if body.get("email") is not None else existing.get("email", "")).strip()
                phone = (body.get("phone") if body.get("phone") is not None else existing.get("phone", "")).strip()
                website = (body.get("website") if body.get("website") is not None else existing.get("website", "")).strip()
                address = (body.get("address") if body.get("address") is not None else existing.get("address", "")).strip()
                rating = _safe_float(body.get("rating") if body.get("rating") is not None else existing.get("rating", 0), 0.0)
                self.db.upsert_lead(
                    {
                        "business_name": bname,
                        "email": email,
                        "phone": phone,
                        "website": website,
                        "address": address,
                        "rating": rating,
                        "tags": (body.get("tags") if body.get("tags") is not None else existing.get("tags", "")).strip(),
                        "estimated_value": body.get("estimated_value") if body.get("estimated_value") is not None else existing.get("estimated_value", 0),
                        "owner_user": (owner_upd if owner_upd is not None else existing.get("owner_user", "")).strip(),
                        "score": calculate_lead_score(rating, email, phone, website),
                        "group_name": existing.get("group_name", ""),
                        "notes": notes,
                        "stage": stage,
                        "company": comp or existing.get("company") or app_config.ACTIVE_COMPANY,
                        "lat": existing.get("lat"),
                        "lng": existing.get("lng"),
                    }
                )
            self.db.log_timeline(bname, "CRM_UPDATE", f"Updated stage to {stage}")
            return 200, {"ok": True, "leads": self.db.get_leads()}

        if path == "/api/leads/delete":
            names = body.get("names") or ([body["business_name"]] if body.get("business_name") else [])
            if not names:
                return 400, {"error": "No lead selected for deletion."}
            for bname in names:
                self.db.delete_lead(bname)
            return 200, {"ok": True, "deleted": len(names), "leads": self.db.get_leads()}

        if path == "/api/leads/save-scraped":
            items = body.get("items") or []
            if not items:
                return 400, {"error": "No scraped leads provided."}
            batch: list[dict] = []
            for item in items:
                bname = (item.get("business_name") or item.get("name") or "").strip()
                if not bname:
                    continue
                email = (item.get("email") or "").strip()
                phone = (item.get("phone") or "").strip()
                web = (item.get("website") or "").strip()
                rating = float(item.get("rating") or 0)
                score = calculate_lead_score(rating, email, phone, web)
                batch.append(
                    {
                        "business_name": bname,
                        "phone": phone,
                        "email": email,
                        "website": web,
                        "rating": rating,
                        "address": (item.get("address") or "").strip(),
                        "score": score,
                        "group_name": (item.get("group_name") or "Discovery").strip(),
                        "notes": "",
                        "stage": "New",
                        "company": app_config.ACTIVE_COMPANY,
                        "lat": item.get("lat"),
                        "lng": item.get("lng"),
                    }
                )
            saved = self.db.upsert_leads_batch(batch)
            return 200, {"ok": True, "saved": saved, "leads": self.db.get_leads()}

        # --- OpenFreeMap Bridge ---
        if path == "/api/map/focus":
            name = (body.get("name") or "").strip()
            lat = body.get("lat")
            lng = body.get("lng")
            map_server.set_focus(name, lat=lat, lng=lng)
            return 200, {"ok": True, "state": self._build_map_state()}

        if path == "/api/map/route":
            names = body.get("names") or []
            if names:
                map_server.set_route_names(names)
            leads = self.db.get_leads()
            pts = [
                {
                    "name": row.get("business_name", ""),
                    "lat": row.get("lat"),
                    "lng": row.get("lng"),
                    "address": row.get("address", ""),
                }
                for row in leads
                if row.get("lat") is not None and row.get("lng") is not None
                and (not names or row.get("business_name") in names)
            ]
            ordered, total_km = compute_nearest_route(pts)
            self._last_route_coords = ordered
            return 200, {"ok": True, "route": ordered, "total_km": total_km, "count": len(ordered)}

        if path in ("/api/map/geocode-missing", "/api/geocode-missing"):
            if self.db is not default_db:
                updated = 0
                for row in self.db.get_leads():
                    if (row.get("lat") is None or row.get("lng") is None) and (row.get("address") or "").strip():
                        coords = geocode_address_cached(row["address"])
                        if coords:
                            self.db.update_coordinates(row["business_name"], coords[0], coords[1])
                            updated += 1
                return 200, {"ok": True, "geocoded": updated, "state": self._build_map_state()}
            map_server.trigger_background_geocode(limit=int(body.get("limit") or 25))
            return 200, {"ok": True, "started": True}

        if path in ("/api/map/geocode-jump", "/api/geocode-jump"):
            place = str(body.get("query") or "").strip()
            if not place:
                return 400, {"ok": False, "error": "Enter a city, district, or country name."}
            hit = geocode_world_place(place)
            if not hit:
                return 404, {"ok": False, "error": f"Location not found: {place}"}
            return 200, {"ok": True, **hit}

        if path in ("/api/map/search-area", "/api/search-area"):
            query = (body.get("query") or body.get("keyword") or "mimarlık").strip()
            count = max(1, min(int(body.get("count") or 20), 100))
            engine = (body.get("engine") or "overpass").strip().lower()
            bbox = body.get("bbox") or body.get("viewbox")
            return self._start_scrape_job([query], [count], engine=engine, viewbox=bbox, auto_save=bool(body.get("auto_save", True)))

        # --- Lead Discovery ---
        if path == "/api/scrape/start":
            raw_queries = body.get("queries")
            if isinstance(raw_queries, str):
                raw_lines = [q.strip() for q in raw_queries.splitlines() if q.strip()]
            elif isinstance(raw_queries, list):
                raw_lines = [str(q).strip() for q in raw_queries if str(q).strip()]
            else:
                q_single = (body.get("query") or "").strip()
                raw_lines = [q_single] if q_single else []
            if not raw_lines:
                return 400, {"error": "Provide at least one search query."}
            per_query = max(1, min(app_config._safe_int(body.get("count"), 15), 100))
            explicit_quotas = body.get("quotas") if isinstance(body.get("quotas"), list) else None
            queries: list[str] = []
            quotas: list[int] = []
            for idx, line in enumerate(raw_lines):
                if "|" in line:
                    q_part, n_part = line.rsplit("|", 1)
                    q_clean = q_part.strip()
                    n_val = max(1, min(app_config._safe_int(n_part.strip(), per_query), 100))
                else:
                    q_clean = line
                    if explicit_quotas and idx < len(explicit_quotas):
                        n_val = max(1, min(app_config._safe_int(explicit_quotas[idx], per_query), 100))
                    else:
                        n_val = per_query
                if q_clean:
                    queries.append(q_clean)
                    quotas.append(n_val)
            if not queries:
                return 400, {"error": "Provide at least one valid search query."}
            req_lang = (body.get("search_lang") or "").strip().lower()
            req_country = (body.get("search_country") or "").strip().upper()
            if req_lang in ("tr", "en", "de", "fr", "nl", "es", "it", "ar"):
                app_config.APP_SETTINGS["search_lang"] = req_lang
            if req_country and len(req_country) == 2 and req_country.isalpha():
                app_config.APP_SETTINGS["search_country"] = req_country
            engine = (body.get("engine") or "maps").strip().lower()
            auto_save = bool(body.get("auto_save", True))
            return self._start_scrape_job(queries, quotas, engine=engine, auto_save=auto_save)

        if path == "/api/scrape/stop":
            if self._active_scraper is not None:
                self._active_scraper.stop()
            with self._lock:
                self._scrape_state["status"] = "Stopping after current record..."
            return 200, {"ok": True}

        # --- Templates & Mail Studio ---
        if path == "/api/templates/save":
            sector = (body.get("sector") or "general").strip()
            tpl_dict = {
                "title": (body.get("title") or "").strip(),
                "intro": (body.get("intro") or "").strip(),
                "bullets": body.get("bullets") or [],
                "closing": (body.get("closing") or "").strip(),
            }
            if isinstance(tpl_dict["bullets"], str):
                tpl_dict["bullets"] = [line.strip() for line in tpl_dict["bullets"].splitlines() if line.strip()]
            ok = save_template_json(sector, tpl_dict)
            return (200 if ok else 500), {"ok": ok, "sector_templates": self._sector_templates_payload()}

        if path == "/api/templates/reset":
            sector = (body.get("sector") or "general").strip()
            restored = reset_template_default(sector)
            return 200, {"ok": True, "template": restored, "sector_templates": self._sector_templates_payload()}

        if path == "/api/mail/revise":
            text = (body.get("text") or body.get("body_text") or "").strip()
            instruction = (body.get("instruction") or "Make this B2B outreach concise, natural, and conversational.").strip()
            bname = (body.get("business_name") or "Partner Company").strip()
            if not text:
                return 400, {"error": "Draft text is empty."}
            # Try OpenRouter AI revision if configured; fallback cleanly if offline
            ai_res = ai_orchestrator.chat_with_domain(
                f"Original Email Draft for {bname}:\n{text}",
                [{"role": "user", "content": f"Rewrite this outreach email following this instruction: {instruction}. Return only the revised email body without extra chatter."}],
            )
            if ai_res.get("result"):
                return 200, {"ok": True, "revised_text": ai_res["result"].strip(), "source": "ai"}
            # Deterministic local polish fallback
            lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
            polished = "\n\n".join(lines)
            return 200, {"ok": True, "revised_text": polished, "source": "local_polish"}

        if path == "/api/mail/preview":
            try:
                prof = app_config.active_profile()
                bname = (body.get("business_name") or "Acme Studio").strip()
                email_addr = (body.get("email") or "contact@acme.example").strip()
                sector = (body.get("sector") or "general").strip()
                mail_format = (body.get("mail_format") or prof.get("default_mail_format") or "clean_logo").strip()
                attach_logo = bool(body.get("attach_logo", True))
                personalize = bool(body.get("personalize", True))
                tpl_dict = SECTOR_TEMPLATES.get(sector, MAIL_TEMPLATE)
                plain_raw = (body.get("body_text") or "").strip() or build_plain_text_template(bname, tpl_dict, prof)
                plain_final = plain_raw.replace("{business_name}", bname)
                note = ""
                if personalize:
                    plain_final, note = personalize_template(
                        plain_final, email_addr, business_name=bname, query=sector, use_ai=False, profile=prof
                    )
                html_out = render_html_template(
                    business_name=bname,
                    template_dict=tpl_dict,
                    profile=prof,
                    mail_format=mail_format,
                    attach_logo=attach_logo,
                    plain_text_override=plain_final,
                    logo_src=self._preview_logo_data_uri(prof),
                )
                if not html_out or not html_out.strip():
                    import html as _html
                    safe_txt = _html.escape(plain_final).replace("\n", "<br/>")
                    html_out = f"<!DOCTYPE html><html><body style='font-family:Inter,Segoe UI,Arial,sans-serif;padding:20px;color:#1e293b;line-height:1.6'>{safe_txt}</body></html>"
                subj = (body.get("subject") or "").strip() or generate_subject(prof)
                return 200, {
                    "ok": True,
                    "subject": subj,
                    "plain_text": plain_final,
                    "html": html_out,
                    "personalization_note": note,
                }
            except Exception as exc:
                import html as _html
                logger.warning("Mail preview fallback triggered: %s", exc)
                fallback_txt = _html.escape(str(body.get("body_text") or "")).replace("\n", "<br/>")
                return 200, {
                    "ok": True,
                    "subject": str(body.get("subject") or "Preview"),
                    "plain_text": str(body.get("body_text") or ""),
                    "html": f"<!DOCTYPE html><html><body style='font-family:Inter,Segoe UI,Arial,sans-serif;padding:20px;color:#1e293b;line-height:1.6'>{fallback_txt or 'No content yet.'}</body></html>",
                    "personalization_note": "",
                    "warning": str(exc),
                }

        if path == "/api/ui/prefs":
            if "lang" in body:
                lang = str(body.get("lang") or "tr").strip().lower()
                if lang in ("tr", "en"):
                    self.db.set_setting("ui_lang", lang)
            if "tour_completed" in body:
                done = bool(body.get("tour_completed"))
                self.db.set_setting("ui_tour_completed", "true" if done else "false")
            perf = body.get("perf_prefs") if isinstance(body.get("perf_prefs"), dict) else body
            for field, key in (
                ("low_memory_mode", "perf_low_memory_mode"),
                ("compact_tables", "perf_compact_tables"),
                ("disable_animations", "perf_disable_animations"),
                ("auto_optimize_on_start", "perf_auto_optimize_on_start"),
            ):
                if field in perf:
                    self.db.set_setting(key, "true" if bool(perf.get(field)) else "false")
            return 200, {"ok": True, "ui_prefs": self._ui_prefs()}

        if path == "/api/integrations/toggle":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to enable or disable integrations."}
            cid = str(body.get("id") or "").strip().lower()
            valid_ids = {str(it["id"]).lower() for it in (get_integrations_catalog().get("items") or [])}
            if not cid or cid not in valid_ids:
                return 400, {"ok": False, "error": "Valid integration id is required."}
            enabled = bool(body.get("enabled", True))
            enabled_map = self._set_integration_enabled(cid, enabled)
            return 200, {
                "ok": True,
                "id": cid,
                "enabled": enabled,
                "enabled_map": enabled_map,
                "integration_statuses": self._integration_statuses(),
            }

        if path == "/api/integrations/webhook-test":
            url = str(body.get("url") or "").strip()
            ch_id = str(body.get("channel_id") or "").strip().lower()
            if not url and ch_id in ("slack", "teams"):
                sec = get_channel_secret(f"int_{ch_id}")
                url = str(sec.get("webhook_url") or "").strip()
            if not url:
                return 400, {"ok": False, "error": "Enter a webhook URL or save one under Slack / Teams first."}
            msg = str(body.get("message") or "Findix365 webhook connectivity check.").strip()
            ok, detail, code = send_webhook_test(url, message=msg)
            payload = {"ok": ok, "message": detail, "status_code": code}
            if not ok:
                payload["error"] = detail
            return (200 if ok else 400), payload

        if path == "/api/integrations/save":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to update integration credentials."}
            cid = str(body.get("id") or "").strip().lower()
            valid_ids = {str(it["id"]).lower() for it in (get_integrations_catalog().get("items") or [])}
            fields = body.get("fields") if isinstance(body.get("fields"), dict) else {}
            if not cid or cid not in valid_ids:
                return 400, {"ok": False, "error": "Valid integration id is required."}
            if cid in ("zoho_mail", "google_gmail", "office365"):
                mail_defaults = {
                    "zoho_mail": ("smtp.zoho.eu", 465, "imap.zoho.eu"),
                    "google_gmail": ("smtp.gmail.com", 587, "imap.gmail.com"),
                    "office365": ("smtp.office365.com", 587, "outlook.office365.com"),
                }
                def_smtp, def_port, def_imap = mail_defaults[cid]
                prof = app_config.COMPANY_PROFILES.setdefault(app_config.ACTIVE_COMPANY, {})
                sender_val = str(fields.get("smtp_email") or "").strip()
                if sender_val:
                    prof["smtp_email"] = sender_val
                smtp_h = str(fields.get("smtp_host") or "").strip() or def_smtp
                imap_h = str(fields.get("imap_host") or "").strip() or def_imap
                prof["smtp_host"] = smtp_h
                prof["imap_host"] = imap_h
                try:
                    prof["smtp_port"] = int(fields.get("smtp_port") or def_port)
                except (TypeError, ValueError):
                    prof["smtp_port"] = def_port
                pw = str(fields.get("smtp_password") or "").strip()
                if pw and not pw.startswith("••••") and not pw.startswith("configured"):
                    prof["smtp_password"] = pw
                app_config.save_profiles()
            elif cid in ("chatgpt", "claude", "gemini", "deepseek", "grok", "perplexity"):
                role = str(fields.get("ai_role") or "seo").strip().lower()
                if role not in app_config.API_KEYS:
                    role = "seo"
                model_val = str(fields.get("model") or "").strip()
                key_val = str(fields.get("api_key") or "").strip()
                if model_val:
                    app_config.API_KEYS[role]["model"] = model_val
                if key_val and not key_val.startswith("••••") and not key_val.startswith("configured"):
                    app_config.API_KEYS[role]["key"] = key_val
                app_config.save_api_keys()
            else:
                extra_updates = {}
                for ek in ("seller_id", "base_url", "webhook_url", "pixel_id"):
                    if ek in fields:
                        ev = str(fields.get(ek) or "").strip()
                        if ev and not ev.startswith("••••"):
                            extra_updates[ek] = ev
                        elif ev == "" and ek != "webhook_url":
                            extra_updates[ek] = ""
                set_channel_secret(
                    f"int_{cid}",
                    api_key=str(fields.get("api_key") or ""),
                    api_secret=str(fields.get("api_secret") or ""),
                    bearer_token=str(fields.get("bearer_token") or ""),
                    extra=extra_updates,
                )
                # Sync marketplace / ERP credentials and metadata straight into SQLite sales_channels
                if cid in ("trendyol", "hepsiburada", "n11", "shopier", "logo_erp", "woocommerce"):
                    saved_sec = get_channel_secret(f"int_{cid}")
                    ch_names = {
                        "trendyol": "Trendyol",
                        "hepsiburada": "Hepsiburada",
                        "n11": "n11",
                        "shopier": "Shopier",
                        "logo_erp": "Logo Yazılım (ERP)",
                        "woocommerce": "WooCommerce",
                    }
                    ch_rows = [ch for ch in self.db.get_sales_channels() if (ch.get("channel_type") or "").lower() == cid]
                    if not ch_rows:
                        created = self.db.upsert_sales_channel(
                            slug=cid,
                            name=ch_names[cid],
                            channel_type=cid,
                            base_url=saved_sec.get("base_url", ""),
                            seller_id=saved_sec.get("seller_id", ""),
                        )
                        if created:
                            ch_rows = [created]
                    else:
                        for ch in ch_rows:
                            self.db.upsert_sales_channel(
                                slug=ch["slug"],
                                name=ch["name"],
                                channel_type=cid,
                                base_url=saved_sec.get("base_url") or ch.get("base_url", ""),
                                seller_id=saved_sec.get("seller_id") or ch.get("seller_id", ""),
                                warehouse=ch.get("warehouse", "Main Warehouse"),
                                sync_mode=ch.get("sync_mode", "shared"),
                                safety_buffer=int(ch.get("safety_buffer") or 0),
                                auto_deduct=bool(ch.get("auto_deduct", 1)),
                                is_active=bool(ch.get("is_active", 1)),
                            )
                    for ch in ch_rows:
                        set_channel_secret(
                            ch["slug"],
                            api_key=str(fields.get("api_key") or ""),
                            api_secret=str(fields.get("api_secret") or ""),
                            bearer_token=str(fields.get("bearer_token") or ""),
                            extra={k: saved_sec[k] for k in ("seller_id", "base_url") if k in saved_sec},
                        )
            return 200, {
                "ok": True,
                "message": "Integration credentials saved locally.",
                "integration_statuses": self._integration_statuses(),
                "bootstrap": self.get_bootstrap(token=session_token),
            }

        if path == "/api/integrations/test":
            cid = str(body.get("id") or "").strip().lower()
            fields = body.get("fields") if isinstance(body.get("fields"), dict) else {}
            if cid in ("zoho_mail", "google_gmail", "office365"):
                mail_defaults = {
                    "zoho_mail": ("smtp.zoho.eu", 465),
                    "google_gmail": ("smtp.gmail.com", 587),
                    "office365": ("smtp.office365.com", 587),
                }
                def_smtp, def_port = mail_defaults[cid]
                prof = app_config.active_profile()
                sender = (str(fields.get("smtp_email") or "") or prof.get("smtp_email") or "").strip()
                pw = str(fields.get("smtp_password") or "").strip()
                if not pw or pw.startswith("••••") or pw.startswith("configured"):
                    pw = prof.get("smtp_password") or ""
                if not sender or not pw:
                    return 400, {"ok": False, "message": "Enter both email address and App Password first."}
                raw_host = (str(fields.get("smtp_host") or "") or def_smtp).strip()
                raw_port = fields.get("smtp_port") or def_port
                host, port, use_ssl = resolve_mail_defaults(sender=sender, host=raw_host, port=raw_port)
                ok, msg = MailerService().test_smtp_connection(sender=sender, password=pw, host=host, port=port, ssl_override=use_ssl)
                return (200 if ok else 400), {"ok": ok, "message": msg}
            if cid in ("chatgpt", "claude", "gemini", "deepseek", "grok", "perplexity"):
                role = str(fields.get("ai_role") or "seo").strip().lower()
                if role not in app_config.API_KEYS:
                    role = "seo"
                key_val = str(fields.get("api_key") or "").strip()
                if not key_val or key_val.startswith("••••") or key_val.startswith("configured"):
                    key_val = (app_config.API_KEYS.get(role, {}).get("key") or "").strip()
                if not key_val:
                    return 400, {"ok": False, "message": "Enter an OpenRouter API key first."}
                try:
                    import requests as _req
                    resp = _req.get(
                        "https://openrouter.ai/api/v1/auth/key",
                        headers={"Authorization": f"Bearer {key_val}"},
                        timeout=8,
                        allow_redirects=False,
                    )
                    ok = resp.status_code == 200
                    if ok:
                        info = (resp.json() or {}).get("data") or {}
                        lbl = str(info.get("label") or "").strip()
                        tier = "free-tier" if info.get("is_free_tier") else "paid/credits"
                        msg = f"OpenRouter API key verified ({tier}{f', {lbl}' if lbl else ''})."
                    else:
                        msg = f"OpenRouter returned HTTP {resp.status_code}: {resp.text[:120]}"
                    return (200 if ok else 400), {"ok": ok, "message": msg}
                except Exception as exc:
                    return 400, {"ok": False, "message": str(exc)}
            if cid in ("slack", "teams"):
                sec = get_channel_secret(f"int_{cid}")
                url = str(fields.get("webhook_url") or "").strip()
                if not url or url.startswith("••••"):
                    url = sec.get("webhook_url", "")
                if not url:
                    return 400, {"ok": False, "message": "Save or enter an incoming webhook URL first."}
                ok, detail, code = send_webhook_test(url, message="Findix365 integration connectivity check.")
                return (200 if ok else 400), {"ok": ok, "message": detail, "status_code": code}
            ok, detail, code = test_integration_connection(cid, fields=fields, saved=get_channel_secret(f"int_{cid}"))
            return (200 if ok else 400), {"ok": ok, "message": detail, "status_code": code}

        if path == "/api/mail/test-connection":
            prof = app_config.active_profile()
            sender = (body.get("smtp_email") or prof.get("smtp_email") or "").strip()
            pw = (body.get("smtp_password") or "").strip()
            if not pw or pw.startswith("••••") or pw.startswith("configured"):
                pw = prof.get("smtp_password") or ""
            raw_host = (body.get("smtp_host") or prof.get("smtp_host") or "").strip()
            raw_port = body.get("smtp_port") or prof.get("smtp_port")
            host, port, use_ssl = resolve_mail_defaults(sender=sender, host=raw_host, port=raw_port)
            ok, msg = MailerService().test_smtp_connection(sender=sender, password=pw, host=host, port=port, ssl_override=use_ssl)
            return (200 if ok else 400), {"ok": ok, "message": msg, "resolved": {"smtp_host": host, "smtp_port": port, "use_ssl": use_ssl}}

        if path == "/api/mail/send-test":
            prof = app_config.active_profile()
            sender = (prof.get("smtp_email") or "").strip()
            pw = prof.get("smtp_password") or ""
            if not sender or not pw:
                return 400, {"error": "Configure SMTP email and password in Settings before sending."}
            mailer = MailerService()
            ok, msg = mailer.send_test_email(
                sender=sender,
                password=pw,
                mail_format=body.get("mail_format") or prof.get("default_mail_format") or "clean_logo",
                attach_logo=bool(body.get("attach_logo", True)),
                custom_plain_text=body.get("body_text") or None,
            )
            return (200 if ok else 400), {"ok": ok, "message": msg}

        if path == "/api/mail/send-single":
            prof = app_config.active_profile()
            sender = (prof.get("smtp_email") or "").strip()
            pw = prof.get("smtp_password") or ""
            to_addr = (body.get("email") or "").strip()
            bname = (body.get("business_name") or "Partner").strip()
            if not to_addr:
                return 400, {"error": "Recipient email is required."}
            if not sender or not pw:
                return 400, {"error": "Configure SMTP credentials for the active company first."}
            mailer = MailerService()
            smtp = None
            try:
                smtp, conn_err = mailer.connect_smtp()
                if not smtp:
                    return 400, {"ok": False, "error": conn_err or "SMTP connection failed."}
                msg = mailer.prepare_email(
                    business_name=bname,
                    email_addr=to_addr,
                    query=body.get("sector") or "general",
                    custom_plain_text=body.get("body_text") or None,
                    mail_format=body.get("mail_format") or prof.get("default_mail_format") or "clean_logo",
                    attach_logo=bool(body.get("attach_logo", True)),
                    personalize=bool(body.get("personalize", True)),
                    subject_override=(body.get("subject") or "").strip() or None,
                )
                smtp.sendmail(sender, [to_addr], msg.as_string())
                self.db.mark_email_sent(bname)
                self.db.add_campaign_log(bname, to_addr, "MAIL", "SENT", app_config.ACTIVE_COMPANY)
                return 200, {"ok": True, "message": f"Email sent to {bname} ({to_addr})."}
            except Exception as exc:
                self.db.add_campaign_log(bname, to_addr, "MAIL", "BOUNCE", app_config.ACTIVE_COMPANY)
                return 400, {"ok": False, "error": str(exc)}
            finally:
                if smtp is not None:
                    try:
                        smtp.quit()
                    except Exception:
                        pass

        if path == "/api/mail/bulk-start":
            return self._start_bulk_mail_job(body)

        if path == "/api/mail/bulk-stop":
            self._bulk_mail_stop.set()
            return 200, {"ok": True}

        if path == "/api/mail/spam-check":
            res = analyze_spam_risk(body.get("subject", ""), body.get("body_text", ""))
            return 200, {"ok": True, "analysis": res}

        if path == "/api/mail/health-check":
            prof = app_config.active_profile()
            domain = (body.get("domain") or prof.get("website") or prof.get("smtp_email") or "").strip()
            dns_res = check_domain_deliverability_dns(domain)
            q_cfg = self.outbox.config
            pending_cnt = int(body.get("total_targets") or len(self.db.get_leads()))
            plan = calculate_delivery_plan(
                pending_count=pending_cnt,
                min_delay_sec=int(body.get("min_delay_sec") or q_cfg.get("min_delay_sec", 55)),
                max_delay_sec=int(body.get("max_delay_sec") or q_cfg.get("max_delay_sec", 125)),
                hourly_limit=int(body.get("hourly_limit") or q_cfg.get("hourly_limit", 20)),
                daily_limit=int(body.get("daily_limit") or q_cfg.get("daily_limit", 80)),
            )
            return 200, {"ok": True, "dns": dns_res, "plan": plan}

        # --- Outbox Queue ---
        if path == "/api/mail/queue/enqueue":
            payload = dict(body)
            payload["targets"] = payload.get("targets") or payload.get("items") or []
            if "body_text" in payload and not payload.get("text"):
                payload["text"] = payload["body_text"]
            if "mail_format" in payload and not payload.get("format"):
                payload["format"] = payload["mail_format"]
            return 200, self.outbox.enqueue_targets(payload)

        if path == "/api/mail/queue/config":
            return 200, self.outbox.update_config(body)

        if path == "/api/mail/queue/send-one":
            item_id = body.get("item_id")
            ok, msg = self.outbox.send_one_now(
                item_id=int(item_id) if item_id is not None else None,
                override_subject=body.get("subject") or None,
                override_text=body.get("body_text") or None,
            )
            return (200 if ok else 400), {"ok": ok, "message": msg, "queue_status": self.outbox.get_status()}

        if path == "/api/mail/queue/mark-manual":
            item_id = body.get("item_id")
            if item_id is None:
                return 400, {"error": "item_id is required."}
            action = (body.get("action") or "sent").strip()
            return 200, self.outbox.mark_item_manual_done(int(item_id), action=action)

        if path == "/api/mail/queue/start":
            mode = (body.get("mode") or "auto").strip()
            batch_size = int(body.get("batch_size") or 10)
            code, res = self.outbox.start_worker(mode=mode, batch_size=batch_size)
            return code, res

        if path == "/api/mail/queue/pause":
            return 200, self.outbox.pause()

        if path == "/api/mail/queue/clear":
            only_done = bool(body.get("only_completed", False))
            removed = self.db.clear_queue(only_completed=only_done)
            return 200, {"ok": True, "removed": removed, "queue_status": self.outbox.get_status()}

        if path == "/api/mail/queue/retry-failed":
            return 200, self.outbox.requeue_failed()

        # --- IMAP Tracker ---
        if path == "/api/imap/test":
            prof = app_config.active_profile()
            raw_pw = str(body.get("password") or "").strip()
            clean_pw = None if (not raw_pw or raw_pw.startswith("••••") or raw_pw.startswith("configured")) else raw_pw
            ok, msg, diag = imap_service.test_connection(
                email_addr=body.get("email") or None,
                password=clean_pw,
                host=body.get("host") or body.get("smtp_host") or None,
                port=int(body.get("port") or 993),
            )
            return (200 if ok else 400), {"ok": ok, "message": msg, "diagnostics": diag}

        if path == "/api/imap/check-now":
            res = imap_service.check_inbox_once(target_db=self.db)
            return 200, {"ok": True, "result": res, "imap_status": imap_service.get_status()}

        if path == "/api/imap/toggle-auto":
            enabled = bool(body.get("enabled", False))
            interval = body.get("interval_sec")
            res = imap_service.set_auto_polling(enabled, interval_sec=int(interval) if interval else None)
            return 200, {"ok": True, "imap_status": res}

        # --- WhatsApp Helper ---
        if path == "/api/whatsapp/link":
            bname = (body.get("business_name") or "").strip()
            phone = (body.get("phone") or "").strip()
            sector = (body.get("sector") or "general").strip()
            custom_tpl = body.get("template")
            if custom_tpl:
                wa_service.set_template(custom_tpl)
            digits = wa_service.clean_phone(phone)
            if not digits:
                return 400, {"error": "Invalid phone number for WhatsApp link."}
            msg = wa_service.build_message(bname, sector=sector)
            url = wa_service.build_url(digits, msg)
            if bname:
                self.db.add_campaign_log(bname, digits, "WHATSAPP", "SENT", app_config.ACTIVE_COMPANY)
            return 200, {"ok": True, "url": url, "message": msg, "phone_digits": digits}

        # --- SEO, GEO, Compare, Traffic, Domain, AI Chat, Regional Competitors ---
        if path == "/api/seo/competitor":
            url = normalize_and_validate_url(body.get("url") or "")
            if not url:
                return 400, {"error": "Provide a valid public HTTP(S) website URL."}
            res = seo_engine.analyze_competitor_website(url, use_ai=bool(body.get("use_ai", False)))
            return 200, {"ok": True, "data": res}

        if path == "/api/seo/geo":
            url = normalize_and_validate_url(body.get("url") or "")
            if not url:
                return 400, {"error": "Provide a valid public HTTP(S) website URL."}
            res = seo_engine.analyze_geo_readiness(url)
            return 200, {"ok": True, "data": res}

        if path == "/api/compare/companies":
            url_a = normalize_and_validate_url(body.get("url_a") or "")
            url_b = normalize_and_validate_url(body.get("url_b") or "")
            kw = (body.get("keyword") or "").strip()
            if not url_a or not url_b:
                return 400, {"error": "Provide two valid public URLs to compare."}
            res = seo_engine.compare_companies(url_a, url_b, keyword=kw)
            return 200, {"ok": True, "data": res}

        if path == "/api/seo/trends":
            raw_kw = body.get("keywords") or body.get("keyword") or "commercial interiors"
            kw_list = [k.strip() for k in raw_kw.split(",") if k.strip()] if isinstance(raw_kw, str) else list(raw_kw)
            timeframe = (body.get("timeframe") or "today 3-m").strip()
            res = seo_engine.get_trends(kw_list[:5], timeframe=timeframe)
            return 200, {"ok": True, "data": res}

        if path == "/api/traffic/analyze":
            url = normalize_and_validate_url(body.get("url") or "")
            if not url:
                return 400, {"error": "Provide a valid public HTTP(S) website URL."}
            res = traffic_engine.analyze_traffic(url)
            return 200, {"ok": True, "data": res}

        if path == "/api/domain/analyze":
            url = normalize_and_validate_url(body.get("url") or "")
            kw = (body.get("keyword") or "").strip()
            if not url:
                return 400, {"error": "Provide a valid public domain or URL."}
            domain = traffic_engine.clean_domain(url)
            age_info = seo_engine.get_domain_age(domain)
            da_info = seo_engine.get_domain_authority_score(url, domain_age_years=int(age_info.get("age_years") or 0))
            backlinks = seo_engine.estimate_backlinks(domain, da_score=int(da_info.get("da_score") or 0), age_info=age_info)
            traffic = traffic_engine.analyze_traffic(url)
            site_audit = seo_engine.analyze_competitor_website(url)
            people_intel = seo_engine.extract_public_contacts_and_people(url)
            serp = seo_engine.get_serp_position(domain, kw, da_score=int(da_info.get("da_score") or 0)) if kw else {}
            benchmark = seo_engine.analyze_industry_benchmark(kw) if kw and body.get("include_benchmark") else {}
            ai_strategy = None
            if kw and body.get("include_ai") and benchmark:
                ai_strategy = ai_orchestrator.generate_macro_market_strategy(
                    {"domain": domain, "da": da_info.get("da_score"), "age": age_info.get("age_years")},
                    benchmark,
                    kw,
                )
            return 200, {
                "ok": True,
                "data": {
                    "domain": domain,
                    "age": age_info,
                    "authority": da_info,
                    "backlinks": backlinks,
                    "traffic": traffic,
                    "people_intel": people_intel,
                    "audit": site_audit,
                    "serp": serp,
                    "benchmark": benchmark,
                    "ai_strategy": ai_strategy,
                },
            }

        if path == "/api/intel/people":
            url = normalize_and_validate_url(body.get("url") or "")
            if not url:
                return 400, {"error": "Provide a valid public HTTP(S) domain or URL."}
            res = seo_engine.extract_public_contacts_and_people(url)
            return (200 if not res.get("error") else 400), res

        if path == "/api/chat/load-site":
            url = normalize_and_validate_url(body.get("url") or "")
            if not url:
                return 400, {"error": "Provide a valid public URL to load."}
            resp = fetch_html_limited(url, max_bytes=1_500_000, timeout=12)
            if not resp:
                return 400, {"error": f"Could not fetch website content from {url}."}
            from bs4 import BeautifulSoup
            soup = BeautifulSoup(resp.text, "html.parser")
            for tag in soup(["script", "style", "noscript"]):
                tag.decompose()
            title = soup.title.string.strip() if soup.title and soup.title.string else url
            clean_text = re.sub(r"\s+", " ", soup.get_text(" ", strip=True))[:12000]
            self._chat_sites[url] = {"url": url, "title": title, "text": clean_text}
            return 200, {
                "ok": True,
                "url": url,
                "title": title,
                "char_count": len(clean_text),
                "preview": clean_text[:360],
            }

        if path == "/api/chat/ask":
            url = normalize_and_validate_url(body.get("url") or "")
            history = body.get("history") or []
            question = (body.get("question") or "").strip()
            if not question:
                return 400, {"error": "Question text is required."}
            site_ctx = self._chat_sites.get(url or "", {})
            context_text = site_ctx.get("text") or body.get("context_text") or ""
            if not context_text:
                return 400, {"error": "Load a target website first before asking questions."}
            safe_history = []
            if isinstance(history, list):
                for entry in history[-20:]:
                    if not isinstance(entry, dict):
                        continue
                    role = str(entry.get("role") or "").strip().lower()
                    content = str(entry.get("content") or "").strip()
                    if role in ("user", "assistant") and content:
                        safe_history.append({"role": role, "content": content[:4000]})
            full_history = safe_history + [{"role": "user", "content": question}]
            res = ai_orchestrator.chat_with_domain(context_text, full_history)
            if res.get("error"):
                return 400, {"ok": False, "error": res["error"]}
            return 200, {"ok": True, "answer": res.get("result", "")}

        if path == "/api/competitors/start":
            query = (body.get("query") or "").strip()
            city = (body.get("city") or app_config.APP_SETTINGS["default_city"]).strip()
            limit = max(1, min(int(body.get("limit") or 6), 15))
            if not query:
                return 400, {"error": "Search query is required for competitor discovery."}
            return self._start_competitor_job(query, city, limit=limit)

        if path == "/api/competitors/pdf":
            with self._lock:
                items = list(self._competitor_state.get("items") or [])
                city = self._competitor_state.get("city") or app_config.APP_SETTINGS["default_city"]
            if not items:
                return 400, {"error": "Run a regional competitor analysis first."}
            out_dir = Path(get_data_path("exports"))
            out_dir.mkdir(parents=True, exist_ok=True)
            fname = f"findix365_competitors_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf"
            out_path = out_dir / fname
            ok = generate_competitor_pdf(items, city, app_config.active_profile(), str(out_path))
            if not ok:
                return 500, {"error": "Failed to generate competitor PDF."}
            with self._lock:
                self._competitor_state["last_pdf"] = str(out_path)
            return 200, {"ok": True, "filename": fname, "download_url": "/api/competitors/pdf-download"}

        # --- Profiles & API Keys (.env defaults + local overrides) ---
        if path == "/api/profiles/select":
            cname = (body.get("company") or "").strip()
            if cname not in app_config.COMPANY_PROFILES:
                return 404, {"error": f"Company profile not found: {cname}"}
            app_config.set_active_company(cname)
            return 200, {"ok": True, "bootstrap": self.get_bootstrap(token=session_token)}

        if path == "/api/profiles/create":
            cname = (body.get("company") or body.get("display_name") or "").strip()
            if not cname:
                return 400, {"error": "Company profile name is required."}
            if cname in app_config.COMPANY_PROFILES:
                return 409, {"error": f"Profile '{cname}' already exists."}
            app_config.COMPANY_PROFILES[cname] = {
                "smtp_email": (body.get("smtp_email") or "").strip(),
                "smtp_password": (body.get("smtp_password") or "").strip(),
                "smtp_host": (body.get("smtp_host") or "smtp.gmail.com").strip(),
                "smtp_port": app_config._safe_int(body.get("smtp_port"), 465),
                "imap_host": (body.get("imap_host") or "imap.gmail.com").strip(),
                "display_name": cname,
                "phone": (body.get("phone") or "").strip(),
                "website": (body.get("website") or "").strip(),
                "address": (body.get("address") or "").strip(),
                "logo_url": (body.get("logo_url") or "").strip(),
                "logo_local": "",
                "instagram": (body.get("instagram") or "").strip(),
                "color": (body.get("color") or "#0891b2").strip(),
                "store_type": (body.get("store_type") or "Merkez").strip(),
                "tax_office": (body.get("tax_office") or "").strip(),
                "tax_id": (body.get("tax_id") or "").strip(),
                "mersis_no": (body.get("mersis_no") or "").strip(),
                "iban": (body.get("iban") or "").strip(),
                "signature_title": (body.get("signature_title") or f"{cname} İş Geliştirme").strip(),
                "default_mail_format": "clean_logo",
                "signature_text": f"Saygılarımızla,\n{cname}",
            }
            app_config.set_active_company(cname)
            app_config.save_profiles()
            provision_auto_groups(self.db)
            return 200, {"ok": True, "bootstrap": self.get_bootstrap(token=session_token)}

        if path == "/api/profiles/delete":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to delete a company/store profile."}
            cname = (body.get("company") or "").strip()
            if cname not in app_config.COMPANY_PROFILES:
                return 404, {"error": f"Profile '{cname}' not found."}
            if len(app_config.COMPANY_PROFILES) <= 1:
                return 400, {"error": "Cannot delete the last remaining company profile."}
            app_config.COMPANY_PROFILES.pop(cname, None)
            if app_config.ACTIVE_COMPANY == cname:
                app_config.set_active_company(next(iter(app_config.COMPANY_PROFILES.keys())))
            app_config.save_profiles()
            self._invalidate_logo_cache(cname)
            return 200, {"ok": True, "bootstrap": self.get_bootstrap(token=session_token)}

        if path == "/api/profiles/save":
            cname = (body.get("company") or app_config.ACTIVE_COMPANY).strip()
            if cname not in app_config.COMPANY_PROFILES:
                return 404, {"error": f"Profile '{cname}' not found."}
            target = app_config.COMPANY_PROFILES[cname]
            editable = [
                "display_name", "smtp_email", "smtp_username", "smtp_host", "imap_host", "webmail_url",
                "phone", "website", "address", "logo_url", "instagram",
                "color", "signature_title", "default_mail_format", "signature_text",
                "store_type", "tax_office", "tax_id", "mersis_no", "iban",
            ]
            for fld in editable:
                if fld in body and body[fld] is not None:
                    target[fld] = str(body[fld]).strip()
            if body.get("logo_reset"):
                old_logo = (target.get("logo_local") or "").strip()
                target["logo_local"] = ""
                if old_logo:
                    try:
                        old_p = Path(old_logo)
                        if old_p.is_file() and str(get_data_path("logos")).lower() in str(old_p.resolve()).lower():
                            old_p.unlink()
                    except OSError:
                        pass
            if "smtp_port" in body and body["smtp_port"] is not None:
                target["smtp_port"] = app_config._safe_int(body["smtp_port"], target.get("smtp_port", 465))
            new_pw = (body.get("smtp_password") or "").strip()
            if new_pw and not new_pw.startswith("••••") and not new_pw.startswith("configured"):
                target["smtp_password"] = new_pw
            app_config.save_profiles()
            self._invalidate_logo_cache(cname)
            return 200, {"ok": True, "bootstrap": self.get_bootstrap(token=session_token)}

        if path == "/api/profiles/upload-logo":
            cname = (body.get("company") or app_config.ACTIVE_COMPANY).strip()
            if cname not in app_config.COMPANY_PROFILES:
                return 404, {"error": "Active profile not found."}
            filename = os.path.basename((body.get("filename") or "logo.png").strip())
            ext = Path(filename).suffix.lower()
            if ext not in (".png", ".jpg", ".jpeg", ".webp", ".svg"):
                return 400, {"error": "Logo must be PNG, JPG, WEBP, or SVG."}
            raw_b64 = (body.get("data_url") or body.get("content_b64") or "").strip()
            if "," in raw_b64 and raw_b64.startswith("data:"):
                raw_b64 = raw_b64.split(",", 1)[1]
            if not raw_b64:
                return 400, {"error": "Logo payload is empty."}
            try:
                img_bytes = base64.b64decode(raw_b64, validate=True)
            except Exception:
                return 400, {"error": "Invalid base64 image payload."}
            if len(img_bytes) > 4 * 1024 * 1024:
                return 400, {"error": "Logo image exceeds 4 MB limit."}
            try:
                opt_bytes, out_ext, logo_stats = _optimize_logo_bytes(img_bytes, ext, max_px=384)
            except ValueError as ve:
                return 400, {"error": str(ve)}
            logos_dir = Path(get_data_path("logos"))
            logos_dir.mkdir(parents=True, exist_ok=True)
            safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", cname).strip("_").lower() or "company"
            # Remove stale older logo variants for this profile slug
            for prev_f in logos_dir.glob(f"{safe_slug}.*"):
                if prev_f.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".svg"):
                    try:
                        prev_f.unlink()
                    except OSError:
                        pass
            out_file = logos_dir / f"{safe_slug}{out_ext}"
            out_file.write_bytes(opt_bytes)
            app_config.COMPANY_PROFILES[cname]["logo_local"] = str(out_file)
            app_config.save_profiles()
            self._invalidate_logo_cache(cname)
            return 200, {
                "ok": True,
                "logo_stats": logo_stats,
                "bootstrap": self.get_bootstrap(token=session_token),
            }

        if path == "/api/api-keys/save":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to update OpenRouter API keys."}
            updates = body.get("api_keys") or body
            for role, info in app_config.API_KEYS.items():
                if role in updates and isinstance(updates[role], dict):
                    item = updates[role]
                    if item.get("model"):
                        info["model"] = str(item["model"]).strip()
                    new_key = (item.get("key") or "").strip()
                    if new_key and not new_key.startswith("••") and not new_key.startswith("configured"):
                        info["key"] = new_key
            app_config.save_api_keys()
            return 200, {"ok": True, "api_keys": self._masked_api_keys()}

        if path == "/api/api-keys/test":
            role = (body.get("role") or "seo").strip()
            info = app_config.API_KEYS.get(role)
            if not info:
                return 404, {"error": f"Unknown API key role: {role}"}
            key = (info.get("key") or "").strip()
            if not key:
                return 400, {"ok": False, "error": f"No OpenRouter API key configured for '{role}'."}
            req = urllib.request.Request(
                "https://openrouter.ai/api/v1/auth/key",
                headers={"Authorization": f"Bearer {key}", "User-Agent": "Findix365/4.0"},
            )
            try:
                with urllib.request.urlopen(req, timeout=8) as resp:
                    status_ok = resp.status == 200
                return 200, {"ok": status_ok, "message": f"OpenRouter '{role}' key verified successfully."}
            except Exception as exc:
                return 400, {"ok": False, "error": f"Verification failed: {exc}"}

        if path == "/api/cache/clear":
            try:
                maps_cache.clear()
                self._static_cache.clear()
                self._ttl_cache.clear()
                self._invalidate_logo_cache()
            except Exception as exc:
                logger.error("Cache clear failed: %s", exc, exc_info=True)
                return 500, {"error": "Internal server error."}
            return 200, {"ok": True, "stats": maps_cache.stats()}

        if path == "/api/system/optimize":
            t0 = time.perf_counter()
            before_mem = get_process_memory_mb()["rss_mb"]
            do_vacuum = bool(body.get("vacuum", False))
            clear_caches = bool(body.get("clear_caches", True))
            clear_maps = bool(body.get("clear_maps", False))
            cleared = {"static": 0, "ttl": 0, "logos": 0, "maps_pruned": 0}
            if clear_caches:
                cleared["static"] = self._static_cache.clear()
                cleared["ttl"] = self._ttl_cache.clear()
                with self._logo_cache_lock:
                    cleared["logos"] = len(self._logo_cache)
                    self._logo_cache.clear()
            if clear_maps:
                maps_cache.clear()
            else:
                cleared["maps_pruned"] = maps_cache.prune_expired()
            db_res = self.db.optimize_memory(vacuum=do_vacuum)
            gc_freed = gc.collect()
            self._ttl_cache.invalidate("db_health")
            after_stats = self.get_performance_stats()
            after_mem = after_stats["memory"]["rss_mb"]
            return 200, {
                "ok": True,
                "before_rss_mb": before_mem,
                "after_rss_mb": after_mem,
                "freed_rss_mb": round(max(0.0, before_mem - after_mem), 2),
                "gc_collected": gc_freed,
                "cleared": cleared,
                "db": db_res,
                "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 1),
                "stats": after_stats,
            }

        # --- Tasks & Visual Flow Planner Links ---
        if path == "/api/tasks":
            title = (body.get("title") or "").strip()
            if not title:
                return 400, {"error": "Task title is required."}
            m_url = str(body.get("meeting_url") or "").strip()
            if m_url and not m_url.lower().startswith(("http://", "https://")):
                m_url = ""
            tid = self.db.add_task(
                title=title,
                company=(body.get("company") or "").strip(),
                due_date=(body.get("due_date") or "").strip(),
                priority=(body.get("priority") or "Normal").strip(),
                note=(body.get("note") or "").strip(),
                owner_user=(body.get("owner_user") or op_user).strip(),
                group_name=(body.get("group_name") or "").strip(),
                lead_name=(body.get("lead_name") or "").strip(),
                pos_x=body.get("pos_x"),
                pos_y=body.get("pos_y"),
                node_color=(body.get("node_color") or "").strip(),
                start_time=(body.get("start_time") or "").strip(),
                end_time=(body.get("end_time") or "").strip(),
                activity_type=(body.get("activity_type") or "task").strip(),
                location=(body.get("location") or "").strip(),
                meeting_url=m_url,
                participants=(body.get("participants") or "").strip(),
                reminder_minutes=int(body.get("reminder_minutes") or 0),
                recurrence=(body.get("recurrence") or "none").strip(),
            )
            return 200, {
                "ok": True,
                "task_id": tid,
                "tasks": self.db.get_tasks("All"),
                "task_links": self.db.get_task_links(),
                "open_count": self.db.open_task_count(),
            }

        if path == "/api/tasks/update":
            tid = body.get("id")
            if tid is None:
                return 400, {"error": "Task id is required."}
            m_url = body.get("meeting_url")
            if m_url is not None:
                ms = str(m_url).strip()
                m_url = ms if (not ms or ms.lower().startswith(("http://", "https://"))) else ""
            ok = self.db.update_task(
                int(tid),
                title=body.get("title"),
                company=body.get("company"),
                due_date=body.get("due_date"),
                priority=body.get("priority"),
                status=body.get("status"),
                note=body.get("note"),
                owner_user=body.get("owner_user"),
                group_name=body.get("group_name"),
                lead_name=body.get("lead_name"),
                pos_x=body.get("pos_x"),
                pos_y=body.get("pos_y"),
                node_color=body.get("node_color"),
                start_time=body.get("start_time"),
                end_time=body.get("end_time"),
                activity_type=body.get("activity_type"),
                location=body.get("location"),
                meeting_url=m_url,
                participants=body.get("participants"),
                reminder_minutes=body.get("reminder_minutes"),
                recurrence=body.get("recurrence"),
            )
            if not ok:
                return 404, {"error": "Task not found or no valid fields supplied."}
            return 200, {
                "ok": True,
                "tasks": self.db.get_tasks("All"),
                "task_links": self.db.get_task_links(),
                "open_count": self.db.open_task_count(),
            }

        if path == "/api/tasks/reminders/ack":
            tid = body.get("id")
            if tid is None:
                return 400, {"error": "Task id is required."}
            self.db.mark_reminder_fired(int(tid))
            return 200, {"ok": True}

        if path == "/api/tasks/whatsapp-share":
            tid = body.get("id")
            task_obj = None
            if tid is not None:
                task_obj = next((t for t in self.db.get_tasks("All") if int(t.get("id") or 0) == int(tid)), None)
            if not task_obj and body.get("title"):
                task_obj = dict(body)
            if not task_obj:
                return 404, {"error": "Task not found."}
            from src.services.whatsapp import WhatsAppService
            wa_svc = WhatsAppService()
            prof = app_config.active_profile()
            msg_txt = wa_svc.build_task_announcement(
                task_obj,
                company_name=prof.get("display_name") or app_config.ACTIVE_COMPANY,
                lang=(body.get("lang") or "tr"),
            )
            group_name = str(task_obj.get("group_name") or "").strip()
            wa_group_link = ""
            matched_slug = ""
            if group_name:
                for ch in self.db.get_team_channels():
                    if str(ch.get("name") or "").strip().lower() == group_name.lower() or str(ch.get("slug") or "").strip().lower() == group_name.lower():
                        matched_slug = str(ch.get("slug") or "")
                        cand = str(ch.get("wa_group_link") or "").strip()
                        if cand.lower().startswith(("https://chat.whatsapp.com/", "https://wa.me/", "https://api.whatsapp.com/")):
                            wa_group_link = cand
                        break
            share_url = wa_svc.build_share_url(msg_txt)
            if matched_slug and hasattr(self.db, "add_team_message"):
                try:
                    self.db.add_team_message(
                        channel_slug=matched_slug,
                        sender=op_user or "operator",
                        body=msg_txt,
                        kind="dispatch",
                        task_id=int(task_obj["id"]) if task_obj.get("id") else None,
                    )
                except Exception:
                    pass
            return 200, {
                "ok": True,
                "message": msg_txt,
                "share_url": share_url,
                "wa_group_link": wa_group_link,
                "group_name": group_name,
            }

        if path == "/api/tasks/layout":
            positions = body.get("positions")
            if not isinstance(positions, list):
                return 400, {"error": "positions must be a JSON list."}
            updated = self.db.save_task_positions(positions)
            return 200, {
                "ok": True,
                "updated": updated,
                "tasks": self.db.get_tasks("All"),
                "task_links": self.db.get_task_links(),
            }

        if path == "/api/tasks/links":
            src = body.get("from_task_id")
            dst = body.get("to_task_id")
            if src is None or dst is None:
                return 400, {"error": "from_task_id and to_task_id are required."}
            link = self.db.add_task_link(
                from_task_id=int(src),
                to_task_id=int(dst),
                link_type=(body.get("link_type") or "next").strip(),
                label=(body.get("label") or "").strip(),
            )
            if not link:
                return 400, {"error": "Invalid link (tasks must exist and differ)."}
            return 200, {
                "ok": True,
                "link": link,
                "task_links": self.db.get_task_links(),
            }

        if path == "/api/tasks/links/delete":
            lid = body.get("id")
            if lid is None:
                return 400, {"error": "Link id is required."}
            ok = self.db.delete_task_link(int(lid))
            if not ok:
                return 404, {"error": "Link not found."}
            return 200, {
                "ok": True,
                "task_links": self.db.get_task_links(),
            }

        if path == "/api/tasks/status":
            tid = body.get("id")
            status = (body.get("status") or "").strip()
            if tid is None or status not in ("Pending", "In Progress", "Completed"):
                return 400, {"error": "Valid task id and status are required."}
            prev = next((t for t in self.db.get_tasks("All") if int(t.get("id") or 0) == int(tid)), None)
            self.db.update_task_status(int(tid), status)
            next_id = None
            if status == "Completed" and prev and prev.get("status") != "Completed" and (prev.get("recurrence") or "none") != "none":
                next_id = self.db.advance_recurring_task(int(tid))
            return 200, {
                "ok": True,
                "next_recurring_id": next_id,
                "tasks": self.db.get_tasks("All"),
                "task_links": self.db.get_task_links(),
                "open_count": self.db.open_task_count(),
            }

        if path == "/api/tasks/delete":
            tid = body.get("id")
            if tid is None:
                return 400, {"error": "Task id is required."}
            self.db.delete_task(int(tid))
            return 200, {
                "ok": True,
                "tasks": self.db.get_tasks("All"),
                "task_links": self.db.get_task_links(),
                "open_count": self.db.open_task_count(),
            }

        # --- Internal Team Chat, Auto-Grouping & WhatsApp Single-Source Dispatch ---
        if path == "/api/team/auto-group":
            sync = provision_auto_groups(self.db)
            active_ch = (body.get("channel") or "general").strip().lower()
            return 200, {
                "ok": True,
                "sync": sync,
                "team": self._team_state(channel_slug=active_ch),
            }

        if path == "/api/team/channels":
            raw_slug = (body.get("slug") or "").strip().lower()
            name = (body.get("name") or "").strip()
            slug = raw_slug or slugify_channel(name)
            if not slug:
                return 400, {"error": "Channel name or slug is required."}
            if "wa_group_link" in body:
                ok_wa, clean_wa_or_err = validate_wa_group_link(body.get("wa_group_link") or "")
                if not ok_wa:
                    return 400, {"error": clean_wa_or_err}
                wa_val = clean_wa_or_err
            else:
                wa_val = None
            existing = self.db.get_team_channel(slug)
            if existing and not body.get("allow_update") and not raw_slug:
                return 409, {"error": f"Channel '#{existing.get('name', slug)}' already exists."}
            if existing and not name:
                name = existing.get("name", slug)
            ch = self.db.upsert_team_channel(
                slug=slug,
                name=name or slug.title(),
                kind=(existing.get("kind") if existing else (body.get("kind") or "custom")),
                description=body.get("description") if "description" in body else (existing.get("description", "") if existing else ""),
                company=body.get("company") if "company" in body else (existing.get("company", app_config.ACTIVE_COMPANY) if existing else app_config.ACTIVE_COMPANY),
                department=body.get("department") if "department" in body else (existing.get("department", "General") if existing else "General"),
                wa_group_link=wa_val if (wa_val is not None and (wa_val != "" or body.get("clear_wa_link"))) else None,
                members=body.get("members") if isinstance(body.get("members"), list) else None,
                auto_created=bool(existing.get("auto_created")) if existing else False,
            )
            if not ch:
                return 500, {"error": "Failed to save team channel."}
            return 200, {"ok": True, "channel": ch, "team": self._team_state(channel_slug=ch["slug"])}

        if path == "/api/team/channels/delete":
            slug = (body.get("slug") or "").strip().lower()
            if not slug or slug == "general":
                return 400, {"error": "Core '#general' channel cannot be removed."}
            deleted = self.db.delete_team_channel(slug)
            if not deleted:
                return 404, {"error": f"Channel '{slug}' not found."}
            return 200, {"ok": True, "team": self._team_state(channel_slug="general")}

        if path == "/api/team/send":
            ch_slug = (body.get("channel_slug") or body.get("channel") or "general").strip().lower() or "general"
            raw_body = (body.get("body") or body.get("message") or "").strip()
            if not raw_body:
                return 400, {"error": "Message body is required."}
            if not self.db.get_team_channel(ch_slug):
                provision_auto_groups(self.db)
            ch = self.db.get_team_channel(ch_slug) or {"slug": ch_slug, "name": ch_slug.title(), "company": app_config.ACTIVE_COMPANY, "wa_group_link": ""}

            parsed = parse_chat_command(raw_body)
            assignee = (body.get("assignee") or parsed["assignee"] or "").strip().lower()
            priority = (body.get("priority") or parsed["priority"] or "Normal").strip()
            if priority not in ("High", "Normal", "Low"):
                priority = "Normal"
            due_date = (body.get("due_date") or parsed["due_date"] or "").strip()
            lead_name = (body.get("lead_name") or "").strip()
            create_task = bool(body.get("create_task") or parsed["is_task_cmd"] or (body.get("assign_mode") == "task"))

            sender_name = (current_user or {}).get("display_name") or (body.get("sender_name") or "").strip() or op_user or "Team Lead"
            sender_user = op_user or (body.get("sender_user") or "operator").strip() or "operator"

            task_id = None
            msg_type = "chat"
            if create_task:
                task_title = (body.get("task_title") or parsed["clean_title"] or raw_body)[:220]
                task_note = f"Channel #{ch.get('name', ch_slug)}" + (f" | Lead: {lead_name}" if lead_name else "")
                task_comp = (body.get("company") or lead_name or ch.get("company") or app_config.ACTIVE_COMPANY).strip()
                task_id = self.db.add_task(
                    title=task_title,
                    company=task_comp,
                    due_date=due_date,
                    priority=priority,
                    note=task_note,
                    owner_user=assignee or sender_user,
                    group_name=(ch.get("name") or ch_slug).strip(),
                    lead_name=lead_name,
                )
                msg_type = "assignment"
                if lead_name:
                    self.db.log_timeline(lead_name, "TEAM_ASSIGNMENT", f"Assigned to @{assignee or sender_user}: {task_title}")

            dispatch = build_single_source_dispatch(
                self.db,
                channel=ch,
                sender_name=sender_name,
                body=parsed["clean_title"] if create_task else raw_body,
                assignee=assignee,
                priority=priority,
                due_date=due_date,
                lead_name=lead_name,
                task_id=task_id,
                company_name=ch.get("company") or app_config.ACTIVE_COMPANY,
            )

            saved_msg = self.db.add_team_message(
                channel_slug=ch_slug,
                sender_user=sender_user,
                sender_name=sender_name,
                body=parsed["clean_title"] if parsed["is_task_cmd"] else raw_body,
                message_type=msg_type,
                assignee=assignee,
                task_id=task_id,
                lead_name=lead_name,
                priority=priority,
                due_date=due_date,
                wa_dispatch_text=dispatch["text"] if (create_task or body.get("include_whatsapp") or ch.get("wa_group_link")) else "",
                wa_dispatch_url=dispatch["primary_url"] if (create_task or body.get("include_whatsapp") or ch.get("wa_group_link")) else "",
            )
            return 200, {
                "ok": True,
                "message": saved_msg,
                "task_id": task_id,
                "dispatch": dispatch,
                "team": self._team_state(channel_slug=ch_slug),
                "tasks": self.db.get_tasks("All"),
                "open_count": self.db.open_task_count(),
            }

        if path == "/api/team/messages/delete":
            mid = body.get("id")
            if mid is None:
                return 400, {"error": "Message id is required."}
            ch_slug = (body.get("channel_slug") or "general").strip().lower()
            self.db.delete_team_message(int(mid))
            return 200, {"ok": True, "team": self._team_state(channel_slug=ch_slug)}

        if path == "/api/team/operators/update":
            uname = (body.get("username") or "").strip().lower()
            if not uname:
                return 400, {"error": "Operator username is required."}
            is_admin = bool(current_user and current_user.get("role") == "admin")
            if self.db.is_auth_required() and not is_admin and uname != op_user.lower():
                return 403, {"ok": False, "error": "Only admin operators can modify other operator profiles."}
            requested_role = body.get("role")
            if requested_role is not None:
                req_role_clean = str(requested_role).strip().lower()
                if req_role_clean == "admin" and not is_admin:
                    return 403, {"ok": False, "error": "Admin privileges required to assign admin role."}
                role_to_apply = req_role_clean if is_admin else None
            else:
                role_to_apply = None
            ok, msg, usr = self.db.update_user_profile(
                username=uname,
                display_name=body.get("display_name"),
                email=body.get("email"),
                phone=body.get("phone"),
                department=body.get("department"),
                role=role_to_apply,
            )
            if not ok:
                return 404, {"ok": False, "error": msg}
            provision_auto_groups(self.db)
            return 200, {
                "ok": True,
                "message": msg,
                "user": usr,
                "auth": self._auth_state(session_token),
                "team": self._team_state(channel_slug=(body.get("channel_slug") or "general")),
            }

        if path == "/api/team/health-check":
            rep = run_channel_health_check(self.db)
            ch_slug = (body.get("channel_slug") or "general").strip().lower()
            return 200, {
                "ok": rep["ok"],
                "report": rep,
                "team": self._team_state(channel_slug=ch_slug),
            }

        # --- Customizable Inventory, Sales Channels, Logo ERP & Trendyol Sync ---
        if path == "/api/inventory/custom-fields":
            fields = body.get("fields")
            if not isinstance(fields, list):
                return 400, {"error": "fields must be a JSON list."}
            saved = self.db.set_inventory_custom_fields(fields)
            return 200, {"ok": True, "custom_fields": saved, "inventory": self._inventory_state()}

        if path == "/api/inventory/items":
            if not (body.get("sku") or body.get("code") or "").strip() or not (body.get("name") or "").strip():
                return 400, {"error": "SKU code and product name are required."}
            payload = dict(body)
            payload["operator"] = op_user or payload.get("operator") or "operator"
            item = self.db.upsert_inventory_item(payload)
            if not item:
                return 400, {"error": "Could not save inventory item."}
            return 200, {"ok": True, "item": item, "inventory": self._inventory_state()}

        if path == "/api/inventory/items/delete":
            sku = (body.get("sku") or "").strip()
            if not sku:
                return 400, {"error": "SKU is required."}
            if not self.db.delete_inventory_item(sku):
                return 404, {"error": f"SKU '{sku}' not found."}
            return 200, {"ok": True, "inventory": self._inventory_state()}

        if path == "/api/inventory/channels":
            name = (body.get("name") or "").strip()
            slug = (body.get("slug") or "").strip()
            if not name and not slug:
                return 400, {"error": "Channel name or slug is required."}
            base_url = (body.get("base_url") or "").strip()
            if base_url and not base_url.startswith(("http://", "https://")):
                base_url = "https://" + base_url
            if base_url and not normalize_and_validate_url(base_url):
                return 400, {"error": "Channel base URL must be a valid public HTTP(S) URL (not a private loopback address)."}
            ch = self.db.upsert_sales_channel(
                slug=slug or name,
                name=name or slug,
                channel_type=(body.get("channel_type") or "website").strip().lower(),
                base_url=base_url,
                seller_id=(body.get("seller_id") or "").strip(),
                warehouse=(body.get("warehouse") or "Main Warehouse").strip(),
                sync_mode=(body.get("sync_mode") or "shared").strip().lower(),
                safety_buffer=app_config._safe_int(body.get("safety_buffer"), 0),
                auto_deduct=bool(body.get("auto_deduct", True)),
                is_active=bool(body.get("is_active", True)),
                webhook_token=body.get("webhook_token"),
            )
            if not ch:
                return 500, {"error": "Failed to save sales channel."}
            if any(body.get(k) for k in ("api_key", "api_secret", "bearer_token")):
                set_channel_secret(
                    ch["slug"],
                    api_key=str(body.get("api_key") or ""),
                    api_secret=str(body.get("api_secret") or ""),
                    bearer_token=str(body.get("bearer_token") or ""),
                )
            return 200, {"ok": True, "channel": ch, "inventory": self._inventory_state()}

        if path == "/api/inventory/channels/delete":
            slug = (body.get("slug") or "").strip().lower()
            if not slug or not self.db.delete_sales_channel(slug):
                return 404, {"error": f"Sales channel '{slug}' not found."}
            delete_channel_secret(slug)
            return 200, {"ok": True, "inventory": self._inventory_state()}

        if path == "/api/inventory/channels/test":
            slug = (body.get("slug") or "").strip().lower()
            ch = self.db.get_sales_channel(slug)
            if not ch:
                return 404, {"error": f"Sales channel '{slug}' not found."}
            ok, msg, details = check_website_channel(self.db, ch)
            return (200 if ok else 400), {"ok": ok, "message": msg, "details": details, "inventory": self._inventory_state()}

        if path == "/api/inventory/order":
            sku = (body.get("sku") or "").strip().upper()
            channel_slug = (body.get("channel_slug") or "direct").strip().lower()
            mtype = (body.get("movement_type") or "SALE").strip().upper()
            raw_qty = body.get("qty") if body.get("qty") is not None else body.get("quantity")
            qty_val = app_config._safe_int(raw_qty, 1)
            delta = abs(qty_val) if mtype in ("RESTOCK", "RETURN", "LOGO_IMPORT") else (-abs(qty_val) if mtype in ("SALE", "WEBSITE_ORDER", "TRENDYOL_ORDER") else int(body.get("delta_qty") or qty_val))
            ok, msg, res = self.db.record_channel_stock_movement(
                sku=sku,
                delta_qty=delta,
                channel_slug=channel_slug,
                movement_type=mtype,
                order_ref=(body.get("order_ref") or "").strip(),
                operator=op_user or (body.get("operator") or "operator").strip(),
                note=(body.get("note") or "").strip(),
                allow_negative=bool(body.get("allow_negative", False)),
            )
            return (200 if ok else 400), {"ok": ok, "message": msg, "result": res, "inventory": self._inventory_state()}

        if path == "/api/inventory/sync-channel":
            slug = (body.get("slug") or "").strip().lower()
            ch = self.db.get_sales_channel(slug)
            if not ch:
                return 404, {"error": f"Sales channel '{slug}' not found."}
            ctype = (ch.get("channel_type") or "").lower()
            dry_run = bool(body.get("dry_run", False))
            if ctype == "trendyol":
                ok, msg, res = push_trendyol_inventory(self.db, ch, dry_run=dry_run)
                return (200 if ok else 400), {"ok": ok, "message": msg, "details": res, "inventory": self._inventory_state()}
            if ctype == "hepsiburada":
                ok, msg, res = push_hepsiburada_inventory(self.db, ch, dry_run=dry_run)
                return (200 if ok else 400), {"ok": ok, "message": msg, "details": res, "inventory": self._inventory_state()}
            if ctype == "n11":
                ok, msg, res = push_n11_inventory(self.db, ch, dry_run=dry_run)
                return (200 if ok else 400), {"ok": ok, "message": msg, "details": res, "inventory": self._inventory_state()}
            if ctype == "shopier":
                ok, msg, res = push_shopier_inventory(self.db, ch, dry_run=dry_run)
                return (200 if ok else 400), {"ok": ok, "message": msg, "details": res, "inventory": self._inventory_state()}
            if ctype == "logo_erp":
                ok, msg, res = import_from_logo_rest(self.db, ch)
                return (200 if ok else 400), {"ok": ok, "message": msg, "details": res, "inventory": self._inventory_state()}
            ok, msg, res = check_website_channel(self.db, ch)
            return (200 if ok else 400), {"ok": ok, "message": msg, "details": res, "inventory": self._inventory_state()}

        # --- Commercial Quotes & Proposals ---
        if path == "/api/quotes":
            payload = dict(body)
            payload.setdefault("company", app_config.ACTIVE_COMPANY)
            payload.setdefault("created_by", op_user or "operator")
            ok, msg, q = self.db.create_quote(payload)
            return (200 if ok else 400), {"ok": ok, "message": msg, "quote": q, "quotes": self.db.list_quotes()}

        if path == "/api/quotes/status":
            qid = app_config._safe_int(body.get("id"), 0)
            ok, msg, q = self.db.update_quote_status(qid, str(body.get("status") or ""))
            return (200 if ok else 400), {"ok": ok, "message": msg, "quote": q, "quotes": self.db.list_quotes(), "leads": self.db.get_leads()}

        if path == "/api/quotes/delete":
            qid = app_config._safe_int(body.get("id"), 0)
            if not qid or not self.db.delete_quote(qid):
                return 404, {"ok": False, "error": "Quote not found."}
            return 200, {"ok": True, "quotes": self.db.list_quotes()}

        # --- Modular Enterprise ERP Suite (/api/erp/*) ---
        if path.startswith("/api/erp/"):
            if path.endswith("/delete") or path == "/api/erp/employees/payroll":
                if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                    return 403, {"ok": False, "error": "Admin role required for this ERP action."}
            op_name = op_user or "operator"
            item_id = app_config._safe_int(body.get("id"), 0)
            if path == "/api/erp/parties":
                ok, msg, row = self.erp.create_party(body)
                return (200 if ok else 400), {"ok": ok, "message": msg, "party": row, "erp": self.erp.get_summary()}
            if path == "/api/erp/parties/delete":
                if not item_id or not self.erp.delete_party(item_id):
                    return 404, {"ok": False, "error": "Party not found."}
                return 200, {"ok": True, "erp": self.erp.get_summary()}
            if path == "/api/erp/purchase-orders":
                ok, msg, row = self.erp.create_purchase_order(body, operator=op_name)
                return (200 if ok else 400), {"ok": ok, "message": msg, "po": row, "erp": self.erp.get_summary()}
            if path == "/api/erp/purchase-orders/receive":
                ok, msg, row = self.erp.receive_purchase_order(item_id, operator=op_name, log_expense=bool(body.get("log_expense", True)))
                return (200 if ok else 400), {"ok": ok, "message": msg, "po": row, "erp": self.erp.get_summary(), "inventory": self._inventory_state()}
            if path == "/api/erp/purchase-orders/delete":
                if not item_id or not self.erp.delete_purchase_order(item_id):
                    return 404, {"ok": False, "error": "Purchase order not found."}
                return 200, {"ok": True, "erp": self.erp.get_summary()}
            if path == "/api/erp/invoices":
                ok, msg, row = self.erp.create_invoice(body, operator=op_name)
                return (200 if ok else 400), {"ok": ok, "message": msg, "invoice": row, "erp": self.erp.get_summary()}
            if path == "/api/erp/invoices/from-quote":
                qid = app_config._safe_int(body.get("quote_id"), 0)
                ok, msg, row = self.erp.create_invoice_from_quote(qid, operator=op_name)
                return (200 if ok else 400), {"ok": ok, "message": msg, "invoice": row, "erp": self.erp.get_summary()}
            if path == "/api/erp/invoices/status":
                ok, msg, row = self.erp.update_invoice_status(item_id, str(body.get("status") or ""), operator=op_name)
                return (200 if ok else 400), {"ok": ok, "message": msg, "invoice": row, "erp": self.erp.get_summary()}
            if path == "/api/erp/invoices/delete":
                if not item_id or not self.erp.delete_invoice(item_id):
                    return 404, {"ok": False, "error": "Invoice not found."}
                return 200, {"ok": True, "erp": self.erp.get_summary()}
            if path == "/api/erp/finance":
                ok, msg, row = self.erp.create_finance_entry(body, operator=op_name)
                return (200 if ok else 400), {"ok": ok, "message": msg, "entry": row, "erp": self.erp.get_summary()}
            if path == "/api/erp/finance/delete":
                if not item_id or not self.erp.delete_finance_entry(item_id):
                    return 404, {"ok": False, "error": "Finance entry not found."}
                return 200, {"ok": True, "erp": self.erp.get_summary()}
            if path == "/api/erp/employees":
                ok, msg, row = self.erp.create_employee(body)
                return (200 if ok else 400), {"ok": ok, "message": msg, "employee": row, "erp": self.erp.get_summary()}
            if path == "/api/erp/employees/leave":
                delta = app_config._safe_int(body.get("delta_days"), 1)
                ok, msg, row = self.erp.adjust_employee_leave(item_id, delta)
                return (200 if ok else 400), {"ok": ok, "message": msg, "employee": row, "erp": self.erp.get_summary()}
            if path == "/api/erp/employees/payroll":
                ok, msg, row = self.erp.record_payroll_expense(item_id, operator=op_name)
                return (200 if ok else 400), {"ok": ok, "message": msg, "entry": row, "erp": self.erp.get_summary()}
            if path == "/api/erp/employees/delete":
                if not item_id or not self.erp.delete_employee(item_id):
                    return 404, {"ok": False, "error": "Employee not found."}
                return 200, {"ok": True, "erp": self.erp.get_summary()}
            if path == "/api/erp/work-orders":
                ok, msg, row = self.erp.create_work_order(body, operator=op_name)
                return (200 if ok else 400), {"ok": ok, "message": msg, "work_order": row, "erp": self.erp.get_summary()}
            if path == "/api/erp/work-orders/complete":
                ok, msg, row = self.erp.complete_work_order(item_id, operator=op_name)
                return (200 if ok else 400), {"ok": ok, "message": msg, "work_order": row, "erp": self.erp.get_summary(), "inventory": self._inventory_state()}
            if path == "/api/erp/work-orders/delete":
                if not item_id or not self.erp.delete_work_order(item_id):
                    return 404, {"ok": False, "error": "Work order not found."}
                return 200, {"ok": True, "erp": self.erp.get_summary()}
            if path == "/api/erp/ocr/scan":
                ok, msg, res = self.invoice_ocr.submit_scan(
                    file_base64=str(body.get("file_base64") or ""),
                    filename=str(body.get("filename") or "belge.jpg"),
                    engine=str(body.get("engine") or "auto"),
                    preprocess_mode=str(body.get("preprocess_mode") or "auto"),
                    lang=str(body.get("lang") or "tr"),
                    direction=str(body.get("direction") or "expense"),
                    operator=op_name,
                    sync=bool(body.get("sync", False)),
                )
                return (200 if ok else 400), {"ok": ok, "message": msg, "ocr": self.invoice_ocr.list_state(), **res}
            if path == "/api/erp/ocr/documents/update":
                ok, msg, doc = self.invoice_ocr.repo.update_document(item_id, body)
                return (200 if ok else 404), {"ok": ok, "message": msg, "document": doc, "ocr": self.invoice_ocr.list_state()}
            if path == "/api/erp/ocr/documents/post":
                ok, msg, doc = self.invoice_ocr.post_document_to_erp(
                    item_id,
                    target=str(body.get("target") or "auto"),
                    operator=op_name,
                )
                return (200 if ok else 400), {"ok": ok, "message": msg, "document": doc, "ocr": self.invoice_ocr.list_state(), "erp": self.erp.get_summary()}
            if path == "/api/erp/ocr/documents/delete":
                if not item_id or not self.invoice_ocr.delete_document(item_id):
                    return 404, {"ok": False, "error": "Scanned document not found."}
                return 200, {"ok": True, "ocr": self.invoice_ocr.list_state()}
            return 404, {"ok": False, "error": f"Unknown ERP endpoint: {path}"}

        if path == "/api/inventory/logo-import":
            raw_text = str(body.get("raw_text") or "").strip()
            warehouse = str(body.get("warehouse") or "Main Warehouse").strip()
            records = body.get("items") if isinstance(body.get("items"), list) else parse_logo_xml_or_csv_records(raw_text)
            mapped = map_logo_items_to_inventory(records, warehouse=warehouse)
            if not mapped:
                return 400, {"error": "No valid Logo items found (expected CODE & NAME fields in XML, JSON, or CSV)."}
            imported = 0
            for m in mapped:
                m["operator"] = op_user or "logo_import"
                if self.db.upsert_inventory_item(m):
                    imported += 1
            return 200, {"ok": True, "imported": imported, "inventory": self._inventory_state()}

        # --- Rolling Verified Database Backup ---
        if path == "/api/db/backup-now":
            if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                return 403, {"ok": False, "error": "Admin role required to create database snapshots."}
            ok, msg, meta = self.db.create_rolling_backup(keep=int(body.get("keep") or 7))
            return (200 if ok else 500), {"ok": ok, "message": msg, "snapshot": meta, "backups": self.db.list_rolling_backups()}

        # --- Lead / Scraper Import Validation, Deduplication & Preview ---
        if path in ("/api/leads/import-preview", "/api/leads/import-commit"):
            raw_text = str(body.get("raw_text") or "").strip()
            raw_items = body.get("items") if isinstance(body.get("items"), list) else None
            rows_in: list[dict] = []
            if raw_items is not None:
                rows_in = [r for r in raw_items if isinstance(r, dict)]
            elif raw_text:
                if raw_text.lstrip().startswith("["):
                    try:
                        parsed = json.loads(raw_text)
                        if isinstance(parsed, list):
                            rows_in = [r for r in parsed if isinstance(r, dict)]
                    except Exception as exc:
                        return 400, {"ok": False, "error": f"Invalid JSON array: {exc}"}
                else:
                    delim = ";" if raw_text.splitlines()[0].count(";") > raw_text.splitlines()[0].count(",") else ","
                    reader = csv.DictReader(io.StringIO(raw_text.lstrip("\ufeff")), delimiter=delim)
                    rows_in = [dict(r) for r in reader]
            if not rows_in:
                return 400, {"ok": False, "error": "No import rows found. Paste CSV (business_name,email,phone,website,address,stage) or JSON."}

            existing = self.db.get_leads()
            seen_names = {str(l.get("business_name") or "").strip().lower() for l in existing if l.get("business_name")}
            seen_emails = {str(l.get("email") or "").strip().lower() for l in existing if l.get("email")}
            email_re = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

            preview_rows = []
            valid_to_commit = []
            dup_count = 0
            inv_count = 0
            batch_names: set[str] = set()
            for idx, r in enumerate(rows_in[:2000], 1):
                norm = {str(k or "").strip().lower(): str(v or "").strip() for k, v in r.items()}
                bname = norm.get("business_name") or norm.get("name") or norm.get("company") or norm.get("firma") or norm.get("isletme") or ""
                email = (norm.get("email") or norm.get("eposta") or norm.get("e-posta") or "").lower()
                phone = norm.get("phone") or norm.get("telefon") or norm.get("tel") or ""
                website = norm.get("website") or norm.get("web") or norm.get("url") or ""
                address = norm.get("address") or norm.get("adres") or norm.get("city") or ""
                stage = norm.get("stage") or norm.get("asama") or "New"
                group_name = norm.get("group_name") or norm.get("group") or norm.get("sektor") or str(body.get("group_name") or "Imported")

                reasons = []
                if not bname or len(bname) < 2:
                    reasons.append("Missing business name")
                if email and not email_re.match(email):
                    reasons.append("Invalid email format")
                    email = ""
                if website and not website.startswith(("http://", "https://")):
                    website = f"https://{website}"

                bkey = bname.lower()
                is_dup = bool(bkey and (bkey in seen_names or bkey in batch_names)) or bool(email and email in seen_emails)
                if reasons:
                    st_flag = "invalid"
                    inv_count += 1
                elif is_dup:
                    st_flag = "duplicate"
                    dup_count += 1
                else:
                    st_flag = "ready"
                    batch_names.add(bkey)
                    item_clean = {
                        "business_name": bname,
                        "email": email,
                        "phone": phone,
                        "website": website,
                        "address": address,
                        "stage": stage if stage in CRM_STAGES else "New",
                        "group_name": group_name,
                        "company": app_config.ACTIVE_COMPANY,
                        "source": "validated_import",
                        "score": calculate_lead_score(0, email, phone, website),
                    }
                    valid_to_commit.append(item_clean)

                if len(preview_rows) < 60:
                    preview_rows.append({
                        "row": idx,
                        "business_name": bname or "-",
                        "email": email,
                        "phone": phone,
                        "website": website,
                        "status": st_flag,
                        "note": ", ".join(reasons) if reasons else ("Duplicate skipped" if is_dup else "Valid"),
                    })

            summary = {
                "total": len(rows_in[:2000]),
                "ready": len(valid_to_commit),
                "duplicates": dup_count,
                "invalid": inv_count,
            }
            if path == "/api/leads/import-preview":
                return 200, {"ok": True, "summary": summary, "preview": preview_rows}

            inserted = self.db.upsert_leads_batch(valid_to_commit) if valid_to_commit else 0
            return 200, {
                "ok": True,
                "imported": inserted,
                "summary": summary,
                "leads": self.db.get_leads(),
            }

        # --- Configurable Operational AI Assistant (/api/assistant/*) ---
        if path.startswith("/api/assistant/"):
            op_name = op_user or "operator"
            if path == "/api/assistant/config":
                if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                    return 403, {"ok": False, "error": "Admin role required to modify AI Assistant configuration."}
                pub = self.assistant.save_config(body)
                return 200, {"ok": True, "config": pub}
            if path == "/api/assistant/test":
                ok, msg, meta = self.assistant.test_connection(override=body, operator=op_name)
                return (200 if ok else 400), {"ok": ok, "message": msg, "error": "" if ok else msg, "details": meta, "usage": self.assistant.get_usage_stats()}
            if path == "/api/assistant/ask":
                res = self.assistant.ask(
                    prompt=str(body.get("prompt") or ""),
                    history=body.get("history") if isinstance(body.get("history"), list) else [],
                    ui_lang=str(body.get("lang") or "tr"),
                    operator=op_name,
                    erp_mod=self.erp,
                )
                return (200 if res.get("ok") else 429), res
            if path == "/api/assistant/docs":
                ok, msg, doc = self.assistant.add_document(
                    title=str(body.get("title") or ""),
                    content=str(body.get("content") or ""),
                    category=str(body.get("category") or "SOP"),
                    operator=op_name,
                )
                return (200 if ok else 400), {"ok": ok, "message": msg, "document": doc, "documents": self.assistant.list_documents()}
            if path == "/api/assistant/docs/delete":
                did = app_config._safe_int(body.get("id"), 0)
                if not did or not self.assistant.delete_document(did):
                    return 404, {"ok": False, "error": "Document not found."}
                return 200, {"ok": True, "documents": self.assistant.list_documents()}
            if path == "/api/assistant/actions/propose":
                ok, msg, act = self.assistant.propose_action(
                    action_type=str(body.get("action_type") or ""),
                    payload=body.get("payload") if isinstance(body.get("payload"), dict) else {},
                    operator=op_name,
                )
                return (200 if ok else 400), {"ok": ok, "message": msg, "action": act, "actions": self.assistant.list_actions(25)}
            if path == "/api/assistant/actions/decide":
                aid = app_config._safe_int(body.get("id"), 0)
                approve = bool(body.get("approve", False))
                ok, msg, act = self.assistant.decide_action(aid, approve=approve, operator=op_name)
                return (200 if ok else 400), {
                    "ok": ok,
                    "message": msg,
                    "action": act,
                    "actions": self.assistant.list_actions(25),
                    "tasks": self.db.get_tasks("All"),
                    "open_task_count": self.db.open_task_count(),
                    "leads": self.db.get_leads(),
                }
            return 404, {"ok": False, "error": f"Unknown assistant endpoint: {path}"}

        # --- Connected Own-Website Open-Source SEO Tracker (/api/seo/sites*) ---
        if path.startswith("/api/seo/sites"):
            if path == "/api/seo/sites":
                ok, msg, site = self.seo_tracker.add_site(
                    url=str(body.get("url") or ""),
                    label=str(body.get("label") or ""),
                    keywords=str(body.get("keywords") or ""),
                    company=app_config.ACTIVE_COMPANY,
                )
                return (200 if ok else 400), {"ok": ok, "message": msg, "error": "" if ok else msg, "site": site, "sites": self.seo_tracker.list_sites()}
            if path == "/api/seo/sites/delete":
                sid = app_config._safe_int(body.get("id"), 0)
                if not sid or not self.seo_tracker.delete_site(sid):
                    return 404, {"ok": False, "error": "Site not found."}
                return 200, {"ok": True, "sites": self.seo_tracker.list_sites()}
            if path == "/api/seo/sites/audit":
                sid = app_config._safe_int(body.get("site_id"), 0) or None
                ok, msg, res = self.seo_tracker.run_audit(site_id=sid, url=str(body.get("url") or ""), company=app_config.ACTIVE_COMPANY)
                return (200 if ok else 400), {"ok": ok, "message": msg, "error": "" if ok else msg, "result": res, "sites": self.seo_tracker.list_sites()}

        # --- Google Search Console (GSC) Analytics (/api/gsc/*) ---
        if path.startswith("/api/gsc/"):
            if path == "/api/gsc/config":
                if self.db.is_auth_required() and (not current_user or current_user.get("role") != "admin"):
                    return 403, {"ok": False, "error": "Admin role required to update Search Console settings."}
                try:
                    cfg = save_gsc_config(
                        property_url=str(body.get("property_url") or ""),
                        access_token=str(body.get("access_token") or ""),
                        auth_mode=str(body.get("auth_mode") or ""),
                        service_account_json=str(body.get("service_account_json") or ""),
                        client_id=str(body.get("client_id") or ""),
                        client_secret=str(body.get("client_secret") or ""),
                        refresh_token=str(body.get("refresh_token") or ""),
                    )
                except ValueError as exc:
                    return 400, {"ok": False, "error": str(exc)}
                return 200, {"ok": True, "config": cfg, "message": "Google Search Console settings saved locally."}
            if path == "/api/gsc/fetch":
                prop = str(body.get("property_url") or get_gsc_config().get("property_url") or "").strip()
                days = app_config._safe_int(body.get("days"), 28)
                ok, msg, res = fetch_gsc_search_analytics(
                    prop,
                    access_token=str(body.get("access_token") or "").strip(),
                    service_account_json=str(body.get("service_account_json") or "").strip(),
                    client_id=str(body.get("client_id") or "").strip(),
                    client_secret=str(body.get("client_secret") or "").strip(),
                    refresh_token=str(body.get("refresh_token") or "").strip(),
                    days=days,
                )
                if not ok:
                    return 400, {"ok": False, "error": msg, "message": msg}
                saved = save_gsc_rows(
                    self.db,
                    property_url=res["property_url"],
                    rows=res["rows"],
                    date_start=res["date_start"],
                    date_end=res["date_end"],
                    source="api",
                )
                return 200, {
                    "ok": True,
                    "message": msg,
                    "saved_rows": saved,
                    "summary": get_gsc_dashboard_summary(self.db, property_url=res["property_url"]),
                }
            if path == "/api/gsc/import-csv":
                prop = str(body.get("property_url") or get_gsc_config().get("property_url") or "imported-site").strip()
                raw_csv = str(body.get("raw_csv") or "")
                fname = str(body.get("filename") or "")
                dim, rows = parse_gsc_csv_import(raw_csv, filename_hint=fname)
                if not rows:
                    return 400, {"ok": False, "error": "No valid Search Console CSV rows found. Export Queries/Dates/Pages CSV from Google Search Console."}
                saved = save_gsc_rows(self.db, property_url=prop, rows=rows, source="csv")
                return 200, {
                    "ok": True,
                    "dimension": dim,
                    "saved_rows": saved,
                    "message": f"Imported {saved} Search Console '{dim}' rows for {prop}.",
                    "summary": get_gsc_dashboard_summary(self.db, property_url=prop),
                }

        # --- SEO Keyword Idea & Trend Planner (/api/keywords/*) ---
        if path.startswith("/api/keywords/"):
            if path == "/api/keywords/research":
                seed = str(body.get("seed") or "").strip()
                cc = str(body.get("country") or "TR").strip().upper()
                ll = str(body.get("lang") or "tr").strip().lower()
                with_trends = bool(body.get("include_trends", True))
                res = expand_keyword_ideas(seed=seed, country=cc, lang=ll, include_trends=with_trends)
                if not res.get("ok"):
                    return 400, res
                pid = save_keyword_plan(self.db, res)
                res["plan_id"] = pid
                res["plans"] = list_keyword_plans(self.db, limit=30)
                return 200, res
            if path == "/api/keywords/delete":
                pid = app_config._safe_int(body.get("id"), 0)
                if not pid or not delete_keyword_plan(self.db, pid):
                    return 404, {"ok": False, "error": "Keyword plan not found."}
                return 200, {"ok": True, "plans": list_keyword_plans(self.db, limit=30)}

        # --- Employee Shift & Break Tracking (/api/worktime/*) ---
        if path.startswith("/api/worktime/"):
            uname = (current_user or {}).get("username") or (body.get("username") or "operator").strip() or "operator"
            dname = (current_user or {}).get("display_name") or (body.get("display_name") or uname).strip()
            if path == "/api/worktime/start":
                t_min = app_config._safe_int(body.get("target_minutes"), 480)
                sess = self.db.start_work_session(uname, display_name=dname, target_minutes=t_min, notes=str(body.get("notes") or ""))
                return 200, {"ok": True, "session": sess, "state": self.db.get_my_worktime(uname)}
            if path == "/api/worktime/break/start":
                sess = self.db.start_work_break(uname, reason=str(body.get("reason") or ""))
                if not sess:
                    return 400, {"ok": False, "error": "Start a work shift before taking a break."}
                return 200, {"ok": True, "session": sess, "state": self.db.get_my_worktime(uname)}
            if path == "/api/worktime/break/end":
                sess = self.db.end_work_break(uname)
                if not sess:
                    return 400, {"ok": False, "error": "No active break or shift found."}
                return 200, {"ok": True, "session": sess, "state": self.db.get_my_worktime(uname)}
            if path == "/api/worktime/end":
                sess = self.db.end_work_session(uname, notes=str(body.get("notes") or ""))
                if not sess:
                    return 400, {"ok": False, "error": "No active work shift to finish."}
                return 200, {"ok": True, "session": sess, "state": self.db.get_my_worktime(uname)}

        return 404, {"error": f"Unknown POST endpoint: {path}"}


Findix365Server = Findix24Server
