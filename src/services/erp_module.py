"""Modular foundational Enterprise ERP engine for Findix365.

Provides clean, extensible SQLite-backed CRUD and cross-module workflows for:
1. Parties / Accounts (Customers & Vendors — Cari Hesaplar)
2. Purchase Orders (Procurement — Satın Alma) -> atomic goods receipt into Inventory + Finance
3. Sales Invoices (Local ERP tracking records — Satış Faturaları) -> 1-click Quote conversion & payment to Finance
4. Finance & Cashbook (Income/Expense ledger — Finans & Kasa) -> live AR/AP + formula-safe CSV export
5. HR & Employees (Basic directory, leave balance & 1-click payroll expense — İK & Personel)
6. Production / Work Orders (Light manufacturing — Üretim & İş Emirleri) -> atomic stock receipt on completion

All tables live inside the primary SQLite WAL database so hot `.db` backups cover 100% of ERP + CRM data.
"""

from __future__ import annotations

import csv
import datetime
import io
import json
import re
from typing import Any


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        n = float(str(val).replace(",", ".").strip()) if val not in (None, "") else default
        return n if n == n else default
    except (TypeError, ValueError):
        return default


def _safe_int(val: Any, default: int = 0) -> int:
    try:
        return int(float(str(val).strip())) if val not in (None, "") else default
    except (TypeError, ValueError):
        return default


def _csv_safe(val: Any) -> str:
    """Neutralize spreadsheet formula-injection prefixes."""
    s = str(val if val is not None else "")
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


_ALLOWED_CODE_COLS = {
    ("erp_parties", "code"),
    ("erp_purchase_orders", "po_no"),
    ("erp_invoices", "invoice_no"),
    ("erp_employees", "emp_code"),
    ("erp_work_orders", "wo_no"),
}


def _next_code(conn, table: str, col: str, prefix: str) -> str:
    if (table, col) not in _ALLOWED_CODE_COLS:
        raise ValueError(f"Disallowed code target: {table}.{col}")
    year = datetime.datetime.now().year
    base = f"{prefix}-{year}-"
    row = conn.execute(
        f"SELECT MAX(CAST(SUBSTR({col}, ?) AS INTEGER)) FROM {table} WHERE {col} LIKE ?",
        (len(base) + 1, f"{base}%"),
    ).fetchone()
    seq = (int(row[0]) if (row and row[0] is not None) else 0) + 1
    code = f"{base}{seq:04d}"
    while conn.execute(f"SELECT 1 FROM {table} WHERE {col} = ?", (code,)).fetchone():
        seq += 1
        code = f"{base}{seq:04d}"
    return code


def _now_str() -> str:
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _today_str() -> str:
    return datetime.date.today().isoformat()


def _adjust_inventory_in_tx(
    conn,
    sku: str,
    delta_qty: int,
    movement_type: str,
    order_ref: str,
    operator: str,
    note: str,
) -> dict[str, Any]:
    """Atomically increment/decrement an existing SKU (or create stub if missing) inside an active tx."""
    clean_sku = (sku or "").strip().upper()
    if not clean_sku:
        return {"ok": False, "error": "SKU is required."}
    row = conn.execute("SELECT id, quantity, name FROM inventory_items WHERE sku = ?", (clean_sku,)).fetchone()
    now_ts = _now_str()
    if row:
        before = int(row[1] or 0)
        after = max(0, before + int(delta_qty))
        conn.execute(
            "UPDATE inventory_items SET quantity = ?, updated_at = ? WHERE sku = ?",
            (after, now_ts, clean_sku),
        )
    else:
        before = 0
        after = max(0, int(delta_qty))
        conn.execute(
            """
            INSERT INTO inventory_items (sku, name, category, warehouse, quantity, updated_at)
            VALUES (?, ?, 'General', 'Main Warehouse', ?, ?)
            """,
            (clean_sku, note or clean_sku, after, now_ts),
        )
    conn.execute(
        """
        INSERT INTO stock_movements (sku, channel_slug, movement_type, delta_qty, balance_before, balance_after, order_ref, operator, note)
        VALUES (?, 'erp', ?, ?, ?, ?, ?, ?, ?)
        """,
        (clean_sku, movement_type, int(after - before), before, after, order_ref, operator, note),
    )
    return {"ok": True, "sku": clean_sku, "before": before, "after": after}


