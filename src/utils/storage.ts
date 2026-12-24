import * as XLSX from 'xlsx';
import {
  Product,
  Transaction,
  Purchase,
  Supplier,
  StockOut,
  Expense,
  BackupPayload,
  PurchaseOrderSheet,
  PurchaseOrderItem
} from '../types';

export const DB = {
  get<T>(k: string, defaultVal: T): T {
    try {
      const v = localStorage.getItem('aq_' + k);
      return v ? JSON.parse(v) : defaultVal;
    } catch {
      return defaultVal;
    }
  },
  set<T>(k: string, val: T): boolean {
    try {
      localStorage.setItem('aq_' + k, JSON.stringify(val));
      return true;
    } catch (e) {
      console.error('DB.set failed', e);
      return false;
    }
  },
  remove(k: string): void {
    try {
      localStorage.removeItem('aq_' + k);
    } catch (e) {
      console.error('DB.remove failed', e);
    }
  }
};

export function formatRupiah(num: number): string {
  return 'Rp' + Math.round(num || 0).toLocaleString('id-ID');
}

export function getLocalDateKey(input?: string | Date): string {
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const d = input ? new Date(input) : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLocalMonthKey(input?: string | Date): string {
  return getLocalDateKey(input).slice(0, 7);
}

export function playBeep(): void {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1850, ctx.currentTime);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
  } catch {
    // Ignore audio permission errors
  }
}

export function playErrorBeep(): void {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, ctx.currentTime);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // Ignore audio permission errors
  }
}

export function estimateDataUrlSizeKb(dataUrl?: string): number {
  if (!dataUrl) return 0;
  return Math.max(1, Math.round((dataUrl.length * 0.75) / 1024));
}

export function compressImage(
  file: File,
  maxSize: number,
  onSuccess: (dataUrl: string) => void,
  onError?: (err: string) => void,
  maxBase64Chars: number = 50000
): void {
  const reader = new FileReader();
  reader.onerror = () => onError?.('Gagal membaca file.');
  reader.onload = (e) => {
    const img = new Image();
    img.onerror = () => onError?.('File bukan gambar yang valid.');
    img.onload = () => {
      let w = img.width;
      let h = img.height;
      if (w > h) {
        if (w > maxSize) {
          h = Math.round((h * maxSize) / w);
          w = maxSize;
        }
      } else {
        if (h > maxSize) {
          w = Math.round((w * maxSize) / h);
          h = maxSize;
        }
      }

      const renderAt = (targetW: number, targetH: number, quality: number): string | null => {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(32, targetW);
        canvas.height = Math.max(32, targetH);
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', quality);
      };

      const qualities = [0.78, 0.65, 0.52, 0.4];
      let result: string | null = null;

      for (const q of qualities) {
        const candidate = renderAt(w, h, q);
        if (!candidate) {
          onError?.('Gagal mengolah canvas.');
          return;
        }
        result = candidate;
        if (candidate.length <= maxBase64Chars) break;
      }

      // If still larger than target, shrink dimensions once more
      if (result && result.length > maxBase64Chars) {
        const shrunk = renderAt(Math.round(w * 0.7), Math.round(h * 0.7), 0.5);
        if (shrunk) result = shrunk;
      }

      if (result) {
        onSuccess(result);
      } else {
        onError?.('Gagal mengolah canvas.');
      }
    };
    img.src = e.target?.result as string;
  };
  reader.readAsDataURL(file);
}

// Safe Download Helper - Prevents Microsoft Office credentials / web URI prompts
function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 100);
}

function saveWorkbook(wb: XLSX.WorkBook, filename: string, bookType: 'xlsx' | 'biff8' = 'xlsx'): void {
  wb.Props = {
    Title: 'POS Al-Qassam Data',
    Subject: 'Data Export POS',
    Author: 'POS Al-Qassam',
    Manager: 'Administrator',
    Company: 'POS Al-Qassam',
    Category: 'POS Data',
    CreatedDate: new Date()
  };
  const mimeType =
    bookType === 'biff8'
      ? 'application/vnd.ms-excel'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const wbout = XLSX.write(wb, {
    bookType: bookType,
    type: 'array',
    compression: bookType === 'xlsx'
  });
  const blob = new Blob([wbout], { type: mimeType });
  downloadBlob(blob, filename);
}

