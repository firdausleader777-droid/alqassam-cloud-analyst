import { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  Branding,
  PrinterConfig,
  Product,
  Purchase,
  PurchaseItem,
  PurchaseOrderSheet,
  Supplier
} from '../types';
import { formatRupiah, downloadSampleRestokTemplate } from '../utils/storage';
import {
  adjustProductFifoForPurchaseEdit,
  getActiveFifoUnitCost,
  restockProductFifo
} from '../utils/fifoCost';
import { PurchaseOrderSheetTab } from './PurchaseOrderSheetTab';
import {
  Plus,
  Trash2,
  ShoppingCart,
  Search,
  Camera,
  Edit2,
  Upload,
  Download,
  RefreshCw,
  CheckCircle,
  AlertCircle,
  FileSpreadsheet,
  ClipboardList,
  AlertTriangle,
  X
} from 'lucide-react';

interface PurchasesViewProps {
  purchases: Purchase[];
  products: Product[];
  suppliers: Supplier[];
  branding: Branding;
  printerConfig: PrinterConfig;
  purchaseOrderSheet: PurchaseOrderSheet;
  activeTab?: 'history' | 'sheet';
  onTabChange?: (tab: 'history' | 'sheet') => void;
  onUpdatePurchaseOrderSheet: (updater: (prev: PurchaseOrderSheet) => PurchaseOrderSheet) => void;
  onAddProductToPurchaseOrder: (product: Product) => void;
  onAddBulkProductsToPurchaseOrder: (mode: 'empty' | 'low_and_empty', supplierFilterId?: string) => number;
  onClearPurchaseOrderSheet: () => void;
  onSavePurchase: (purchase: Purchase, updatedProducts: Product[]) => void;
  onDeletePurchase: (id: string) => void;
  onOpenScanner: () => void;
  scannerResult?: string | null;
  onClearScannerResult?: () => void;
  onResyncPurchase?: (purchase: Purchase) => Promise<void> | void;
}

