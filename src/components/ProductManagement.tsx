import { useState, useEffect, useMemo } from 'react';
import { Product, Supplier } from '../types';
import { formatRupiah, downloadSampleProductTemplate } from '../utils/storage';
import {
  applyManualStockAndCostEdit,
  checkProductPriceHealth,
  getActiveFifoUnitCost,
  normalizeBatchesForProduct
} from '../utils/fifoCost';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  Camera,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Filter,
  Sparkles,
  Download,
  FileSpreadsheet,
  ArrowRight,
  ChevronDown,
  ClipboardList,
  Check
} from 'lucide-react';

interface ProductManagementProps {
  products: Product[];
  suppliers: Supplier[];
  onSaveProduct: (product: Product) => void;
  onDeleteProduct: (id: string) => void;
  onOpenScanner: (targetField: 'barcode') => void;
  scannerResult?: string | null;
  onClearScannerResult?: () => void;
  onNavigate?: (page: string) => void;
  purchaseOrderProductIds?: string[];
  purchaseOrderCount?: number;
  onAddProductToPurchaseOrder?: (product: Product) => void;
  onAddProductsBulkToPurchaseOrder?: (mode: 'empty' | 'low_and_empty') => number;
  onOpenPurchaseOrderSheet?: () => void;
}

export function ProductManagement({
  products,
  suppliers,
  onSaveProduct,
  onDeleteProduct,
  onOpenScanner,
  scannerResult,
  onClearScannerResult,
  onNavigate,
  purchaseOrderProductIds = [],
  purchaseOrderCount = 0,
  onAddProductToPurchaseOrder,
  onAddProductsBulkToPurchaseOrder,
  onOpenPurchaseOrderSheet
}: ProductManagementProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [isTemplateDropdownOpen, setIsTemplateDropdownOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'empty' | 'below_cost'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [poFeedback, setPoFeedback] = useState<string | null>(null);

  // Form State
  const [form, setForm] = useState<Partial<Product>>({
    name: '',
    sku: '',
    barcode: '',
    category: 'Skincare',
    supplierId: '',
    stock: 0,
    minStock: 5,
    buy: 0,
    retail: 0,
    grosir: 0,
    grosirMin: 6
  });

  const categories = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));

  const handleOpenAdd = () => {
    setEditingProduct(null);
    setForm({
      name: '',
      sku: '',
      barcode: '',
      category: categories[0] || 'Umum',
      supplierId: suppliers[0]?.id || '',
      stock: 0,
      minStock: 5,
      buy: 0,
      retail: 0,
      grosir: 0,
      grosirMin: 6
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (product: Product) => {
    setEditingProduct(product);
    setForm({
      ...product,
      buy: getActiveFifoUnitCost(product)
    });
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name?.trim()) {
      alert('Nama produk wajib diisi.');
      return;
    }

    const productId = editingProduct ? editingProduct.id : 'P' + Date.now();
    const nextStock = Math.max(0, Number(form.stock) || 0);
    const nextBuy = Math.max(0, Number(form.buy) || 0);
    const { costBatches, activeBuy } = applyManualStockAndCostEdit(
      editingProduct || undefined,
      nextStock,
      nextBuy,
      productId
    );

    const updatedProduct: Product = {
      id: productId,
      name: form.name.trim(),
      sku: form.sku?.trim() || 'SKU-' + Math.floor(1000 + Math.random() * 9000),
      barcode: form.barcode?.trim() || '',
      category: form.category?.trim() || 'Umum',
      supplierId: form.supplierId || '',
      stock: nextStock,
      minStock: Number(form.minStock) ?? 5, // Stok Min field
      buy: activeBuy,
      retail: Number(form.retail) || 0,
      grosir: Number(form.grosir) || 0,
      grosirMin: Number(form.grosirMin) || 6,
      costBatches,
      updated_at: new Date().toISOString()
    };

    onSaveProduct(updatedProduct);
    setIsModalOpen(false);
  };

  // If scanner produced a result while modal is open, apply to barcode
  useEffect(() => {
    if (scannerResult && isModalOpen) {
      setForm((prev) => ({ ...prev, barcode: scannerResult }));
      onClearScannerResult?.();
    }
  }, [scannerResult, isModalOpen, onClearScannerResult]);

  // Filtered Products (Memoized for high performance and zero typing lag)
  const filteredProducts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      const matchesSearch =
        !term ||
        p.name.toLowerCase().includes(term) ||
        p.sku.toLowerCase().includes(term) ||
        (p.barcode || '').toLowerCase().includes(term);

      const matchesCategory = selectedCategory === 'all' || p.category === selectedCategory;

      let matchesStock = true;
      if (stockFilter === 'low') {
        matchesStock = p.stock > 0 && p.stock <= (p.minStock ?? 5);
      } else if (stockFilter === 'empty') {
        matchesStock = p.stock <= 0;
      } else if (stockFilter === 'below_cost') {
        matchesStock = checkProductPriceHealth(p).hasAnyIssue;
      }

      return matchesSearch && matchesCategory && matchesStock;
    });
  }, [products, searchTerm, selectedCategory, stockFilter]);

  const { lowStockCount, emptyStockCount, underCostCount } = useMemo(() => {
    let low = 0;
    let empty = 0;
    let underCost = 0;
    for (let i = 0; i < products.length; i++) {
      const p = products[i];
      if (p.stock <= 0) empty++;
      else if (p.stock <= (p.minStock ?? 5)) low++;
      if (checkProductPriceHealth(p).hasAnyIssue) underCost++;
    }
    return { lowStockCount: low, emptyStockCount: empty, underCostCount: underCost };
  }, [products]);


  const poIdSet = useMemo(() => new Set(purchaseOrderProductIds), [purchaseOrderProductIds]);

  const handleBulkAddPO = (mode: 'empty' | 'low_and_empty') => {
    if (!onAddProductsBulkToPurchaseOrder) return;
    const count = onAddProductsBulkToPurchaseOrder(mode);
    if (count > 0) {
      setPoFeedback(
        `${count} produk ${mode === 'empty' ? 'habis' : 'habis & menipis'} ditambahkan ke Sheets Pesanan Pembelian.`
      );
    } else {
      setPoFeedback('Semua produk habis/menipis sudah ada di Sheets Pesanan Pembelian.');
    }
  };

  const handleSingleAddPO = (product: Product) => {
    if (!onAddProductToPurchaseOrder) return;
    onAddProductToPurchaseOrder(product);
    setPoFeedback(`"${product.name}" ditambahkan ke Sheets Pesanan Pembelian.`);
  };

  return (
    <div className="space-y-5">
      {/* Top Banner Alert if any selling price is below active FIFO modal cost */}
      {underCostCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-950/35 p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-500/20 text-red-400">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div>
              <div className="text-sm font-semibold text-red-300">
                Peringatan: Harga Jual Lebih Rendah dari Harga Modal FIFO
              </div>
              <div className="text-xs text-slate-300">
                Terdapat <b className="text-red-400 tabular-nums">{underCostCount} produk</b> dengan harga eceran atau grosir di bawah modal batch aktif saat ini.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setStockFilter(stockFilter === 'below_cost' ? 'all' : 'below_cost')}
            className="rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 px-3 py-1.5 text-xs font-semibold text-red-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            {stockFilter === 'below_cost' ? 'Tampilkan Semua' : `Audit Harga < Modal (${underCostCount})`}
          </button>
        </div>
      )}

      {/* Top Banner Alert if low stock */}
      {(lowStockCount > 0 || emptyStockCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div>
              <div className="text-sm font-semibold text-amber-300">
                Peringatan Stok di Bawah Stok Minimum
              </div>
              <div className="text-xs text-slate-300">
                Terdapat <b className="text-amber-400 tabular-nums">{lowStockCount} produk menipis</b> (&le; Stok Min) dan{' '}
                <b className="text-red-400 tabular-nums">{emptyStockCount} produk habis</b>. Masukkan langsung ke daftar belanja untuk dicetak.
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onAddProductsBulkToPurchaseOrder && emptyStockCount > 0 && (
              <button
                type="button"
                onClick={() => handleBulkAddPO('empty')}
                className="rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 px-3 py-1.5 text-xs font-semibold text-red-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                + Pesan Habis ({emptyStockCount})
              </button>
            )}
            {onAddProductsBulkToPurchaseOrder && (
              <button
                type="button"
                onClick={() => handleBulkAddPO('low_and_empty')}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap shadow-sm"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                + Masukkan Habis &amp; Menipis ({lowStockCount + emptyStockCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => setStockFilter(stockFilter === 'low' ? 'all' : 'low')}
              className="rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-3 py-1.5 text-xs font-semibold text-amber-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              {stockFilter === 'low' ? 'Tampilkan Semua' : 'Filter Stok Menipis'}
            </button>
          </div>
        </div>
      )}

      {/* PO Feedback Bar */}
      {poFeedback && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-4 py-2.5 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{poFeedback}</span>
          </div>
          <div className="flex items-center gap-2">
            {onOpenPurchaseOrderSheet && (
              <button
                type="button"
                onClick={onOpenPurchaseOrderSheet}
                className="flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3 py-1 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
              >
                <span>Buka Sheet &amp; Cetak ({purchaseOrderCount})</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setPoFeedback(null)}
              className="text-slate-400 hover:text-white px-1 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Control Bar: Search & Action */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-1 items-center gap-2">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Cari produk berdasarkan nama, SKU, atau barcode..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-900 py-2.5 pl-9 pr-4 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-slate-300 focus:border-amber-400 focus:outline-none"
          >
            <option value="all">Semua Kategori</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {/* Quick Download Template Kosong Supabase */}
          <div className="relative">
            <button
              onClick={() => setIsTemplateDropdownOpen(!isTemplateDropdownOpen)}
              className="flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-750 text-slate-200 border border-slate-700 px-3 py-2.5 text-xs font-semibold transition-all shadow-sm active:scale-95"
              title="Unduh template kosong sesuai format kolom Supabase (name, sku, barcode, min_stock, dll)"
            >
              <Download className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden sm:inline">Template Supabase (Kosong)</span>
              <span className="sm:hidden">Template</span>
              <ChevronDown className="h-3 w-3 text-slate-400" />
            </button>

            {isTemplateDropdownOpen && (
              <div
                className="absolute right-0 sm:left-0 sm:right-auto mt-1.5 w-64 rounded-xl border border-slate-700 bg-slate-900 p-2 shadow-2xl z-50 text-xs space-y-1"
                onMouseLeave={() => setIsTemplateDropdownOpen(false)}
              >
                <div className="px-2 py-1 text-[10px] uppercase font-bold text-slate-400 border-b border-slate-800">
                  Format Supabase (Tanpa Produk)
                </div>
                <button
                  onClick={() => {
                    downloadSampleProductTemplate('xlsx', false);
                    setIsTemplateDropdownOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left transition-colors"
                >
                  <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
                  <span>Excel Kosong (.xlsx)</span>
                </button>
                <button
                  onClick={() => {
                    downloadSampleProductTemplate('xls', false);
                    setIsTemplateDropdownOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-emerald-950/40 text-emerald-300 text-left transition-colors font-medium"
                >
                  <CheckCircle className="h-4 w-4 text-emerald-400" />
                  <span>Excel Bebas Kredensial (.xls)</span>
                </button>
                <button
                  onClick={() => {
                    downloadSampleProductTemplate('csv', false);
                    setIsTemplateDropdownOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left transition-colors"
                >
                  <FileSpreadsheet className="h-4 w-4 text-sky-400" />
                  <span>CSV Universal (.csv)</span>
                </button>
                {onNavigate && (
                  <div className="pt-1 border-t border-slate-800">
                    <button
                      onClick={() => {
                        setIsTemplateDropdownOpen(false);
                        onNavigate('import-export');
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-left transition-colors font-bold text-[11px]"
                    >
                      <span>Halaman Impor &amp; Ekspor</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            onClick={handleOpenAdd}
            className="flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition-all shadow-md active:scale-95 shrink-0"
          >
            <Plus className="h-4 w-4" />
            Tambah Produk
          </button>
        </div>
      </div>

      {/* Stock Filter Bar + Purchase Order Sheet Shortcut */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1 text-xs">
        <div className="flex items-center gap-2 overflow-x-auto">
          <span className="text-slate-400 flex items-center gap-1 font-medium mr-1">
            <Filter className="h-3.5 w-3.5" /> Filter Stok:
          </span>
          <button
            type="button"
            onClick={() => setStockFilter('all')}
            className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
              stockFilter === 'all'
                ? 'bg-amber-400 text-slate-950 font-bold'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Semua ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setStockFilter('low')}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
              stockFilter === 'low'
                ? 'bg-amber-500 text-slate-950 font-bold'
                : 'bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 border border-amber-500/30'
            }`}
          >
            <AlertTriangle className="h-3 w-3" />
            Menipis &le; Min ({lowStockCount})
          </button>
          <button
            type="button"
            onClick={() => setStockFilter('empty')}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
              stockFilter === 'empty'
                ? 'bg-red-500 text-white font-bold'
                : 'bg-red-500/10 text-red-300 hover:bg-red-500/20 border border-red-500/30'
            }`}
          >
            <XCircle className="h-3 w-3" />
            Habis = 0 ({emptyStockCount})
          </button>
          {(underCostCount > 0 || stockFilter === 'below_cost') && (
            <button
              type="button"
              onClick={() => setStockFilter('below_cost')}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                stockFilter === 'below_cost'
                  ? 'bg-red-600 text-white font-bold'
                  : 'bg-red-950/60 text-red-300 hover:bg-red-900/60 border border-red-500/40'
              }`}
            >
              <AlertTriangle className="h-3 w-3" />
              Harga &lt; Modal ({underCostCount})
            </button>
          )}
        </div>

        {onOpenPurchaseOrderSheet && (
          <button
            type="button"
            onClick={onOpenPurchaseOrderSheet}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-amber-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ClipboardList className="h-3.5 w-3.5 text-amber-400" />
            <span>Sheets Pesanan Pembelian</span>
            <span className="font-mono font-bold text-emerald-400 tabular-nums">({purchaseOrderCount})</span>
            <ArrowRight className="h-3 w-3 text-slate-400" />
          </button>
        )}
      </div>

      {/* Products Table with Stok Min right next to Stok */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900 shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/80 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-3 px-4 font-semibold">Produk</th>
                <th className="py-3 px-3 font-semibold">SKU</th>
                <th className="py-3 px-3 font-semibold">Barcode</th>
                <th className="py-3 px-3 font-semibold">Kategori</th>
                <th className="py-3 px-3 font-semibold">Supplier</th>
                
                {/* --- EXACT REQUIREMENT: KOLOM STOK MIN TEPAT DI SAMPING STOK --- */}
                <th className="py-3 px-3 font-semibold text-center bg-slate-900/60">
                  Stok
                </th>
                <th className="py-3 px-3 font-semibold text-center bg-amber-950/20 text-amber-400 border-x border-amber-500/20">
                  Stok Min
                </th>
                <th className="py-3 px-3 font-semibold text-center">Status</th>

                <th className="py-3 px-3 font-semibold text-right">Modal</th>
                <th className="py-3 px-3 font-semibold text-right">Eceran</th>
                <th className="py-3 px-3 font-semibold text-right">Grosir</th>
                <th className="py-3 px-4 font-semibold text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-300">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-12 text-center text-slate-500">
                    Tidak ada produk ditemukan.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const supplier = suppliers.find((s) => s.id === p.supplierId);
                  const minStk = p.minStock ?? 5;
                  const isEmpty = p.stock <= 0;
                  const isLow = !isEmpty && p.stock <= minStk;
                  const health = checkProductPriceHealth(p);
                  const batches = normalizeBatchesForProduct(p);

                  return (
                    <tr
                      key={p.id}
                      className={`transition-colors ${
                        health.hasAnyIssue
                          ? 'bg-red-950/15 hover:bg-red-950/25'
                          : 'hover:bg-slate-800/50'
                      }`}
                    >
                      <td className="py-3 px-4 font-medium text-white max-w-[200px] truncate" title={p.name}>
                        {p.name}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-400">{p.sku}</td>
                      <td className="py-3 px-3 font-mono text-slate-400">{p.barcode || '-'}</td>
                      <td className="py-3 px-3">
                        <span className="inline-block rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                          {p.category}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-400 max-w-[120px] truncate">
                        {supplier?.name || '-'}
                      </td>

                      {/* KOLOM STOK */}
                      <td className="py-3 px-3 text-center font-bold bg-slate-900/40">
                        <span
                          className={`text-sm px-2 py-0.5 rounded-md ${
                            isEmpty
                              ? 'text-red-400 bg-red-950/40'
                              : isLow
                              ? 'text-amber-400 bg-amber-950/40'
                              : 'text-emerald-400'
                          }`}
                        >
                          {p.stock}
                        </span>
                      </td>

                      {/* KOLOM STOK MIN (TEPAT DI SAMPING STOK) */}
                      <td className="py-3 px-3 text-center font-semibold bg-amber-950/10 border-x border-amber-500/20 text-amber-300">
                        <span className="px-2 py-0.5 rounded-md bg-amber-400/10 text-amber-300">
                          {minStk}
                        </span>
                      </td>

                      {/* Status Indicator */}
                      <td className="py-3 px-3 text-center">
                        {isEmpty ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-[10.5px] font-bold text-red-400">
                            <XCircle className="h-3 w-3" /> Habis
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-300">
                            <AlertTriangle className="h-3 w-3" /> Menipis
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-400">
                            <CheckCircle className="h-3 w-3" /> Aman
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right text-slate-300">
                        <div className="font-mono font-semibold">{formatRupiah(health.activeBuy)}</div>
                        {batches.length > 1 && (
                          <span
                            className="block text-[10px] text-amber-300/80 font-normal mt-0.5"
                            title={batches.map((b) => `${b.qtyRemaining} pcs @ ${formatRupiah(b.unitCost)}`).join(' → ')}
                          >
                            {batches.length} batch FIFO: {batches.map((b) => `${b.qtyRemaining}×${formatRupiah(b.unitCost)}`).join(' + ')}
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-medium ${
                          health.retailBelowCost ? 'text-red-400 font-bold' : 'text-emerald-400'
                        }`}
                      >
                        <div>{formatRupiah(p.retail)}</div>
                        {health.retailBelowCost && (
                          <span className="block text-[10px] font-semibold text-red-300">
                            &lt; Modal (-{formatRupiah(health.retailDeficit)})
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-medium ${
                          health.grosirBelowCost ? 'text-red-400 font-bold' : 'text-amber-400'
                        }`}
                      >
                        <div>{formatRupiah(p.grosir)}</div>
                        <span className="block text-[10px] text-slate-500 font-normal">
                          min. {p.grosirMin}
                        </span>
                        {health.grosirBelowCost && (
                          <span className="block text-[10px] font-semibold text-red-300">
                            &lt; Modal (-{formatRupiah(health.grosirDeficit)})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {onAddProductToPurchaseOrder && (
                            <button
                              type="button"
                              onClick={() => handleSingleAddPO(p)}
                              className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                poIdSet.has(p.id)
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                                  : isEmpty || isLow
                                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                                  : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-800 hover:text-white'
                              }`}
                              title={
                                poIdSet.has(p.id)
                                  ? 'Sudah ada di Sheets Pesanan Pembelian (klik untuk tambah qty)'
                                  : 'Tambahkan ke Sheets Pesanan Pembelian'
                              }
                            >
                              {poIdSet.has(p.id) ? (
                                <>
                                  <Check className="h-3 w-3" />
                                  <span>Di Sheet</span>
                                </>
                              ) : (
                                <>
                                  <ClipboardList className="h-3 w-3" />
                                  <span>+ Pesan</span>
                                </>
                              )}
                            </button>
                          )}
                          <button
                            onClick={() => handleOpenEdit(p)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-amber-400 transition-colors"
                            title="Edit Produk"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              if (confirm(`Yakin ingin menghapus produk "${p.name}"?`)) {
                                onDeleteProduct(p.id);
                              }
                            }}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-950/40 hover:text-red-400 transition-colors"
                            title="Hapus Produk"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Tambah / Edit Produk */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-400" />
                {editingProduct ? 'Edit Data Produk' : 'Tambah Produk Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nama Produk *</label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Serum Whitening 30ml"
                  value={form.name || ''}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">SKU (Kode Barang)</label>
                  <input
                    type="text"
                    placeholder="SVC-30"
                    value={form.sku || ''}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Kategori</label>
                  <input
                    type="text"
                    placeholder="Skincare / Makeup"
                    value={form.category || ''}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Barcode</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Scan atau ketik nomor barcode..."
                    value={form.barcode || ''}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-amber-400 focus:outline-none font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => onOpenScanner('barcode')}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 px-3 py-2 text-xs font-semibold text-amber-400 transition-colors"
                  >
                    <Camera className="h-4 w-4" />
                    Scan
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Pemasok (Supplier)</label>
                <select
                  value={form.supplierId || ''}
                  onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="">- Tidak Terhubung Supplier -</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* SECTION: STOK & STOK MIN (Berjejer jelas) */}
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
                <div className="text-xs font-bold text-amber-400 mb-2 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" /> Pengaturan Stok &amp; Batas Minimum
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Stok Fisik Tersedia
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={form.stock ?? 0}
                      onChange={(e) => setForm({ ...form, stock: Number(e.target.value) })}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm font-bold text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-amber-300 mb-1">
                      Stok Min (Batas Alert) *
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={form.minStock ?? 5}
                      onChange={(e) => setForm({ ...form, minStock: Number(e.target.value) })}
                      className="w-full rounded-xl border border-amber-500/50 bg-slate-950 px-3.5 py-2 text-sm font-bold text-amber-300 focus:border-amber-400 focus:outline-none"
                    />
                    <span className="block text-[10px] text-slate-400 mt-1">
                      Peringatan muncul jika stok &le; angka ini.
                    </span>
                  </div>
                </div>
              </div>

              {/* SECTION: HARGA & FIFO BATCHES */}
              {(() => {
                const formBuy = Number(form.buy) || 0;
                const formRetail = Number(form.retail) || 0;
                const formGrosir = Number(form.grosir) || 0;
                const retailLow = formBuy > 0 && formRetail < formBuy;
                const grosirLow = formBuy > 0 && formGrosir > 0 && formGrosir < formBuy;
                const existingBatches = editingProduct ? normalizeBatchesForProduct(editingProduct) : [];

                return (
                  <div className="space-y-3">
                    {existingBatches.length > 1 && (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs">
                        <div className="font-semibold text-amber-300 mb-1.5">
                          Lapisan Stok Modal FIFO Tersimpan ({existingBatches.length} Batch)
                        </div>
                        <div className="space-y-1 text-[11px] text-slate-300">
                          {existingBatches.map((b, idx) => (
                            <div key={b.id} className="flex items-center justify-between">
                              <span>
                                {idx === 0 ? 'Batch Aktif (Terjual Duluan)' : `Batch Berikutnya #${idx + 1}`}
                              </span>
                              <span className="font-mono font-semibold text-white">
                                {b.qtyRemaining} pcs @ {formatRupiah(b.unitCost)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          {existingBatches.length > 1 ? 'Modal Batch Aktif FIFO (Rp)' : 'Harga Beli / Modal (Rp)'}
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={form.buy ?? 0}
                          onChange={(e) => setForm({ ...form, buy: Number(e.target.value) })}
                          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">Harga Eceran (Rp)</label>
                        <input
                          type="number"
                          min="0"
                          value={form.retail ?? 0}
                          onChange={(e) => setForm({ ...form, retail: Number(e.target.value) })}
                          className={`w-full rounded-xl border bg-slate-950 px-3.5 py-2 text-sm font-semibold focus:outline-none ${
                            retailLow
                              ? 'border-red-500 text-red-400 focus:border-red-400'
                              : 'border-slate-700 text-emerald-400 focus:border-amber-400'
                          }`}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">Harga Grosir (Rp)</label>
                        <input
                          type="number"
                          min="0"
                          value={form.grosir ?? 0}
                          onChange={(e) => setForm({ ...form, grosir: Number(e.target.value) })}
                          className={`w-full rounded-xl border bg-slate-950 px-3.5 py-2 text-sm font-semibold focus:outline-none ${
                            grosirLow
                              ? 'border-red-500 text-red-400 focus:border-red-400'
                              : 'border-slate-700 text-amber-400 focus:border-amber-400'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">Min. Qty Grosir</label>
                        <input
                          type="number"
                          min="1"
                          value={form.grosirMin ?? 6}
                          onChange={(e) => setForm({ ...form, grosirMin: Number(e.target.value) })}
                          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                        />
                      </div>
                    </div>

                    {(retailLow || grosirLow) && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-red-500/50 bg-red-950/40 p-3 text-xs text-red-200">
                        <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <div className="font-bold text-red-300">
                            Peringatan: Harga Jual Lebih Rendah dari Modal ({formatRupiah(formBuy)})
                          </div>
                          {retailLow && (
                            <div>
                              Harga Eceran ({formatRupiah(formRetail)}) rugi {formatRupiah(formBuy - formRetail)}/pcs.
                            </div>
                          )}
                          {grosirLow && (
                            <div>
                              Harga Grosir ({formatRupiah(formGrosir)}) rugi {formatRupiah(formBuy - formGrosir)}/pcs.
                            </div>
                          )}
                          <div className="text-[11px] text-red-300/80">
                            Produk tetap bisa disimpan jika memang untuk promo atau cuci gudang.
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-2 text-xs font-bold text-slate-950 transition-all shadow-md active:scale-95"
                >
                  Simpan Produk
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
