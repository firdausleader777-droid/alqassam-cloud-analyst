import { useState, useMemo } from 'react';
import { Transaction, Expense, User } from '../types';
import { formatRupiah, getLocalDateKey } from '../utils/storage';
import {
  FileText,
  TrendingUp,
  Calendar,
  ShoppingBag,
  Wallet,
  ArrowDownRight,
  DollarSign,
  RefreshCw,
  CheckCircle2,
  Cloud,
  Printer,
  Edit3,
  Trash2,
  Search
} from 'lucide-react';

interface ReportsViewProps {
  transactions: Transaction[];
  expenses?: Expense[];
  isCloudConnected?: boolean;
  currentUser?: User;
  onFetchRangeFromCloud?: (from: string, to: string) => Promise<number>;
  onReprintThermal?: (trx: Transaction) => void;
  onPrintA4?: (trx: Transaction) => void;
  onEditTransaction?: (trx: Transaction) => void;
  onVoidTransaction?: (trx: Transaction) => void;
}

export function ReportsView({
  transactions,
  expenses = [],
  isCloudConnected = false,
  currentUser,
  onFetchRangeFromCloud,
  onReprintThermal,
  onPrintA4,
  onEditTransaction,
  onVoidTransaction
}: ReportsViewProps) {
  const today = getLocalDateKey();
  const sixDaysAgo = getLocalDateKey(new Date(Date.now() - 6 * 86400000));

  const [dateFrom, setDateFrom] = useState(sixDaysAgo);
  const [dateTo, setDateTo] = useState(today);
  const [deviceFilter, setDeviceFilter] = useState('all');
  const [searchTrxQuery, setSearchTrxQuery] = useState('');
  const [isFetchingCloud, setIsFetchingCloud] = useState(false);
  const [cloudFeedback, setCloudFeedback] = useState<string | null>(null);

  // Available devices in transactions
  const uniqueDevices = useMemo(() => {
    return Array.from(
      new Set(transactions.map((t) => t.deviceName || t.deviceId || 'PC Kasir 1 (Utama)'))
    );
  }, [transactions]);

  const filteredTrx = useMemo(() => {
    const q = searchTrxQuery.trim().toLowerCase();
    return transactions.filter((t) => {
      const d = getLocalDateKey(t.date);
      const matchDate = d >= dateFrom && d <= dateTo;
      const dev = t.deviceName || t.deviceId || 'PC Kasir 1 (Utama)';
      const matchDevice = deviceFilter === 'all' || dev === deviceFilter;
      if (!matchDate || !matchDevice) return false;

      if (!q) return true;
      const matchId = t.id.toLowerCase().includes(q);
      const matchCashier = t.cashier.toLowerCase().includes(q);
      const matchCustomer = t.customerName ? t.customerName.toLowerCase().includes(q) : false;
      const matchItems = t.items.some((i) => i.name.toLowerCase().includes(q));
      return matchId || matchCashier || matchCustomer || matchItems;
    });
  }, [transactions, dateFrom, dateTo, deviceFilter, searchTrxQuery]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      const d = getLocalDateKey(e.date);
      return d >= dateFrom && d <= dateTo;
    });
  }, [expenses, dateFrom, dateTo]);

  const totalOmzet = useMemo(() => filteredTrx.reduce((sum, t) => sum + t.total, 0), [filteredTrx]);
  const totalLaba = useMemo(() => filteredTrx.reduce((sum, t) => sum + t.profit, 0), [filteredTrx]);
  const totalExpenses = useMemo(() => filteredExpenses.reduce((sum, e) => sum + e.amount, 0), [filteredExpenses]);
  const labaBersih = totalLaba - totalExpenses;
  const totalTransactions = filteredTrx.length;
  const avgPerTrx = totalTransactions ? totalOmzet / totalTransactions : 0;


  // Best selling products
  const productCountMap: Record<string, { qty: number; revenue: number }> = {};
  filteredTrx.forEach((t) => {
    t.items.forEach((item) => {
      if (!productCountMap[item.name]) {
        productCountMap[item.name] = { qty: 0, revenue: 0 };
      }
      productCountMap[item.name].qty += item.qty;
      productCountMap[item.name].revenue += item.price * item.qty;
    });
  });

  const topProducts = Object.entries(productCountMap)
    .sort((a, b) => b[1].qty - a[1].qty)
    .slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Date Filter Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Dari Tanggal
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Sampai Tanggal
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Filter Perangkat Kasir
              </label>
              <select
                value={deviceFilter}
                onChange={(e) => setDeviceFilter(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              >
                <option value="all">Semua Perangkat ({transactions.length} Trx)</option>
                {uniqueDevices.map((dev) => (
                  <option key={dev} value={dev}>
                    {dev}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                setDateFrom(today);
                setDateTo(today);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-750 text-xs text-slate-300 font-medium cursor-pointer transition-colors"
            >
              Hari Ini
            </button>
            <button
              onClick={() => {
                const startMonth = new Date();
                startMonth.setDate(1);
                setDateFrom(getLocalDateKey(startMonth));
                setDateTo(today);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-750 text-xs text-slate-300 font-medium cursor-pointer transition-colors"
            >
              Bulan Ini
            </button>
            {isCloudConnected && onFetchRangeFromCloud && (
              <button
                type="button"
                onClick={async () => {
                  setIsFetchingCloud(true);
                  setCloudFeedback(null);
                  try {
                    const count = await onFetchRangeFromCloud(dateFrom, dateTo);
                    setCloudFeedback(`✅ Berhasil menyinkronkan ${count} transaksi untuk rentang ini dari Cloud Supabase`);
                    setTimeout(() => setCloudFeedback(null), 5000);
                  } catch {
                    setCloudFeedback('❌ Gagal menarik data dari Cloud Supabase');
                    setTimeout(() => setCloudFeedback(null), 5000);
                  } finally {
                    setIsFetchingCloud(false);
                  }
                }}
                disabled={isFetchingCloud}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-xs text-amber-300 font-bold transition-all shadow-xs cursor-pointer disabled:opacity-50"
                title="Tarik seluruh data transaksi untuk rentang tanggal ini langsung dari Cloud Supabase"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isFetchingCloud ? 'animate-spin' : ''}`} />
                <span>{isFetchingCloud ? 'Menarik Cloud...' : 'Tarik dari Cloud'}</span>
              </button>
            )}
          </div>
        </div>

        {cloudFeedback && (
          <div className="mt-3 p-2.5 rounded-xl border border-slate-800 bg-slate-950 text-xs flex items-center gap-2 text-slate-200 animate-fade-in">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{cloudFeedback}</span>
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="text-xs text-slate-400">Total Omzet Penjualan</div>
          <div className="text-2xl font-black text-emerald-400 mt-2">
            {formatRupiah(totalOmzet)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {totalTransactions} nota transaksi
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="text-xs text-slate-400">Laba Kotor Penjualan</div>
          <div className="text-2xl font-black text-amber-400 mt-2">
            {formatRupiah(totalLaba)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Sebelum potongan operasional
          </div>
        </div>

        <div className="rounded-2xl border border-rose-500/20 bg-rose-950/15 p-5">
          <div className="text-xs text-rose-300 font-semibold flex items-center justify-between">
            <span>Biaya Operasional</span>
            <ArrowDownRight className="h-3.5 w-3.5 text-rose-400" />
          </div>
          <div className="text-2xl font-black text-rose-400 mt-2">
            {formatRupiah(totalExpenses)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {filteredExpenses.length} pos pengeluaran
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-5 shadow-lg shadow-emerald-950/20">
          <div className="text-xs text-emerald-300 font-bold flex items-center justify-between">
            <span>Laba Bersih Toko (Net)</span>
            <DollarSign className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <div className={`text-2xl font-black mt-2 ${labaBersih >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {formatRupiah(labaBersih)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Laba Kotor - Biaya Operasional
          </div>
        </div>
      </div>


      {/* Best Selling Products */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm">
        <h3 className="text-sm font-bold text-white mb-3 flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-amber-400" />
          Produk Terlaris pada Periode Ini
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Nama Produk</th>
                <th className="py-2.5 px-3 text-center">Unit Terjual</th>
                <th className="py-2.5 px-3 text-right">Total Nilai Penjualan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-300">
              {topProducts.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-slate-500">
                    Tidak ada transaksi pada rentang tanggal ini.
                  </td>
                </tr>
              ) : (
                topProducts.map(([name, data], idx) => (
                  <tr key={idx} className="hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-medium text-white">{name}</td>
                    <td className="py-2.5 px-3 text-center font-bold text-amber-400">
                      {data.qty} pcs
                    </td>
                    <td className="py-2.5 px-3 text-right font-medium text-emerald-400">
                      {formatRupiah(data.revenue)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Transactions History */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-bold text-white">Rincian Semua Nota Transaksi</h3>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-mono">
              {filteredTrx.length} Nota
            </span>
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              placeholder="Cari No Nota, kasir, barang..."
              value={searchTrxQuery}
              onChange={(e) => setSearchTrxQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
            {searchTrxQuery && (
              <button
                type="button"
                onClick={() => setSearchTrxQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white text-xs"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3">ID &amp; Waktu</th>
                <th className="py-2.5 px-3">Kasir &amp; Pelanggan</th>
                <th className="py-2.5 px-3">Mode</th>
                <th className="py-2.5 px-3">Item Terjual</th>
                <th className="py-2.5 px-3 text-right">Diskon</th>
                <th className="py-2.5 px-3 text-right">Total Belanja</th>
                <th className="py-2.5 px-3 text-right">Laba</th>
                <th className="py-2.5 px-3 text-center">Cetak &amp; Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-300">
              {filteredTrx.slice().reverse().map((t) => (
                <tr key={t.id} className="hover:bg-slate-800/40">
                  <td className="py-2.5 px-3 font-mono text-slate-400">
                    <div>{new Date(t.date).toLocaleString('id-ID')}</div>
                    <div className="text-[10px] text-slate-500">{t.id}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-white">{t.cashier}</div>
                    {t.customerName && (
                      <div className="text-[11px] text-sky-300">
                        Plg: {t.customerName}
                      </div>
                    )}
                    <div className="text-[10px] text-amber-400 font-mono">
                      {t.deviceName || t.deviceId || 'PC Kasir 1 (Utama)'}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      t.mode === 'grosir'
                        ? 'bg-amber-400/15 text-amber-300'
                        : 'bg-sky-400/15 text-sky-300'
                    }`}>
                      {t.mode}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-300 max-w-xs truncate" title={t.items.map((i) => `${i.name} (x${i.qty})`).join(', ')}>
                    <span className="font-semibold text-amber-300 mr-1">({t.items.reduce((s, i) => s + i.qty, 0)} item)</span>
                    {t.items.map((i) => `${i.name} (x${i.qty})`).join(', ')}
                  </td>
                  <td className="py-2.5 px-3 text-right text-red-400">
                    {t.discount ? `-${formatRupiah(t.discount)}` : '-'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold text-white">
                    {formatRupiah(t.total)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-medium text-emerald-400">
                    {formatRupiah(t.profit)}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center justify-center gap-1.5">
                      {/* Thermal Receipt Reprint */}
                      {onReprintThermal && (
                        <button
                          type="button"
                          onClick={() => onReprintThermal(t)}
                          title="Cetak Ulang Struk Thermal"
                          className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium transition cursor-pointer border border-slate-700 hover:border-slate-600"
                        >
                          <Printer className="w-3 h-3 text-sky-400" />
                          <span>Thermal</span>
                        </button>
                      )}

                      {/* A4 Grocery Invoice / PDF Print */}
                      {onPrintA4 && (
                        <button
                          type="button"
                          onClick={() => onPrintA4(t)}
                          title="Cetak Nota A4 / PDF Back Office (Cocok untuk belanja > 100 item tanpa putus)"
                          className="flex items-center gap-1 px-2 py-1 rounded bg-emerald-950/60 hover:bg-emerald-900/80 text-emerald-300 text-[11px] font-semibold transition cursor-pointer border border-emerald-500/30 hover:border-emerald-500/50"
                        >
                          <FileText className="w-3 h-3 text-emerald-400" />
                          <span>A4 Nota</span>
                        </button>
                      )}

                      {/* Admin Edit Transaction */}
                      {currentUser?.role === 'admin' && onEditTransaction && (
                        <button
                          type="button"
                          onClick={() => onEditTransaction(t)}
                          title="Edit Nota & Sesuaikan Stok Otomatis"
                          className="p-1 rounded bg-slate-800 hover:bg-amber-500/20 text-slate-300 hover:text-amber-300 text-[11px] transition cursor-pointer border border-slate-700 hover:border-amber-500/40"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {/* Admin Void Transaction */}
                      {currentUser?.role === 'admin' && onVoidTransaction && (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Yakin batalkan (void) nota transaksi ${t.id}? Seluruh stok produk akan dikembalikan.`)) {
                              onVoidTransaction(t);
                            }
                          }}
                          title="Batalkan (Void) Nota & Kembalikan Stok"
                          className="p-1 rounded bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 text-[11px] transition cursor-pointer border border-slate-700 hover:border-rose-500/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filteredTrx.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Tidak ada data transaksi yang cocok dengan kriteria pencarian.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
