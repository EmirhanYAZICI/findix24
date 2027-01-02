"""Turkce fatura ve fis metin ayristiricisi (VKN/TCKN dogrulamali)."""

from __future__ import annotations

import datetime
import re
from typing import Iterable

from .types import FieldConfidence, OcrLine, ParsedInvoice, ParsedLineItem


def validate_vkn(vkn: str) -> bool:
    """10 haneli Turk Vergi Kimlik Numarasi (VKN) mod-10 algoritmasi dogrulamasi."""
    digits = re.sub(r"\D", "", vkn or "")
    if len(digits) != 10:
        return False
    nums = [int(c) for c in digits]
    total = 0
    for i in range(9):
        tmp = (nums[i] + (9 - i)) % 10
        if tmp == 0:
            val = 0
        else:
            val = (tmp * (1 << (9 - i))) % 9
            if val == 0:
                val = 9
        total += val
    check = (10 - (total % 10)) % 10
    return check == nums[9]


def validate_tckn(tckn: str) -> bool:
    """11 haneli TC Kimlik Numarasi (TCKN) algoritmik dogrulamasi."""
    digits = re.sub(r"\D", "", tckn or "")
    if len(digits) != 11 or digits[0] == "0":
        return False
    d = [int(c) for c in digits]
    odd_sum = sum(d[0:9:2])
    even_sum = sum(d[1:8:2])
    d10 = ((odd_sum * 7) - even_sum) % 10
    if d10 != d[9]:
        return False
    return (sum(d[:10]) % 10) == d[10]


def validate_turkish_tax_id(tax_id: str) -> bool:
    """10 haneli VKN veya 11 haneli TCKN dogrulamasi."""
    digits = re.sub(r"\D", "", tax_id or "")
    if len(digits) == 10:
        return validate_vkn(digits)
    if len(digits) == 11:
        return validate_tckn(digits)
    return False


def parse_localized_amount(raw: str) -> float | None:
    """Turkce (`1.234,56`) ve Ingilizce (`1,234.56`) tutar dizgelerini float'a cevirir."""
    if not raw:
        return None
    s = re.sub(r"[^\d.,-]", "", str(raw).strip())
    if not s:
        return None
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "," in s:
        parts = s.split(",")
        if len(parts[-1]) <= 2:
            s = "".join(parts[:-1]) + "." + parts[-1]
        else:
            s = s.replace(",", "")
    elif s.count(".") > 1:
        parts = s.split(".")
        if len(parts[-1]) <= 2:
            s = "".join(parts[:-1]) + "." + parts[-1]
        else:
            s = s.replace(".", "")
    try:
        val = float(s)
        if val != val or val < 0 or val > 100_000_000:
            return None
        return round(val, 2)
    except ValueError:
        return None


_MONTH_MAP = {
    "ocak": 1, "oca": 1, "jan": 1,
    "subat": 2, "şubat": 2, "sub": 2, "şub": 2, "feb": 2,
    "mart": 3, "mar": 3,
    "nisan": 4, "nis": 4, "apr": 4,
    "mayis": 5, "mayıs": 5, "may": 5,
    "haziran": 6, "haz": 6, "jun": 6,
    "temmuz": 7, "tem": 7, "jul": 7,
    "agustos": 8, "ağustos": 8, "agu": 8, "ağu": 8, "aug": 8,
    "eylul": 9, "eylül": 9, "eyl": 9, "sep": 9,
    "ekim": 10, "eki": 10, "oct": 10,
    "kasim": 11, "kasım": 11, "kas": 11, "nov": 11,
    "aralik": 12, "aralık": 12, "ara": 12, "dec": 12,
}


def _tr_norm(text: str) -> str:
    """Turkce aksanlari karsilastirma icin sadeleştirir."""
    table = str.maketrans("çğıİöşüÇĞÖŞÜ", "cgiiösuCGOSU".replace("ö", "o"))
    return text.translate(table).lower()


def _extract_date(text: str) -> str:
    # DD.MM.YYYY / DD/MM/YYYY / DD-MM-YYYY
    m = re.search(r"\b(0?[1-9]|[12]\d|3[01])[./-](0?[1-9]|1[0-2])[./-](20\d{2})\b", text)
    if m:
        day, mon, yr = int(m.group(1)), int(m.group(2)), int(m.group(3))
        try:
            return datetime.date(yr, mon, day).isoformat()
        except ValueError:
            pass
    # YYYY-MM-DD
    m2 = re.search(r"\b(20\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b", text)
    if m2:
        yr, mon, day = int(m2.group(1)), int(m2.group(2)), int(m2.group(3))
        try:
            return datetime.date(yr, mon, day).isoformat()
        except ValueError:
            pass
    # 02 Ocak 2027
    m3 = re.search(r"\b(0?[1-9]|[12]\d|3[01])\s+([A-Za-zçğıİöşüÇĞÖŞÜ]{3,10})\s+(20\d{2})\b", text)
    if m3:
        mon = _MONTH_MAP.get(m3.group(2).lower()) or _MONTH_MAP.get(_tr_norm(m3.group(2)))
        if mon:
            try:
                return datetime.date(int(m3.group(3)), mon, int(m3.group(1))).isoformat()
            except ValueError:
                pass
    return ""


