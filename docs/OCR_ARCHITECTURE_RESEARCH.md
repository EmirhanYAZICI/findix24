# Fatura ve Fiş OCR & Görüntü İşleme Mimarisi Araştırması

Bu belge, **Findix365** masaüstü ERP/CRM uygulaması için Windows EXE boyutu, bellek kullanımı, çevrimdışı çalışma, Türkçe karakter doğruluğu (`ç, ğ, ı, İ, ö, ş, ü`) ve **Python 3.14** uyumluluğu açısından değerlendirilen görüntü işleme ve OCR kütüphanelerini özetler.

## 1. Kütüphane ve Motor Karşılaştırması

| Yaklaşım | PyInstaller Ek Boyut | Çalışma Hızı (CPU) | Türkçe Desteği | Çevrimdışı | Karar |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Windows WinRT OCR (`winocr`)** | **~1.1 MB** | **~53 ms** (gerçek ölçüm) | Yerleşik `tr` + `en-US` | Evet | **Varsayılan ana motor** |
| **`pypdf` (Dijital PDF)** | ~4.1 MB (açık) | **<15 ms** | %100 metin doğruluğu | Evet | **Dijital e-Fatura/PDF motoru** |
| **`opencv-python-headless`** | ~47.8 MB wheel | Çok hızlı | N/A (görüntü işleme) | Evet | **Ön işleme & kontur/perspektif** |
| **YOLOv8 ONNX (`cv2.dnn`)** | **0 MB** ek framework | ~40-120 ms | Bölge algılama | Evet | **İsteğe bağlı eklenti (`models/invoice_yolo.onnx`)** |
| **RapidOCR (`onnxruntime`)** | ~50-90 MB | Hızlı | Çok iyi (PP-OCR) | Evet | **İsteğe bağlı yedek adaptör** |
| **PaddleOCR (Native)** | 300-600 MB | Hızlı | Çok iyi | Evet | Hariç tutuldu (EXE şişmesi) |
| **EasyOCR (`torch`)** | 300-450 MB | Yavaş (CPU) | İyi | Evet | Hariç tutuldu (PyTorch yükü) |
| **Tesseract (`pytesseract`)** | Harici ikili (~80 MB+) | Orta | İyi (`tur.traineddata`) | Evet | Hariç tutuldu (kurulum gerektirir) |

> **Ölçüm Notu (Python 3.14.3, Windows 11):** `winocr` ile sentetik Türkçe fiş görselinde (başlık, VKN, tarih, KDV `%20`, kalemler, toplam ve ödeme yöntemi) **53.4 ms** sürede okuma yapıldı. Çok sütunlu fişlerde kelimelerin `(y, x)` koordinatlarına göre yeniden satırlara dizilmesi sütun karışmasını ortadan kaldırır.

## 2. Seçilen Hafif & Modüler Mimari (OOP + ORM)

```text
Fotoğraf / Kamera / PDF
   │
   ▼
[1] Güvenlik & Doğrulama (boyut <= 12 MB, sihirli bayt kontrolü, SHA-256)
   │
   ▼
[2] OpenCV Ön İşleme Hattı (Pipeline / Stage Pattern)
    EXIF Yön → Gölge Normalleştirme → 4-Nokta Perspektif Düzeltme
    → Eğim (Deskew) → CLAHE Kontrast → Termal Fiş İyileştirme
    → Kalite Skoru (keskinlik, parlaklık, açı)
   │
   ▼
[3] Alan Algılayıcı (Strategy Pattern — `FieldDetector`)
    • YoloOnnxFieldDetector (`cv2.dnn.readNetFromONNX` — model dosyası varsa)
    • MorphologicalLayoutDetector (ağırlıksız yerleşik yedek algılayıcı)
   │
   ▼
[4] OCR Motor Kaydı (Strategy Pattern — `EngineRegistry`)
    • PdfTextEngine (`pypdf` — dijital PDF için anlık)
    • WinRtOcrEngine (`winocr` — yerel Türkçe/İngilizce, `(y, x)` satır dizme)
    • RapidOnnxOcrEngine (isteğe bağlı, kuruluysa otomatik aktif)
   │
   ▼
[5] Türkçe Fatura & Fiş Ayrıştırıcısı (`TurkishInvoiceParser`)
    • VKN (10 hane mod-10 sağlama) & TCKN (11 hane sağlama)
    • ETTN UUID, Fiş/Fatura No, tarih ve çoklu para birimi
    • Türkçe sayı ayrıştırma (`1.234,56` ve `1,234.56`)
    • KDV (`%1 / %8 / %10 / %18 / %20`), Matrah, Genel Toplam ve matematik kontrolü
    • Kalem satırları, ödeme yöntemi ve kategori tahmini
    • Alan bazlı güven skoru (`0.0 - 1.0`)
   │
   ▼
[6] SQLAlchemy 2.x ORM & Repository Katmanı (`InvoiceDocument`, `InvoiceLineItem`, `OcrScanJob`)
    • Mevcut veritabanı dosyasına bağlanır; tek yedek tüm veriyi kapsar
    • Mükerrer kayıt kontrolü (dosya SHA-256 ve VKN + Belge No + Tutar + Tarih)
    • Bounded `ThreadPoolExecutor(max_workers=2)` ile arayüzü kilitlemeden çalışır
   │
   ▼
[7] ERP & Finans Köprüsü
    • Onayla & İşle → tek tıkla `erp_invoices` veya `erp_finance_entries` kaydı
    • Formül enjeksiyonuna karşı korumalı Excel (`.xlsx`) ve CSV dışa aktarımı
```

## 3. İsteğe Bağlı YOLOv8 ONNX Modeli Kullanımı

Herhangi bir özel ağırlık dosyası zorunlu değildir; uygulama ilk kurulumda sıfır model indirmesiyle çalışır. Özel eğitilmiş bir YOLOv8 fatura alan algılama modelini (`header`, `vendor`, `date`, `tax_id`, `total`, `vat`, `table`) kullanmak için:

1. Modeli ONNX formatına aktarın:
   ```bash
   yolo export model=invoice_fields.pt format=onnx imgsz=640
   ```
2. Çıktı dosyasını uygulama klasöründeki `models/invoice_yolo.onnx` yoluna kopyalayın.
3. Findix365 açılışta dosyayı otomatik olarak algılar ve `YoloOnnxFieldDetector` (`cv2.dnn`) motorunu devreye alır.

## 4. Performans ve Bellek İlkeleri

- Büyük görseller (`> 2200 px` uzun kenar) ön işlemede güvenli biçimde ölçeklenir.
- Asenkron iş havuzu en fazla 2 paralel tarama ile sınırlandırılarak düşük RAM kullanımı korunur.
- Geçici `cv2`/NumPy dizileri iş bitiminde serbest bırakılır; görseller `logs/invoice_scans/` altında `nosniff` başlığıyla güvenle sunulur.
