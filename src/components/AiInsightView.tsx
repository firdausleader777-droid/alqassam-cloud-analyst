import { useState, useMemo } from 'react';
import { Product, Transaction, Supplier } from '../types';
import { formatRupiah } from '../utils/storage';
import {
  Sparkles,
  AlertTriangle,
  TrendingUp,
  Zap,
  ArrowRight,
  Flame,
  Clock,
  Package,
  Layers,
  Filter,
  Search,
  ShoppingCart,
  DollarSign,
  TrendingDown,
  AlertCircle,
  HelpCircle,
  CheckCircle2,
  Calendar,
  Phone,
  BarChart3
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell
} from 'recharts';

interface AiInsightViewProps {
  products: Product[];
  transactions: Transaction[];
  onNavigate?: (page: string) => void;
  suppliers?: Supplier[];
}

type TimeframeOption = 7 | 14 | 30 | 'all';
type VelocityFilter = 'all' | 'fast' | 'critical' | 'slow' | 'dead';
type ChartMode = 'fast' | 'slow' | 'categories';

interface ProductVelocityMetrics {
  id: string;
  name: string;
  category: string;
  sku: string;
  stock: number;
  minStock: number;
  buy: number;
  retail: number;
  supplierId: string;
  supplierName?: string;
  supplierContact?: string;
  soldQty: number;
  soldRevenue: number;
  soldProfit: number;
  dailyVelocity: number;
  daysUntilEmpty: number;
  capitalTiedUp: number;
  turnoverRank: number;
  classification: 'fast' | 'moderate' | 'slow' | 'dead';
  isCritical: boolean;
  abcClass: 'A' | 'B' | 'C';
}