class ErpModule:
    """Extensible ERP service bound to a Database instance."""

    def __init__(self, db) -> None:
        self.db = db
        self.ensure_schema()

    def ensure_schema(self) -> None:
        with self.db._get_connection() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS erp_parties (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT UNIQUE NOT NULL,
                    name TEXT NOT NULL,
                    party_type TEXT DEFAULT 'customer',
                    tax_office TEXT DEFAULT '',
                    tax_id TEXT DEFAULT '',
                    phone TEXT DEFAULT '',
                    email TEXT DEFAULT '',
                    iban TEXT DEFAULT '',
                    address TEXT DEFAULT '',
                    payment_terms_days INTEGER DEFAULT 30,
                    credit_limit REAL DEFAULT 0,
                    notes TEXT DEFAULT '',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                CREATE INDEX IF NOT EXISTS idx_erp_parties_type ON erp_parties(party_type, id DESC);

                CREATE TABLE IF NOT EXISTS erp_purchase_orders (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    po_no TEXT UNIQUE NOT NULL,
                    supplier_name TEXT NOT NULL,
                    sku TEXT DEFAULT '',
                    item_name TEXT NOT NULL,
                    qty INTEGER DEFAULT 1,
                    unit_cost REAL DEFAULT 0,
                    vat_rate REAL DEFAULT 20,
                    total_amount REAL DEFAULT 0,
                    currency TEXT DEFAULT 'TRY',
                    status TEXT DEFAULT 'Siparis',
                    expected_date TEXT DEFAULT '',
                    notes TEXT DEFAULT '',
                    received_at TEXT DEFAULT '',
                    created_by TEXT DEFAULT '',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                CREATE INDEX IF NOT EXISTS idx_erp_po_status ON erp_purchase_orders(status, id DESC);

                CREATE TABLE IF NOT EXISTS erp_invoices (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    invoice_no TEXT UNIQUE NOT NULL,
                    quote_no TEXT DEFAULT '',
                    customer_name TEXT NOT NULL,
                    tax_id TEXT DEFAULT '',
                    currency TEXT DEFAULT 'TRY',
                    subtotal REAL DEFAULT 0,
                    discount_total REAL DEFAULT 0,
                    vat_total REAL DEFAULT 0,
                    grand_total REAL DEFAULT 0,
                    status TEXT DEFAULT 'Taslak',
                    issue_date TEXT DEFAULT '',
                    due_date TEXT DEFAULT '',
                    paid_at TEXT DEFAULT '',
                    notes TEXT DEFAULT '',
                    created_by TEXT DEFAULT '',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                CREATE INDEX IF NOT EXISTS idx_erp_inv_status ON erp_invoices(status, id DESC);
                CREATE UNIQUE INDEX IF NOT EXISTS idx_erp_inv_quote_active
                    ON erp_invoices(quote_no) WHERE quote_no != '' AND status != 'İptal';

                CREATE TABLE IF NOT EXISTS erp_finance_entries (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    entry_date TEXT NOT NULL,
                    entry_type TEXT NOT NULL,
                    category TEXT DEFAULT 'General',
                    account_method TEXT DEFAULT 'Banka / EFT',
                    party_name TEXT DEFAULT '',
                    ref_no TEXT DEFAULT '',
                    amount REAL NOT NULL,
                    currency TEXT DEFAULT 'TRY',
                    description TEXT DEFAULT '',
                    created_by TEXT DEFAULT '',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                CREATE INDEX IF NOT EXISTS idx_erp_fin_date ON erp_finance_entries(entry_date DESC, id DESC);

                CREATE TABLE IF NOT EXISTS erp_employees (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    emp_code TEXT UNIQUE NOT NULL,
                    full_name TEXT NOT NULL,
                    department TEXT DEFAULT 'Genel',
                    position TEXT DEFAULT '',
                    phone TEXT DEFAULT '',
                    email TEXT DEFAULT '',
                    hire_date TEXT DEFAULT '',
                    salary REAL DEFAULT 0,
                    currency TEXT DEFAULT 'TRY',
                    annual_leave_days INTEGER DEFAULT 14,
                    used_leave_days INTEGER DEFAULT 0,
                    status TEXT DEFAULT 'Aktif',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS erp_work_orders (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    wo_no TEXT UNIQUE NOT NULL,
                    sku TEXT DEFAULT '',
                    product_name TEXT NOT NULL,
                    target_qty INTEGER DEFAULT 1,
                    due_date TEXT DEFAULT '',
                    assigned_to TEXT DEFAULT '',
                    status TEXT DEFAULT 'Planlandi',
                    notes TEXT DEFAULT '',
                    completed_at TEXT DEFAULT '',
                    created_by TEXT DEFAULT '',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                """
            )
            conn.commit()

    # ── Summary Cockpit ──────────────────────────────────────────────
    def get_summary(self) -> dict[str, Any]:
        with self.db._get_connection() as conn:
            parties = [dict(r) for r in conn.execute("SELECT * FROM erp_parties ORDER BY id DESC LIMIT 200").fetchall()]
            pos = [dict(r) for r in conn.execute("SELECT * FROM erp_purchase_orders ORDER BY id DESC LIMIT 200").fetchall()]
            invoices = [dict(r) for r in conn.execute("SELECT * FROM erp_invoices ORDER BY id DESC LIMIT 200").fetchall()]
            finance = [dict(r) for r in conn.execute("SELECT * FROM erp_finance_entries ORDER BY entry_date DESC, id DESC LIMIT 300").fetchall()]
            employees = [dict(r) for r in conn.execute("SELECT * FROM erp_employees ORDER BY id DESC LIMIT 200").fetchall()]
            work_orders = [dict(r) for r in conn.execute("SELECT * FROM erp_work_orders ORDER BY id DESC LIMIT 200").fetchall()]

        total_income = round(sum(float(f["amount"] or 0) for f in finance if f["entry_type"] == "income"), 2)
        total_expense = round(sum(float(f["amount"] or 0) for f in finance if f["entry_type"] == "expense"), 2)
        open_receivables = round(
            sum(float(i["grand_total"] or 0) for i in invoices if i["status"] in ("Taslak", "Kesildi", "Kısmi Ödendi")), 2
        )
        open_payables = round(
            sum(float(p["total_amount"] or 0) for p in pos if p["status"] in ("Siparis", "Taslak", "Yolda")), 2
        )
        open_pos = sum(1 for p in pos if p["status"] != "Teslim Alindi" and p["status"] != "Iptal")
        open_wos = sum(1 for w in work_orders if w["status"] not in ("Tamamlandi", "Iptal"))
        active_emps = sum(1 for e in employees if e["status"] == "Aktif")
        monthly_payroll = round(sum(float(e["salary"] or 0) for e in employees if e["status"] == "Aktif"), 2)

        return {
            "kpis": {
                "total_income": total_income,
                "total_expense": total_expense,
                "net_cash": round(total_income - total_expense, 2),
                "open_receivables": open_receivables,
                "open_payables": open_payables,
                "total_invoice_vat": round(sum(float(i["vat_total"] or 0) for i in invoices if i["status"] != "İptal"), 2),
                "parties_count": len(parties),
                "open_pos": open_pos,
                "invoices_count": len(invoices),
                "active_employees": active_emps,
                "monthly_payroll": monthly_payroll,
                "open_work_orders": open_wos,
            },
            "parties": parties,
            "purchase_orders": pos,
            "invoices": invoices,
            "finance_entries": finance,
            "employees": employees,
            "work_orders": work_orders,
        }

    # ── Parties (Customers / Vendors) ────────────────────────────────
    def create_party(self, data: dict[str, Any]) -> tuple[bool, str, dict | None]:
        name = str(data.get("name") or "").strip()
        if not name:
            return False, "Party name is required.", None
        ptype = str(data.get("party_type") or "customer").strip().lower()
        if ptype not in ("customer", "supplier", "both"):
            ptype = "customer"
        with self.db._get_connection() as conn:
            code = str(data.get("code") or "").strip().upper() or _next_code(conn, "erp_parties", "code", "CR")
            try:
                cur = conn.execute(
                    """
                    INSERT INTO erp_parties (code, name, party_type, tax_office, tax_id, phone, email, iban, address, payment_terms_days, credit_limit, notes)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        code, name, ptype,
                        str(data.get("tax_office") or "").strip(),
                        str(data.get("tax_id") or "").strip(),
                        str(data.get("phone") or "").strip(),
                        str(data.get("email") or "").strip(),
                        str(data.get("iban") or "").strip(),
                        str(data.get("address") or "").strip(),
                        max(0, _safe_int(data.get("payment_terms_days"), 30)),
                        max(0.0, _safe_float(data.get("credit_limit"), 0.0)),
                        str(data.get("notes") or "").strip(),
                    ),
                )
                conn.commit()
                row = dict(conn.execute("SELECT * FROM erp_parties WHERE id = ?", (cur.lastrowid,)).fetchone())
                return True, f"Created account {code}.", row
            except Exception as exc:
                return False, str(exc), None

    def delete_party(self, party_id: int) -> bool:
        with self.db._get_connection() as conn:
            cur = conn.execute("DELETE FROM erp_parties WHERE id = ?", (int(party_id),))
            conn.commit()
            return cur.rowcount > 0

    # ── Purchase Orders (Procurement) ────────────────────────────────
    def create_purchase_order(self, data: dict[str, Any], operator: str = "") -> tuple[bool, str, dict | None]:
        supplier = str(data.get("supplier_name") or "").strip()
        item_name = str(data.get("item_name") or "").strip()
        if not supplier or not item_name:
            return False, "Supplier name and item name are required.", None
        qty = max(1, _safe_int(data.get("qty"), 1))
        unit_cost = max(0.0, _safe_float(data.get("unit_cost"), 0.0))
        vat_rate = max(0.0, min(100.0, _safe_float(data.get("vat_rate"), 20.0)))
        subtotal = round(qty * unit_cost, 2)
        total = round(subtotal * (1.0 + vat_rate / 100.0), 2)
        with self.db._get_connection() as conn:
            po_no = _next_code(conn, "erp_purchase_orders", "po_no", "PO")
            cur = conn.execute(
                """
                INSERT INTO erp_purchase_orders (po_no, supplier_name, sku, item_name, qty, unit_cost, vat_rate, total_amount, currency, status, expected_date, notes, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Siparis', ?, ?, ?)
                """,
                (
                    po_no, supplier,
                    str(data.get("sku") or "").strip().upper(),
                    item_name, qty, unit_cost, vat_rate, total,
                    str(data.get("currency") or "TRY").strip().upper(),
                    str(data.get("expected_date") or "").strip(),
                    str(data.get("notes") or "").strip(),
                    operator,
                ),
            )
            conn.commit()
            row = dict(conn.execute("SELECT * FROM erp_purchase_orders WHERE id = ?", (cur.lastrowid,)).fetchone())
            return True, f"Created PO {po_no}.", row

    def receive_purchase_order(self, po_id: int, operator: str = "", log_expense: bool = True) -> tuple[bool, str, dict | None]:
        """Atomically mark PO received, increment inventory SKU stock, and log supplier expense."""
        try:
            with self.db._get_connection() as conn:
                conn.execute("BEGIN IMMEDIATE")
                row = conn.execute("SELECT * FROM erp_purchase_orders WHERE id = ?", (int(po_id),)).fetchone()
                if not row:
                    conn.rollback()
                    return False, "Purchase order not found.", None
                po = dict(row)
                if po["status"] in ("Teslim Alindi", "Iptal"):
                    conn.rollback()
                    return False, f"Cannot receive purchase order in status '{po['status']}'.", po
                now_ts = _now_str()
                upd = conn.execute(
                    "UPDATE erp_purchase_orders SET status = 'Teslim Alindi', received_at = ? WHERE id = ? AND status NOT IN ('Teslim Alindi', 'Iptal')",
                    (now_ts, int(po_id)),
                )
                if upd.rowcount != 1:
                    conn.rollback()
                    return False, "Purchase order already processed.", po
                stock_info = None
                if po.get("sku"):
                    stock_info = _adjust_inventory_in_tx(
                        conn, po["sku"], int(po["qty"]), "RESTOCK", po["po_no"], operator, f"PO receipt: {po['item_name']}"
                    )
                if log_expense and float(po["total_amount"] or 0) > 0:
                    conn.execute(
                        """
                        INSERT INTO erp_finance_entries (entry_date, entry_type, category, account_method, party_name, ref_no, amount, currency, description, created_by)
                        VALUES (?, 'expense', 'Tedarikçi Ödemesi', 'Banka / EFT', ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            _today_str(), po["supplier_name"], po["po_no"],
                            float(po["total_amount"]), po["currency"],
                            f"Mal kabul: {po['item_name']} ({po['qty']} adet)", operator,
                        ),
                    )
                conn.commit()
                updated = dict(conn.execute("SELECT * FROM erp_purchase_orders WHERE id = ?", (int(po_id),)).fetchone())
                updated["stock_update"] = stock_info
                return True, f"PO {po['po_no']} received.", updated
        except Exception as exc:
            return False, str(exc), None

    def delete_purchase_order(self, po_id: int) -> bool:
        with self.db._get_connection() as conn:
            cur = conn.execute("DELETE FROM erp_purchase_orders WHERE id = ?", (int(po_id),))
            conn.commit()
            return cur.rowcount > 0

    # ── Sales Invoices (Local Tracking) ──────────────────────────────
    def create_invoice(self, data: dict[str, Any], operator: str = "") -> tuple[bool, str, dict | None]:
        customer = str(data.get("customer_name") or "").strip()
        if not customer:
            return False, "Customer name is required.", None
        subtotal = max(0.0, _safe_float(data.get("subtotal"), 0.0))
        disc = max(0.0, _safe_float(data.get("discount_total"), 0.0))
        vat_rate = max(0.0, min(100.0, _safe_float(data.get("vat_rate"), 20.0)))
        if "vat_total" in data and data.get("vat_total") not in (None, ""):
            vat_total = max(0.0, _safe_float(data.get("vat_total"), 0.0))
        else:
            vat_total = round(max(0.0, subtotal - disc) * (vat_rate / 100.0), 2)
        grand = round(max(0.0, subtotal - disc) + vat_total, 2)
        if "grand_total" in data and _safe_float(data.get("grand_total"), 0.0) > 0:
            grand = round(_safe_float(data.get("grand_total")), 2)
        issue_date = str(data.get("issue_date") or _today_str()).strip()
        with self.db._get_connection() as conn:
            inv_no = _next_code(conn, "erp_invoices", "invoice_no", "INV")
            cur = conn.execute(
                """
                INSERT INTO erp_invoices (invoice_no, quote_no, customer_name, tax_id, currency, subtotal, discount_total, vat_total, grand_total, status, issue_date, due_date, notes, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    inv_no,
                    str(data.get("quote_no") or "").strip(),
                    customer,
                    str(data.get("tax_id") or "").strip(),
                    str(data.get("currency") or "TRY").strip().upper(),
                    subtotal, disc, vat_total, grand,
                    str(data.get("status") or "Kesildi").strip(),
                    issue_date,
                    str(data.get("due_date") or "").strip(),
                    str(data.get("notes") or "").strip(),
                    operator,
                ),
            )
            conn.commit()
            row = dict(conn.execute("SELECT * FROM erp_invoices WHERE id = ?", (cur.lastrowid,)).fetchone())
            return True, f"Created invoice {inv_no}.", row

    def create_invoice_from_quote(self, quote_id: int, operator: str = "") -> tuple[bool, str, dict | None]:
        q = self.db.get_quote(int(quote_id))
        if not q:
            return False, "Quote not found.", None
        if q.get("status") in ("Reddedildi", "Süresi Doldu"):
            return False, "Cannot convert a rejected or expired quote into an invoice.", None
        qno = str(q.get("quote_no") or "").strip()
        if qno:
            with self.db._get_connection() as conn:
                dup = conn.execute(
                    "SELECT invoice_no FROM erp_invoices WHERE quote_no = ? AND status != 'İptal'",
                    (qno,),
                ).fetchone()
                if dup:
                    return False, f"Quote {qno} already converted to invoice {dup[0]}.", None
        return self.create_invoice(
            {
                "quote_no": qno,
                "customer_name": q.get("customer_name", ""),
                "tax_id": q.get("customer_tax_id", ""),
                "currency": q.get("currency", "TRY"),
                "subtotal": q.get("subtotal", 0),
                "discount_total": q.get("discount_total", 0),
                "vat_total": q.get("vat_total", 0),
                "grand_total": q.get("grand_total", 0),
                "status": "Kesildi",
                "due_date": q.get("valid_until", ""),
                "notes": f"Tekliften oluşturuldu: {qno}",
            },
            operator=operator,
        )

    def update_invoice_status(self, inv_id: int, status: str, operator: str = "") -> tuple[bool, str, dict | None]:
        allowed = ("Taslak", "Kesildi", "Kısmi Ödendi", "Ödendi", "İptal")
        if status not in allowed:
            return False, f"Invalid status: {status}", None
        try:
            with self.db._get_connection() as conn:
                conn.execute("BEGIN IMMEDIATE")
                row = conn.execute("SELECT * FROM erp_invoices WHERE id = ?", (int(inv_id),)).fetchone()
                if not row:
                    conn.rollback()
                    return False, "Invoice not found.", None
                inv = dict(row)
                was_paid = inv["status"] == "Ödendi"
                paid_at = _now_str() if status == "Ödendi" else inv.get("paid_at", "")
                conn.execute("UPDATE erp_invoices SET status = ?, paid_at = ? WHERE id = ?", (status, paid_at, int(inv_id)))
                already_logged = conn.execute(
                    "SELECT 1 FROM erp_finance_entries WHERE ref_no = ? AND category = 'Satış Tahsilatı'",
                    (inv["invoice_no"],),
                ).fetchone()
                if status == "Ödendi" and not was_paid and not already_logged and float(inv["grand_total"] or 0) > 0:
                    conn.execute(
                        """
                        INSERT INTO erp_finance_entries (entry_date, entry_type, category, account_method, party_name, ref_no, amount, currency, description, created_by)
                        VALUES (?, 'income', 'Satış Tahsilatı', 'Banka / EFT', ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            _today_str(), inv["customer_name"], inv["invoice_no"],
                            float(inv["grand_total"]), inv["currency"],
                            f"Fatura tahsilatı: {inv['invoice_no']}", operator,
                        ),
                    )
                conn.commit()
                updated = dict(conn.execute("SELECT * FROM erp_invoices WHERE id = ?", (int(inv_id),)).fetchone())
                return True, f"Invoice {inv['invoice_no']} updated to {status}.", updated
        except Exception as exc:
            return False, str(exc), None

    def delete_invoice(self, inv_id: int) -> bool:
        with self.db._get_connection() as conn:
            cur = conn.execute("DELETE FROM erp_invoices WHERE id = ?", (int(inv_id),))
            conn.commit()
            return cur.rowcount > 0

    # ── Finance / Cashbook ───────────────────────────────────────────
    def create_finance_entry(self, data: dict[str, Any], operator: str = "") -> tuple[bool, str, dict | None]:
        etype = str(data.get("entry_type") or "income").strip().lower()
        if etype not in ("income", "expense"):
            return False, "entry_type must be income or expense.", None
        amount = _safe_float(data.get("amount"), 0.0)
        if amount <= 0:
            return False, "Amount must be greater than zero.", None
        with self.db._get_connection() as conn:
            cur = conn.execute(
                """
                INSERT INTO erp_finance_entries (entry_date, entry_type, category, account_method, party_name, ref_no, amount, currency, description, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(data.get("entry_date") or _today_str()).strip(),
                    etype,
                    str(data.get("category") or "Diğer").strip(),
                    str(data.get("account_method") or "Banka / EFT").strip(),
                    str(data.get("party_name") or "").strip(),
                    str(data.get("ref_no") or "").strip(),
                    round(amount, 2),
                    str(data.get("currency") or "TRY").strip().upper(),
                    str(data.get("description") or "").strip(),
                    operator,
                ),
            )
            conn.commit()
            row = dict(conn.execute("SELECT * FROM erp_finance_entries WHERE id = ?", (cur.lastrowid,)).fetchone())
            return True, "Finance entry recorded.", row

    def delete_finance_entry(self, entry_id: int) -> bool:
        with self.db._get_connection() as conn:
            cur = conn.execute("DELETE FROM erp_finance_entries WHERE id = ?", (int(entry_id),))
            conn.commit()
            return cur.rowcount > 0

    def export_finance_csv(self) -> bytes:
        with self.db._get_connection() as conn:
            rows = conn.execute("SELECT * FROM erp_finance_entries ORDER BY entry_date DESC, id DESC").fetchall()
        buf = io.StringIO()
        w = csv.writer(buf, delimiter=";")
        w.writerow(["Date", "Type", "Category", "Method", "Party", "RefNo", "Amount", "Currency", "Description"])
        for r in rows:
            w.writerow([
                _csv_safe(r["entry_date"]),
                _csv_safe(r["entry_type"]),
                _csv_safe(r["category"]),
                _csv_safe(r["account_method"]),
                _csv_safe(r["party_name"]),
                _csv_safe(r["ref_no"]),
                f"{float(r['amount'] or 0):.2f}",
                _csv_safe(r["currency"]),
                _csv_safe(r["description"]),
            ])
        return ("\ufeff" + buf.getvalue()).encode("utf-8")

    def export_finance_xlsx(self) -> bytes:
        from openpyxl import Workbook

        with self.db._get_connection() as conn:
            rows = conn.execute("SELECT * FROM erp_finance_entries ORDER BY entry_date DESC, id DESC").fetchall()
        wb = Workbook()
        ws = wb.active
        ws.title = "Finans_Hareketleri"
        ws.append(["Tarih", "Tur", "Kategori", "Kanal", "Cari", "Ref No", "Tutar", "Para Birimi", "Aciklama"])
        for r in rows:
            ws.append([
                _csv_safe(r["entry_date"]),
                _csv_safe(r["entry_type"]),
                _csv_safe(r["category"]),
                _csv_safe(r["account_method"]),
                _csv_safe(r["party_name"]),
                _csv_safe(r["ref_no"]),
                round(float(r["amount"] or 0), 2),
                _csv_safe(r["currency"]),
                _csv_safe(r["description"]),
            ])
        for col in ws.columns:
            max_len = max((len(str(c.value or "")) for c in col), default=8)
            ws.column_dimensions[col[0].column_letter].width = min(40, max(10, max_len + 3))
        out = io.BytesIO()
        wb.save(out)
        return out.getvalue()

    # ── HR & Employees ───────────────────────────────────────────────
    def create_employee(self, data: dict[str, Any]) -> tuple[bool, str, dict | None]:
        full_name = str(data.get("full_name") or "").strip()
        if not full_name:
            return False, "Employee name is required.", None
        with self.db._get_connection() as conn:
            emp_code = _next_code(conn, "erp_employees", "emp_code", "EMP")
            cur = conn.execute(
                """
                INSERT INTO erp_employees (emp_code, full_name, department, position, phone, email, hire_date, salary, currency, annual_leave_days, used_leave_days, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'Aktif')
                """,
                (
                    emp_code, full_name,
                    str(data.get("department") or "Genel").strip(),
                    str(data.get("position") or "").strip(),
                    str(data.get("phone") or "").strip(),
                    str(data.get("email") or "").strip(),
                    str(data.get("hire_date") or _today_str()).strip(),
                    max(0.0, _safe_float(data.get("salary"), 0.0)),
                    str(data.get("currency") or "TRY").strip().upper(),
                    max(0, _safe_int(data.get("annual_leave_days"), 14)),
                ),
            )
            conn.commit()
            row = dict(conn.execute("SELECT * FROM erp_employees WHERE id = ?", (cur.lastrowid,)).fetchone())
            return True, f"Added employee {emp_code}.", row

    def adjust_employee_leave(self, emp_id: int, delta_days: int) -> tuple[bool, str, dict | None]:
        with self.db._get_connection() as conn:
            row = conn.execute("SELECT * FROM erp_employees WHERE id = ?", (int(emp_id),)).fetchone()
            if not row:
                return False, "Employee not found.", None
            used = max(0, int(row["used_leave_days"] or 0) + int(delta_days))
            conn.execute("UPDATE erp_employees SET used_leave_days = ? WHERE id = ?", (used, int(emp_id)))
            conn.commit()
            updated = dict(conn.execute("SELECT * FROM erp_employees WHERE id = ?", (int(emp_id),)).fetchone())
            return True, "Leave balance updated.", updated

    def record_payroll_expense(self, emp_id: int, operator: str = "") -> tuple[bool, str, dict | None]:
        with self.db._get_connection() as conn:
            row = conn.execute("SELECT * FROM erp_employees WHERE id = ?", (int(emp_id),)).fetchone()
            if not row:
                return False, "Employee not found.", None
            emp = dict(row)
            sal = float(emp["salary"] or 0)
            if sal <= 0:
                return False, "Employee salary must be greater than zero.", None
            cur = conn.execute(
                """
                INSERT INTO erp_finance_entries (entry_date, entry_type, category, account_method, party_name, ref_no, amount, currency, description, created_by)
                VALUES (?, 'expense', 'Maaş', 'Banka / EFT', ?, ?, ?, ?, ?, ?)
                """,
                (_today_str(), emp["full_name"], emp["emp_code"], sal, emp["currency"], f"Maaş ödemesi: {emp['full_name']}", operator),
            )
            conn.commit()
            fin = dict(conn.execute("SELECT * FROM erp_finance_entries WHERE id = ?", (cur.lastrowid,)).fetchone())
            return True, f"Salary expense recorded for {emp['full_name']}.", fin

    def delete_employee(self, emp_id: int) -> bool:
        with self.db._get_connection() as conn:
            cur = conn.execute("DELETE FROM erp_employees WHERE id = ?", (int(emp_id),))
            conn.commit()
            return cur.rowcount > 0

    # ── Production / Work Orders ─────────────────────────────────────
    def create_work_order(self, data: dict[str, Any], operator: str = "") -> tuple[bool, str, dict | None]:
        pname = str(data.get("product_name") or "").strip()
        if not pname:
            return False, "Product name is required.", None
        with self.db._get_connection() as conn:
            wo_no = _next_code(conn, "erp_work_orders", "wo_no", "WO")
            cur = conn.execute(
                """
                INSERT INTO erp_work_orders (wo_no, sku, product_name, target_qty, due_date, assigned_to, status, notes, created_by)
                VALUES (?, ?, ?, ?, ?, ?, 'Planlandi', ?, ?)
                """,
                (
                    wo_no,
                    str(data.get("sku") or "").strip().upper(),
                    pname,
                    max(1, _safe_int(data.get("target_qty"), 1)),
                    str(data.get("due_date") or "").strip(),
                    str(data.get("assigned_to") or "").strip(),
                    str(data.get("notes") or "").strip(),
                    operator,
                ),
            )
            conn.commit()
            row = dict(conn.execute("SELECT * FROM erp_work_orders WHERE id = ?", (cur.lastrowid,)).fetchone())
            return True, f"Created work order {wo_no}.", row

    def complete_work_order(self, wo_id: int, operator: str = "") -> tuple[bool, str, dict | None]:
        """Atomically complete a work order and increment finished-good SKU stock in Inventory."""
        try:
            with self.db._get_connection() as conn:
                conn.execute("BEGIN IMMEDIATE")
                row = conn.execute("SELECT * FROM erp_work_orders WHERE id = ?", (int(wo_id),)).fetchone()
                if not row:
                    conn.rollback()
                    return False, "Work order not found.", None
                wo = dict(row)
                if wo["status"] in ("Tamamlandi", "Iptal"):
                    conn.rollback()
                    return False, f"Cannot complete work order in status '{wo['status']}'.", wo
                upd = conn.execute(
                    "UPDATE erp_work_orders SET status = 'Tamamlandi', completed_at = ? WHERE id = ? AND status NOT IN ('Tamamlandi', 'Iptal')",
                    (_now_str(), int(wo_id)),
                )
                if upd.rowcount != 1:
                    conn.rollback()
                    return False, "Work order already processed.", wo
                stock_info = None
                if wo.get("sku"):
                    stock_info = _adjust_inventory_in_tx(
                        conn, wo["sku"], int(wo["target_qty"]), "PRODUCTION", wo["wo_no"], operator, f"Work order completed: {wo['product_name']}"
                    )
                conn.commit()
                updated = dict(conn.execute("SELECT * FROM erp_work_orders WHERE id = ?", (int(wo_id),)).fetchone())
                updated["stock_update"] = stock_info
                return True, f"Work order {wo['wo_no']} completed.", updated
        except Exception as exc:
            return False, str(exc), None

    def delete_work_order(self, wo_id: int) -> bool:
        with self.db._get_connection() as conn:
            cur = conn.execute("DELETE FROM erp_work_orders WHERE id = ?", (int(wo_id),))
            conn.commit()
            return cur.rowcount > 0