_AMOUNT_TOKEN = r"(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})|\d+[.,]\d{2})"
_VENDOR_SUFFIX_RE = re.compile(r"\b(A\.?\s*S\.?|LTD\.?|STI\.?|ŞTİ\.?|TIC\.?|TİC\.?|SAN\.?|HOLDING|MARKET|PETROL|ECZANE|RESTORAN|CAFE|KAFE|TURIZM|OTOMOTIV|INSAAT|LOJISTIK)\b", re.I)
_CATEGORY_RULES = (
    ("Akaryakıt", r"petrol|akaryakit|benzin|motorin|otogaz|shell|opet|bp\b|totalenergies|lpg"),
    ("Yemek & İkram", r"restoran|lokanta|cafe|kafe|kahve|yemek|mutfak|fırın|firin|pastane|burger|pizza"),
    ("Kırtasiye & Ofis", r"kirtasiye|ofis|kagit|kalem|toner|kartus|mobilya|bilgisayar"),
    ("Yazılım & Bulut", r"yazilim|software|cloud|bulut|domain|hosting|sunucu|saas|lisans"),
    ("Kargo & Lojistik", r"kargo|lojistik|nakliyat|tasima|kurye|yurtici|aras|mng|ups|dhl"),
    ("Enerji & İletişim", r"elektrik|dogalgaz|turkcell|vodafone|turk telekom|internet|su idaresi"),
    ("Bakım & Onarım", r"bakim|onarim|servis|yedek parca|oto\b|lastik|teknik servis|tamir"),
)
_NOISE_VENDOR_RE = re.compile(r"(e-?fatura|e-?arsiv|vergi|vkn|tckn|tarih|saat|fis no|fatura no|toplam|kdv|matrah|odenecek|sayin|musteri)", re.I)


