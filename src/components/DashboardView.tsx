import { useState, useMemo } from 'react';
import { Product, Transaction, Expense } from '../types';
import { formatRupiah, getLocalDateKey } from '../utils/storage';
import {
  TrendingUp,
  DollarSign,
  ShoppingCart,
  AlertTriangle,
  Package,
  Calendar,
  ArrowRight,
  Database,
  BarChart3,
  Sparkles,
  ArrowUpRight,
  Wallet,
  ArrowDownRight
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';

interface DashboardViewProps {
  products: Product[];
  transactions: Transaction[];
  expenses?: Expense[];
  onNavigate: (page: string) => void;
}

export function DashboardView({ products, transactions, expenses = [], onNavigate }: DashboardViewProps) {
  const [chartMetric, setChartMetric] = useState<'revenue' | 'profit'>('revenue');

  const today = getLocalDateKey();
  
  const { omzetToday, labaToday, trxCount, expensesToday, labaBersihToday } = useMemo(() => {
    const todayTrx = transactions.filter((t) => getLocalDateKey(t.date) === today);
    const rev = todayTrx.reduce((sum, t) => sum + t.total, 0);
    const prof = todayTrx.reduce((sum, t) => sum + t.profit, 0);
    const expToday = expenses.filter((e) => getLocalDateKey(e.date) === today).reduce((sum, e) => sum + e.amount, 0);
    return {
      omzetToday: rev,
      labaToday: prof,
      trxCount: todayTrx.length,
      expensesToday: expToday,
      labaBersihToday: prof - expToday
    };
  }, [transactions, expenses, today]);

  // Calculation based on dynamic MIN_STOCK (Memoized)
  const { lowStockProducts, lowStockCount, totalInventoryValue, totalUnitsInStock } = useMemo(() => {
    const low = products.filter((p) => p.stock <= (p.minStock ?? 5));
    const invVal = products.reduce((sum, p) => sum + p.stock * p.buy, 0);
    const units = products.reduce((sum, p) => sum + p.stock, 0);
    return {
      lowStockProducts: low,
      lowStockCount: low.length,
      totalInventoryValue: invVal,
      totalUnitsInStock: units
    };
  }, [products]);


  // 7 Days Chart Data calculation using recharts
  const chartData = useMemo(() => {
    const list = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = getLocalDateKey(d);

      const dayTrxs = transactions.filter((t) => getLocalDateKey(t.date) === dateStr);
      const dayRevenue = dayTrxs.reduce((sum, t) => sum + t.total, 0);
      const dayProfit = dayTrxs.reduce((sum, t) => sum + t.profit, 0);

      const dayLabel = d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' });
      const shortDay = d.toLocaleDateString('id-ID', { weekday: 'short' });

      list.push({
        date: dateStr,
        dayLabel,
        shortDay,
        revenue: dayRevenue,
        profit: dayProfit,
        orders: dayTrxs.length
      });
    }
    return list;
  }, [transactions]);

  const total7DaysRevenue = chartData.reduce((sum, d) => sum + d.revenue, 0);
  const total7DaysProfit = chartData.reduce((sum, d) => sum + d.profit, 0);
  const avgDailyRevenue = Math.round(total7DaysRevenue / 7);

  // Custom Recharts Tooltip
  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="rounded-xl border border-slate-700 bg-slate-900/95 p-3 shadow-xl backdrop-blur-md text-xs space-y-1">
          <div className="font-bold text-slate-300 border-b border-slate-800 pb-1">
            {data.dayLabel}
          </div>
          <div className="flex items-center justify-between gap-4 text-emerald-400 font-black">
            <span>Omzet Penjualan:</span>
            <span>{formatRupiah(data.revenue)}</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-amber-400 font-bold">
            <span>Estimasi Laba:</span>
            <span>{formatRupiah(data.profit)}</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-slate-400 text-[11px] pt-0.5">
            <span>Jumlah Struk:</span>
            <span className="font-mono text-white">{data.orders} transaksi</span>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6">
      {/* Low Stock Notification Banner */}
      {lowStockCount > 0 && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-4 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-500/20 text-rose-400">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div>
                <div className="font-bold text-rose-300 text-sm">
                  ⚠️ {lowStockCount} Produk Berada di Bawah Batas "Stok Min"
                </div>
                <div className="text-xs text-slate-300 mt-1">
                  Produk perlu segera di-restock:{' '}
                  {lowStockProducts
                    .slice(0, 5)
                    .map((p) => `${p.name} (Sisa: ${p.stock}, Min: ${p.minStock})`)
                    .join(', ')}
                  {lowStockProducts.length > 5 && ` dan ${lowStockProducts.length - 5} lainnya`}.
                </div>
              </div>
            </div>
            <button
              onClick={() => onNavigate('products')}
              className="flex items-center gap-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-bold px-3.5 py-2 transition-all active:scale-95 shrink-0"
            >
              Lihat di Tabel Produk
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main KPI Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Omzet Hari Ini</span>
            <DollarSign className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-emerald-400 mt-2">
            {formatRupiah(omzetToday)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Total penerimaan kasir hari ini
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Laba Kotor Hari Ini</span>
            <TrendingUp className="h-4 w-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black text-amber-400 mt-2">
            {formatRupiah(labaToday)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between">
            {expensesToday > 0 ? (
              <>
                <span>Biaya: <b className="text-rose-400">-{formatRupiah(expensesToday)}</b></span>
                <span>Bersih: <b className="text-emerald-400">{formatRupiah(labaBersihToday)}</b></span>
              </>
            ) : (
              <span>Selisih harga jual - modal</span>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Transaksi Hari Ini</span>
            <ShoppingCart className="h-4 w-4 text-sky-400" />
          </div>
          <div className="text-2xl font-black text-white mt-2">
            {trxCount} <span className="text-sm font-normal text-slate-400">struk</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Jumlah nota selesai di kasir
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Stok Menipis (&le; Min)</span>
            <AlertTriangle className="h-4 w-4 text-rose-400" />
          </div>
          <div
            className={`text-2xl font-black mt-2 ${
              lowStockCount > 0 ? 'text-rose-400' : 'text-slate-300'
            }`}
          >
            {lowStockCount} <span className="text-sm font-normal text-slate-400">item</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Sesuai kriteria Stok Min produk
          </div>
        </div>
      </div>

      {/* 7-DAY REVENUE & PROFIT VISUAL ANALYTICS CHART (USING RECHARTS) */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-amber-400" />
              Grafik Omzet Transaksi 7 Hari Terakhir
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Tren pendapatan kasir harian untuk analisis visual performa penjualan toko
            </p>
          </div>

          {/* Metric Selector & 7-Day Total Badge */}
          <div className="flex items-center gap-2">
            <div className="flex rounded-xl bg-slate-950 p-1 border border-slate-800">
              <button
                onClick={() => setChartMetric('revenue')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                  chartMetric === 'revenue'
                    ? 'bg-emerald-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Omzet
              </button>
              <button
                onClick={() => setChartMetric('profit')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                  chartMetric === 'profit'
                    ? 'bg-amber-400 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Laba
              </button>
            </div>

            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-800/80 border border-slate-700/80 text-xs">
              <span className="text-slate-400">Total 7 Hari:</span>
              <span className="font-extrabold text-white">
                {formatRupiah(chartMetric === 'revenue' ? total7DaysRevenue : total7DaysProfit)}
              </span>
            </div>
          </div>
        </div>

        {/* Recharts Area Chart Container */}
        <div className="h-64 sm:h-72 w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="revenueGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="profitGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.0} />
                </linearGradient>
              </defs>

              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} />

              <XAxis
                dataKey="shortDay"
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                axisLine={{ stroke: '#334155' }}
                tickLine={false}
              />

              <YAxis
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(value) => {
                  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}jt`;
                  if (value >= 1000) return `${(value / 1000).toFixed(0)}rb`;
                  return value;
                }}
              />

              <Tooltip content={<CustomTooltip />} />

              <Area
                type="monotone"
                dataKey={chartMetric}
                stroke={chartMetric === 'revenue' ? '#10b981' : '#f59e0b'}
                strokeWidth={3}
                fillOpacity={1}
                fill={chartMetric === 'revenue' ? 'url(#revenueGradient)' : 'url(#profitGradient)'}
                dot={{
                  r: 4,
                  fill: chartMetric === 'revenue' ? '#10b981' : '#f59e0b',
                  strokeWidth: 2,
                  stroke: '#0f172a'
                }}
                activeDot={{
                  r: 6,
                  fill: chartMetric === 'revenue' ? '#34d399' : '#fbbf24',
                  stroke: '#ffffff',
                  strokeWidth: 2
                }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Small Bottom Legend & Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-800 text-xs">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shrink-0"></span>
            <span className="text-slate-400">Total Omzet (7 Hari):</span>
            <span className="font-extrabold text-emerald-400 font-mono">
              {formatRupiah(total7DaysRevenue)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shrink-0"></span>
            <span className="text-slate-400">Rata-rata / Hari:</span>
            <span className="font-extrabold text-amber-300 font-mono">
              {formatRupiah(avgDailyRevenue)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-400 shrink-0"></span>
            <span className="text-slate-400">Total Laba (7 Hari):</span>
            <span className="font-extrabold text-sky-300 font-mono">
              {formatRupiah(total7DaysProfit)}
            </span>
          </div>
        </div>
      </div>

      {/* Inventory & Units Overview */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-400">Nilai Persediaan (Stok &times; Modal) — Realtime</div>
            <div className="text-xl font-extrabold text-white mt-1">
              {formatRupiah(totalInventoryValue)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Total modal aset barang dagangan di etalase/gudang
            </div>
          </div>
          <div className="h-12 w-12 rounded-xl bg-slate-800 flex items-center justify-center text-amber-400">
            <Package className="h-6 w-6" />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-400">Total Unit Stok Tersedia</div>
            <div className="text-xl font-extrabold text-white mt-1">
              {totalUnitsInStock.toLocaleString('id-ID')}{' '}
              <span className="text-sm text-slate-400 font-normal">pcs</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Dari {products.length} macam produk terdaftar
            </div>
          </div>
          <div className="h-12 w-12 rounded-xl bg-slate-800 flex items-center justify-center text-sky-400">
            <Calendar className="h-6 w-6" />
          </div>
        </div>
      </div>

      {/* Quick Nav Shortcut to Supabase Guide */}
      <div className="rounded-xl border border-amber-500/20 bg-slate-900/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/30">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-white">Hubungkan Semua Perangkat ke Cloud Supabase</div>
            <div className="text-xs text-slate-400">
              Skrip SQL lengkap dengan aktivasi realtime multi-device untuk PC 1, PC 2, PC 3 &amp; HP Android.
            </div>
          </div>
        </div>
        <button
          onClick={() => onNavigate('cloud')}
          className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 px-4 py-2 text-xs font-semibold text-amber-300 transition-colors shrink-0"
        >
          Buka Panduan Supabase
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Recent Transactions Table */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm">
        <h3 className="text-sm font-bold text-white mb-3">Transaksi Kasir Terbaru</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Waktu</th>
                <th className="py-2.5 px-3">Kasir</th>
                <th className="py-2.5 px-3">Item</th>
                <th className="py-2.5 px-3">Mode</th>
                <th className="py-2.5 px-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-300">
              {transactions
                .slice(-6)
                .reverse()
                .map((t) => (
                  <tr key={t.id} className="hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-mono text-slate-400">
                      {new Date(t.date).toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </td>
                    <td className="py-2.5 px-3">{t.cashier}</td>
                    <td className="py-2.5 px-3 text-slate-400">{t.items.length} macam barang</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          t.mode === 'grosir'
                            ? 'bg-amber-400/15 text-amber-300'
                            : 'bg-sky-400/15 text-sky-300'
                        }`}
                      >
                        {t.mode}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-white">
                      {formatRupiah(t.total)}
                    </td>
                  </tr>
                ))}
              {transactions.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    Belum ada transaksi tercatat.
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