export function AiInsightView({
  products,
  transactions,
  onNavigate,
  suppliers = []
}: AiInsightViewProps) {
  const [timeframe, setTimeframe] = useState<TimeframeOption>(7);
  const [velocityFilter, setVelocityFilter] = useState<VelocityFilter>('all');
  const [chartMode, setChartMode] = useState<ChartMode>('fast');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  // Supplier Lookup Map
  const supplierMap = useMemo(() => {
    const map = new Map<string, Supplier>();
    suppliers.forEach((s) => map.set(s.id, s));
    return map;
  }, [suppliers]);

  // Categories list
  const categories = useMemo(() => {
    return Array.from(new Set(products.map((p) => p.category || 'Umum'))).sort();
  }, [products]);

  // 1. Timeframe Filtering & Effective Days
  const { filteredTransactions, effectiveDays } = useMemo(() => {
    const now = Date.now();
    if (timeframe === 'all') {
      const earliest = transactions.length > 0
        ? new Date(transactions[transactions.length - 1].date).getTime()
        : now;
      const days = Math.max(1, Math.ceil((now - earliest) / (1000 * 60 * 60 * 24)));
      return { filteredTransactions: transactions, effectiveDays: days };
    }

    const cutoff = now - timeframe * 24 * 60 * 60 * 1000;
    const list = transactions.filter((t) => new Date(t.date).getTime() >= cutoff);
    return { filteredTransactions: list, effectiveDays: timeframe };
  }, [transactions, timeframe]);

  // 2. Comprehensive Product Velocity Computation
  const velocityData = useMemo(() => {
    // Aggregate sales per product name
    const soldQtyMap: Record<string, number> = {};
    const soldRevMap: Record<string, number> = {};
    const soldProfMap: Record<string, number> = {};

    filteredTransactions.forEach((trx) => {
      trx.items.forEach((item) => {
        const key = item.name.trim().toLowerCase();
        soldQtyMap[key] = (soldQtyMap[key] || 0) + item.qty;
        const rev = item.qty * (item.price - (item.discount || 0));
        soldRevMap[key] = (soldRevMap[key] || 0) + rev;
      });
    });

    // Build metric records
    const list: ProductVelocityMetrics[] = products.map((prod) => {
      const key = prod.name.trim().toLowerCase();
      const soldQty = soldQtyMap[key] || 0;
      const soldRevenue = soldRevMap[key] || 0;
      const soldProfit = soldRevenue - soldQty * prod.buy;
      const dailyVelocity = effectiveDays > 0 ? soldQty / effectiveDays : 0;
      const daysUntilEmpty =
        dailyVelocity > 0 ? Math.round((prod.stock / dailyVelocity) * 10) / 10 : prod.stock > 0 ? 999 : 0;
      const capitalTiedUp = prod.stock * prod.buy;
      const supplier = prod.supplierId ? supplierMap.get(prod.supplierId) : undefined;

      // Velocity classification threshold
      let classification: 'fast' | 'moderate' | 'slow' | 'dead';
      if (soldQty === 0) {
        classification = prod.stock > 0 ? 'dead' : 'slow';
      } else if (soldQty >= Math.max(3, effectiveDays * 0.5) || dailyVelocity >= 1.0) {
        classification = 'fast';
      } else if (dailyVelocity >= 0.2 || soldQty >= 2) {
        classification = 'moderate';
      } else {
        classification = 'slow';
      }

      // Critical Stockout Check (velocity burn will deplete stock within 3.5 days OR stock <= minStock)
      const isCritical =
        (dailyVelocity > 0 && daysUntilEmpty <= 3.5 && prod.stock > 0) ||
        (prod.stock <= (prod.minStock ?? 5));

      return {
        id: prod.id,
        name: prod.name,
        category: prod.category || 'Umum',
        sku: prod.sku,
        stock: prod.stock,
        minStock: prod.minStock ?? 5,
        buy: prod.buy,
        retail: prod.retail,
        supplierId: prod.supplierId,
        supplierName: supplier?.name,
        supplierContact: supplier?.contact,
        soldQty,
        soldRevenue,
        soldProfit,
        dailyVelocity: Math.round(dailyVelocity * 10) / 10,
        daysUntilEmpty,
        capitalTiedUp,
        turnoverRank: 0,
        classification,
        isCritical,
        abcClass: 'C'
      };
    });

    // Sort by soldQty descending to calculate ABC Pareto distribution
    list.sort((a, b) => b.soldRevenue - a.soldRevenue);
    const totalRev = list.reduce((sum, item) => sum + item.soldRevenue, 0);

    let runningRev = 0;
    list.forEach((item, idx) => {
      item.turnoverRank = idx + 1;
      runningRev += item.soldRevenue;
      const share = totalRev > 0 ? runningRev / totalRev : 1;
      if (share <= 0.75 && item.soldRevenue > 0) {
        item.abcClass = 'A';
      } else if (share <= 0.92 && item.soldRevenue > 0) {
        item.abcClass = 'B';
      } else {
        item.abcClass = 'C';
      }
    });

    return list;
  }, [products, filteredTransactions, effectiveDays, supplierMap]);

  // 3. High-Level Executive Aggregates
  const stats = useMemo(() => {
    const fastCount = velocityData.filter((p) => p.classification === 'fast').length;
    const criticalCount = velocityData.filter((p) => p.isCritical).length;
    const deadCount = velocityData.filter((p) => p.classification === 'dead').length;
    const deadCapital = velocityData
      .filter((p) => p.classification === 'dead')
      .reduce((sum, p) => sum + p.capitalTiedUp, 0);
    const totalRevenue = velocityData.reduce((sum, p) => sum + p.soldRevenue, 0);
    const totalUnitsSold = velocityData.reduce((sum, p) => sum + p.soldQty, 0);
    const totalInventoryValue = velocityData.reduce((sum, p) => sum + p.capitalTiedUp, 0);

    return {
      fastCount,
      criticalCount,
      deadCount,
      deadCapital,
      totalRevenue,
      totalUnitsSold,
      totalInventoryValue
    };
  }, [velocityData]);

  // 4. Critical Stockout Risk Radar (Items burning fast with <= 3.5 days of runway)
  const urgentRestockItems = useMemo(() => {
    return velocityData
      .filter((p) => p.isCritical && p.dailyVelocity > 0)
      .sort((a, b) => a.daysUntilEmpty - b.daysUntilEmpty)
      .slice(0, 5);
  }, [velocityData]);

  // 5. Chart Datasets
  // Fast Moving Top 8
  const fastChartData = useMemo(() => {
    return velocityData
      .filter((p) => p.soldQty > 0)
      .sort((a, b) => b.soldQty - a.soldQty)
      .slice(0, 8)
      .map((p) => ({
        name: p.name.length > 14 ? p.name.slice(0, 14) + '..' : p.name,
        fullName: p.name,
        terjual: p.soldQty,
        kecepatanHarian: p.dailyVelocity,
        sisaStok: p.stock,
        omzet: p.soldRevenue
      }));
  }, [velocityData]);

  // Slow Moving Top 8 by Capital Trapped
  const slowChartData = useMemo(() => {
    return velocityData
      .filter((p) => p.classification === 'dead' || p.classification === 'slow')
      .sort((a, b) => b.capitalTiedUp - a.capitalTiedUp)
      .slice(0, 8)
      .map((p) => ({
        name: p.name.length > 14 ? p.name.slice(0, 14) + '..' : p.name,
        fullName: p.name,
        modalTertahan: p.capitalTiedUp,
        sisaStok: p.stock,
        terjual: p.soldQty
      }));
  }, [velocityData]);

  // Category Velocity Breakdown
  const categoryChartData = useMemo(() => {
    const catMap: Record<string, { omzet: number; terjual: number; modal: number }> = {};
    velocityData.forEach((p) => {
      const c = p.category;
      if (!catMap[c]) catMap[c] = { omzet: 0, terjual: 0, modal: 0 };
      catMap[c].omzet += p.soldRevenue;
      catMap[c].terjual += p.soldQty;
      catMap[c].modal += p.capitalTiedUp;
    });

    return Object.entries(catMap)
      .sort((a, b) => b[1].omzet - a[1].omzet)
      .map(([name, data]) => ({
        name: name.length > 12 ? name.slice(0, 12) + '..' : name,
        fullName: name,
        omzet: data.omzet,
        terjual: data.terjual,
        modal: data.modal
      }));
  }, [velocityData]);

  // 6. Filtered Grid List
  const displayList = useMemo(() => {
    return velocityData.filter((item) => {
      // Velocity filter
      if (velocityFilter === 'fast' && item.classification !== 'fast') return false;
      if (velocityFilter === 'critical' && !item.isCritical) return false;
      if (velocityFilter === 'slow' && item.classification !== 'slow') return false;
      if (velocityFilter === 'dead' && item.classification !== 'dead') return false;

      // Category filter
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const mName = item.name.toLowerCase().includes(q);
        const mSku = item.sku.toLowerCase().includes(q);
        const mCat = item.category.toLowerCase().includes(q);
        return mName || mSku || mCat;
      }
      return true;
    });
  }, [velocityData, velocityFilter, selectedCategory, searchQuery]);

  return (
    <div className="space-y-6">
      {/* -------------------------------------------------------------
          1. HEADER & DYNAMIC TIMEFRAME SELECTOR
      ------------------------------------------------------------- */}
      <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-900 p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
                <Sparkles className="h-4 w-4" />
              </span>
              <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">
                AI Engine: Analisis Fast-Moving &amp; Slow-Moving Inventory
              </h2>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
              Algoritma cerdas mendeteksi kecepatan perputaran barang (*inventory turnover*), menghitung laju penjualan harian, memprediksi risiko kehabisan stok (*stockout*), dan menghitung modal yang mengendap pada barang lambat laku.
            </p>
          </div>

          {/* Time Horizon Segmented Control */}
          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800 text-xs self-start lg:self-center shrink-0">
            <Calendar className="h-3.5 w-3.5 text-amber-400 ml-2 mr-1" />
            {([7, 14, 30, 'all'] as const).map((t) => (
              <button
                key={String(t)}
                type="button"
                onClick={() => setTimeframe(t)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                  timeframe === t
                    ? 'bg-amber-500 text-slate-950 shadow-sm font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {t === 'all' ? 'Semua Riwayat' : `${t} Hari`}
              </button>
            ))}
          </div>
        </div>

        {/* Telemetry sub-bar */}
        <div className="mt-4 pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-4 text-xs text-slate-400">
          <div>
            Data Dianalisis:{' '}
            <b className="text-white font-mono">{filteredTransactions.length} transaksi</b>{' '}
            ({effectiveDays} hari)
          </div>
          <span className="text-slate-700 hidden sm:inline">•</span>
          <div>
            Total Unit Terjual:{' '}
            <b className="text-emerald-400 font-mono">{stats.totalUnitsSold.toLocaleString('id-ID')} pcs</b>
          </div>
          <span className="text-slate-700 hidden sm:inline">•</span>
          <div>
            Omzet Terhitung:{' '}
            <b className="text-white font-mono">{formatRupiah(stats.totalRevenue)}</b>
          </div>
        </div>
      </div>

      {/* -------------------------------------------------------------
          2. EXECUTIVE KPI CARDS
      ------------------------------------------------------------- */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Fast Moving */}
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/15 p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-emerald-400 font-medium">
            <span>Fast-Moving (Laris)</span>
            <Flame className="h-4 w-4" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-emerald-300 mt-2 font-mono tabular-nums">
            {stats.fastCount} <span className="text-xs font-normal text-slate-400">produk</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1 leading-snug">
            Perputaran cepat &gt;1.0 pcs/hari. Tulang punggung omzet toko Anda.
          </p>
        </div>

        {/* Critical Stockout */}
        <div className="rounded-2xl border border-rose-500/30 bg-rose-950/15 p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-rose-400 font-medium">
            <span>Stok Kritis / Bahaya</span>
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-rose-300 mt-2 font-mono tabular-nums">
            {stats.criticalCount} <span className="text-xs font-normal text-slate-400">produk</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1 leading-snug">
            Diproyeksikan habis &le;3 hari ke depan atau sudah di bawah Stok Min.
          </p>
        </div>

        {/* Dead Stock Count */}
        <div className="rounded-2xl border border-amber-500/30 bg-amber-950/15 p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-amber-400 font-medium">
            <span>Slow / Dead Stock</span>
            <Clock className="h-4 w-4" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-amber-300 mt-2 font-mono tabular-nums">
            {stats.deadCount} <span className="text-xs font-normal text-slate-400">produk</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1 leading-snug">
            0 transaksi dalam periode ini namun masih ada stok fisik di rak.
          </p>
        </div>

        {/* Capital Trapped */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
            <span>Modal Tertahan di Dead Stock</span>
            <DollarSign className="h-4 w-4 text-amber-400" />
          </div>
          <div className="text-lg sm:text-xl font-black text-amber-400 mt-2 font-mono tabular-nums truncate">
            {formatRupiah(stats.deadCapital)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1 leading-snug">
            Uang beku yang bisa dicairkan via diskon / bundling promo.
          </p>
        </div>
      </div>

      {/* -------------------------------------------------------------
          3. RADAR DARURAT RESTOCK CEPAT (EMERGENCY STOCKOUT RADAR)
      ------------------------------------------------------------- */}
      {urgentRestockItems.length > 0 && (
        <div className="rounded-2xl border border-rose-500/40 bg-gradient-to-br from-rose-950/30 via-slate-900 to-slate-900 p-5 space-y-3.5 shadow-md">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/20 text-rose-400 animate-pulse">
                <AlertCircle className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <span>Peringatan Kehabisan Stok Cepat (Perkiraan Habis &lt; 3.5 Hari)</span>
                </h3>
                <p className="text-[11px] text-slate-400">
                  Produk-produk ini memiliki kecepatan penjualan tinggi. Jika tidak segera di-restock, rak toko akan kosong.
                </p>
              </div>
            </div>

            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('purchases')}
                className="flex items-center gap-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 transition-all shadow-md active:scale-95 shrink-0 cursor-pointer"
              >
                <span>Buka Form Pembelian (Restock)</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
            {urgentRestockItems.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-rose-500/20 bg-slate-950/80 p-3 flex flex-col justify-between space-y-2"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-bold text-white truncate max-w-[170px]" title={item.name}>
                      {item.name}
                    </span>
                    <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 shrink-0">
                      Habis dlm ~{item.daysUntilEmpty} hari
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-1">
                    <span>Sisa Stok: <b className="text-white font-mono">{item.stock} pcs</b></span>
                    <span>•</span>
                    <span>Laju: <b className="text-emerald-400 font-mono">{item.dailyVelocity}/hari</b></span>
                  </div>
                </div>

                {item.supplierContact && (
                  <div className="pt-1.5 border-t border-slate-800 text-[10.5px] text-slate-400 flex items-center justify-between">
                    <span className="truncate max-w-[120px]">{item.supplierName || 'Distributor'}</span>
                    <span className="text-amber-400 font-mono flex items-center gap-1">
                      <Phone className="h-3 w-3" />
                      {item.supplierContact.split('/')[0].trim()}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------
          4. GRAFIK UTAMA: VISUALISASI FAST-MOVING VS SLOW-MOVING
      ------------------------------------------------------------- */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-amber-400" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                Grafik Analitik Perputaran Barang
              </h3>
              <p className="text-[11px] text-slate-400">
                Visualisasi komparatif produk terlaris, modal beku, dan kontribusi kategori
              </p>
            </div>
          </div>

          {/* Mode Switcher */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 text-xs shrink-0">
            <button
              type="button"
              onClick={() => setChartMode('fast')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                chartMode === 'fast'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              🔥 Fast-Moving (Laris)
            </button>
            <button
              type="button"
              onClick={() => setChartMode('slow')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                chartMode === 'slow'
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              💤 Slow-Moving (Modal Beku)
            </button>
            <button
              type="button"
              onClick={() => setChartMode('categories')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                chartMode === 'categories'
                  ? 'bg-sky-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              📂 Kategori Omzet
            </button>
          </div>
        </div>

        {/* Dynamic Chart Container */}
        <div className="h-72 w-full pt-2">
          {chartMode === 'fast' && (
            fastChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={fastChartData} margin={{ top: 10, right: 10, left: -10, bottom: 25 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="name"
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    interval={0}
                    angle={-20}
                    textAnchor="end"
                  />
                  <YAxis stroke="#64748b" fontSize={11} tickLine={false} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const d = payload[0].payload;
                        return (
                          <div className="rounded-xl border border-slate-700 bg-slate-900/95 p-3 shadow-xl text-xs space-y-1">
                            <div className="font-bold text-white border-b border-slate-800 pb-1">
                              {d.fullName}
                            </div>
                            <div className="text-emerald-400 font-bold">
                              Terjual: <span className="font-mono font-black">{d.terjual} pcs</span>
                            </div>
                            <div className="text-slate-300">
                              Laju: <span className="font-mono font-semibold">{d.kecepatanHarian} pcs/hari</span>
                            </div>
                            <div className="text-slate-300">
                              Sisa Stok: <span className="font-mono font-semibold">{d.sisaStok} pcs</span>
                            </div>
                            <div className="text-amber-400 font-mono font-bold pt-0.5">
                              Nilai Penjualan: {formatRupiah(d.omzet)}
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar dataKey="terjual" radius={[6, 6, 0, 0]}>
                    {fastChartData.map((_, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={index === 0 ? '#10b981' : index < 3 ? '#34d399' : '#059669'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs">
                Belum ada transaksi penjualan pada rentang waktu ini.
              </div>
            )
          )}

          {chartMode === 'slow' && (
            slowChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={slowChartData} margin={{ top: 10, right: 10, left: 10, bottom: 25 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="name"
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    interval={0}
                    angle={-20}
                    textAnchor="end"
                  />
                  <YAxis
                    stroke="#64748b"
                    fontSize={10}
                    tickLine={false}
                    tickFormatter={(val) => `Rp${(val / 1000).toFixed(0)}k`}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const d = payload[0].payload;
                        return (
                          <div className="rounded-xl border border-slate-700 bg-slate-900/95 p-3 shadow-xl text-xs space-y-1">
                            <div className="font-bold text-white border-b border-slate-800 pb-1">
                              {d.fullName}
                            </div>
                            <div className="text-amber-400 font-bold">
                              Modal Tertahan: <span className="font-mono font-black">{formatRupiah(d.modalTertahan)}</span>
                            </div>
                            <div className="text-slate-300">
                              Sisa Stok Mengendap: <span className="font-mono font-semibold">{d.sisaStok} pcs</span>
                            </div>
                            <div className="text-slate-400 text-[10.5px]">
                              Terjual dalam periode ini: {d.terjual} pcs
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar dataKey="modalTertahan" radius={[6, 6, 0, 0]}>
                    {slowChartData.map((_, index) => (
                      <Cell
                        key={`cell-slow-${index}`}
                        fill={index === 0 ? '#f59e0b' : index < 3 ? '#fbbf24' : '#d97706'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs">
                Hebat! Tidak ada produk lambat laku atau modal mengendap yang signifikan.
              </div>
            )
          )}

          {chartMode === 'categories' && (
            categoryChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryChartData} margin={{ top: 10, right: 10, left: 10, bottom: 25 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="name"
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    interval={0}
                    angle={-20}
                    textAnchor="end"
                  />
                  <YAxis
                    stroke="#64748b"
                    fontSize={10}
                    tickLine={false}
                    tickFormatter={(val) => `Rp${(val / 1000).toFixed(0)}k`}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const d = payload[0].payload;
                        return (
                          <div className="rounded-xl border border-slate-700 bg-slate-900/95 p-3 shadow-xl text-xs space-y-1">
                            <div className="font-bold text-white border-b border-slate-800 pb-1">
                              Kategori: {d.fullName}
                            </div>
                            <div className="text-sky-400 font-bold">
                              Omzet: <span className="font-mono font-black">{formatRupiah(d.omzet)}</span>
                            </div>
                            <div className="text-slate-300">
                              Unit Terjual: <span className="font-mono font-semibold">{d.terjual} pcs</span>
                            </div>
                            <div className="text-slate-400">
                              Nilai Stok Tersimpan: {formatRupiah(d.modal)}
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar dataKey="omzet" fill="#38bdf8" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs">
                Tidak ada data kategori yang tersedia.
              </div>
            )
          )}
        </div>
      </div>

      {/* -------------------------------------------------------------
          5. MATRIKS ABC INVENTORY (PARETO 80/20 ANALYSIS)
      ------------------------------------------------------------- */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Layers className="h-5 w-5 text-amber-400" />
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white">
              Klasifikasi Inventaris ABC (Hukum Pareto 80/20)
            </h3>
            <p className="text-[11px] text-slate-400">
              Pengelompokan strategis produk berdasarkan kontribusi nilai penjualan terhadap cashflow toko
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Kelas A */}
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black px-2 py-0.5 rounded bg-emerald-500 text-slate-950">
                KELAS A (Fast Moving Utama)
              </span>
              <span className="text-xs font-bold text-emerald-400 font-mono">
                {velocityData.filter((p) => p.abcClass === 'A').length} SKU
              </span>
            </div>
            <div className="text-sm font-bold text-white">Menyumbang ~75% Omzet</div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              <b>Tindakan AI:</b> Pantau setiap hari! Naikkan batas <i>Stok Min</i> dan jangan biarkan kosong sedetik pun. Negosiasikan harga modal grosir lebih murah ke distributor karena volume pembelian Anda tinggi.
            </p>
          </div>

          {/* Kelas B */}
          <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black px-2 py-0.5 rounded bg-sky-500 text-slate-950">
                KELAS B (Moderate Velocity)
              </span>
              <span className="text-xs font-bold text-sky-400 font-mono">
                {velocityData.filter((p) => p.abcClass === 'B').length} SKU
              </span>
            </div>
            <div className="text-sm font-bold text-white">Menyumbang ~17% Omzet</div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              <b>Tindakan AI:</b> Perputaran stabil. Restock dengan siklus berkala normal (mingguan/2 mingguan). Coba pajang di dekat kasir untuk mendorong menjadi Kelas A.
            </p>
          </div>

          {/* Kelas C */}
          <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black px-2 py-0.5 rounded bg-amber-500 text-slate-950">
                KELAS C (Slow / Dead Stock)
              </span>
              <span className="text-xs font-bold text-amber-400 font-mono">
                {velocityData.filter((p) => p.abcClass === 'C').length} SKU
              </span>
            </div>
            <div className="text-sm font-bold text-white">Menyumbang &le;8% Omzet</div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              <b>Tindakan AI:</b> Risiko modal macet. Hentikan pemesanan ulang (*stop reorder*), terapkan bundling beli 1 gratis 1 atau diskon flash sale untuk membebaskan kas toko.
            </p>
          </div>
        </div>
      </div>

      {/* -------------------------------------------------------------
          6. TABEL VELOSITAS PRODUK & FILTER CEPAT
      ------------------------------------------------------------- */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <Zap className="h-4 w-4 text-amber-400" />
              Daftar Evaluasi Kecepatan Perputaran per Produk ({displayList.length})
            </h3>
            <p className="text-[11px] text-slate-400">
              Filter dan telusuri kinerja spesifik setiap barang di toko
            </p>
          </div>

          {/* Search & Filter Controls */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Search Input */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                placeholder="Cari nama / SKU / kategori..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none w-48 sm:w-56"
              />
            </div>

            {/* Category Dropdown */}
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
            >
              <option value="all">Semua Kategori</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Velocity Filter Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
          <span className="text-slate-400 text-[11px] mr-1 flex items-center gap-1">
            <Filter className="h-3 w-3" /> Filter Status:
          </span>
          <button
            type="button"
            onClick={() => setVelocityFilter('all')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
              velocityFilter === 'all'
                ? 'bg-amber-400 text-slate-950 font-bold'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-750'
            }`}
          >
            Semua ({velocityData.length})
          </button>
          <button
            type="button"
            onClick={() => setVelocityFilter('fast')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
              velocityFilter === 'fast'
                ? 'bg-emerald-500 text-slate-950 font-bold'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-750'
            }`}
          >
            🔥 Fast-Moving ({stats.fastCount})
          </button>
          <button
            type="button"
            onClick={() => setVelocityFilter('critical')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
              velocityFilter === 'critical'
                ? 'bg-rose-500 text-slate-950 font-bold'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-750'
            }`}
          >
            ⚠️ Kritis / Habis Segera ({stats.criticalCount})
          </button>
          <button
            type="button"
            onClick={() => setVelocityFilter('slow')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
              velocityFilter === 'slow'
                ? 'bg-amber-500 text-slate-950 font-bold'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-750'
            }`}
          >
            💤 Slow-Moving
          </button>
          <button
            type="button"
            onClick={() => setVelocityFilter('dead')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
              velocityFilter === 'dead'
                ? 'bg-rose-600 text-white font-bold'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-750'
            }`}
          >
            🛑 Dead Stock ({stats.deadCount})
          </button>
        </div>

        {/* High-Density Data Grid */}
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-2.5 px-3">Produk</th>
                <th className="py-2.5 px-3">Kategori</th>
                <th className="py-2.5 px-3 text-right">Terjual</th>
                <th className="py-2.5 px-3 text-right">Laju / Hari</th>
                <th className="py-2.5 px-3 text-right">Sisa Stok</th>
                <th className="py-2.5 px-3 text-right">Estimasi Habis</th>
                <th className="py-2.5 px-3 text-right">Modal Tertahan</th>
                <th className="py-2.5 px-3 text-center">Kelas &amp; Status</th>
                <th className="py-2.5 px-3 text-center">Rekomendasi Tindakan AI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono text-slate-200">
              {displayList.length > 0 ? (
                displayList.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-850/50 transition-colors">
                    {/* Name & SKU */}
                    <td className="py-2 px-3 font-sans">
                      <div className="font-bold text-white text-xs">{item.name}</div>
                      <div className="text-[10px] text-slate-400 font-mono">{item.sku}</div>
                    </td>

                    {/* Category */}
                    <td className="py-2 px-3 font-sans text-slate-300">
                      <span className="text-[11px]">{item.category}</span>
                    </td>

                    {/* Units Sold */}
                    <td className="py-2 px-3 text-right">
                      <span className={`font-bold tabular-nums ${item.soldQty > 0 ? 'text-emerald-400' : 'text-slate-500'}`}>
                        {item.soldQty} pcs
                      </span>
                    </td>

                    {/* Daily Velocity */}
                    <td className="py-2 px-3 text-right tabular-nums text-slate-300">
                      {item.dailyVelocity} /hr
                    </td>

                    {/* Stock & Min Stock */}
                    <td className="py-2 px-3 text-right tabular-nums">
                      <span className={item.stock <= item.minStock ? 'text-rose-400 font-bold' : 'text-white'}>
                        {item.stock}
                      </span>
                      <span className="text-[10px] text-slate-500"> / min {item.minStock}</span>
                    </td>

                    {/* Days Until Stockout */}
                    <td className="py-2 px-3 text-right tabular-nums">
                      {item.dailyVelocity > 0 ? (
                        <span
                          className={`font-bold px-1.5 py-0.5 rounded text-[10px] ${
                            item.daysUntilEmpty <= 3
                              ? 'bg-rose-500/20 text-rose-300 font-black'
                              : item.daysUntilEmpty <= 7
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'text-slate-300'
                          }`}
                        >
                          ~{item.daysUntilEmpty} hari
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500 font-sans">Tidak Berputar</span>
                      )}
                    </td>

                    {/* Capital Tied Up */}
                    <td className="py-2 px-3 text-right tabular-nums text-slate-300 text-[11px]">
                      {formatRupiah(item.capitalTiedUp)}
                    </td>

                    {/* ABC Class & Status */}
                    <td className="py-2 px-3 text-center font-sans">
                      <div className="flex items-center justify-center gap-1">
                        <span
                          className={`px-1.5 py-0.5 rounded font-black text-[9.5px] font-mono ${
                            item.abcClass === 'A'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : item.abcClass === 'B'
                              ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          }`}
                        >
                          Kls {item.abcClass}
                        </span>

                        {item.isCritical ? (
                          <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">
                            Bahaya
                          </span>
                        ) : item.classification === 'fast' ? (
                          <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400">
                            Laris
                          </span>
                        ) : item.classification === 'dead' ? (
                          <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                            Macet
                          </span>
                        ) : null}
                      </div>
                    </td>

                    {/* AI Recommendation */}
                    <td className="py-2 px-3 text-center font-sans">
                      {item.isCritical ? (
                        onNavigate ? (
                          <button
                            type="button"
                            onClick={() => onNavigate('purchases')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-bold text-[10px] transition-all cursor-pointer shadow-xs active:scale-95"
                          >
                            <span>Pesan Ulang</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        ) : (
                          <span className="text-rose-400 font-bold text-[10.5px]">Restock Darurat</span>
                        )
                      ) : item.classification === 'dead' ? (
                        <span className="text-amber-400 text-[10.5px] font-medium">Diskon / Bundling Promo</span>
                      ) : item.classification === 'fast' ? (
                        <span className="text-emerald-400 text-[10.5px] font-medium">Pertahankan Stok</span>
                      ) : (
                        <span className="text-slate-400 text-[10.5px]">Monitor Rutin</span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="py-6 text-center text-slate-500 font-sans">
                    Tidak ada produk yang cocok dengan kriteria filter saat ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* -------------------------------------------------------------
          7. PLAYBOOK STRATEGI BISNIS AI UNTUK OWNER
      ------------------------------------------------------------- */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-3">
        <div className="flex items-center gap-2 text-white font-bold text-sm">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          Rangkuman Taktis Strategi Bisnis Toko Anda
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-300">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-1">
            <b className="text-emerald-400 block font-semibold">1. Maksimalkan Profit dari Fast-Moving</b>
            <p className="text-slate-400 leading-relaxed text-[11px]">
              Toko Anda memiliki {stats.fastCount} produk fast-moving. Jangan ragu memesan dalam kuantitas karton besar ke supplier agar mendapatkan diskon volume (potongan modal beli 3–7%), yang akan langsung menaikkan margin laba bersih toko.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-1">
            <b className="text-amber-400 block font-semibold">2. Konversi Dead Stock Menjadi Kas Tunai</b>
            <p className="text-slate-400 leading-relaxed text-[11px]">
              Terdapat modal sekitar {formatRupiah(stats.deadCapital)} yang mengendap pada {stats.deadCount} produk lambat laku. Buat promo paket "Beli Produk Laris + Dapatkan Produk Lambat Diskon 50%" untuk menarik pembeli kasir dan membebaskan modal kerja.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