function saveCSV(content: string, filename: string): void {
  // \uFEFF BOM + sep=, ensures Excel directly splits columns without prompting Power Query credential wizard
  const prefix = content.startsWith('sep=') ? '' : 'sep=,\r\n';
  const blob = new Blob(['\uFEFF' + prefix + content], {
    type: 'text/csv;charset=utf-8;'
  });
  downloadBlob(blob, filename);
}

export function exportProductsToExcel(products: Product[], format: 'xlsx' | 'xls' = 'xlsx'): void {
  const header = ['id', 'name', 'sku', 'barcode', 'category', 'stock', 'min_stock', 'buy', 'retail', 'grosir', 'grosir_min'];
  const rows = products.map((p) => [
    p.id,
    p.name,
    p.sku,
    p.barcode || '',
    p.category || 'Umum',
    p.stock,
    p.minStock ?? 5,
    p.buy,
    p.retail,
    p.grosir,
    p.grosirMin
  ]);
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'products');
  const bookType = format === 'xls' ? 'biff8' : 'xlsx';
  const ext = format === 'xls' ? 'xls' : 'xlsx';
  saveWorkbook(wb, `produk_supabase_${getLocalDateKey()}.${ext}`, bookType);
}

export function exportProductsToCSV(products: Product[]): void {
  const header = ['id', 'name', 'sku', 'barcode', 'category', 'stock', 'min_stock', 'buy', 'retail', 'grosir', 'grosir_min'];
  const rows = products.map((p) => [
    `"${p.id}"`,
    `"${(p.name || '').replace(/"/g, '""')}"`,
    `"${(p.sku || '').replace(/"/g, '""')}"`,
    `"${(p.barcode || '').replace(/"/g, '""')}"`,
    `"${(p.category || 'Umum').replace(/"/g, '""')}"`,
    p.stock,
    p.minStock ?? 5,
    p.buy,
    p.retail,
    p.grosir,
    p.grosirMin
  ]);
  const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  saveCSV(csv, `produk_supabase_${getLocalDateKey()}.csv`);
}

export function exportTransactionsToExcel(transactions: Transaction[], format: 'xlsx' | 'xls' = 'xlsx'): void {
  const header = ['id', 'date', 'cashier', 'mode', 'subtotal', 'discount', 'total', 'profit', 'items'];
  const rows = transactions.map((t) => [
    t.id,
    new Date(t.date).toLocaleString('id-ID'),
    t.cashier,
    t.mode,
    t.subtotal || t.total,
    t.discount || 0,
    t.total,
    t.profit,
    t.items.map((i) => `${i.name} (x${i.qty})`).join('; ')
  ]);
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'transactions');
  const bookType = format === 'xls' ? 'biff8' : 'xlsx';
  const ext = format === 'xls' ? 'xls' : 'xlsx';
  saveWorkbook(wb, `transaksi_${getLocalDateKey()}.${ext}`, bookType);
}

export function exportTransactionsToCSV(transactions: Transaction[]): void {
  const header = ['id', 'date', 'cashier', 'mode', 'subtotal', 'discount', 'total', 'profit', 'items'];
  const rows = transactions.map((t) => [
    `"${t.id}"`,
    `"${new Date(t.date).toLocaleString('id-ID')}"`,
    `"${t.cashier}"`,
    `"${t.mode}"`,
    t.subtotal || t.total,
    t.discount || 0,
    t.total,
    t.profit,
    `"${t.items.map((i) => `${i.name} (x${i.qty})`).join('; ').replace(/"/g, '""')}"`
  ]);
  const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  saveCSV(csv, `transaksi_${getLocalDateKey()}.csv`);
}

export function exportPurchasesToExcel(purchases: Purchase[], suppliers: Supplier[], format: 'xlsx' | 'xls' = 'xlsx'): void {
  const header = ['id', 'date', 'supplier', 'total', 'note', 'items'];
  const rows = purchases.map((p) => {
    const sName = suppliers.find((s) => s.id === p.supplierId)?.name || 'Tanpa Supplier';
    return [
      p.id,
      new Date(p.date).toLocaleString('id-ID'),
      sName,
      p.total,
      p.note || '',
      p.items.map((i) => `${i.name} (x${i.qty} @ ${i.buy})`).join('; ')
    ];
  });
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'purchases');
  const bookType = format === 'xls' ? 'biff8' : 'xlsx';
  const ext = format === 'xls' ? 'xls' : 'xlsx';
  saveWorkbook(wb, `pembelian_restock_${getLocalDateKey()}.${ext}`, bookType);
}

