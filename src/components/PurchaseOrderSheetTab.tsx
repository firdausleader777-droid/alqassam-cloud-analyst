import { useState, useMemo } from 'react';
import {
  Branding,
  PrinterConfig,
  Product,
  PurchaseOrderItem,
  PurchaseOrderSheet,
  Supplier
} from '../types';
import {
  exportPurchaseOrderSheetToExcel,
  formatRupiah,
  getLocalDateKey
} from '../utils/storage';
import { PurchaseOrderPrintModal, PoPrintFormatMode } from './PurchaseOrderPrintModal';
import {
  Printer,
  Receipt,
  FileSpreadsheet,
  Search,
  Trash2,
  ClipboardList,
  AlertTriangle,
  XCircle,
  RefreshCw,
  CheckSquare,
  Square,
  Plus
} from 'lucide-react';

interface PurchaseOrderSheetTabProps {
  sheet: PurchaseOrderSheet;
  products: Product[];
  suppliers: Supplier[];
  branding: Branding;
  printerConfig: PrinterConfig;
  onUpdateSheet: (updater: (prev: PurchaseOrderSheet) => PurchaseOrderSheet) => void;
  onAddProduct: (product: Product) => void;
  onAddBulkProducts: (mode: 'empty' | 'low_and_empty', supplierFilterId?: string) => number;
  onClearSheet: () => void;
}

