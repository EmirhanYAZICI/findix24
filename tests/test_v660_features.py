"""Tests for v6.6.0: Discovery engine optimizations, 50/50 layout & mail funnel actions, shift/break tracking, corporate dark mode, and docs."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from src.database.db_core import Database
from src.services.overpass_scraper import OverpassScraper, _cache_get_overpass, _cache_set_overpass
from src.services.scraper import FetchedHtml
from src.web.server import Findix24Server

ROOT = Path(__file__).resolve().parents[1]


class TestV660Features(unittest.TestCase):
    def test_manifest_and_version_info_are_660(self) -> None:
        manifest = json.loads((ROOT / ".release-please-manifest.json").read_text(encoding="utf-8"))
        parts = tuple(int(p) for p in str(manifest.get(".", "0.0.0")).split("."))
        self.assertGreaterEqual(parts, (6, 6, 0))
        vi = (ROOT / "assets" / "brand" / "version_info.txt").read_text(encoding="utf-8")
        self.assertIn(manifest.get("."), vi)
        spec = (ROOT / "Findix365.spec").read_text(encoding="utf-8")
        self.assertIn('version="assets/brand/version_info.txt"', spec)

    def test_overpass_cache_and_domain_dedup(self) -> None:
        key = "test_tr:q1"
        _cache_set_overpass(key, [{"id": 1, "tags": {"name": "Demo"}}])
        hit = _cache_get_overpass(key)
        self.assertIsNotNone(hit)
        self.assertEqual(len(hit), 1)

        sc = OverpassScraper(max_workers=4)
        fake = FetchedHtml(
            '<html><body><a href="mailto:hello@dedupdemo.example">Mail</a></body></html>',
            url="https://dedupdemo.example/",
            status_code=200,
        )
        with patch("src.services.overpass_scraper.fetch_html_limited", return_value=fake) as m_fetch, \
             patch("src.services.overpass_scraper.normalize_and_validate_url", side_effect=lambda u: u):
            r1 = sc._enrich_website("https://dedupdemo.example/branch-a")
            r2 = sc._enrich_website("https://www.dedupdemo.example/branch-b")
        self.assertEqual(r1["email"], "hello@dedupdemo.example")
        self.assertEqual(r2["email"], "hello@dedupdemo.example")
        self.assertEqual(m_fetch.call_count, 1, "Root domain should be fetched only once")
        sc.close()

    def test_worktime_shift_break_lifecycle_and_admin_view(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = Database(db_path=os.path.join(tmp, "wt.db"))
            srv = Findix24Server(target_db=db)
            c1, r1 = srv.handle_post("/api/worktime/start", {"username": "alice", "display_name": "Alice K", "target_minutes": 480})
            self.assertEqual(c1, 200)
            self.assertEqual(r1["session"]["status"], "working")
            self.assertEqual(r1["session"]["shift_target_minutes"], 480)

            c2, r2 = srv.handle_post("/api/worktime/break/start", {"username": "alice", "reason": "Lunch"})
            self.assertEqual(c2, 200)
            self.assertEqual(r2["session"]["status"], "break")
            self.assertEqual(r2["session"]["break_count"], 1)

            c3, r3 = srv.handle_post("/api/worktime/break/end", {"username": "alice"})
            self.assertEqual(c3, 200)
            self.assertEqual(r3["session"]["status"], "working")

            c4, r4 = srv.handle_post("/api/worktime/end", {"username": "alice", "notes": "Done"})
            self.assertEqual(c4, 200)
            self.assertEqual(r4["session"]["status"], "ended")

            adm = db.get_admin_worktime_overview()
            self.assertEqual(adm["summary"]["total_sessions"], 1)
            self.assertEqual(adm["summary"]["ended_today"], 1)
            self.assertEqual(adm["sessions"][0]["username"], "alice")
            self.assertEqual(adm["sessions"][0]["breaks"][0]["reason"], "Lunch")
            srv.stop()

    def test_ui_layout_dark_mode_wordmark_and_worktime_hooks(self) -> None:
        js = (ROOT / "src" / "web" / "static" / "app.js").read_text(encoding="utf-8")
        css = (ROOT / "src" / "web" / "static" / "styles.css").read_text(encoding="utf-8")
        html = (ROOT / "src" / "web" / "static" / "index.html").read_text(encoding="utf-8")
        self.assertIn("sc-top-split", js)
        self.assertIn("sc-act-crm", js)
        self.assertIn("sc-act-mail", js)
        self.assertIn("sc-act-queue", js)
        self.assertIn("pendingMailLead", js)
        self.assertIn("openWorktimeDialog", js)
        self.assertIn("stOpenWorktimeAdminBtn", js)
        self.assertIn('id="worktimeDialog"', html)
        self.assertIn(".sc-top-split", css)
        self.assertIn("font-size: 27px !important;", css)
        self.assertIn("#0f172a", css)

    def test_readme_beta_notice_and_architecture_report(self) -> None:
        md = (ROOT / "README.md").read_text(encoding="utf-8")
        self.assertIn("Beta / Trial", md)
        self.assertIn("docs/ARCHITECTURE_REPORT.md", md)
        self.assertTrue((ROOT / "docs" / "ARCHITECTURE_REPORT.md").is_file())


if __name__ == "__main__":
    unittest.main()