export function PurchasesView({
  purchases,
  products,
  suppliers,
  branding,
  printerConfig,
  purchaseOrderSheet,
  activeTab: controlledTab,
  onTabChange,
  onUpdatePurchaseOrderSheet,
  onAddProductToPurchaseOrder,
  onAddBulkProductsToPurchaseOrder,
  onClearPurchaseOrderSheet,
  onSavePurchase,
  onDeletePurchase,
  onOpenScanner,
  scannerResult,
  onClearScannerResult,
  onResyncPurchase
}: PurchasesViewProps) {
  const [internalTab, setInternalTab] = useState<'history' | 'sheet'>('history');
  const activeTab = controlledTab ?? internalTab;
  const handleSelectTab = (tab: 'history' | 'sheet') => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [selectedSupplier, setSelectedSupplier] = useState<string>('');
  const [purchaseItems, setPurchaseItems] = useState<PurchaseItem[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [note, setNote] = useState('');
  const [uploadStatus, setUploadStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [resyncingId, setResyncingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const totalAllPurchases = purchases.reduce((sum, p) => sum + p.total, 0);

  // Add an item to restock list
  const handleAddItem = (prod: Product, defaultQty: number = 1) => {
    setPurchaseItems((prev) => {
      const existing = prev.find((item) => item.productId === prod.id);
      if (existing) {
        return prev.map((item) =>
          item.productId === prod.id ? { ...item, qty: item.qty + defaultQty } : item
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          name: prod.name,
          qty: defaultQty,
          buy: getActiveFifoUnitCost(prod)
        }
      ];
    });
  };

  // Directly set exact quantity (e.g. typing 60, 100, etc.)
  const handleSetExactQty = (productId: string, qty: number) => {
    const validQty = Math.max(1, isNaN(qty) ? 1 : qty);
    setPurchaseItems((prev) =>
      prev.map((item) => (item.productId === productId ? { ...item, qty: validQty } : item))
    );
  };

  // Step quantity by ±1
  const handleQtyChange = (productId: string, delta: number) => {
    setPurchaseItems((prev) =>
      prev
        .map((item) => {
          if (item.productId === productId) {
            const n = item.qty + delta;
            return n > 0 ? { ...item, qty: n } : null;
          }
          return item;
        })
        .filter(Boolean) as PurchaseItem[]
    );
  };

  // Directly set buy / modal price
  const handleBuyPriceChange = (productId: string, price: number) => {
    setPurchaseItems((prev) =>
      prev.map((item) => (item.productId === productId ? { ...item, buy: Math.max(0, price) } : item))
    );
  };

  // Remove an item from current restock draft
  const handleRemoveItem = (productId: string) => {
    setPurchaseItems((prev) => prev.filter((item) => item.productId !== productId));
  };

  // Open modal in fresh record mode
  const handleOpenNewModal = () => {
    setEditingPurchase(null);
    setSelectedSupplier('');
    setPurchaseItems([]);
    setNote('');
    setProductSearch('');
    setUploadStatus(null);
    setIsModalOpen(true);
  };

  // Open modal in edit mode for a past purchase
  const handleEditPurchase = (p: Purchase) => {
    setEditingPurchase(p);
    setSelectedSupplier(p.supplierId || '');
    setNote(p.note || '');
    setPurchaseItems([...p.items]);
    setProductSearch('');
    setUploadStatus(null);
    setIsModalOpen(true);
  };

  // Save or Update purchase using FIFO cost batches
  const handleSavePurchase = () => {
    if (purchaseItems.length === 0) {
      alert('Pilih atau masukkan minimal 1 produk untuk restok.');
      return;
    }

    const total = purchaseItems.reduce((sum, item) => sum + item.buy * item.qty, 0);
    const purchaseId = editingPurchase ? editingPurchase.id : 'PB' + Date.now();
    const purchaseDate = editingPurchase ? editingPurchase.date : new Date().toISOString();

    // Map of old quantities if we are editing an existing purchase
    const oldQtyMap = new Map<string, number>();
    if (editingPurchase) {
      editingPurchase.items.forEach((it) => {
        oldQtyMap.set(it.productId, (oldQtyMap.get(it.productId) || 0) + it.qty);
      });
    }

    // 1. Update existing products matching by ID or Name while preserving older FIFO batches
    const processedProductIds = new Set<string>();
    const updatedProducts: Product[] = products.map((p) => {
      const line = purchaseItems.find(
        (item) =>
          item.productId === p.id ||
          (p.name && item.name && p.name.trim().toLowerCase() === item.name.trim().toLowerCase())
      );
      if (line) {
        processedProductIds.add(p.id);
        if (line.productId) processedProductIds.add(line.productId);

        const nextQty = Math.max(0, Number(line.qty || 0));
        const nextCost = Math.max(0, Number(line.buy || 0));

        if (editingPurchase) {
          const oldQty = oldQtyMap.get(p.id) || 0;
          return adjustProductFifoForPurchaseEdit(p, editingPurchase.id, oldQty, nextQty, nextCost);
        }

        // New restock: keeps older remaining stock at old modal cost, adds new batch at new cost
        return restockProductFifo(p, nextQty, nextCost, purchaseId, purchaseDate);
      } else if (editingPurchase && oldQtyMap.has(p.id)) {
        // Item was removed in the edit: revert old purchase batch qty
        const oldQty = oldQtyMap.get(p.id) || 0;
        return adjustProductFifoForPurchaseEdit(p, editingPurchase.id, oldQty, 0, p.buy);
      }
      return p;
    });

    // 2. Add any items from purchaseItems that are newly created during restock
    for (const item of purchaseItems) {
      if (!processedProductIds.has(item.productId)) {
        const finalId = item.productId && !item.productId.startsWith('new-')
          ? item.productId
          : `prod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const initQty = Math.max(0, Number(item.qty || 0));
        const initBuy = Math.max(0, Number(item.buy || 0));
        const newProd: Product = {
          id: finalId,
          name: item.name || 'Produk Restok Baru',
          sku: `SKU-${Date.now().toString(36).toUpperCase()}-${updatedProducts.length + 1}`,
          barcode: '',
          category: 'Umum',
          supplierId: selectedSupplier || '',
          stock: initQty,
          minStock: 5,
          buy: initBuy,
          retail: Math.round(initBuy * 1.3),
          grosir: Math.round(initBuy * 1.2),
          grosirMin: 6,
          costBatches:
            initQty > 0
              ? [
                  {
                    id: `batch-${purchaseId}-${finalId}`,
                    purchaseId,
                    date: purchaseDate,
                    qtyRemaining: initQty,
                    unitCost: initBuy
                  }
                ]
              : [],
          updated_at: new Date().toISOString()
        };
        updatedProducts.push(newProd);
        processedProductIds.add(item.productId);
        processedProductIds.add(newProd.id);
      }
    }

    // Align item.productId in savedPurchase.items with the final product IDs
    const finalPurchaseItems: PurchaseItem[] = purchaseItems.map((item) => {
      const match = updatedProducts.find(
        (p) =>
          p.id === item.productId ||
          (p.name && item.name && p.name.trim().toLowerCase() === item.name.trim().toLowerCase())
      );
      return {
        ...item,
        productId: match ? match.id : item.productId
      };
    });

    const savedPurchase: Purchase = {
      id: purchaseId,
      date: purchaseDate,
      supplierId: selectedSupplier,
      items: finalPurchaseItems,
      total,
      note: note.trim()
    };

    onSavePurchase(savedPurchase, updatedProducts);
    setIsModalOpen(false);
    setEditingPurchase(null);
    setPurchaseItems([]);
    setNote('');
  };

  // Upload Excel / CSV file containing restock items
  const handleUploadRestokFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset input value so re-selecting same file works
    e.target.value = '';

    const isCSV = file.name.toLowerCase().endsWith('.csv');
    const reader = new FileReader();

    reader.onload = (evt) => {
      try {
        let rows: Record<string, unknown>[] = [];
        if (isCSV) {
          let text = String(evt.target?.result || '');
          if (text.startsWith('sep=')) {
            text = text.substring(text.indexOf('\n') + 1);
          }
          const wb = XLSX.read(text, { type: 'string' });
          const sheetName = wb.SheetNames[0];
          rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '' });
        } else {
          const data = new Uint8Array(evt.target?.result as ArrayBuffer);
          const wb = XLSX.read(data, { type: 'array' });
          const sheetName = wb.SheetNames[0];
          rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '' });
        }

        if (!rows.length) {
          setUploadStatus({
            type: 'error',
            message: 'File spreadsheet kosong atau tidak berisi data produk restok.'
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

        const parsedItems: PurchaseItem[] = [];

        for (const row of rows) {
          const keys = Object.keys(row);
          const getVal = (possibleKeys: string[]) => {
            const foundKey = keys.find((k) =>
              possibleKeys.includes(k.trim().toLowerCase().replace(/[\s_-]/g, ''))
            );
            return foundKey ? row[foundKey] : undefined;
          };

          const nameVal = getVal([
            'name', 'namaproduk', 'nama', 'produk', 'namabarang', 'barang', 'item', 'itemname', 'deskripsi'
          ]);
          if (!nameVal || String(nameVal).trim() === '') continue;

          const cleanName = String(nameVal).trim();
          const skuVal = String(getVal(['sku', 'kode', 'kodebarang', 'kodeproduk', 'barcode']) || '').trim();
          const qtyVal = Math.max(
            1,
            parseNum(getVal(['qty', 'jumlah', 'stok', 'kuantitas', 'quantity', 'masuk', 'pcs', 'unit', 'restok', 'jumlahmasuk']), 1)
          );
          const buyVal = parseNum(
            getVal(['buy', 'hargabeli', 'modal', 'hargamodal', 'hpp', 'beli', 'cost', 'harga']),
            0
          );

          // Find if this product already exists in current products list
          const matchedProd = products.find(
            (p) =>
              (skuVal && ((p.sku && p.sku.toLowerCase() === skuVal.toLowerCase()) || (p.barcode && p.barcode === skuVal))) ||
              (p.name && p.name.trim().toLowerCase() === cleanName.toLowerCase())
          );

          const productId = matchedProd ? matchedProd.id : `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const finalBuy = buyVal > 0 ? buyVal : matchedProd ? matchedProd.buy : 0;

          parsedItems.push({
            productId,
            name: matchedProd ? matchedProd.name : cleanName,
            qty: qtyVal,
            buy: finalBuy
          });
        }

        if (parsedItems.length > 0) {
          setPurchaseItems(parsedItems);
          setEditingPurchase(null);
          setUploadStatus({
            type: 'success',
            message: `Berhasil memuat ${parsedItems.length} item dari file "${file.name}". Jumlah & harga dapat langsung Anda edit bebas di bawah ini.`
          });
          setIsModalOpen(true);
        } else {
          setUploadStatus({
            type: 'error',
            message: 'Tidak ada baris restok yang valid. Pastikan ada kolom "Nama Produk" atau "name".'
          });
        }
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        setUploadStatus({
          type: 'error',
          message: `Gagal membaca file restok: ${errorMsg}`
        });
      }
    };

    if (isCSV) {
      reader.readAsText(file);
    } else {
      reader.readAsArrayBuffer(file);
    }
  };

  // Re-sync single past purchase to Supabase Cloud
  const handleResyncSingle = async (p: Purchase) => {
    if (!onResyncPurchase) return;
    setResyncingId(p.id);
    try {
      await onResyncPurchase(p);
    } finally {
      setTimeout(() => setResyncingId(null), 1200);
    }
  };

  // If barcode scanner was triggered
  useEffect(() => {
    if (scannerResult && isModalOpen) {
      const found = products.find(
        (p) =>
          p.barcode?.toLowerCase() === scannerResult.toLowerCase() ||
          p.sku.toLowerCase() === scannerResult.toLowerCase()
      );
      if (found) {
        handleAddItem(found, 1);
      }
      onClearScannerResult?.();
    }
  }, [scannerResult, isModalOpen, products, onClearScannerResult]);

  const purchaseTotal = purchaseItems.reduce((sum, item) => sum + item.buy * item.qty, 0);

  return (
    <div className="space-y-5">
      {/* Tab Switcher: Riwayat Pembelian vs Sheets Pesanan Pembelian */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => handleSelectTab('history')}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
            activeTab === 'history'
              ? 'bg-amber-500 text-slate-950 shadow-sm'
              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <ShoppingCart className="h-4 w-4" />
          <span>Riwayat Pembelian (Restock)</span>
          <span
            className={`font-mono text-[11px] tabular-nums ${
              activeTab === 'history' ? 'text-slate-900' : 'text-slate-400'
            }`}
          >
            ({purchases.length})
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('sheet')}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
            activeTab === 'sheet'
              ? 'bg-amber-500 text-slate-950 shadow-sm'
              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <ClipboardList className="h-4 w-4" />
          <span>Sheets Pesanan Pembelian</span>
          <span
            className={`font-mono text-[11px] tabular-nums ${
              activeTab === 'sheet' ? 'text-slate-900' : 'text-emerald-400'
            }`}
          >
            ({purchaseOrderSheet.items.length})
          </span>
        </button>
      </div>

      {activeTab === 'sheet' ? (
        <PurchaseOrderSheetTab
          sheet={purchaseOrderSheet}
          products={products}
          suppliers={suppliers}
          branding={branding}
          printerConfig={printerConfig}
          onUpdateSheet={onUpdatePurchaseOrderSheet}
          onAddProduct={onAddProductToPurchaseOrder}
          onAddBulkProducts={onAddBulkProductsToPurchaseOrder}
          onClearSheet={onClearPurchaseOrderSheet}
        />
      ) : (
        <>
          {/* Hidden File Input for Excel/CSV Restok */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx, .xls, .csv"
            onChange={handleUploadRestokFile}
            className="hidden"
          />

          {/* Top Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-900 border border-slate-800 p-4 rounded-2xl shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-amber-400" />
            Riwayat Pembelian &amp; Restock Barang Masuk
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Catat atau upload file faktur belanja dari supplier. Stok otomatis bertambah dan tersinkron ke Cloud. Total belanja:{' '}
            <b className="text-amber-400 font-mono text-sm">{formatRupiah(totalAllPurchases)}</b>
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Upload File Excel / CSV */}
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 px-3.5 py-2 text-xs font-bold transition-all shadow-sm active:scale-95"
            title="Upload file faktur atau daftar restok barang dari Excel/CSV"
          >
            <Upload className="h-4 w-4 text-emerald-400" />
            Upload File Restok
          </button>

          {/* Download Sample Template */}
          <button
            onClick={() => downloadSampleRestokTemplate('xlsx')}
            className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-750 text-slate-300 px-3 py-2 text-xs font-medium transition-all"
            title="Unduh contoh template format Excel untuk Restok"
          >
            <Download className="h-3.5 w-3.5" />
            Template Excel
          </button>

          {/* New Restock Button */}
          <button
            onClick={handleOpenNewModal}
            className="flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition-all shadow-md active:scale-95"
          >
            <Plus className="h-4 w-4" />
            + Catat Restok Manual
          </button>
        </div>
      </div>

      {/* Upload Toast Feedback Banner */}
      {uploadStatus && (
        <div
          className={`flex items-start justify-between gap-3 p-3.5 rounded-xl border text-xs ${
            uploadStatus.type === 'success'
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
              : 'bg-red-950/50 border-red-500/40 text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {uploadStatus.type === 'success' ? (
              <CheckCircle className="h-4 w-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
            )}
            <span>{uploadStatus.message}</span>
          </div>
          <button onClick={() => setUploadStatus(null)} className="text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Purchases Table */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900 shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/80 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-3 px-4">Waktu</th>
                <th className="py-3 px-3">Supplier</th>
                <th className="py-3 px-3">Item Pembelian</th>
                <th className="py-3 px-3 text-right">Total Biaya</th>
                <th className="py-3 px-3">Catatan</th>
                <th className="py-3 px-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-300">
              {purchases.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">
                    <ShoppingCart className="h-8 w-8 mx-auto text-slate-600 mb-2 opacity-50" />
                    Belum ada riwayat restok. Klik <b>&quot;+ Catat Restok Manual&quot;</b> atau <b>&quot;Upload File Restok&quot;</b> untuk mulai.
                  </td>
                </tr>
              ) : (
                purchases
                  .slice()
                  .reverse()
                  .map((p) => {
                    const supplier = suppliers.find((s) => s.id === p.supplierId);
                    const isResyncingThis = resyncingId === p.id;
                    return (
                      <tr key={p.id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-4 font-mono text-slate-400 whitespace-nowrap">
                          {new Date(p.date).toLocaleString('id-ID')}
                        </td>
                        <td className="py-3 px-3 font-medium text-white">
                          {supplier?.name || '- Tanpa Supplier -'}
                        </td>
                        <td className="py-3 px-3 text-slate-300 leading-relaxed max-w-md">
                          {p.items.map((i, idx) => (
                            <span key={idx} className="inline-block bg-slate-800/80 px-2 py-0.5 rounded text-[11px] text-slate-200 mr-1.5 mb-1 border border-slate-700/60">
                              <b>{i.qty}x</b> {i.name} <span className="text-amber-400 font-mono">({formatRupiah(i.buy)})</span>
                            </span>
                          ))}
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-amber-400 font-mono whitespace-nowrap">
                          {formatRupiah(p.total)}
                        </td>
                        <td className="py-3 px-3 text-slate-400 max-w-xs truncate">{p.note || '-'}</td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1.5">
                            {/* Edit Button */}
                            <button
                              onClick={() => handleEditPurchase(p)}
                              className="p-1.5 text-slate-400 hover:text-amber-400 rounded-lg hover:bg-amber-950/30 transition-colors"
                              title="Edit jumlah item atau detail restok ini"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>

                            {/* Resync Button */}
                            {onResyncPurchase && (
                              <button
                                onClick={() => handleResyncSingle(p)}
                                disabled={isResyncingThis}
                                className={`p-1.5 rounded-lg transition-colors ${
                                  isResyncingThis
                                    ? 'text-cyan-400 animate-spin bg-cyan-950/40'
                                    : 'text-slate-400 hover:text-cyan-400 hover:bg-cyan-950/30'
                                }`}
                                title="Sinkronkan ulang stok produk restok ini ke Supabase Cloud"
                              >
                                <RefreshCw className="h-4 w-4" />
                              </button>
                            )}

                            {/* Delete Button */}
                            <button
                              onClick={() => {
                                if (confirm('Hapus catatan pembelian ini?')) {
                                  onDeletePurchase(p.id);
                                }
                              }}
                              className="p-1.5 text-slate-400 hover:text-red-400 rounded-lg hover:bg-red-950/30 transition-colors"
                              title="Hapus Catatan"
                            >
                              <Trash2 className="h-4 w-4" />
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

      {/* Record / Edit Purchase Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-y-auto flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400">
                  <ShoppingCart className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    {editingPurchase ? 'Edit Transaksi Restok (Koreksi Jumlah / Harga)' : 'Catat Barang Masuk (Restock Stok)'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Jumlah item dapat diketik langsung (misal: 60, 100). Klik kolom jumlah untuk langsung memblok &amp; mengganti angka.
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsModalOpen(false);
                  setEditingPurchase(null);
                }}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Quick Upload from inside modal */}
            <div className="mt-4 flex items-center justify-between bg-slate-950/70 border border-slate-800 p-3 rounded-xl">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
                <span>Punya file Excel faktur supplier? Upload langsung untuk mengisi otomatis:</span>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 px-3 py-1.5 text-xs font-bold transition-all shrink-0"
              >
                <Upload className="h-3.5 w-3.5" />
                Pilih File Excel / CSV
              </button>
            </div>

            <div className="mt-4 space-y-4 flex-1">
              {/* Supplier Selection */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Pilih Supplier
                </label>
                <select
                  value={selectedSupplier}
                  onChange={(e) => setSelectedSupplier(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="">- Tanpa Supplier Tertentu -</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Product Search & Picker */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Cari &amp; Tambah Produk ke Daftar Restok
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Ketik nama atau kode produk..."
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={onOpenScanner}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 px-3 py-2 text-xs font-semibold text-amber-400 transition-colors shrink-0"
                  >
                    <Camera className="h-4 w-4" />
                    Scan
                  </button>
                </div>

                {productSearch && (
                  <div className="mt-2 max-h-52 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-2 divide-y divide-slate-850 shadow-lg">
                    {products
                      .filter(
                        (p) =>
                          p.name.toLowerCase().includes(productSearch.toLowerCase()) ||
                          p.sku.toLowerCase().includes(productSearch.toLowerCase()) ||
                          p.barcode?.toLowerCase().includes(productSearch.toLowerCase())
                      )
                      .slice(0, 30)
                      .map((p) => (
                        <div
                          key={p.id}
                          onClick={() => {
                            handleAddItem(p, 1);
                            setProductSearch('');
                          }}
                          className="py-2 px-2.5 flex items-center justify-between text-xs hover:bg-slate-800/80 rounded-lg cursor-pointer"
                        >
                          <div>
                            <span className="font-semibold text-white">{p.name}</span>
                            <span className="text-slate-400 ml-2">
                              Stok saat ini: <b className="text-amber-400 font-mono">{p.stock}</b> | Modal Aktif: {formatRupiah(getActiveFifoUnitCost(p))}
                            </span>
                          </div>
                          <span className="text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                            + Pilih
                          </span>
                        </div>
                      ))}

                    {/* Option to restock a brand new product directly */}
                    <div
                      onClick={() => {
                        const newId = 'new-' + Date.now();
                        const newName = productSearch.trim();
                        setPurchaseItems((prev) => [
                          ...prev,
                          {
                            productId: newId,
                            name: newName,
                            qty: 1,
                            buy: 0
                          }
                        ]);
                        setProductSearch('');
                      }}
                      className="py-2.5 px-2 flex items-center justify-between text-xs hover:bg-amber-950/40 text-amber-400 rounded-lg cursor-pointer font-medium border-t border-slate-800/80 mt-1"
                    >
                      <span>+ Tambah &quot;{productSearch}&quot; Sebagai Produk Baru Langsung</span>
                      <span className="bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded text-[11px] font-bold">
                        + Tambah Baru
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Items List (With DIRECT INPUT for QUANTITY & MODAL) */}
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 max-h-72 overflow-y-auto space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
                  <span>Daftar Barang Masuk ({purchaseItems.length} Produk)</span>
                  <span className="text-[11px] text-amber-400/90 font-normal">
                    *Ketik angka langsung pada kolom Jumlah
                  </span>
                </div>

                {purchaseItems.length === 0 ? (
                  <div className="py-8 text-center text-slate-500 text-xs">
                    Belum ada produk dipilih. Cari produk di atas atau klik <b>&quot;Upload File Restok&quot;</b>.
                  </div>
                ) : (
                  purchaseItems.map((item, idx) => {
                    const matchedProd = products.find(
                      (p) =>
                        p.id === item.productId ||
                        (p.name && item.name && p.name.trim().toLowerCase() === item.name.trim().toLowerCase())
                    );
                    const oldActiveCost = matchedProd ? getActiveFifoUnitCost(matchedProd) : 0;
                    const hasOldRemaining = !editingPurchase && matchedProd && matchedProd.stock > 0;
                    const costDiffersFromOld = hasOldRemaining && oldActiveCost !== item.buy;
                    const retailBelowNewCost =
                      Boolean(matchedProd && item.buy > 0 && matchedProd.retail < item.buy);
                    const grosirBelowNewCost =
                      Boolean(matchedProd && item.buy > 0 && matchedProd.grosir > 0 && matchedProd.grosir < item.buy);
                    const hasSellingPriceWarning = retailBelowNewCost || grosirBelowNewCost;

                    return (
                      <div
                        key={item.productId || idx}
                        className={`flex flex-col gap-2 text-xs bg-slate-900 p-2.5 rounded-xl border transition-all ${
                          hasSellingPriceWarning
                            ? 'border-red-500/60 bg-red-950/15'
                            : 'border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          {/* Name */}
                          <div className="flex-1 min-w-0">
                            <div className="font-semibold text-white truncate text-sm">{item.name}</div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              Subtotal: <span className="text-amber-400 font-bold">{formatRupiah(item.buy * item.qty)}</span>
                            </div>
                            {hasOldRemaining && matchedProd && (
                              <div className="text-[10.5px] text-slate-300 mt-0.5">
                                Sisa stok lama: <b className="text-amber-300">{matchedProd.stock} pcs</b> @{' '}
                                <b className="font-mono text-white">{formatRupiah(oldActiveCost)}</b>
                                {costDiffersFromOld
                                  ? ' (tetap tersimpan di batch FIFO lama)'
                                  : ''}
                              </div>
                            )}
                          </div>

                          {/* Controls: Qty Input & Buy Price */}
                          <div className="flex items-center gap-3">
                            {/* QUANTITY DIRECT INPUT (TYPEABLE / BLOCKABLE) */}
                            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
                              <button
                                type="button"
                                onClick={() => handleQtyChange(item.productId, -1)}
                                className="h-7 w-7 rounded-md bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm flex items-center justify-center shrink-0 border border-slate-700 active:scale-90 transition-transform"
                                title="Kurangi 1"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                min="1"
                                value={item.qty}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => {
                                  const val = parseInt(e.target.value, 10);
                                  handleSetExactQty(item.productId, isNaN(val) ? 1 : val);
                                }}
                                className="w-16 rounded-md border border-amber-500/60 bg-slate-900 px-1 py-1 text-center font-bold text-sm text-amber-300 focus:border-amber-400 focus:ring-1 focus:ring-amber-400 focus:outline-none"
                                title="Klik untuk langsung memblok dan mengetik jumlah (misal: 60)"
                              />
                              <button
                                type="button"
                                onClick={() => handleQtyChange(item.productId, 1)}
                                className="h-7 w-7 rounded-md bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm flex items-center justify-center shrink-0 border border-slate-700 active:scale-90 transition-transform"
                                title="Tambah 1"
                              >
                                +
                              </button>
                            </div>

                            {/* BUY PRICE DIRECT INPUT */}
                            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
                              <span className="text-slate-400 text-[11px] pl-1">Rp</span>
                              <input
                                type="number"
                                min="0"
                                value={item.buy}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) =>
                                  handleBuyPriceChange(item.productId, Number(e.target.value) || 0)
                                }
                                className={`w-24 rounded-md border bg-slate-900 px-1.5 py-1 text-right text-xs font-mono focus:outline-none ${
                                  hasSellingPriceWarning
                                    ? 'border-red-500 text-red-300 focus:border-red-400'
                                    : 'border-slate-700 text-white focus:border-amber-400'
                                }`}
                                title="Harga modal/beli batch baru"
                              />
                            </div>

                            {/* DELETE ROW BUTTON */}
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(item.productId)}
                              className="p-1.5 text-slate-500 hover:text-red-400 rounded-lg hover:bg-red-950/40 transition-colors"
                              title="Hapus baris ini"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        {hasSellingPriceWarning && matchedProd && (
                          <div className="flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-950/40 px-2.5 py-1.5 text-[11px] text-red-200">
                            <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0" />
                            <span>
                              <b>Peringatan:</b> Modal baru ({formatRupiah(item.buy)}) lebih tinggi dari harga jual saat ini
                              {retailBelowNewCost ? ` · Eceran ${formatRupiah(matchedProd.retail)}` : ''}
                              {grosirBelowNewCost ? ` · Grosir ${formatRupiah(matchedProd.grosir)}` : ''}. Tetap bisa disimpan.
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Note */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Catatan Pembelian (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Misal: Faktur #1042, Belanja grosir, diskon 5%"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between pt-4 border-t border-slate-800">
                <div>
                  <div className="text-xs text-slate-400">Total Biaya Restok</div>
                  <div className="text-xl font-black text-amber-400 font-mono">
                    {formatRupiah(purchaseTotal)}
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsModalOpen(false);
                      setEditingPurchase(null);
                    }}
                    className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleSavePurchase}
                    className="rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-2.5 text-xs font-bold text-slate-950 transition-all shadow-md active:scale-95 flex items-center gap-1.5"
                  >
                    <ShoppingCart className="h-4 w-4" />
                    {editingPurchase ? 'Perbarui Restok' : 'Simpan & Sinkronkan Restok'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
