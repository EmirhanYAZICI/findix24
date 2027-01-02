<p align="center">
  <img src="assets/brand/findix365-logo-light.png" alt="Findix365" width="440" />
</p>

<h3 align="center">Plan it, track it, grow. One local workspace to run your business.</h3>

<p align="center">
  <strong>Beta / Trial Open-Source Release (v6.7.0)</strong> &middot; Local-first CRM, micro-ERP, smart invoice/receipt OCR, inventory sync, shift tracking, outreach, and SEO workstation.<br />
  <a href="https://github.com/EmirhanYAZICI/Findix365/releases/latest/download/Findix365.exe"><strong>Download Windows EXE</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="https://github.com/EmirhanYAZICI/Findix365/releases/latest">Release Notes</a>
  &nbsp;&middot;&nbsp;
  <a href="docs/ARCHITECTURE_REPORT.md">Architecture Report</a>
  &nbsp;&middot;&nbsp;
  <a href="#open-source-roadmap--help-wanted">Roadmap &amp; Help Wanted</a>
  &nbsp;&middot;&nbsp;
  <a href="CONTRIBUTING.md">Contributing</a>
  &nbsp;&middot;&nbsp;
  <a href="LICENSE">MIT License</a>
</p>

> **Trial / Beta Notice:** Findix365 is an actively evolving trial release built in the open. Core CRM, discovery, quoting, stock sync, mail, SEO, and shift-tracking workflows run locally today, and many enterprise modules are still maturing. Feedback, bug reports, and pull requests from the open-source community are genuinely welcome to help shape what comes next.

<p align="center">
  <img src="docs/screenshots/dashboard-light.png" alt="Findix365 Analytics Dashboard (Light Mode)" width="100%" />
</p>

---

## Why Findix365?

Small B2B teams often end up paying for five separate subscriptions: a business map scraper, a cold-email tool, a CRM pipeline, a quoting/stock ledger, and an SEO tracker. Findix365 puts those daily tools in one fast Windows app backed by a single local SQLite database (`WAL + FTS5`, roughly `50-65 MB` idle RAM). Your customer list, financials, and API keys stay on your own machine.

<p align="center">
  <img src="docs/architecture.svg" alt="Findix365 Local-First Workflow" width="100%" />
</p>

## Quick Start (Windows EXE)