export function exportPurchaseOrderSheetToExcel(
  sheet: PurchaseOrderSheet,
  items: PurchaseOrderItem[],
  supplierLabel: string,
  format: 'xlsx' | 'csv' = 'xlsx'
): void {
  const header = [
    'No',
    'Status Beli',
    'Nama Produk',
    'SKU',
    'Barcode',
    'Supplier',
    'Stok Saat Ini',
    'Stok Min',
    'Qty Pesan',
    'Estimasi Harga Beli',
    'Estimasi Subtotal',
    'Catatan Item'
  ];

  const rows = items.map((item, idx) => [
    idx + 1,
    item.checked ? 'Sudah Dibeli' : 'Belum',
    item.name,
    item.sku || '-',
    item.barcode || '-',
    item.supplierName || supplierLabel || '-',
    item.currentStock,
    item.minStock,
    item.orderQty,
    item.estimatedCost,
    item.orderQty * item.estimatedCost,
    item.note || ''
  ]);

  if (format === 'csv') {
    const csvRows = [
      header.join(','),
      ...rows.map((r) =>
        [
          r[0],
          `"${String(r[1]).replace(/"/g, '""')}"`,
          `"${String(r[2]).replace(/"/g, '""')}"`,
          `"${String(r[3]).replace(/"/g, '""')}"`,
          `"${String(r[4]).replace(/"/g, '""')}"`,
          `"${String(r[5]).replace(/"/g, '""')}"`,
          r[6],
          r[7],
          r[8],
          r[9],
          r[10],
          `"${String(r[11]).replace(/"/g, '""')}"`
        ].join(',')
      )
    ];
    saveCSV(csvRows.join('\r\n'), `pesanan_pembelian_${sheet.poNumber || getLocalDateKey()}.csv`);
    return;
  }

  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Pesanan_Pembelian');
  saveWorkbook(wb, `pesanan_pembelian_${sheet.poNumber || getLocalDateKey()}.xlsx`, 'xlsx');
}

// Generates Supabase-compliant sample templates (Empty / No Product or with 5 sample products)
export function downloadSampleProductTemplate(format: 'xlsx' | 'xls' | 'csv', withData: boolean): void {
  // Exact column names matching Supabase products table
  const header = ['name', 'sku', 'barcode', 'category', 'stock', 'min_stock', 'buy', 'retail', 'grosir', 'grosir_min'];
  
  const sampleData = withData
    ? [
        ['Serum Vitamin C 30ml', 'SVC-30', '899123456001', 'Skincare', 42, 10, 28000, 45000, 38000, 6],
        ['Sabun Muka Whitening 100g', 'SMW-01', '899123456002', 'Skincare', 20, 12, 12000, 22000, 18000, 6],
        ['Lipstik Matte Velvet Merah', 'LPM-RD', '899123456003', 'Makeup', 25, 8, 15000, 35000, 28000, 6],
        ['Masker Wajah Sheet Collagen', 'MWS-01', '899123456004', 'Skincare', 110, 25, 3000, 8000, 6000, 12],
        ['Parfum Mini Roll-On 15ml', 'PRM-15', '899123456005', 'Fragrance', 15, 10, 20000, 40000, 33000, 6]
      ]
    : [];

  const filename = withData
    ? `template_produk_supabase_contoh.${format}`
    : `template_produk_supabase_kosong.${format}`;

  if (format === 'xlsx' || format === 'xls') {
    const ws = XLSX.utils.aoa_to_sheet([header, ...sampleData]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'products');
    const bookType = format === 'xls' ? 'biff8' : 'xlsx';
    saveWorkbook(wb, filename, bookType);
  } else {
    const csvRows = [header.join(',')];
    sampleData.forEach((row) => {
      csvRows.push(
        [
          `"${String(row[0]).replace(/"/g, '""')}"`,
          `"${row[1]}"`,
          `"${row[2]}"`,
          `"${row[3]}"`,
          row[4],
          row[5],
          row[6],
          row[7],
          row[8],
          row[9]
        ].join(',')
      );
    });
    saveCSV(csvRows.join('\r\n'), filename);
  }
}

