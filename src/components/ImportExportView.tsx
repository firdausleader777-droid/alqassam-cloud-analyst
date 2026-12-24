import { useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Product,
  Transaction,
  Purchase,
  Supplier,
  StockOut,
  Expense,
  User,
  Branding,
  PrinterConfig,
  BackupPayload
} from '../types';
import {
  exportProductsToExcel,
  exportProductsToCSV,
  exportTransactionsToExcel,
  exportTransactionsToCSV,
  exportPurchasesToExcel,
  exportStockOutsToExcel,
  exportExpensesToExcel,
  exportFullDatabaseBackup,
  downloadSampleProductTemplate
} from '../utils/storage';
import {
  FileSpreadsheet,
  Download,
  Upload,
  AlertOctagon,
  CheckCircle2,
  FileText,
  Table,
  Sparkles,
  Info,
  Cloud,
  CheckCircle,
  AlertCircle,
  Database,
  Archive,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';

interface ImportExportViewProps {
  products: Product[];
  transactions: Transaction[];
  purchases: Purchase[];
  stockOuts?: StockOut[];
  expenses?: Expense[];
  suppliers: Supplier[];
  users?: User[];
  branding?: Branding;
  printerConfig?: PrinterConfig;
  openingBalances?: Record<string, number>;
  onImportProducts: (newProducts: Product[]) => Promise<void> | void;
  onRestoreBackup?: (backup: BackupPayload, mode: 'replace' | 'merge') => void;
  onResetDatabase: () => void;
  isCloudConnected?: boolean;
}

export function ImportExportView({
  products,
  transactions,
  purchases,
  stockOuts = [],
  expenses = [],
  suppliers,
  users = [],
  branding,
  printerConfig,
  openingBalances = {},
  onImportProducts,
  onRestoreBackup,
  onResetDatabase,
  isCloudConnected = false
}: ImportExportViewProps) {
  const [isImporting, setIsImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Backup & Restore States
  const [isRestoring, setIsRestoring] = useState(false);
  const [backupPendingData, setBackupPendingData] = useState<BackupPayload | null>(null);
  const [backupRestoreMode, setBackupRestoreMode] = useState<'replace' | 'merge'>('replace');
  const [backupStatus, setBackupStatus] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Full Backup Downloader
  const handleDownloadBackup = () => {
    try {
      const payload: BackupPayload = {
        version: '1.2.0',
        timestamp: new Date().toISOString(),
        storeName: branding?.storeName || 'POS Al-Qassam',
        products,
        transactions,
        purchases,
        stockOuts,
        expenses,
        suppliers,
        users,
        branding,
        printerConfig,
        openingBalances
      };
      exportFullDatabaseBackup(payload);
      setBackupStatus({
        type: 'success',
        message: `✅ File cadangan lengkap berhasil diunduh (${products.length} produk, ${transactions.length} transaksi, ${stockOuts.length} item keluar, ${expenses.length} biaya pengeluaran). Simpan berkas ini di flashdisk atau Google Drive!`
      });
      setTimeout(() => setBackupStatus(null), 6000);
    } catch (err) {
      setBackupStatus({
        type: 'error',
        message: 'Gagal membuat file backup: ' + (err instanceof Error ? err.message : String(err))
      });
    }
  };

  // Restore File Selection Handler
  const handleBackupFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const text = String(evt.target?.result || '');
        const data = JSON.parse(text) as BackupPayload;

        if (!data || typeof data !== 'object') {
          throw new Error('Format berkas bukan JSON yang valid.');
        }

        if (!Array.isArray(data.products) && !Array.isArray(data.transactions) && !Array.isArray(data.suppliers)) {
          throw new Error('Berkas cadangan tidak memuat tabel database toko yang dikenali.');
        }

        setBackupPendingData(data);
        setBackupStatus(null);
      } catch (err) {
        setBackupStatus({
          type: 'error',
          message: 'Gagal membaca berkas cadangan: ' + (err instanceof Error ? err.message : 'Format JSON tidak valid.')
        });
      }
    };
    reader.readAsText(file);
  };

  // Confirm Restore Execution
  const handleExecuteRestore = async () => {
    if (!backupPendingData || !onRestoreBackup) return;
    setIsRestoring(true);
    try {
      await onRestoreBackup(backupPendingData, backupRestoreMode);
      setBackupStatus({
        type: 'success',
        message: `✅ Pemulihan database sukses! (${backupPendingData.products?.length || 0} produk, ${backupPendingData.transactions?.length || 0} transaksi berhasil dipulihkan).`
      });
      setBackupPendingData(null);
    } catch (err) {
      setBackupStatus({
        type: 'error',
        message: 'Gagal memulihkan database: ' + (err instanceof Error ? err.message : String(err))
      });
    } finally {
      setIsRestoring(false);
    }
  };



  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset input value so re-uploading the same file works smoothly
    e.target.value = '';

    const isCSV = file.name.toLowerCase().endsWith('.csv');
    const reader = new FileReader();

    reader.onload = async (evt) => {
      try {
        let rows: Record<string, unknown>[] = [];

        if (isCSV) {
          let text = String(evt.target?.result || '');
          if (text.startsWith('sep=')) {
            text = text.substring(text.indexOf('\n') + 1);
          }
          const workbook = XLSX.read(text, { type: 'string' });
          const sheetName = workbook.SheetNames[0];
          rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], { defval: '' });
        } else {
          const data = new Uint8Array(evt.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          const sheetName = workbook.SheetNames[0];
          rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], { defval: '' });
        }

        if (!rows.length) {
          setImportStatus({
            type: 'error',
            message: 'File spreadsheet kosong atau tidak berisi data produk.'
          });
          return;
        }

        const parseNum = (v: unknown, def = 0): number => {
          if (typeof v === 'number') return isNaN(v) ? def : v;
          const s = String(v ?? '').trim().replace(/[^\d.-]/g, '');
          if (s === '') return def;
          const n = Number(s);
          return isNaN(n) ? def : n;
        };

        const importedProducts: Product[] = [];
        let count = 0;

        for (const row of rows) {
          // Normalize column names to match Supabase and Indonesian headers
          const keys = Object.keys(row);
          const getVal = (possibleKeys: string[]) => {
            const foundKey = keys.find((k) =>
              possibleKeys.includes(k.trim().toLowerCase().replace(/[\s_-]/g, ''))
            );
            return foundKey ? row[foundKey] : undefined;
          };

          const nameVal = getVal([
            'name', 'namaproduk', 'produk', 'namabarang', 'nama', 'item', 'itemname', 'deskripsi', 'description'
          ]);
          if (!nameVal || String(nameVal).trim() === '') continue;

          // Do NOT generate fallback random SKU or ID here so the merge engine can match accurately
          const skuVal = getVal([
            'sku', 'kode', 'kodebarang', 'kodeproduk', 'itemcode', 'kdbarang', 'kdproduk', 'kodeitem'
          ]) || '';
          const barcodeVal = getVal([
            'barcode', 'kodebarcode', 'kodebar', 'barcode_id', 'barcodeid', 'upc', 'ean', 'bar'
          ]) || '';
          const categoryVal = getVal([
            'category', 'kategori', 'kat', 'jenis', 'group', 'tipe'
          ]) || 'Umum';
          const stockVal = parseNum(
            getVal([
              'stock', 'stok', 'qty', 'quantity', 'jumlah', 'stokproduk', 'jumlahstok',
              'sisastok', 'sisa', 'unit', 'saldo', 'stokakhir', 'stokawal', 'totalstok'
            ]),
            0
          );
          
          // RECOGNIZES STOK MIN / MIN_STOCK SUPABASE COLUMN
          const minStockVal = parseNum(
            getVal([
              'minstock', 'min_stock', 'stokmin', 'minimumstock', 'stokminimum', 'minstok', 'batasmin', 'alertstok'
            ]),
            5
          );
          
          const buyVal = parseNum(
            getVal([
              'buy', 'hargabeli', 'modal', 'hargamodal', 'hargapokok', 'hpp', 'beli', 'cost', 'buyprice'
            ]),
            0
          );
          const retailVal = parseNum(
            getVal([
              'retail', 'eceran', 'hargajual', 'jual', 'hargaececeran', 'hargaretail', 'price', 'harga', 'hargasatuan'
            ]),
            0
          );
          const grosirVal = parseNum(
            getVal([
              'grosir', 'hargagrosir', 'wholesale', 'partai', 'hargapartai'
            ]),
            0
          );
          const grosirMinVal = parseNum(
            getVal([
              'grosirmin', 'grosir_min', 'mingrosir', 'minimalgrosir', 'minpembeliangrosir', 'qtygrosir'
            ]),
            6
          );
          const idVal = getVal(['id', 'productid', 'product_id', 'idproduk', 'id_produk']) || '';
          const supplierIdVal = getVal(['supplierid', 'supplier_id', 'pemasok', 'supplier']) || '';

          importedProducts.push({
            id: String(idVal).trim(),
            name: String(nameVal).trim(),
            sku: String(skuVal).trim(),
            barcode: String(barcodeVal).trim(),
            category: String(categoryVal).trim(),
            supplierId: String(supplierIdVal).trim(),
            stock: stockVal,
            minStock: minStockVal,
            buy: buyVal,
            retail: retailVal,
            grosir: grosirVal,
            grosirMin: grosirMinVal
          });
          count++;
        }

        if (importedProducts.length > 0) {
          setIsImporting(true);
          try {
            await onImportProducts(importedProducts);
            const cloudNote = isCloudConnected
              ? ' dan otomatis tersimpan & tersinkron ke Supabase Cloud (Multi-Device Aktif)!'
              : ' (Tersimpan di perangkat lokal. Akan otomatis tersinkron saat terhubung ke Cloud)!';
            setImportStatus({
              type: 'success',
              message: `Berhasil mengimpor ${importedProducts.length} produk sesuai format Supabase${cloudNote}`
            });
          } finally {
            setIsImporting(false);
          }
        } else {
          setImportStatus({
            type: 'error',
            message: 'Tidak ada baris produk valid yang dapat dibaca. Pastikan terdapat kolom "name" atau "nama_produk".'
          });
        }
      } catch (err: unknown) {
        setIsImporting(false);
        const errorMsg = err instanceof Error ? err.message : String(err);
        setImportStatus({
          type: 'error',
          message: `Gagal membaca file: ${errorMsg}`
        });
      }
    };

    if (isCSV) {
      reader.readAsText(file);
    } else {
      reader.readAsArrayBuffer(file);
    }
  };

  return (
    <div className="space-y-6">
      {/* CLOUD SYNC READINESS BANNER */}
      <div className={`rounded-2xl border p-5 shadow-sm transition-all ${
        isCloudConnected
          ? 'border-emerald-500/30 bg-emerald-950/20'
          : 'border-amber-500/30 bg-amber-950/20'
      }`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              isCloudConnected ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-400'
            }`}>
              <Cloud className="h-5 w-5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-white">
                  Status Sinkronisasi Impor Produk ke Supabase Cloud
                </h3>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  isCloudConnected
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                    : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                }`}>
                  {isCloudConnected ? '● Cloud Terhubung' : '○ Mode Lokal (Offline)'}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
                {isCloudConnected ? (
                  <span>
                    ✅ <b>Siap Sinkron Otomatis:</b> Setiap produk yang Anda impor melalui file Excel/CSV akan langsung dikirim ke tabel <code className="text-emerald-400 font-mono">public.products</code> Supabase dan otomatis muncul di seluruh perangkat kasir secara realtime.
                  </span>
                ) : (
                  <span>
                    ⚠️ <b>Koneksi Cloud Belum Aktif:</b> Produk yang diimpor akan disimpan di perangkat ini dan akan langsung disinkronkan ke Supabase begitu Anda menghubungkan URL &amp; API Key di menu <b>Perangkat &amp; Cloud</b>.
                  </span>
                )}
              </p>
            </div>
          </div>
        </div>

        {/* 3 SYARAT KHUSUS ACCORDION / HIGHLIGHT */}
        <div className="mt-4 pt-4 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
            <div className="font-bold text-amber-400 flex items-center gap-1.5">
              <span>1. Skrip SQL Supabase</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-normal">
              Pastikan skrip SQL di menu <b>Panduan Supabase</b> sudah pernah dijalankan di SQL Editor Supabase Anda (tabel <code className="text-slate-300 font-mono">products</code> sudah dibuat).
            </p>
          </div>

          <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
            <div className="font-bold text-sky-400 flex items-center gap-1.5">
              <span>2. Format Kolom Template</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-normal">
              Hanya kolom <code className="text-slate-300 font-mono">name</code> yang wajib. Kolom <code className="text-slate-300 font-mono">sku, barcode, stock, min_stock, buy, retail, grosir</code> bersifat opsional.
            </p>
          </div>

          <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
            <div className="font-bold text-emerald-400 flex items-center gap-1.5">
              <span>3. Pencegahan Duplikat</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-normal">
              Sistem otomatis mendeteksi SKU atau Barcode yang sama. Jika sudah ada, data produk akan diperbarui (update), bukan diduplikasi.
            </p>
          </div>
        </div>
      </div>

      {/* 1. DOWNLOAD SAMPLE TEMPLATE (ACCORDING TO SUPABASE FORMAT) */}
      <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-slate-900 to-slate-900 p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <Table className="h-5 w-5 text-amber-400" />
              Template Impor Produk Sesuai Format Kolom Supabase
            </h3>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl">
              Gunakan template resmi ini untuk mengisi data produk massal tanpa mengubah struktur tabel database.
              Kolom sesuai 100% dengan tabel <code className="text-amber-400 font-mono font-bold">public.products</code> Supabase:
              <br />
              <span className="font-mono text-[11px] text-amber-300/90 mt-1 inline-block">
                name, sku, barcode, category, stock, min_stock, buy, retail, grosir, grosir_min
              </span>
            </p>
          </div>
        </div>

        {/* SECTION: CONTOH TEMPLATE DENGAN 5 PRODUK SAMPLE */}
        <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
          <div>
            <span className="text-xs font-bold text-sky-400 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-amber-400" />
              Template Contoh (Berisi 5 Baris Produk Panduan)
            </span>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Berisi 5 contoh produk kosmetik/skincare untuk melihat contoh penulisan harga grosir, stok min, dan barcode.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              onClick={() => downloadSampleProductTemplate('xlsx', true)}
              className="flex items-center justify-center gap-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-bold px-3 py-2.5 text-xs transition-all shadow-sm active:scale-95"
            >
              <Sparkles className="h-4 w-4 text-amber-400" />
              <span>Contoh 5 Produk (.xlsx)</span>
            </button>
            <button
              onClick={() => downloadSampleProductTemplate('xls', true)}
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-300 border border-emerald-500/40 font-bold px-3 py-2.5 text-xs transition-all shadow-sm active:scale-95"
              title="Bebas kredensial/login di Excel"
            >
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span>Contoh 5 Produk (.xls)</span>
            </button>
            <button
              onClick={() => downloadSampleProductTemplate('csv', true)}
              className="flex items-center justify-center gap-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 font-bold px-3 py-2.5 text-xs transition-all shadow-sm active:scale-95"
              title="Format CSV universal - Langsung terbuka di Excel tanpa kredensial"
            >
              <FileText className="h-4 w-4 text-sky-400" />
              <span>Contoh 5 Produk (.csv)</span>
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-3.5 space-y-2 text-xs">
          <div className="font-bold text-amber-300 flex items-center gap-1.5">
            <Info className="h-4 w-4 text-amber-400 shrink-0" />
            <span>Panduan: Mengapa Excel di Komputer Meminta Kredensial? (Solusi 1 Detik)</span>
          </div>
          <div className="text-[11px] text-slate-300 space-y-1.5 leading-relaxed">
            <p>
              • <b>Jika Excel menampilkan wizard "Dapatkan Data / Power Query" bertuliskan <i>"Pilih kredensial untuk menyambungkan"</i>:</b><br />
              Cukup pilih opsi <span className="font-bold text-emerald-400">"Anonim" (Anonymous)</span> lalu klik tombol <span className="font-bold text-emerald-400">Sambungkan (Connect)</span>. File akan langsung terbuka dengan kolom rapi.
            </p>
            <p>
              • <b>Jika muncul jendela pop-up Microsoft Office meminta <i>"Masuk / Sign in Akun Microsoft"</i>:</b><br />
              Itu adalah jendela lisensi Microsoft Office di Windows Anda. Klik tanda silang [X] atau gunakan tombol hijau <span className="font-bold text-emerald-400">Excel (.xls Bebas Kredensial)</span> yang tidak pernah memicu pemeriksaan akun Microsoft.
            </p>
            <p>
              • <b>Alternatif Gratis &amp; Langsung Terbuka:</b> Anda juga dapat membuka file dengan mengklik kanan &gt; <i>Open with &gt; Google Sheets</i> atau <i>WPS Office</i> tanpa perlu lisensi Office.
            </p>
          </div>
        </div>
      </div>

      {/* 2. EXPORT SECTION (EXCEL & UNIVERSAL CSV) */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-sm space-y-4">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Download className="h-5 w-5 text-emerald-400" />
            Ekspor Data Toko (Format Supabase &amp; Bebas Kredensial)
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Unduh seluruh data produk, riwayat transaksi, dan pembelian stok. Format binary (.xlsx, .xls) dan CSV telah dioptimalkan agar dapat dibuka langsung di Microsoft Excel, WPS Office, atau Google Sheets tanpa meminta login akun atau kredensial.
          </p>
        </div>

        {/* Export Buttons Grid */}
        <div className="space-y-3 pt-1">
          {/* Products Export */}
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-bold text-white text-xs flex items-center gap-2">
                <span>📦 Master Data Produk</span>
                <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-mono">
                  {products.length} produk
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Struktur kolom sesuai tabel <code className="text-amber-400">products</code> Supabase
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => exportProductsToExcel(products, 'xlsx')}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-2 text-xs transition-colors shadow-sm active:scale-95"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel (.xlsx)</span>
              </button>
              <button
                onClick={() => exportProductsToExcel(products, 'xls')}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 text-emerald-300 border border-emerald-500/40 font-bold px-3 py-2 text-xs transition-colors shadow-sm active:scale-95"
                title="Format .xls BIFF8 langsung terbuka di Excel tanpa cek akun cloud/kredensial"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>Excel (.xls Bebas Kredensial)</span>
              </button>
              <button
                onClick={() => exportProductsToCSV(products)}
                className="flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-750 text-slate-200 border border-slate-700 font-semibold px-3 py-2 text-xs transition-colors"
                title="Bebas kredensial/login di Excel"
              >
                <FileText className="h-3.5 w-3.5 text-sky-400" />
                <span>CSV Universal</span>
              </button>
            </div>
          </div>

          {/* Transactions Export */}
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-bold text-white text-xs flex items-center gap-2">
                <span>🛒 Riwayat Transaksi Kasir</span>
                <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-mono">
                  {transactions.length} transaksi
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Laporan penjualan harian, nama kasir, laba kotor, dan rincian belanja
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => exportTransactionsToExcel(transactions, 'xlsx')}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-2 text-xs transition-colors shadow-sm active:scale-95"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel (.xlsx)</span>
              </button>
              <button
                onClick={() => exportTransactionsToExcel(transactions, 'xls')}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 text-emerald-300 border border-emerald-500/40 font-bold px-3 py-2 text-xs transition-colors shadow-sm active:scale-95"
                title="Format .xls BIFF8 langsung terbuka di Excel tanpa cek akun cloud/kredensial"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>Excel (.xls Bebas Kredensial)</span>
              </button>
              <button
                onClick={() => exportTransactionsToCSV(transactions)}
                className="flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-750 text-slate-200 border border-slate-700 font-semibold px-3 py-2 text-xs transition-colors"
                title="Bebas kredensial/login di Excel"
              >
                <FileText className="h-3.5 w-3.5 text-sky-400" />
                <span>CSV Universal</span>
              </button>
            </div>
          </div>

          {/* Purchases Export */}
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-bold text-white text-xs flex items-center gap-2">
                <span>🚚 Riwayat Pembelian &amp; Restock</span>
                <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-mono">
                  {purchases.length} faktur
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Catatan barang masuk dari distributor/supplier dan penambahan stok
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => exportPurchasesToExcel(purchases, suppliers, 'xlsx')}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-2 text-xs transition-colors shadow-sm active:scale-95"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel (.xlsx)</span>
              </button>
              <button
                onClick={() => exportPurchasesToExcel(purchases, suppliers, 'xls')}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 text-emerald-300 border border-emerald-500/40 font-bold px-3 py-2 text-xs transition-colors shadow-sm active:scale-95"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>Excel (.xls Bebas Kredensial)</span>
              </button>
            </div>
          </div>

          {/* Stock Outs Export */}
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-bold text-white text-xs flex items-center gap-2">
                <span>📦 Riwayat Barang Keluar (Item Keluar)</span>
                <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-mono">
                  {stockOuts.length} catatan
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Catatan barang rusak, kadaluarsa, sample tester, atau penyesuaian opname
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => exportStockOutsToExcel(stockOuts, 'xlsx')}
                disabled={stockOuts.length === 0}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-2 text-xs transition-colors shadow-sm active:scale-95 disabled:opacity-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel (.xlsx)</span>
              </button>
              <button
                onClick={() => exportStockOutsToExcel(stockOuts, 'xls')}
                disabled={stockOuts.length === 0}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 text-emerald-300 border border-emerald-500/40 font-bold px-3 py-2 text-xs transition-colors shadow-sm active:scale-95 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>Excel (.xls)</span>
              </button>
            </div>
          </div>

          {/* Expenses Export */}
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-bold text-white text-xs flex items-center gap-2">
                <span>💸 Catatan Pengeluaran &amp; Biaya Operasional</span>
                <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-mono">
                  {expenses.length} catatan
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Pengeluaran bensin, komisi sales, transport logistik, listrik, dan gaji
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => exportExpensesToExcel(expenses, 'xlsx')}
                disabled={expenses.length === 0}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-2 text-xs transition-colors shadow-sm active:scale-95 disabled:opacity-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel (.xlsx)</span>
              </button>
              <button
                onClick={() => exportExpensesToExcel(expenses, 'xls')}
                disabled={expenses.length === 0}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 text-emerald-300 border border-emerald-500/40 font-bold px-3 py-2 text-xs transition-colors shadow-sm active:scale-95 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>Excel (.xls)</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 3. BACKUP & RESTORE DATABASE LENGKAP */}
      <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-b from-slate-900 to-slate-900/90 p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Archive className="h-5 w-5 text-amber-400" />
              Backup &amp; Restore Database Lengkap (1-Klik)
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Cadangkan seluruh produk, transaksi, pembelian, barang keluar, pengeluaran, supplier, dan pengaturan ke satu file .json aman.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold">
              <ShieldCheck className="h-3.5 w-3.5" />
              Perlindungan Data Toko
            </span>
          </div>
        </div>

        {backupStatus && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 animate-fade-in ${
              backupStatus.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                : 'border-rose-500/40 bg-rose-950/40 text-rose-300'
            }`}
          >
            {backupStatus.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertOctagon className="h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{backupStatus.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          {/* Card Download Backup */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 flex flex-col justify-between space-y-4">
            <div>
              <div className="font-bold text-white text-sm flex items-center gap-2">
                <Download className="h-4 w-4 text-emerald-400" />
                Unduh Cadangan Lengkap (.json)
              </div>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Menyimpan seluruh database: {products.length} produk, {transactions.length} transaksi, {purchases.length} restok, {stockOuts.length} item keluar, {expenses.length} pengeluaran, serta supplier dan akun pengguna.
              </p>
            </div>

            <button
              type="button"
              onClick={handleDownloadBackup}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white font-bold py-2.5 px-4 text-xs transition-all shadow-md active:scale-98"
            >
              <Download className="h-4 w-4" />
              <span>Unduh File Backup Sekarang (.json)</span>
            </button>
          </div>

          {/* Card Restore Backup */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 flex flex-col justify-between space-y-4">
            <div>
              <div className="font-bold text-white text-sm flex items-center gap-2">
                <RefreshCw className="h-4 w-4 text-sky-400" />
                Pulihkan / Restore dari File Backup (.json)
              </div>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Pilih file backup (.json) yang pernah diunduh untuk mengembalikan seluruh isi toko. Terdapat opsi ganti penuh atau gabungkan data.
              </p>
            </div>

            <label className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-sky-500 hover:from-sky-500 hover:to-sky-400 text-white font-bold py-2.5 px-4 text-xs transition-all shadow-md active:scale-98 cursor-pointer">
              <Upload className="h-4 w-4" />
              <span>Pilih Berkas Backup (.json)</span>
              <input
                type="file"
                accept=".json"
                onChange={handleBackupFileSelect}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* Modal / Dialog Preview Restore */}
        {backupPendingData && (
          <div className="rounded-xl border border-sky-500/40 bg-sky-950/20 p-4 space-y-3 animate-fade-in">
            <div className="flex items-center justify-between border-b border-sky-500/20 pb-2">
              <div className="font-bold text-sky-300 text-xs flex items-center gap-2">
                <ShieldCheck className="h-4 w-4" />
                Pratinjau Berkas Cadangan Ditemukan
              </div>
              <button
                type="button"
                onClick={() => setBackupPendingData(null)}
                className="text-slate-400 hover:text-white text-xs"
              >
                Batal
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[10px] text-slate-400">Produk</div>
                <div className="text-base font-bold text-white">{backupPendingData.products?.length || 0} items</div>
              </div>
              <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[10px] text-slate-400">Transaksi Kasir</div>
                <div className="text-base font-bold text-white">{backupPendingData.transactions?.length || 0} nota</div>
              </div>
              <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[10px] text-slate-400">Barang Keluar</div>
                <div className="text-base font-bold text-white">{backupPendingData.stockOuts?.length || 0} log</div>
              </div>
              <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-[10px] text-slate-400">Biaya Pengeluaran</div>
                <div className="text-base font-bold text-white">{backupPendingData.expenses?.length || 0} pos</div>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label className="text-xs font-semibold text-slate-300 block">
                Metode Pemulihan:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <label className={`p-2.5 rounded-xl border flex items-center gap-2.5 cursor-pointer ${
                  backupRestoreMode === 'replace'
                    ? 'border-amber-400 bg-amber-400/10 text-white font-bold'
                    : 'border-slate-800 bg-slate-950 text-slate-400'
                }`}>
                  <input
                    type="radio"
                    name="restoreMode"
                    value="replace"
                    checked={backupRestoreMode === 'replace'}
                    onChange={() => setBackupRestoreMode('replace')}
                    className="accent-amber-400"
                  />
                  <div>
                    <div>Ganti Seluruh Data (Restore Penuh)</div>
                    <div className="text-[10px] font-normal text-slate-400">Menggantikan data toko saat ini dengan data backup</div>
                  </div>
                </label>

                <label className={`p-2.5 rounded-xl border flex items-center gap-2.5 cursor-pointer ${
                  backupRestoreMode === 'merge'
                    ? 'border-sky-400 bg-sky-400/10 text-white font-bold'
                    : 'border-slate-800 bg-slate-950 text-slate-400'
                }`}>
                  <input
                    type="radio"
                    name="restoreMode"
                    value="merge"
                    checked={backupRestoreMode === 'merge'}
                    onChange={() => setBackupRestoreMode('merge')}
                    className="accent-sky-400"
                  />
                  <div>
                    <div>Gabungkan Data (Merge)</div>
                    <div className="text-[10px] font-normal text-slate-400">Menggabungkan data backup tanpa menghapus yang sudah ada</div>
                  </div>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setBackupPendingData(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 font-medium"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isRestoring}
                onClick={handleExecuteRestore}
                className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-md transition-all active:scale-95 disabled:opacity-60 flex items-center gap-1.5"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRestoring ? 'animate-spin' : ''}`} />
                <span>{isRestoring ? 'Memulihkan Data...' : 'Konfirmasi Pulihkan Sekarang'}</span>
              </button>
            </div>
          </div>
        )}
      </div>


      {/* 3. IMPORT SECTION */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-sm space-y-4">
        <h3 className="text-base font-bold text-white flex items-center gap-2">
          <Upload className="h-5 w-5 text-sky-400" />
          Impor Massal Produk dari Spreadsheet (.xlsx / .csv)
        </h3>
        <p className="text-xs text-slate-400">
          Unggah file Excel atau CSV yang telah diisi sesuai format template Supabase di atas. 
          Sistem akan menambahkan produk baru atau memperbarui produk dengan SKU yang sama.
        </p>

        <div className="rounded-xl border-2 border-dashed border-slate-700 hover:border-amber-400 bg-slate-950/60 p-6 text-center transition-colors">
          <Upload className="h-8 w-8 text-slate-500 mx-auto mb-2" />
          <div className="text-xs text-slate-300 font-semibold mb-1">
            Pilih file .xlsx atau .csv dari komputer atau HP Anda
          </div>
          <div className="text-[11px] text-slate-500 mb-4">
            Mendukung file Microsoft Excel, Google Sheets CSV, dan LibreOffice Calc
          </div>
          <label className={`inline-flex items-center gap-2 rounded-xl text-slate-950 font-bold px-5 py-2.5 text-xs cursor-pointer transition-all shadow-md active:scale-95 ${
            isImporting ? 'bg-amber-400 opacity-80 cursor-wait' : 'bg-sky-500 hover:bg-sky-400'
          }`}>
            <Upload className={`h-4 w-4 ${isImporting ? 'animate-bounce' : ''}`} />
            <span>{isImporting ? 'Menyinkronkan ke Supabase Cloud...' : 'Pilih Berkas Impor'}</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileUpload}
              disabled={isImporting}
              className="hidden"
            />
          </label>
        </div>

        {importStatus && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 animate-fade-in ${
              importStatus.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-300'
                : 'border-rose-500/30 bg-rose-950/30 text-rose-300'
            }`}
          >
            {importStatus.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertOctagon className="h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{importStatus.message}</span>
          </div>
        )}
      </div>

      {/* 4. DANGER ZONE / RESET */}
      <div className="rounded-2xl border border-rose-500/20 bg-rose-950/10 p-6 shadow-sm space-y-3">
        <h3 className="text-sm font-bold text-rose-400 flex items-center gap-2">
          <AlertOctagon className="h-4 w-4" />
          Zona Bahaya: Reset Database Lokal
        </h3>
        <p className="text-xs text-slate-400">
          Menghapus seluruh transaksi, produk, dan supplier yang tersimpan di perangkat ini. 
          Pastikan Anda sudah mengekspor data cadangan sebelum melakukan tindakan ini.
        </p>
        <button
          onClick={onResetDatabase}
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 px-4 py-2 text-xs font-semibold transition-colors"
        >
          Reset Seluruh Database Toko
        </button>
      </div>
    </div>
  );
}