1. Download [Findix365.exe](https://github.com/EmirhanYAZICI/Findix365/releases/latest/download/Findix365.exe) from the latest release.
2. Move it into its own folder (e.g. `C:\Findix365\`). On first run, it creates its local database and settings beside the executable.
3. Double-click `Findix365.exe`. Because the binary is unsigned, Windows SmartScreen may ask you to click **More info -> Run anyway**.

Upgrading is safe: replacing only `Findix365.exe` leaves `.env`, `profiles.json`, `api_config.json`, `logs/channel_credentials.json`, and `logs/crm_database.db` untouched.

To verify integrity in PowerShell:

```powershell
Get-FileHash .\Findix365.exe -Algorithm SHA256
```

## What Works Today

- **CRM & Lead Discovery (50/50 Split + Full-Width Table):** Balanced 50/50 query panel and live linked mini map above a full-width action table with **clickable phone (`tel:`), email (`mailto:`), and website links**, row-number selection & grouping (`POST /api/leads/bulk-group`), one-click **Save to CRM**, **Open in Mail Studio**, and **Send to Mail Funnel Queue**. Powered by cached, multi-mirror OpenStreetMap Overpass Pro (8 workers, root-domain enrichment dedup, diacritic-insensitive niche keyword regex, concatenated city splitting, and Nominatim supplement).
- **Employee Shift & Break Tracking:** Click the topbar shift pill to start 4h / 6h / 8h / custom shifts, log breaks with start/end timestamps and reasons, view live remaining time, and end the day with net totals stored in SQLite. Admins monitor the whole team live from **Admin Team View** or **Settings -> Team & Security**.
- **Per-Section Interactive Tours:** Contextual bubble walkthroughs with real TR/EN usage examples on every module (open `?` -> **Interactive Bubble Tour** or click any numbered guide step directly).
- **Smart Invoice & Receipt OCR Studio (Finance / ERP):** Drag-and-drop photo/PDF upload or live webcam capture (`getUserMedia`) powered by a lightweight **OOP + SQLAlchemy ORM** pipeline ([docs/OCR_ARCHITECTURE_RESEARCH.md](docs/OCR_ARCHITECTURE_RESEARCH.md)). Includes **OpenCV** perspective correction, deskew, shadow cleanup, and CLAHE contrast enhancement; offline **Windows WinRT Turkish/English OCR** (`~53 ms`) with `(y, x)` column row reconstruction; digital PDF extraction (`pypdf`); optional **YOLOv8 ONNX (`cv2.dnn`)** field detector plugin (auto-activated when `models/invoice_yolo.onnx` is present, with built-in morphological layout fallback); Turkish **VKN/TCKN checksum validation**, KDV math checks, duplicate detection, editable verification, one-click posting to ERP Invoices or Cashbook, and formula-safe `.xlsx` / `.csv` exports.
- **Quotes & Core ERP Suite:** Sequential multi-currency proforma PDF quotes (`TRY`/`USD`/`EUR`, VAT/discount math, auto-promote to `Won`), plus six core modules: Accounts & Vendors, Purchase Orders (atomic stock receipt), Invoices & OCR Studio, Cashbook (with CSV/XLSX export), HR & basic payroll ledger, and Work Orders.
- **Customizable Inventory & Channel Sync:** Custom SKU fields, immutable stock movement log, Logo ERP XML/CSV/REST bridge, inbound checkout webhook, and dry-run/live connectors for Trendyol, Hepsiburada, N11, Shopier, and WooCommerce.
- **Team Chat, Calendar & Flow Planner:** Internal channels with `/task` parsing, WhatsApp group dispatch links, monthly drag-and-drop calendar, detailed activity modal (calls, meetings, alarms, recurrence, `.ics` export), and interactive arrow dependency flow planner.
- **Mail Studio & Deliverability:** Sector templates with spintax, sanitized Shadow DOM desktop/mobile HTML preview, SMTP/IMAP presets (Zoho, Gmail, Office 365, Roundcube/custom), drip queue with bounce tracking, and live Cloudflare DoH `MX / SPF / DMARC` checks.
- **3D Territory Map & SEO Lab:** MapLibre/OpenFreeMap 3D vector pins and routing, 8 zero-key technical SEO/GEO website probes, **Google Search Console** (permanent Service Account JSON with pure-Python RS256 JWT, OAuth Refresh Token, Bearer Token, or TR/EN CSV import), and Keyword & Trend Planner.
- **Operational AI Assistant:** Local data engine (no API key required), optional local Ollama (`127.0.0.1:11434`), OpenRouter/OpenAI/Claude/Gemini/DeepSeek integration, Local Privacy Mode toggle, 10 sector presets, keyword RAG over uploaded docs, token/budget caps, and approval-gated CRM/task actions.
- **Bilingual UI (TR / EN):** Complete runtime switch in the topbar without restarting, collapsible animated sidebar (`Alt+S` and F11 fullscreen ready), flat dark and light themes, and built-in quick guides & tooltips.

## Interface Preview

Screenshots use anonymized demo data (`Company One` / `acmesystems.example`) captured directly from the running app. Legacy dark-mode screenshots have been removed and replaced with the refined calm midnight-slate dark theme and the new Invoice & Receipt OCR Studio.

**Analytics Dashboard (Calm Dark Mode)**

![Analytics Dashboard Dark](docs/screenshots/dashboard-dark.png)

**Smart Invoice & Receipt OCR Studio (Dark Mode)**

![Invoice OCR Studio Dark](docs/screenshots/invoice-ocr-dark.png)

**Smart Invoice & Receipt OCR Studio (Light Mode)**

![Invoice OCR Studio Light](docs/screenshots/invoice-ocr-light.png)

---

## Open-Source Roadmap & Help Wanted

Findix365 is actively developed in the open. It covers daily B2B sales, quoting, stock sync, and basic pre-accounting well today, **not** heavy statutory enterprise ERP yet. Contributions, issue reports, and architectural PRs are especially welcome in these areas:

### Communication & Messaging (`Haberlesme`)
- **Two-Way Email Threads:** Sync full IMAP/SMTP conversation history directly inside each customer drawer (currently outbound queue plus reply/bounce summaries).
- **Official WhatsApp Business Cloud API:** Add Meta Cloud API template sending and webhook delivery receipts alongside the current local WhatsApp group dispatch links.
- **Bidirectional Team Messaging:** Native Telegram, Slack, and Microsoft Teams bot listeners to create tasks, update deal stages, and receive quote approvals straight from chat.
- **VoIP / SIP Click-to-Call:** Browser/desktop SIP dialer hook with call duration logging and follow-up notes tied to lead timelines.
- **Unified Omnichannel Inbox:** One chronological queue combining email replies, WhatsApp messages, web contact forms, and marketplace questions.

### Core ERP & Accounting
- **Double-Entry General Ledger:** Full chart of accounts, journal entries, trial balance, and aging reports.
- **Statutory e-Invoice / e-Archive Adapters:** Pluggable country-specific electronic invoicing providers (e.g., Turkey GIB integrators, EU PEPPOL).
- **BOM / MRP & Warehouse Costing:** Multi-level bills of materials, lot/serial tracking, multi-warehouse transfers, and FIFO/weighted-average costing.
- **Optional PostgreSQL Mode:** Support switching larger multi-office deployments (15+ concurrent users) from local SQLite WAL to PostgreSQL.

### CRM Automation & Governance
- **Workflow Rule Engine:** Visual triggers (e.g., auto-create a follow-up task if a proposal gets no reply in 3 days).
- **Granular Row-Level RBAC:** Department, branch, and record-owner visibility policies across leads, quotes, and financial ledgers.
- **Scheduled Reports:** Automated daily/weekly PDF or email digests for managers.

### Discovery, Maps & Search Quality
- **Broader Local Sector Taxonomy:** Expand OpenStreetMap tag mappings and multilingual keyword synonyms across regional industries and countries.
- **Optional Google Places API Connector:** Allow users who supply their own Google Cloud API key to pull official Places ratings, hours, and photos alongside keyless OpenStreetMap data.
- **Persistent Saved Discovery Lists:** Save recurring regional watchlists and diff newly opened businesses automatically against existing CRM leads.

### Packaging, Verification & Desktop Trust
- **Windows Code Signing:** Integrate SignPath.io (open-source program) or Azure Trusted Signing so downloaded Windows binaries pass SmartScreen without an unknown-publisher warning.
- **Signed Installer Wizard:** Package an optional Inno Setup installer (`Setup.exe`) with license terms, Start Menu entries, uninstaller, and versioned PE `VersionInfo` metadata.
- **Automated E2E & Accessibility Suite:** Expand headless browser checks covering full RTL/mobile layouts, keyboard navigation, and live map marker interactions.

If you want to help with any item above, open an issue or review [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Local Database & Backend Architecture Analysis

Findix365 currently runs as a single-process Python workstation backed by **SQLite 3 in WAL mode with FTS5 full-text search**, versioned migrations, `BEGIN IMMEDIATE` write guards, and verified hot backups. It requires zero external daemons and keeps memory light (~50–65 MB idle).

To grow beyond small local teams (1–8 operators on one machine), the backend architecture needs clear next steps:
1. **Modular Domain Routers & Typed Schemas:** Split `src/web/server.py` into focused routers with schema validation and OpenAPI docs (FastAPI/ASGI ready).
2. **Durable Job Queue & SSE Real-Time Events:** Persist scrape jobs and mail campaigns in resumable tables and push live updates via Server-Sent Events instead of REST polling.
3. **Optional PostgreSQL Repository Mode:** Keep SQLite as the zero-config default while enabling PostgreSQL + background workers for multi-branch deployments.
4. **Shift/Break Exports & Audit Reporting:** Add CSV/XLSX payroll export and monthly summaries on top of `work_sessions` and `work_breaks`.

Read the full technical breakdown in [docs/ARCHITECTURE_REPORT.md](docs/ARCHITECTURE_REPORT.md).

## Running From Source & Testing

```bash
git clone https://github.com/EmirhanYAZICI/Findix365.git
cd Findix365

python -m venv .venv
.venv\Scripts\Activate.ps1   # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python main.py
```

Run checks and tests:

```bash
python -m compileall -q main.py src tests
node --check src/web/static/i18n.js
node --check src/web/static/app.js
python -m unittest discover -s tests -v
```

Build the standalone Windows executable:

```powershell
pyinstaller --clean -y Findix365.spec
```

Runtime files live beside `Findix365.exe` so upgrades never overwrite local business data.

## Security & Privacy

- Secrets and local databases (`.env`, `profiles.json`, `api_config.json`, `ai_assistant_config.json`, `channel_credentials.json`, `logs/`, `exports/`, `logos/`, `*.db`) are excluded via `.gitignore`.
- Outbound probes and webhooks enforce SSRF protections (`http`/`https` only, blocked loopback/private/metadata IPs, `allow_redirects=False`, byte caps). Google Service Account `token_uri` is strictly validated against Google OAuth HTTPS hosts.
- Mutating endpoints require same-origin CSRF checks and `application/json`. Uploaded SVGs are served under sandboxed CSP headers.
- CSV and Excel exports neutralize spreadsheet formula-injection prefixes.
- Web discovery respects public access limits and never implements CAPTCHA bypassing or unauthorized access.

See [SECURITY.md](SECURITY.md) to report vulnerabilities.

## Open-Source Projects Powering Findix365

Findix365 stands on open-source software and open data. If you find Findix365 useful, please consider starring, contributing data/fixes to, or sponsoring these upstream projects:

| Area | Open-Source Project / Service | Role |
| :--- | :--- | :--- |
| **Maps & 3D Tiles** | [OpenFreeMap](https://github.com/hyperknot/openfreemap) & [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) | Keyless 3D vector tiles and WebGL rendering |
| **Lead Discovery & Geocoding** | [OpenStreetMap & Overpass API](https://www.openstreetmap.org/), [Nominatim](https://github.com/osm-search/Nominatim) | Global business POIs, niche name search, and coordinates |
| **Dashboard Geography** | [Natural Earth / `world.geo.json`](https://github.com/johan/world.geo.json) | Offline world landmass dot map |
| **SEO, DNS & Research** | [Cloudflare DoH](https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/), [Common Crawl](https://commoncrawl.org/), [Wayback Machine](https://web.archive.org/), [crt.sh](https://crt.sh/), [Tranco](https://tranco-list.eu/), [RDAP](https://rdap.org/) | Zero-key DNS, certificate, archive, and popularity probes |
| **Invoice & Receipt OCR / CV** | [`opencv-python-headless`](https://github.com/opencv/opencv-python), [`winocr`](https://github.com/GitHub3F/winocr) (Windows WinRT OCR), [`pypdf`](https://github.com/py-pdf/pypdf), [`SQLAlchemy`](https://github.com/sqlalchemy/sqlalchemy) | Perspective warp, shadow removal, offline TR/EN OCR, digital PDF parsing, optional YOLOv8 ONNX (`cv2.dnn`) adapter, and ORM persistence |
| **Database & Runtime** | SQLite 3 (`WAL` + `FTS5`), Python, `requests`, `beautifulsoup4`, `openpyxl`, `pandas`, `pillow`, `reportlab`, [`trendspyg`](https://github.com/flack0x/trendspyg), `pyinstaller` | Local storage, exports, PDFs, web parsing, trends, and EXE packaging |

Full third-party notices, versions, and licenses are listed in [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md).

## License

Released under the [MIT License](LICENSE).
