# Open-Source Acknowledgements & Third-Party Notices

Findix365 is a free, open-source, local-first CRM & ERP platform built on the work of the open-source community. This document credits every major open-source library, map engine, open dataset, and public research service used in Findix365, along with their licenses and upstream links so users can credit, report bugs to, sponsor, or contribute directly to them.

---

## 1. Maps, Geospatial & Open Data

| Project | Role in Findix365 | License / Terms | Upstream Repository / Site |
| :--- | :--- | :--- | :--- |
| **OpenFreeMap** | Keyless 3D vector map tiles (`Liberty`, `Positron`, `Dark`, `Bright`, `Fiord`) | MIT / Open data terms | https://github.com/hyperknot/openfreemap · https://openfreemap.org/ |
| **MapLibre GL JS** (`4.7.1`) | Interactive WebGL 3D vector map renderer | BSD-3-Clause | https://github.com/maplibre/maplibre-gl-js |
| **OpenStreetMap & Overpass API** | Global keyless B2B prospect discovery & map geometry | ODbL 1.0 (`© OpenStreetMap contributors`) | https://www.openstreetmap.org/ · https://overpass-api.de/ |
| **Nominatim** | Open address-to-coordinate geocoding | GPL-2.0+ / Usage Policy | https://github.com/osm-search/Nominatim · https://nominatim.org/ |
| **Natural Earth / `world.geo.json`** | Public-domain 110m landmass coordinates rasterized offline into `src/web/static/world_dots.js` | Public Domain (Natural Earth) | https://github.com/johan/world.geo.json · https://www.naturalearthdata.com/ |

---

## 2. Open-Source Web, DNS & SEO Research Services

| Service / Protocol | Role in Findix365 | Upstream Site |
| :--- | :--- | :--- |
| **Common Crawl** | Open web index presence & citation lookup | https://commoncrawl.org/ |
| **Wayback Machine (CDX API)** | Historical domain snapshot count | https://web.archive.org/ |
| **crt.sh** | Certificate Transparency subdomain footprint | https://crt.sh/ |
| **Tranco Research List** | Open research domain popularity ranking | https://tranco-list.eu/ |
| **RDAP Protocol** | Open domain registration metadata lookup | https://rdap.org/ |
| **Cloudflare DNS-over-HTTPS** | `A`, `MX`, `SPF`, `DMARC` TXT checks | https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/ |

*All outbound probes enforce SSRF guards, strict byte caps, and public-only access. Findix365 respects upstream rate limits and terms of service.*

---

## 3. Core Python Packages (`requirements.txt`)

| Package | Version | License | Upstream |
| :--- | :--- | :--- | :--- |
| `requests` | `2.33.1` | Apache-2.0 | https://github.com/psf/requests |
| `beautifulsoup4` | `4.14.3` | MIT | https://www.crummy.com/software/BeautifulSoup/ |
| `openpyxl` | `3.1.5` | MIT | https://foss.heptapod.net/openpyxl/openpyxl |
| `pandas` | `3.0.2` | BSD-3-Clause | https://github.com/pandas-dev/pandas |
| `numpy` | `2.4.4` | BSD-3-Clause | https://github.com/numpy/numpy |
| `pillow` | `13.0.0` | MIT-CMU | https://github.com/python-pillow/Pillow |
| `reportlab` | `4.4.10` | BSD | https://www.reportlab.com/ |
| `selenium` | `4.43.0` | Apache-2.0 | https://github.com/SeleniumHQ/selenium |
| `webdriver-manager` | `4.0.2` | Apache-2.0 | https://github.com/SergeyPirogov/webdriver_manager |
| `trendspyg` | `2.0.0` | MIT | https://github.com/flack0x/trendspyg (replaces archived `GeneralMills/pytrends`) |
| `python-dotenv` | `1.2.2` | BSD-3-Clause | https://github.com/theskumar/python-dotenv |
| `certifi` | `2026.11.20` | MPL-2.0 | https://github.com/certifi/python-certifi |
| `opencv-python-headless` | `5.1.0.95` | Apache-2.0 | https://github.com/opencv/opencv-python |
| `winocr` | `0.0.15` | MIT | https://github.com/GitHub3F/winocr |
| `sqlalchemy` | `2.1.10` | MIT | https://github.com/sqlalchemy/sqlalchemy |
| `pypdf` | `7.4.2` | BSD-3-Clause | https://github.com/py-pdf/pypdf |
| `pyinstaller` (build) | `6.22.3` | GPL-2.0-or-later with bootloader exception | https://github.com/pyinstaller/pyinstaller |

---

## 4. Typography & Local Assets

- **Outfit**, **Inter**, and **Plus Jakarta Sans** fonts (SIL Open Font License 1.1).
- Brand marks and integration icons: Third-party product logos inside `assets/integrations/` remain trademarks of their respective owners and are used solely for nominative identification of integrations supported by Findix365.

---

## 5. How We Give Back

To support the upstream projects Findix365 depends on:
- Report reproducible bugs and documentation gaps directly to the upstream repository instead of silently patching around them.
- Star and share upstream projects like **OpenFreeMap**, **MapLibre GL JS**, **OpenStreetMap**, and **Tranco**, and contribute map data edits back to **OpenStreetMap**.
- Keep attribution intact in every fork, screenshot, and redistribution of Findix365.
- Contributions to **Findix365** itself follow [CONTRIBUTING.md](CONTRIBUTING.md).
