import { useState, useMemo } from 'react';
import { Transaction, TransactionItem, Product } from '../types';
import { formatRupiah } from '../utils/storage';
import { calculateFifoCogsForQty, getActiveFifoUnitCost } from '../utils/fifoCost';
import {
  X,
  Save,
  Plus,
  Trash2,
  AlertTriangle,
  ShoppingBag,
  RotateCcw,
  Search,
  CheckCircle2,
  Info
} from 'lucide-react';

interface EditTransactionModalProps {
  transaction: Transaction | null;
  products: Product[];
  onSave: (originalTrx: Transaction, updatedTrx: Transaction) => void;
  onVoid: (trx: Transaction) => void;
  onClose: () => void;
}

export function EditTransactionModal({
  transaction,
  products,
  onSave,
  onVoid,
  onClose
}: EditTransactionModalProps) {
  if (!transaction) return null;
  return (
    <EditTransactionModalBody
      key={transaction.id}
      transaction={transaction}
      products={products}
      onSave={onSave}
      onVoid={onVoid}
      onClose={onClose}
    />
  );
}

interface EditTransactionModalBodyProps extends Omit<EditTransactionModalProps, 'transaction'> {
  transaction: Transaction;
}

function EditTransactionModalBody({
  transaction,
  products,
  onSave,
  onVoid,
  onClose
}: EditTransactionModalBodyProps) {
  const [customerName, setCustomerName] = useState(transaction.customerName || '');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'qris' | 'transfer' | 'card'>(
    transaction.paymentMethod || 'cash'
  );
  const [mode, setMode] = useState<'retail' | 'grosir'>(transaction.mode || 'retail');
  const [items, setItems] = useState<TransactionItem[]>(
    transaction.items.map((it) => ({ ...it }))
  );
  const [overallDiscount, setOverallDiscount] = useState<number>(transaction.discount || 0);
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Map products by name lowercase for cost & stock lookup
  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => {
      map.set(p.name.trim().toLowerCase(), p);
    });
    return map;
  }, [products]);

  // Stock Delta Analysis: calculates how inventory will change
  const stockDeltas = useMemo(() => {
    const origMap = new Map<string, number>();
    transaction.items.forEach((it) => {
      const key = it.name.trim().toLowerCase();
      origMap.set(key, (origMap.get(key) || 0) + it.qty);
    });

    const newMap = new Map<string, number>();
    items.forEach((it) => {
      const key = it.name.trim().toLowerCase();
      newMap.set(key, (newMap.get(key) || 0) + it.qty);
    });

    const deltas: { name: string; oldQty: number; newQty: number; delta: number; currentStock?: number }[] = [];
    const allNames = new Set([...Array.from(origMap.keys()), ...Array.from(newMap.keys())]);

    allNames.forEach((key) => {
      const oldQty = origMap.get(key) || 0;
      const newQty = newMap.get(key) || 0;
      const delta = oldQty - newQty; // positive = stock returns to inventory, negative = more deducted
      if (delta !== 0 || oldQty !== newQty) {
        const prod = productMap.get(key);
        deltas.push({
          name: prod?.name || key,
          oldQty,
          newQty,
          delta,
          currentStock: prod?.stock
        });
      }
    });

    return deltas;
  }, [transaction.items, items, productMap]);

  // Calculations (item.price already holds effective net unit price)
  const subtotal = useMemo(() => {
    return items.reduce((sum, it) => sum + it.qty * it.price, 0);
  }, [items]);

  const total = Math.max(0, subtotal - overallDiscount);

  const profit = useMemo(() => {
    return items.reduce((sum, it) => {
      const prod = productMap.get(it.name.trim().toLowerCase());
      if (it.cogs !== undefined && it.cogs >= 0 && transaction.items.some((orig) => orig.name === it.name && orig.qty === it.qty)) {
        return sum + (it.qty * it.price - it.cogs);
      }
      const { totalCost } = calculateFifoCogsForQty(prod, it.qty, it.price * 0.7);
      return sum + (it.qty * it.price - totalCost);
    }, 0) - overallDiscount;
  }, [items, overallDiscount, productMap, transaction.items]);

  const handleUpdateItemQty = (index: number, newQty: number) => {
    if (newQty <= 0) {
      handleRemoveItem(index);
      return;
    }
    const updated = [...items];
    updated[index].qty = newQty;
    setItems(updated);
  };

  const handleUpdateItemPrice = (index: number, newPrice: number) => {
    const updated = [...items];
    updated[index].price = Math.max(0, newPrice);
    setItems(updated);
  };

  const handleRemoveItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index));
  };

  const handleAddProduct = (prod: Product) => {
    const price = mode === 'grosir' ? prod.grosir : prod.retail;
    const existingIndex = items.findIndex(
      (it) => it.name.trim().toLowerCase() === prod.name.trim().toLowerCase()
    );

    if (existingIndex >= 0) {
      handleUpdateItemQty(existingIndex, items[existingIndex].qty + 1);
    } else {
      setItems([
        ...items,
        {
          productId: prod.id,
          name: prod.name,
          qty: 1,
          price,
          discount: 0
        }
      ]);
    }
    setErrorMsg(null);
    setIsAddingItem(false);
    setProductSearch('');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) {
      setErrorMsg('Transaksi harus memiliki minimal 1 item barang. Jika ingin menghapus seluruhnya, gunakan tombol Batalkan Transaksi (Void).');
      return;
    }
    setErrorMsg(null);

    const updatedTrx: Transaction = {
      ...transaction,
      customerName: customerName.trim() || undefined,
      paymentMethod,
      mode,
      items,
      subtotal,
      discount: overallDiscount,
      total,
      profit
    };

    onSave(transaction, updatedTrx);
    onClose();
  };

  const filteredCatalog = useMemo(() => {
    if (!productSearch.trim()) return products.slice(0, 8);
    const q = productSearch.toLowerCase();
    return products
      .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode.includes(q))
      .slice(0, 10);
  }, [products, productSearch]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl max-h-[95vh] flex flex-col animate-fade-in">
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <ShoppingBag className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                Edit Riwayat Transaksi: <span className="font-mono text-amber-400">{transaction.id}</span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Waktu: {new Date(transaction.date).toLocaleString('id-ID')} • Kasir: {transaction.cashier}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white transition-colors p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto my-3 pr-1 space-y-4">
          {/* Metadata Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-950 p-3.5 rounded-xl border border-slate-800 text-xs">
            <div>
              <label className="block text-slate-400 mb-1 font-medium">Nama Pelanggan</label>
              <input
                type="text"
                placeholder="Contoh: Bu Maria / Umum"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-white focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1 font-medium">Metode Pembayaran</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as any)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-white focus:border-amber-400 focus:outline-none"
              >
                <option value="cash">Tunai (Cash)</option>
                <option value="qris">QRIS</option>
                <option value="transfer">Transfer Bank</option>
                <option value="card">Debit / Kredit</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-400 mb-1 font-medium">Tipe Harga</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as any)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-white focus:border-amber-400 focus:outline-none"
              >
                <option value="retail">Eceran (Retail)</option>
                <option value="grosir">Grosir (Wholesale)</option>
              </select>
            </div>
          </div>

          {/* Items List Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white uppercase tracking-wider">
                Daftar Barang Transaksi ({items.length} macam)
              </span>
              <button
                type="button"
                onClick={() => setIsAddingItem(!isAddingItem)}
                className="flex items-center gap-1 text-xs text-amber-400 hover:text-amber-300 font-semibold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah Produk</span>
              </button>
            </div>

            {/* Product Selector Dropdown if triggered */}
            {isAddingItem && (
              <div className="p-3 rounded-xl border border-amber-500/30 bg-slate-950 space-y-2 animate-fade-in text-xs">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                  <input
                    type="text"
                    placeholder="Cari nama barang di katalog toko..."
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-8 pr-3 py-1.5 text-white focus:border-amber-400 focus:outline-none"
                    autoFocus
                  />
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-800 border border-slate-800 rounded-lg">
                  {filteredCatalog.map((prod) => (
                    <div
                      key={prod.id}
                      onClick={() => handleAddProduct(prod)}
                      className="p-2 hover:bg-slate-900 flex items-center justify-between cursor-pointer transition-colors text-xs"
                    >
                      <div>
                        <div className="font-bold text-white">{prod.name}</div>
                        <div className="text-[10px] text-slate-400">
                          Stok: {prod.stock} pcs • SKU: {prod.sku}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-emerald-400">
                          {formatRupiah(mode === 'grosir' ? prod.grosir : prod.retail)}
                        </div>
                        <span className="text-[10px] text-amber-400 font-semibold">+ Tambahkan</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Items Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 text-[10.5px]">
                  <tr>
                    <th className="py-2 px-3">Nama Produk</th>
                    <th className="py-2 px-3 text-center w-28">Kuantitas</th>
                    <th className="py-2 px-3 text-right w-28">Harga Satuan</th>
                    <th className="py-2 px-3 text-right w-28">Subtotal</th>
                    <th className="py-2 px-2 text-center w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-200">
                  {items.map((item, idx) => {
                    const matchedProd = productMap.get(item.name.trim().toLowerCase());
                    const activeCost = matchedProd ? getActiveFifoUnitCost(matchedProd) : 0;
                    const isBelowCost = activeCost > 0 && item.price < activeCost;
                    return (
                      <tr key={idx} className={isBelowCost ? 'bg-red-950/20' : 'hover:bg-slate-850/50'}>
                        <td className="py-2 px-3 font-semibold text-white">
                          <div>{item.name}</div>
                          {item.note && (
                            <div className="text-[10px] text-slate-400 font-normal italic">
                              {item.note}
                            </div>
                          )}
                          {isBelowCost && (
                            <div className="text-[10px] text-red-400 font-semibold mt-0.5">
                              Peringatan: Harga &lt; modal FIFO ({formatRupiah(activeCost)})
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <div className="inline-flex items-center border border-slate-700 rounded-lg bg-slate-900 overflow-hidden">
                            <button
                              type="button"
                              onClick={() => handleUpdateItemQty(idx, item.qty - 1)}
                              className="px-2 py-0.5 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min="1"
                              value={item.qty}
                              onChange={(e) => handleUpdateItemQty(idx, parseInt(e.target.value) || 1)}
                              className="w-10 text-center bg-transparent text-white font-mono font-bold focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleUpdateItemQty(idx, item.qty + 1)}
                              className="px-2 py-0.5 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            value={item.price}
                            onChange={(e) => handleUpdateItemPrice(idx, parseInt(e.target.value) || 0)}
                            className={`w-24 text-right rounded border px-2 py-1 font-mono text-xs focus:outline-none ${
                              isBelowCost
                                ? 'border-red-500 bg-red-950/40 text-red-300 focus:border-red-400'
                                : 'border-slate-700 bg-slate-900 text-white focus:border-amber-400'
                            }`}
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-emerald-400">
                          {formatRupiah(item.qty * item.price)}
                        </td>
                        <td className="py-2 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            className="text-slate-500 hover:text-red-400 transition-colors p-1 cursor-pointer"
                            title="Hapus item dari nota"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Stock Auto-Adjustment Preview */}
          {stockDeltas.length > 0 && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-3 space-y-1.5 text-xs">
              <div className="font-bold text-sky-400 flex items-center gap-1.5">
                <Info className="h-4 w-4" />
                Penyesuaian Stok Otomatis ke Gudang / Rak:
              </div>
              <ul className="space-y-1 text-slate-300 pl-5 list-disc text-[11px]">
                {stockDeltas.map((d, i) => (
                  <li key={i}>
                    <b>{d.name}</b>: Qty {d.oldQty} &rarr; {d.newQty}{' '}
                    {d.delta > 0 ? (
                      <span className="text-emerald-400 font-bold">
                        (+{d.delta} pcs akan dikembalikan ke stok gudang)
                      </span>
                    ) : (
                      <span className="text-amber-400 font-bold">
                        ({d.delta} pcs akan dipotong tambahan dari stok)
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Discount & Totals */}
          <div className="flex flex-col sm:flex-row justify-between items-start gap-4 p-3.5 bg-slate-950 rounded-xl border border-slate-800 text-xs">
            <div className="space-y-1 w-full sm:w-60">
              <label className="block text-slate-400 font-medium">Diskon Tambahan Nota (Rp)</label>
              <input
                type="number"
                min="0"
                value={overallDiscount}
                onChange={(e) => setOverallDiscount(parseInt(e.target.value) || 0)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-white focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="w-full sm:w-64 space-y-1 text-right">
              <div className="flex justify-between text-slate-400">
                <span>Subtotal:</span>
                <span className="font-mono text-white">{formatRupiah(subtotal)}</span>
              </div>
              {overallDiscount > 0 && (
                <div className="flex justify-between text-red-400">
                  <span>Diskon:</span>
                  <span className="font-mono">-{formatRupiah(overallDiscount)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-black text-amber-400 pt-1 border-t border-slate-800">
                <span>Total Akhir:</span>
                <span className="font-mono">{formatRupiah(total)}</span>
              </div>
            </div>
          </div>

          {/* Danger Zone: Void Transaction */}
          <div className="pt-2 border-t border-slate-800/80">
            {!confirmVoid ? (
              <button
                type="button"
                onClick={() => setConfirmVoid(true)}
                className="text-xs text-rose-400 hover:text-rose-300 font-semibold underline underline-offset-2 cursor-pointer flex items-center gap-1"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Batalkan &amp; Hapus Transaksi Ini (Void &amp; Kembalikan Semua Stok)</span>
              </button>
            ) : (
              <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-950/30 space-y-2 text-xs">
                <div className="font-bold text-rose-300 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4" />
                  Konfirmasi Pembatalan Transaksi:
                </div>
                <p className="text-slate-300 text-[11px] leading-relaxed">
                  Semua barang sebanyak <b>{transaction.items.reduce((s, i) => s + i.qty, 0)} pcs</b> akan otomatis dikembalikan ke stok gudang, dan transaksi ini akan dihapus dari laporan omzet.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onVoid(transaction);
                      onClose();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs cursor-pointer active:scale-95 transition-colors"
                  >
                    Ya, Batalkan Transaksi Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmVoid(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-750 text-slate-300 text-xs cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-950/40 text-rose-300 text-xs">
              {errorMsg}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 text-slate-300 text-xs font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-all shadow-md active:scale-95 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>Simpan &amp; Sesuaikan Stok</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