class TurkishInvoiceParser:
    """Turkce fatura ve yazar kasa fislerini yapilandirilmis kayda donusturur."""

    def parse(self, raw_text: str, lines: Iterable[OcrLine] = ()) -> ParsedInvoice:
        line_texts = [ln.text.strip() for ln in lines if ln.text.strip()]
        if not line_texts:
            line_texts = [ln.strip() for ln in (raw_text or "").splitlines() if ln.strip()]
        full_text = "\n".join(line_texts) if line_texts else (raw_text or "")
        norm_text = _tr_norm(full_text)

        parsed = ParsedInvoice()
        scores: dict[str, float] = {}

        # 1. Belge turu (fatura vs fis)
        if re.search(r"e-?fatura|e-?arsiv|fatura\s*no|gib20\d{2}|ettn|irsaliye|sayin", norm_text):
            parsed.doc_type = "fatura"
            scores["doc_type"] = 0.92
        elif re.search(r"fis\s*no|yazar\s*kasa|perakende|kasiyer|z\s*no|ekuno|eku\s*no", norm_text):
            parsed.doc_type = "fis"
            scores["doc_type"] = 0.90
        else:
            parsed.doc_type = "fis" if len(line_texts) <= 22 else "fatura"
            scores["doc_type"] = 0.62

        # 2. Para birimi
        if re.search(r"(\bUSD\b|\$)", full_text):
            parsed.currency = "USD"
        elif re.search(r"(\bEUR\b|€)", full_text):
            parsed.currency = "EUR"
        elif re.search(r"(\bGBP\b|£)", full_text):
            parsed.currency = "GBP"
        else:
            parsed.currency = "TRY"
        scores["currency"] = 0.90 if re.search(r"TRY|TL|₺|USD|EUR|GBP|\$|€", full_text) else 0.70

        # 3. ETTN (UUID)
        ettn_m = re.search(r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b", full_text)
        if ettn_m:
            parsed.ettn = ettn_m.group(0).lower()
            scores["ettn"] = 0.98

        # 4. VKN / TCKN ve algoritma dogrulamasi
        tax_m = re.search(r"(?:vkn|tckn|v\.?d\.?\s*no|vergi\s*(?:kimlik\s*)?no)\s*[:.#-]?\s*(\d{10,11})", norm_text)
        if tax_m:
            parsed.tax_id = tax_m.group(1)
            parsed.tax_id_valid = validate_turkish_tax_id(parsed.tax_id)
            scores["tax_id"] = 0.96 if parsed.tax_id_valid else 0.72
        else:
            # Yedek: satir icinde tekil 10 veya 11 haneli gecerli VKN/TCKN ara
            for cand in re.findall(r"\b(\d{10,11})\b", full_text):
                if validate_turkish_tax_id(cand):
                    parsed.tax_id = cand
                    parsed.tax_id_valid = True
                    scores["tax_id"] = 0.86
                    break

        # 5. Vergi dairesi
        vd_m = re.search(r"(?:vergi dairesi|v\.d\.?)\s*[:.-]?\s*([A-Za-zçğıİöşüÇĞÖŞÜ\s]{3,32})", full_text, re.I)
        if vd_m:
            parsed.tax_office = vd_m.group(1).strip().splitlines()[0].strip()[:60]

        # 6. Fatura / Fis No
        doc_no_patterns = [
            r"(?:fatura\s*no|belge\s*no|invoice\s*no|seri\s*no)\s*[:.#-]?\s*([A-Z0-9-]{4,24})",
            r"\b(GIB\d{10,16}|[A-Z]{3}20\d{2}\d{6,10})\b",
            r"(?:fis\s*no|receipt\s*no)\s*[:.#-]?\s*([A-Z0-9-]{2,20})",
        ]
        for idx, pat in enumerate(doc_no_patterns):
            dm = re.search(pat, norm_text, re.I)
            if dm:
                parsed.doc_no = dm.group(1).upper().strip("-:")
                scores["doc_no"] = 0.94 if idx < 2 else 0.88
                break

        # 7. Tarih
        issue_date = _extract_date(full_text)
        if issue_date:
            parsed.issue_date = issue_date
            scores["issue_date"] = 0.92
        else:
            parsed.issue_date = datetime.date.today().isoformat()
            scores["issue_date"] = 0.35

        # 8. Satici / Isletme Adi (ilk anlamli baslik satirlari)
        vendor = ""
        for idx, lt in enumerate(line_texts[:7]):
            cleaned = re.sub(r"\s{2,}", " ", lt).strip(" .:-_")
            if len(cleaned) < 3 or re.fullmatch(r"[\d\s./:,+-]+", cleaned):
                continue
            if _NOISE_VENDOR_RE.search(_tr_norm(cleaned)):
                continue
            if _VENDOR_SUFFIX_RE.search(cleaned):
                vendor = cleaned[:160]
                scores["vendor_name"] = 0.90
                break
            if not vendor and idx <= 2:
                vendor = cleaned[:160]
                scores["vendor_name"] = 0.72
        parsed.vendor_name = vendor

        # 9. Tutar, Matrah ve KDV (satir bazli + metin bazli)
        subtotal_val: float | None = None
        vat_val: float | None = None
        grand_val: float | None = None
        vat_rate_found: float | None = None

        for lt in line_texts:
            low = _tr_norm(lt)
            amts = [parse_localized_amount(m) for m in re.findall(_AMOUNT_TOKEN, lt)]
            amts = [a for a in amts if a is not None]
            rate_m = re.search(r"%\s*(1|8|10|18|20)\b|\b(1|8|10|18|20)\s*%", lt)
            if rate_m and ("kdv" in low or "vat" in low or "topkdv" in low):
                vat_rate_found = float(rate_m.group(1) or rate_m.group(2))

            if not amts:
                continue
            last_amt = amts[-1]
            if re.search(r"genel\s*toplam|odenecek|grand\s*total|total\s*due|\btutar\b|net\s*toplam", low):
                if grand_val is None or last_amt >= grand_val:
                    grand_val = last_amt
            elif re.search(r"\btoplam\b|\btotal\b", low) and "ara" not in low and "kdv" not in low and "topkdv" not in low:
                if grand_val is None or last_amt >= grand_val:
                    grand_val = last_amt
            elif re.search(r"matrah|ara\s*toplam|subtotal|vergi\s*haric|mal\s*hizmet\s*toplam", low):
                if subtotal_val is None or last_amt > subtotal_val:
                    subtotal_val = last_amt
            elif re.search(r"topkdv|hesaplanan\s*kdv|\bkdv\b|\bvat\b", low):
                # `%20` gibi oran sayisini tutar sanmamak icin son degeri kontrol et
                if not (len(amts) == 1 and amts[0] in (1.0, 8.0, 10.0, 18.0, 20.0) and "%" in lt):
                    vat_val = last_amt

        if grand_val is None:
            all_amts = [parse_localized_amount(m) for m in re.findall(_AMOUNT_TOKEN, full_text)]
            all_amts = [a for a in all_amts if a is not None and a > 0]
            if all_amts:
                grand_val = max(all_amts)
                scores["grand_total"] = 0.56
        else:
            scores["grand_total"] = 0.93

        if vat_rate_found is not None:
            parsed.vat_rate = vat_rate_found
        elif subtotal_val and vat_val and subtotal_val > 0:
            est_rate = (vat_val / subtotal_val) * 100.0
            for std_rate in (1.0, 8.0, 10.0, 18.0, 20.0):
                if abs(est_rate - std_rate) <= 1.5:
                    parsed.vat_rate = std_rate
                    break

        if grand_val is not None:
            parsed.grand_total = round(grand_val, 2)
        if subtotal_val is not None:
            parsed.subtotal = round(subtotal_val, 2)
        if vat_val is not None:
            parsed.vat_total = round(vat_val, 2)

        # Eksik alanlari tutar iliskisinden guvenle turet
        if parsed.grand_total > 0 and parsed.subtotal > 0 and parsed.vat_total == 0:
            diff = round(parsed.grand_total - parsed.subtotal, 2)
            if 0 <= diff <= parsed.grand_total * 0.30:
                parsed.vat_total = diff
        elif parsed.grand_total > 0 and parsed.vat_total > 0 and parsed.subtotal == 0:
            parsed.subtotal = round(max(0.0, parsed.grand_total - parsed.vat_total), 2)
        elif parsed.grand_total == 0 and parsed.subtotal > 0:
            if parsed.vat_total == 0:
                parsed.vat_total = round(parsed.subtotal * (parsed.vat_rate / 100.0), 2)
            parsed.grand_total = round(parsed.subtotal + parsed.vat_total, 2)
        elif parsed.grand_total > 0 and parsed.subtotal == 0 and parsed.vat_total == 0:
            parsed.subtotal = round(parsed.grand_total / (1.0 + parsed.vat_rate / 100.0), 2)
            parsed.vat_total = round(parsed.grand_total - parsed.subtotal, 2)

        parsed.math_consistent = (
            parsed.grand_total > 0 and abs((parsed.subtotal + parsed.vat_total) - parsed.grand_total) <= 1.0
        )
        if parsed.vat_total > 0:
            scores["vat_total"] = 0.90 if parsed.math_consistent else 0.72
        if parsed.subtotal > 0:
            scores["subtotal"] = 0.90 if parsed.math_consistent else 0.72

        # 10. Odeme yontemi
        if re.search(r"kredi\s*kart|kart\b|pos\b|visa|mastercard", norm_text):
            parsed.payment_method = "Kredi Kartı"
        elif re.search(r"\bnakit\b|pesin|cash", norm_text):
            parsed.payment_method = "Kasa / Nakit"
        elif re.search(r"havale|\beft\b|iban", norm_text):
            parsed.payment_method = "Banka / EFT"

        # 11. Kategori tahmini
        for cat_name, cat_pat in _CATEGORY_RULES:
            if re.search(cat_pat, norm_text):
                parsed.category = cat_name
                break

        # 12. Kalem satirlari (ornegin: `KAGIT A4 TOP  2 x 120,00  240,00`)
        item_re = re.compile(
            rf"^(.{{3,64}}?)\s+(\d+(?:[.,]\d+)?)\s*[xX*×]\s*{_AMOUNT_TOKEN}\s+{_AMOUNT_TOKEN}"
        )
        skip_item_re = re.compile(r"toplam|kdv|matrah|odenecek|ara\s*toplam|nakit|kart", re.I)
        for lt in line_texts:
            if skip_item_re.search(_tr_norm(lt)):
                continue
            im = item_re.search(lt)
            if im:
                desc_txt = im.group(1).strip(" .:-")
                qty = parse_localized_amount(im.group(2)) or float(im.group(2).replace(",", "."))
                unit = parse_localized_amount(im.group(3)) or 0.0
                ltot = parse_localized_amount(im.group(4)) or round(qty * unit, 2)
                if desc_txt and ltot > 0:
                    parsed.line_items.append(
                        ParsedLineItem(
                            description=desc_txt,
                            qty=qty if qty > 0 else 1.0,
                            unit_price=unit,
                            vat_rate=parsed.vat_rate,
                            line_total=ltot,
                        )
                    )

        parsed.confidence = FieldConfidence(scores=scores)
        return parsed