// Download template for Restok / Pembelian
export function downloadSampleRestokTemplate(format: 'xlsx' | 'csv' = 'xlsx'): void {
  const header = ['Nama Produk', 'Jumlah Masuk (Qty)', 'Harga Modal (Beli)', 'Kode/SKU (Opsional)'];
  const sample = [
    ['Serum Vitamin C 30ml', 60, 28000, 'SVC-30'],
    ['Sabun Muka Whitening 100g', 50, 12000, 'SMW-01'],
    ['Masker Wajah Sheet Collagen', 100, 3000, 'MWS-01']
  ];
  if (format === 'xlsx') {
    const ws = XLSX.utils.aoa_to_sheet([header, ...sample]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'restok');
    saveWorkbook(wb, `template_restok_pembelian.xlsx`, 'xlsx');
  } else {
    const csv = [header.join(','), ...sample.map((r) => `"${r[0]}",${r[1]},${r[2]},"${r[3]}"`)].join('\r\n');
    saveCSV(csv, `template_restok_pembelian.csv`);
  }
}

// Export Barang Keluar (Item Keluar / Stock Out)
export function exportStockOutsToExcel(stockOuts: StockOut[], format: 'xlsx' | 'xls' = 'xlsx'): void {
  const header = ['ID', 'Waktu', 'Nama Produk', 'SKU', 'Barcode', 'Jumlah (Qty)', 'Harga Modal', 'Total Nilai (Rp)', 'Alasan Keluar', 'Catatan', 'Petugas'];
  const reasonLabels: Record<string, string> = {
    rusak: 'Barang Rusak (Damaged)',
    kadaluarsa: 'Kadaluarsa / Expired',
    sample: 'Sample / Tester Promosi',
    hilang: 'Barang Hilang / Selisih',
    internal: 'Pemakaian Toko (Internal)',
    penyesuaian: 'Penyesuaian Stok Opname'
  };

  const rows = stockOuts.map((so) => [
    so.id,
    new Date(so.date).toLocaleString('id-ID'),
    so.productName,
    so.sku || '-',
    so.barcode || '-',
    so.qty,
    so.buyPrice,
    so.totalValue,
    reasonLabels[so.reason] || so.reason,
    so.note || '-',
    so.recordedBy
  ]);

  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Barang_Keluar');
  const bookType = format === 'xls' ? 'biff8' : 'xlsx';
  const ext = format === 'xls' ? 'xls' : 'xlsx';
  saveWorkbook(wb, `barang_keluar_${getLocalDateKey()}.${ext}`, bookType);
}

// Export Pengeluaran Operasional (Expenses)
export function exportExpensesToExcel(expenses: Expense[], format: 'xlsx' | 'xls' = 'xlsx'): void {
  const header = ['ID', 'Tanggal', 'Kategori', 'Deskripsi Pengeluaran', 'Jumlah (Rp)', 'Metode Bayar', 'Catatan', 'Petugas'];
  const categoryLabels: Record<string, string> = {
    bensin: 'Bensin & BBM',
    sales: 'Komisi / Bonus Sales',
    transport: 'Transport & Logistik',
    listrik_air: 'Listrik, Air & Internet',
    gaji: 'Gaji Karyawan',
    konsumsi: 'Konsumsi & Snack Toko',
    maintenance: 'Perbaikan & Maintenance',
    sewa: 'Sewa & Gedung',
    lainnya: 'Lain-lain'
  };

  const rows = expenses.map((exp) => [
    exp.id,
    exp.date,
    categoryLabels[exp.category] || exp.category,
    exp.title,
    exp.amount,
    exp.paymentMethod === 'transfer' ? 'Transfer Bank' : 'Kas Tunai Kasir',
    exp.note || '-',
    exp.recordedBy
  ]);

  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Pengeluaran_Biaya');
  const bookType = format === 'xls' ? 'biff8' : 'xlsx';
  const ext = format === 'xls' ? 'xls' : 'xlsx';
  saveWorkbook(wb, `pengeluaran_biaya_${getLocalDateKey()}.${ext}`, bookType);
}

// Full Database Backup Export (.json)
export function exportFullDatabaseBackup(backup: BackupPayload): void {
  const jsonStr = JSON.stringify(backup, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const now = new Date();
  const timePart = `${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
  const filename = `Backup_Database_AlQassam_${getLocalDateKey(now)}-${timePart}.json`;
  downloadBlob(blob, filename);
}