export function PurchaseOrderSheetTab({
  sheet,
  products,
  suppliers,
  branding,
  printerConfig,
  onUpdateSheet,
  onAddProduct,
  onAddBulkProducts,
  onClearSheet
}: PurchaseOrderSheetTabProps) {
  const [productSearch, setProductSearch] = useState('');
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printInitialMode, setPrintInitialMode] = useState<PoPrintFormatMode>('a4');
  const [feedback, setFeedback] = useState<string | null>(null);

  const selectedSupplierFilter = sheet.supplierId || '';

  const { emptyCount, lowAndEmptyCount } = useMemo(() => {
    let empty = 0;
    let low = 0;
    for (const p of products) {
      if (selectedSupplierFilter && p.supplierId !== selectedSupplierFilter) continue;
      if (p.stock <= 0) empty++;
      else if (p.stock <= (p.minStock ?? 5)) low++;
    }
    return { emptyCount: empty, lowAndEmptyCount: empty + low };
  }, [products, selectedSupplierFilter]);

  const displayedItems = useMemo(() => {
    if (!selectedSupplierFilter) return sheet.items;
    return sheet.items.filter((it) => it.supplierId === selectedSupplierFilter);
  }, [sheet.items, selectedSupplierFilter]);

  const totalQty = useMemo(
    () => displayedItems.reduce((sum, it) => sum + (Number(it.orderQty) || 0), 0),
    [displayedItems]
  );

  const totalEstimated = useMemo(
    () =>
      displayedItems.reduce(
        (sum, it) => sum + (Number(it.orderQty) || 0) * (Number(it.estimatedCost) || 0),
        0
      ),
    [displayedItems]
  );

  const checkedCount = useMemo(
    () => displayedItems.filter((it) => it.checked).length,
    [displayedItems]
  );

  const searchResults = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => {
        if (selectedSupplierFilter && p.supplierId !== selectedSupplierFilter) return false;
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 20);
  }, [products, productSearch, selectedSupplierFilter]);

  const existingIdSet = useMemo(() => new Set(sheet.items.map((i) => i.productId)), [sheet.items]);

  const supplierLabel = useMemo(() => {
    if (!selectedSupplierFilter) return 'Semua Supplier';
    return suppliers.find((s) => s.id === selectedSupplierFilter)?.name || 'Semua Supplier';
  }, [suppliers, selectedSupplierFilter]);

  const handleLoadBulk = (mode: 'empty' | 'low_and_empty') => {
    const added = onAddBulkProducts(mode, selectedSupplierFilter || undefined);
    if (added > 0) {
      setFeedback(
        `${added} produk ${mode === 'empty' ? 'habis' : 'habis & menipis'} dimasukkan ke daftar pesanan.`
      );
    } else {
      setFeedback('Tidak ada produk baru untuk ditambahkan (semua produk kritis sudah ada di sheet).');
    }
  };

  const handleUpdateItem = (itemId: string, patch: Partial<PurchaseOrderItem>) => {
    onUpdateSheet((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
      updatedAt: new Date().toISOString()
    }));
  };

  const handleRemoveItem = (itemId: string) => {
    onUpdateSheet((prev) => ({
      ...prev,
      items: prev.items.filter((it) => it.id !== itemId),
      updatedAt: new Date().toISOString()
    }));
  };

  const handleToggleAllChecked = () => {
    if (displayedItems.length === 0) return;
    const allChecked = checkedCount === displayedItems.length;
    const displayedIds = new Set(displayedItems.map((i) => i.id));
    onUpdateSheet((prev) => ({
      ...prev,
      items: prev.items.map((it) =>
        displayedIds.has(it.id) ? { ...it, checked: !allChecked } : it
      ),
      updatedAt: new Date().toISOString()
    }));
  };

  const handleResetPoNumber = () => {
    const d = getLocalDateKey().replace(/-/g, '');
    const suffix = String(Math.floor(10 + Math.random() * 90));
    onUpdateSheet((prev) => ({
      ...prev,
      poNumber: `PO-${d}-${suffix}`,
      date: getLocalDateKey(),
      updatedAt: new Date().toISOString()
    }));
  };

  const openPrint = (mode: PoPrintFormatMode) => {
    if (displayedItems.length === 0) {
      setFeedback('Tambahkan minimal 1 produk ke sheet sebelum mencetak.');
      return;
    }
    setPrintInitialMode(mode);
    setPrintModalOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* Header & Sheet Controls */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <ClipboardList className="h-5 w-5 text-amber-400" />
              Sheets Pesanan Pembelian Produk
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Daftar belanja cetak untuk kulakan ke supplier. Tidak mengubah stok produk otomatis.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openPrint('a4')}
              disabled={displayedItems.length === 0}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-45 px-3.5 py-2 text-xs font-bold text-slate-950 transition-all shadow-sm cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-4 w-4" />
              <span>Cetak A4 / PDF</span>
            </button>

            <button
              type="button"
              onClick={() => openPrint('thermal')}
              disabled={displayedItems.length === 0}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 px-3.5 py-2 text-xs font-bold text-slate-950 transition-all shadow-sm cursor-pointer whitespace-nowrap"
            >
              <Receipt className="h-4 w-4" />
              <span>Cetak Thermal (58/80mm)</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportPurchaseOrderSheetToExcel(sheet, displayedItems, supplierLabel, 'xlsx')
              }
              disabled={displayedItems.length === 0}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-45 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
              title="Unduh lembar pesanan dalam format Excel (.xlsx)"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportPurchaseOrderSheetToExcel(sheet, displayedItems, supplierLabel, 'csv')
              }
              disabled={displayedItems.length === 0}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-45 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
              title="Unduh lembar pesanan dalam format CSV"
            >
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Sheet Metadata Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">Nomor PO</label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={sheet.poNumber}
                onChange={(e) =>
                  onUpdateSheet((prev) => ({
                    ...prev,
                    poNumber: e.target.value,
                    updatedAt: new Date().toISOString()
                  }))
                }
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleResetPoNumber}
                title="Buat nomor PO baru hari ini"
                className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 text-slate-300 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">Tanggal Pesanan</label>
            <input
              type="date"
              value={sheet.date}
              onChange={(e) =>
                onUpdateSheet((prev) => ({
                  ...prev,
                  date: e.target.value,
                  updatedAt: new Date().toISOString()
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">
              Filter / Target Supplier
            </label>
            <select
              value={selectedSupplierFilter}
              onChange={(e) =>
                onUpdateSheet((prev) => ({
                  ...prev,
                  supplierId: e.target.value,
                  updatedAt: new Date().toISOString()
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
            >
              <option value="">Semua Supplier ({sheet.items.length} item)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">
              Catatan Belanja (Opsional)
            </label>
            <input
              type="text"
              placeholder="Misal: Belanja mingguan toko, kirim besok..."
              value={sheet.note}
              onChange={(e) =>
                onUpdateSheet((prev) => ({
                  ...prev,
                  note: e.target.value,
                  updatedAt: new Date().toISOString()
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>
        </div>

        {/* Summary Strip (1px grid, tabular-nums, flat elevation) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-800 rounded-xl bg-slate-950/70 divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">Item di Daftar</div>
            <div className="text-base font-bold text-white font-mono tabular-nums mt-0.5">
              {displayedItems.length} produk
              {checkedCount > 0 && (
                <span className="text-xs font-normal text-emerald-400 ml-1.5">
                  ({checkedCount} diceklis)
                </span>
              )}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">Total Qty Order</div>
            <div className="text-base font-bold text-amber-400 font-mono tabular-nums mt-0.5">
              {totalQty} pcs
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">Estimasi Total Modal</div>
            <div className="text-base font-bold text-emerald-400 font-mono tabular-nums mt-0.5">
              {formatRupiah(totalEstimated)}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">Stok Habis / Menipis</div>
            <div className="text-xs font-semibold text-slate-200 mt-1 tabular-nums">
              <span className="text-red-400">{emptyCount} habis</span> ·{' '}
              <span className="text-amber-300">{lowAndEmptyCount - emptyCount} menipis</span>
            </div>
          </div>
        </div>

        {/* Add Items Toolbar: Quick Search + Bulk Load Habis/Menipis */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Cari & tambah produk ke sheet (nama, SKU, atau barcode)..."
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />

            {productSearch.trim() !== '' && (
              <div className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-2xl z-30 divide-y divide-slate-800">
                {searchResults.length === 0 ? (
                  <div className="py-3 px-3 text-xs text-slate-500 text-center">
                    Tidak ada produk cocok untuk &quot;{productSearch}&quot;.
                  </div>
                ) : (
                  searchResults.map((p) => {
                    const isEmpty = p.stock <= 0;
                    const isLow = !isEmpty && p.stock <= (p.minStock ?? 5);
                    const inSheet = existingIdSet.has(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onAddProduct(p);
                          setProductSearch('');
                          setFeedback(`"${p.name}" ditambahkan ke sheet.`);
                        }}
                        className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{p.name}</div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                            {p.sku} · Stok:{' '}
                            <span
                              className={
                                isEmpty ? 'text-red-400 font-bold' : isLow ? 'text-amber-300 font-bold' : 'text-emerald-400'
                              }
                            >
                              {p.stock}
                            </span>
                            /{p.minStock ?? 5} · Modal: {formatRupiah(p.buy)}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-bold shrink-0 px-2 py-0.5 rounded border ${
                            inSheet
                              ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                              : 'border-amber-500/40 text-amber-300 bg-amber-500/10'
                          }`}
                        >
                          {inSheet ? '+ Tambah Qty' : '+ Masuk Sheet'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleLoadBulk('empty')}
              className="flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 px-3 py-2 text-xs font-semibold text-red-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <XCircle className="h-3.5 w-3.5 text-red-400" />
              <span>+ Muat Habis ({emptyCount})</span>
            </button>

            <button
              type="button"
              onClick={() => handleLoadBulk('low_and_empty')}
              className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-3 py-2 text-xs font-bold text-amber-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
              <span>+ Muat Habis &amp; Menipis ({lowAndEmptyCount})</span>
            </button>

            {sheet.items.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (confirm('Kosongkan seluruh daftar di Sheets Pesanan Pembelian ini?')) {
                    onClearSheet();
                    setFeedback('Sheets Pesanan Pembelian dikosongkan.');
                  }
                }}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-red-950/50 hover:border-red-500/40 hover:text-red-300 px-3 py-2 text-xs font-medium text-slate-300 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Kosongkan</span>
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {/* Spreadsheet Table */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-950 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3 text-center w-10">No</th>
                <th className="py-2.5 px-2 text-center w-10">
                  <button
                    type="button"
                    onClick={handleToggleAllChecked}
                    title="Tandai semua item sudah dibeli / belum"
                    className="inline-flex items-center justify-center text-slate-300 hover:text-amber-400 cursor-pointer"
                  >
                    {displayedItems.length > 0 && checkedCount === displayedItems.length ? (
                      <CheckSquare className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>
                </th>
                <th className="py-2.5 px-3 min-w-[200px]">Produk &amp; Kode</th>
                <th className="py-2.5 px-3 min-w-[120px]">Supplier</th>
                <th className="py-2.5 px-3 text-center w-24">Stok / Min</th>
                <th className="py-2.5 px-3 text-center w-28">Qty Pesan</th>
                <th className="py-2.5 px-3 text-right w-32">Est. Harga</th>
                <th className="py-2.5 px-3 text-right w-32">Est. Subtotal</th>
                <th className="py-2.5 px-3 min-w-[140px]">Catatan Item</th>
                <th className="py-2.5 px-3 text-center w-12">Hapus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-200">
              {displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 px-4 text-center">
                    <ClipboardList className="h-9 w-9 mx-auto text-slate-600 mb-2" />
                    <div className="text-sm font-semibold text-slate-300">
                      {sheet.items.length === 0
                        ? 'Sheets Pesanan Pembelian masih kosong'
                        : 'Tidak ada item pesanan untuk supplier terpilih'}
                    </div>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      Muat otomatis semua produk yang stoknya habis atau menipis, atau cari produk lewat kolom di atas.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                      <button
                        type="button"
                        onClick={() => handleLoadBulk('low_and_empty')}
                        className="flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Muat Produk Habis &amp; Menipis ({lowAndEmptyCount})</span>
                      </button>
                      {selectedSupplierFilter && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSheet((prev) => ({
                              ...prev,
                              supplierId: '',
                              updatedAt: new Date().toISOString()
                            }))
                          }
                          className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-200 cursor-pointer"
                        >
                          Tampilkan Semua Supplier
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                displayedItems.map((item, idx) => {
                  const isEmpty = item.currentStock <= 0;
                  const isLow = !isEmpty && item.currentStock <= item.minStock;
                  const subtotal = (Number(item.orderQty) || 0) * (Number(item.estimatedCost) || 0);

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${
                        item.checked ? 'bg-emerald-950/20 text-slate-400' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2 px-3 text-center font-mono text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleUpdateItem(item.id, { checked: !item.checked })}
                          className="inline-flex items-center justify-center text-slate-400 hover:text-emerald-400 cursor-pointer"
                          title={item.checked ? 'Tandai belum dibeli' : 'Tandai sudah dibeli'}
                        >
                          {item.checked ? (
                            <CheckSquare className="h-4 w-4 text-emerald-400" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-2 px-3">
                        <div
                          className={`font-semibold ${
                            item.checked ? 'line-through text-slate-400' : 'text-white'
                          }`}
                        >
                          {item.name}
                        </div>
                        <div className="text-[10.5px] font-mono text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span>{item.sku || '-'}</span>
                          {item.barcode && <span>· {item.barcode}</span>}
                          <span
                            className={`font-sans font-semibold ${
                              isEmpty
                                ? 'text-red-400'
                                : isLow
                                ? 'text-amber-300'
                                : 'text-emerald-400'
                            }`}
                          >
                            · {isEmpty ? 'Habis' : isLow ? 'Menipis' : 'Aman'}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-slate-300 text-[11px]">
                        {item.supplierName || '-'}
                      </td>
                      <td className="py-2 px-3 text-center font-mono tabular-nums">
                        <span className={isEmpty ? 'text-red-400 font-bold' : isLow ? 'text-amber-300 font-bold' : 'text-slate-200'}>
                          {item.currentStock}
                        </span>
                        <span className="text-slate-500"> / {item.minStock}</span>
                      </td>
                      <td className="py-2 px-3 text-center">
                        <input
                          type="number"
                          min="1"
                          value={item.orderQty}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            handleUpdateItem(item.id, { orderQty: Math.max(1, isNaN(val) ? 1 : val) });
                          }}
                          className="w-20 rounded-md border border-amber-500/40 bg-slate-950 px-2 py-1 text-center font-mono font-bold text-xs text-amber-300 tabular-nums focus:border-amber-400 focus:outline-none"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min="0"
                          value={item.estimatedCost}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            handleUpdateItem(item.id, {
                              estimatedCost: Math.max(0, isNaN(val) ? 0 : val)
                            });
                          }}
                          className="w-28 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-right font-mono text-xs text-white tabular-nums focus:border-amber-400 focus:outline-none"
                        />
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-amber-300 tabular-nums whitespace-nowrap">
                        {formatRupiah(subtotal)}
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          placeholder="Ket..."
                          value={item.note || ''}
                          onChange={(e) => handleUpdateItem(item.id, { note: e.target.value })}
                          className="w-full rounded-md border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-slate-200 placeholder-slate-600 focus:border-amber-400 focus:outline-none"
                        />
                      </td>
                      <td className="py-2 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          className="p-1 text-slate-500 hover:text-red-400 rounded-lg hover:bg-red-950/40 transition-colors cursor-pointer"
                          title="Hapus baris"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Print Modal (A4 & Thermal 58mm / 80mm) */}
      <PurchaseOrderPrintModal
        isOpen={printModalOpen}
        initialMode={printInitialMode}
        sheet={sheet}
        items={displayedItems}
        suppliers={suppliers}
        branding={branding}
        printerConfig={printerConfig}
        onClose={() => setPrintModalOpen(false)}
      />
    </div>
  );
}
