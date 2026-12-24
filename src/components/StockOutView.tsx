import { useState, useMemo } from 'react';
import { Product, StockOut, StockOutReason } from '../types';
import { formatRupiah, exportStockOutsToExcel, getLocalDateKey, getLocalMonthKey } from '../utils/storage';
import { consumeFifoFromProduct, restoreFifoToProduct } from '../utils/fifoCost';
import {
  PackageMinus,
  Search,
  Plus,
  Trash2,
  FileSpreadsheet,
  AlertTriangle,
  RotateCcw,
  Calendar,
  CheckCircle2,
  Tag,
  Info,
  Clock,
  User,
  Filter
} from 'lucide-react';

interface StockOutViewProps {
  products: Product[];
  stockOuts: StockOut[];
  userName: string;
  onSaveStockOut: (stockOut: StockOut, updatedProducts: Product[]) => void;
  onRevertStockOut: (id: string, updatedProducts: Product[]) => void;
  onOpenScanner?: () => void;
  scannerResult?: string | null;
}

export function StockOutView({
  products,
  stockOuts,
  userName,
  onSaveStockOut,
  onRevertStockOut
}: StockOutViewProps) {
  // Form States
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [productSearch, setProductSearch] = useState<string>('');
  const [qty, setQty] = useState<number>(1);
  const [reason, setReason] = useState<StockOutReason>('rusak');
  const [note, setNote] = useState<string>('');
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // History Filter States
  const [filterSearch, setFilterSearch] = useState('');
  const [filterReason, setFilterReason] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Selected Product Detail
  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId),
    [products, selectedProductId]
  );

  // Product Search for dropdown
  const filteredProductOptions = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products.slice(0, 50); // limit to 50 for max UI speed
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q))
      )
      .slice(0, 50);
  }, [products, productSearch]);

  // Reason metadata
  const REASONS: { id: StockOutReason; label: string; desc: string; color: string; badgeBg: string }[] = [
    { id: 'rusak', label: 'Barang Rusak / Cacat', desc: 'Kemasan rusak, pecah, atau cacat saat penyimpanan', color: 'text-red-400', badgeBg: 'bg-red-500/15 text-red-300 border-red-500/30' },
    { id: 'kadaluarsa', label: 'Kadaluarsa / Expired', desc: 'Melewati tanggal masa berlaku dan tidak layak jual', color: 'text-amber-400', badgeBg: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
    { id: 'sample', label: 'Sample / Tester Promosi', desc: 'Dikeluarkan untuk tester pelanggan atau promosi toko', color: 'text-purple-400', badgeBg: 'bg-purple-500/15 text-purple-300 border-purple-500/30' },
    { id: 'hilang', label: 'Barang Hilang / Selisih', desc: 'Selisih stok fisik hilang atau ketidakcocokan inventaris', color: 'text-rose-400', badgeBg: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
    { id: 'internal', label: 'Pemakaian Sendiri (Toko)', desc: 'Digunakan untuk keperluan internal toko', color: 'text-sky-400', badgeBg: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
    { id: 'penyesuaian', label: 'Penyesuaian Opname', desc: 'Hasil audit / stock opname berkala gudang', color: 'text-blue-400', badgeBg: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  ];

  const handleSelectProduct = (p: Product) => {
    setSelectedProductId(p.id);
    setProductSearch(p.name);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) {
      setFeedbackMsg({ type: 'error', text: 'Pilih produk yang akan dicatat sebagai barang keluar.' });
      return;
    }

    const numQty = Number(qty);
    if (!numQty || numQty <= 0) {
      setFeedbackMsg({ type: 'error', text: 'Jumlah barang keluar harus lebih dari 0.' });
      return;
    }

    if (numQty > selectedProduct.stock) {
      if (!confirm(`Perhatian: Jumlah keluar (${numQty}) melebihi stok yang ada saat ini (${selectedProduct.stock}). Tetap lanjutkan? (Stok akan menjadi 0)`)) {
        return;
      }
    }

    // Deduct stock from product using FIFO batches so exact COGS is recorded
    let actualTotalCost = (selectedProduct.buy || 0) * numQty;
    const updatedProducts = products.map((p) => {
      if (p.id === selectedProduct.id) {
        const { updatedProduct, totalCost } = consumeFifoFromProduct(p, numQty);
        actualTotalCost = totalCost;
        return updatedProduct;
      }
      return p;
    });

    const buyPrice = numQty > 0 ? Math.round(actualTotalCost / numQty) : selectedProduct.buy || 0;
    const totalValue = actualTotalCost;

    const newRecord: StockOut = {
      id: 'OUT-' + Date.now(),
      date: new Date().toISOString(),
      productId: selectedProduct.id,
      productName: selectedProduct.name,
      sku: selectedProduct.sku,
      barcode: selectedProduct.barcode,
      qty: numQty,
      buyPrice: buyPrice,
      totalValue: totalValue,
      reason: reason,
      note: note.trim() || undefined,
      recordedBy: userName || 'Petugas Gudang'
    };

    onSaveStockOut(newRecord, updatedProducts);

    // Reset Form
    setSelectedProductId('');
    setProductSearch('');
    setQty(1);
    setNote('');
    setFeedbackMsg({
      type: 'success',
      text: `✅ Berhasil mencatat ${numQty} pcs "${selectedProduct.name}" keluar. Stok telah dikurangi otomatis.`
    });
    setTimeout(() => setFeedbackMsg(null), 4000);
  };

  const handleRevert = (record: StockOut) => {
    if (
      !confirm(
        `Batalkan catatan barang keluar "${record.productName}" (x${record.qty} pcs)?\nStok produk akan dikembalikan (+${record.qty}).`
      )
    ) {
      return;
    }

    const updatedProducts = products.map((p) => {
      if (p.id === record.productId) {
        return restoreFifoToProduct(p, record.qty, record.buyPrice, record.date);
      }
      return p;
    });

    onRevertStockOut(record.id, updatedProducts);
    setFeedbackMsg({
      type: 'success',
      text: `🔄 Catatan ${record.id} dibatalkan. Stok "${record.productName}" dikembalikan +${record.qty} pcs.`
    });
    setTimeout(() => setFeedbackMsg(null), 4000);
  };

  // Filtered History
  const filteredHistory = useMemo(() => {
    return stockOuts.filter((item) => {
      const q = filterSearch.trim().toLowerCase();
      const matchSearch =
        !q ||
        item.productName.toLowerCase().includes(q) ||
        (item.sku && item.sku.toLowerCase().includes(q)) ||
        (item.barcode && item.barcode.toLowerCase().includes(q)) ||
        item.id.toLowerCase().includes(q) ||
        (item.note && item.note.toLowerCase().includes(q));

      const matchReason = filterReason === 'all' || item.reason === filterReason;

      let matchDate = true;
      const d = getLocalDateKey(item.date);
      if (dateFrom && d < dateFrom) matchDate = false;
      if (dateTo && d > dateTo) matchDate = false;

      return matchSearch && matchReason && matchDate;
    });
  }, [stockOuts, filterSearch, filterReason, dateFrom, dateTo]);

  // Summary Metrics
  const now = new Date();
  const currentMonthStr = getLocalMonthKey(now);
  const todayStr = getLocalDateKey(now);

  const monthItems = stockOuts.filter((s) => getLocalMonthKey(s.date) === currentMonthStr);
  const todayItems = stockOuts.filter((s) => getLocalDateKey(s.date) === todayStr);

  const totalQtyMonth = monthItems.reduce((sum, s) => sum + s.qty, 0);
  const totalValueMonth = monthItems.reduce((sum, s) => sum + s.totalValue, 0);
  const totalQtyToday = todayItems.reduce((sum, s) => sum + s.qty, 0);

  return (
    <div className="space-y-6">
      {/* Top Banner & Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-rose-500/20 bg-rose-950/15 p-5">
          <div className="text-xs text-rose-300 font-semibold flex items-center gap-2">
            <PackageMinus className="h-4 w-4 text-rose-400" />
            Total Item Keluar Bulan Ini
          </div>
          <div className="text-2xl font-black text-rose-400 mt-2">
            {totalQtyMonth} <span className="text-sm font-semibold text-rose-300/80">pcs</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Nilai Kerugian Modal: <span className="font-bold text-rose-300">{formatRupiah(totalValueMonth)}</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="text-xs text-slate-400 font-semibold flex items-center gap-2">
            <Clock className="h-4 w-4 text-amber-400" />
            Barang Keluar Hari Ini
          </div>
          <div className="text-2xl font-black text-amber-400 mt-2">
            {totalQtyToday} <span className="text-sm font-semibold text-slate-400">pcs</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {todayItems.length} transaksi pencatatan hari ini
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="text-xs text-slate-400 font-semibold flex items-center gap-2">
            <Tag className="h-4 w-4 text-sky-400" />
            Total Riwayat Tercatat
          </div>
          <div className="text-2xl font-black text-white mt-2">
            {stockOuts.length} <span className="text-sm font-semibold text-slate-400">faktur</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Tersimpan aman & sinkron ke inventaris
          </div>
        </div>
      </div>

      {feedbackMsg && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 animate-fade-in ${
            feedbackMsg.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
              : 'border-rose-500/40 bg-rose-950/40 text-rose-300'
          }`}
        >
          {feedbackMsg.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
          )}
          <span>{feedbackMsg.text}</span>
        </div>
      )}

      {/* Main Grid: Form on Left, History on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* FORM INPUT BARANG KELUAR */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm space-y-4">
          <div className="border-b border-slate-800 pb-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <PackageMinus className="h-4 w-4 text-rose-400" />
              Catat Barang Keluar (Potong Stok)
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Input barang rusak, expired, tester atau selisih stok secara langsung.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* 1. Cari / Pilih Produk */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Pilih Produk <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Ketik nama produk / SKU / Barcode..."
                  value={productSearch}
                  onChange={(e) => {
                    setProductSearch(e.target.value);
                    if (selectedProductId && e.target.value !== selectedProduct?.name) {
                      setSelectedProductId('');
                    }
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              {/* Suggestions Dropdown */}
              {!selectedProductId && productSearch.trim().length > 0 && (
                <div className="mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 shadow-xl z-20 divide-y divide-slate-800">
                  {filteredProductOptions.length === 0 ? (
                    <div className="p-3 text-center text-xs text-slate-500">
                      Produk tidak ditemukan.
                    </div>
                  ) : (
                    filteredProductOptions.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => handleSelectProduct(p)}
                        className="w-full text-left p-2.5 hover:bg-slate-800/80 flex items-center justify-between text-xs transition-colors"
                      >
                        <div>
                          <div className="font-semibold text-white">{p.name}</div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            SKU: {p.sku} | Barcode: {p.barcode || '-'}
                          </div>
                        </div>
                        <div className="text-right">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              p.stock > 0
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-rose-500/15 text-rose-400'
                            }`}
                          >
                            Stok: {p.stock}
                          </span>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Selected Product Card */}
            {selectedProduct && (
              <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/5 text-xs space-y-1.5 animate-fade-in">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-300">{selectedProduct.name}</span>
                  <span className="text-[11px] text-slate-400 font-mono">{selectedProduct.sku}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-800 text-[11px]">
                  <div>
                    <span className="text-slate-400 block">Stok Saat Ini:</span>
                    <span className="font-bold text-white text-sm">{selectedProduct.stock} pcs</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Harga Modal:</span>
                    <span className="font-bold text-slate-200">{formatRupiah(selectedProduct.buy)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Stok Sisa:</span>
                    <span
                      className={`font-bold text-sm ${
                        selectedProduct.stock - qty < 0 ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {Math.max(0, selectedProduct.stock - qty)} pcs
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* 2. Jumlah Keluar (Bisa diketik bebas / diblok langsung) */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Jumlah Item Keluar (Qty) <span className="text-rose-400">*</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  required
                  value={qty}
                  onFocus={(e) => e.target.select()} // Memudahkan ketik ulang langsung tanpa klik berkali-kali
                  onChange={(e) => setQty(Math.max(1, parseInt(e.target.value) || 0))}
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 px-3 text-sm font-bold text-white text-center focus:border-amber-400 focus:outline-none"
                  placeholder="Ketik jumlah item..."
                />
                <div className="flex items-center gap-1">
                  {[1, 5, 10, 20, 50].map((quickQty) => (
                    <button
                      type="button"
                      key={quickQty}
                      onClick={() => setQty(quickQty)}
                      className={`px-2.5 py-2 rounded-lg text-xs font-bold transition-all ${
                        qty === quickQty
                          ? 'bg-amber-400 text-slate-950 font-black shadow-xs'
                          : 'bg-slate-800 hover:bg-slate-750 text-slate-300 border border-slate-700'
                      }`}
                    >
                      {quickQty}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[10px] text-slate-500 mt-1">
                Bisa langsung ketik angka atau blok untuk mengubah jumlah dalam hitungan detik.
              </p>
            </div>

            {/* 3. Alasan Barang Keluar */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Alasan Pengeluaran Barang <span className="text-rose-400">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                {REASONS.map((r) => {
                  const isSelected = reason === r.id;
                  return (
                    <button
                      type="button"
                      key={r.id}
                      onClick={() => setReason(r.id)}
                      className={`p-2.5 rounded-xl text-left border transition-all ${
                        isSelected
                          ? 'border-amber-400 bg-amber-400/10 text-white shadow-xs'
                          : 'border-slate-800 bg-slate-950/70 hover:bg-slate-800/60 text-slate-400'
                      }`}
                    >
                      <div className={`text-xs font-bold ${isSelected ? 'text-amber-300' : 'text-slate-300'}`}>
                        {r.label}
                      </div>
                      <div className="text-[9.5px] text-slate-500 line-clamp-1 mt-0.5">
                        {r.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Catatan Tambahan (Opsional) */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Keterangan / Catatan Tambahan (Opsional)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Misal: Pecah saat bongkar muatan, expired batch Mei 2026..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 px-3 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>

            {/* Total Valuation Preview */}
            {selectedProduct && (
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between text-xs">
                <span className="text-slate-400">Total Nilai HPP Keluar:</span>
                <span className="text-sm font-extrabold text-rose-400">
                  {formatRupiah((selectedProduct.buy || 0) * qty)}
                </span>
              </div>
            )}

            {/* Tombol Simpan */}
            <button
              type="submit"
              disabled={!selectedProduct}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-400 font-bold text-white text-xs shadow-lg shadow-rose-600/20 transition-all active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <PackageMinus className="h-4 w-4" />
              <span>Simpan &amp; Potong Stok Otomatis</span>
            </button>
          </form>
        </div>

        {/* RIWAYAT BARANG KELUAR */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Calendar className="h-4 w-4 text-sky-400" />
                Riwayat Barang Keluar
                <span className="text-[11px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-mono">
                  {filteredHistory.length} data
                </span>
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Semua pemotongan stok karena rusak, expired, atau pemakaian toko.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => exportStockOutsToExcel(filteredHistory, 'xlsx')}
                disabled={filteredHistory.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 font-bold text-xs transition-colors disabled:opacity-50"
                title="Ekspor ke Excel"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
                <span>Ekspor Excel</span>
              </button>
            </div>
          </div>

          {/* Filters Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Cari riwayat..."
                value={filterSearch}
                onChange={(e) => setFilterSearch(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <select
                value={filterReason}
                onChange={(e) => setFilterReason(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-1.5 px-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
              >
                <option value="all">Semua Alasan ({stockOuts.length})</option>
                <option value="rusak">Barang Rusak</option>
                <option value="kadaluarsa">Kadaluarsa / Expired</option>
                <option value="sample">Sample / Tester</option>
                <option value="hilang">Barang Hilang</option>
                <option value="internal">Pemakaian Toko</option>
                <option value="penyesuaian">Penyesuaian Opname</option>
              </select>
            </div>

            <div className="flex items-center gap-1 text-xs">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-1/2 rounded-xl border border-slate-700 bg-slate-950 py-1 px-2 text-[11px] text-white focus:border-amber-400 focus:outline-none"
                title="Dari Tanggal"
              />
              <span className="text-slate-500">-</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-1/2 rounded-xl border border-slate-700 bg-slate-950 py-1 px-2 text-[11px] text-white focus:border-amber-400 focus:outline-none"
                title="Sampai Tanggal"
              />
            </div>
          </div>

          {/* History Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/80 text-[10.5px] uppercase tracking-wider text-slate-400 border-b border-slate-800 font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Tanggal &amp; ID</th>
                  <th className="py-2.5 px-3">Nama Produk</th>
                  <th className="py-2.5 px-2.5 text-center">Qty</th>
                  <th className="py-2.5 px-3">Alasan</th>
                  <th className="py-2.5 px-3 text-right">Nilai Modal</th>
                  <th className="py-2.5 px-2 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {filteredHistory.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      Belum ada data barang keluar tercatat.
                    </td>
                  </tr>
                ) : (
                  filteredHistory.slice().reverse().map((item) => {
                    const reasonMeta = REASONS.find((r) => r.id === item.reason);
                    return (
                      <tr key={item.id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-2.5 px-3">
                          <div className="font-mono text-slate-300 text-[11px]">
                            {new Date(item.date).toLocaleDateString('id-ID', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric'
                            })}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            {new Date(item.date).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} • {item.recordedBy}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-white">{item.productName}</div>
                          {item.note && (
                            <div className="text-[10.5px] text-slate-400 italic">
                              "{item.note}"
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-center">
                          <span className="inline-block px-2 py-0.5 rounded-full font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                            -{item.qty} pcs
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${
                              reasonMeta?.badgeBg || 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {reasonMeta?.label || item.reason}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium text-slate-200">
                          {formatRupiah(item.totalValue)}
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRevert(item)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-400 hover:bg-slate-800 transition-colors"
                            title="Batalkan & Kembalikan Stok Produk"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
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
      </div>
    </div>
  );
}
