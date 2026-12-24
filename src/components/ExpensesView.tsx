import { useState, useMemo } from 'react';
import { Expense, ExpenseCategory } from '../types';
import { formatRupiah, exportExpensesToExcel, getLocalDateKey, getLocalMonthKey } from '../utils/storage';
import {
  Wallet,
  Plus,
  Trash2,
  FileSpreadsheet,
  Calendar,
  CreditCard,
  Banknote,
  Fuel,
  Users,
  Truck,
  Zap,
  Coffee,
  Wrench,
  Building,
  HelpCircle,
  TrendingDown,
  DollarSign,
  Search,
  CheckCircle2,
  Clock
} from 'lucide-react';

interface ExpensesViewProps {
  expenses: Expense[];
  userName: string;
  onSaveExpense: (expense: Expense) => void;
  onDeleteExpense: (id: string) => void;
}

export function ExpensesView({
  expenses,
  userName,
  onSaveExpense,
  onDeleteExpense
}: ExpensesViewProps) {
  // Form States
  const todayStr = getLocalDateKey();
  const [category, setCategory] = useState<ExpenseCategory>('bensin');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState<number>(0);
  const [date, setDate] = useState(todayStr);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'transfer'>('cash');
  const [note, setNote] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // History Filter States
  const [searchFilter, setSearchFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Categories Metadata
  const CATEGORIES: {
    id: ExpenseCategory;
    label: string;
    icon: typeof Fuel;
    color: string;
    badgeBg: string;
    examples: string[];
  }[] = [
    {
      id: 'bensin',
      label: 'Bensin & BBM',
      icon: Fuel,
      color: 'text-amber-400',
      badgeBg: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      examples: ['Bensin motor kurir', 'Bensin mobil pick-up kulakan', 'BBM operasional toko']
    },
    {
      id: 'sales',
      label: 'Komisi / Sales',
      icon: Users,
      color: 'text-emerald-400',
      badgeBg: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      examples: ['Komisi penjualan sales', 'Bonus target mingguan staf', 'Uang jalan tim sales']
    },
    {
      id: 'transport',
      label: 'Transport & Logistik',
      icon: Truck,
      color: 'text-sky-400',
      badgeBg: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      examples: ['Ongkir ekspedisi kirim barang', 'Biaya parkir & tol', 'Ojek online kurir sameday']
    },
    {
      id: 'listrik_air',
      label: 'Listrik, Air & Internet',
      icon: Zap,
      color: 'text-yellow-400',
      badgeBg: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30',
      examples: ['Token listrik PLN', 'Iuran air PDAM', 'Tagihan WiFi Indihome/Biznet']
    },
    {
      id: 'gaji',
      label: 'Gaji & Upah',
      icon: DollarSign,
      color: 'text-purple-400',
      badgeBg: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
      examples: ['Gaji pokok kasir', 'Uang lembur toko', 'Kasbon karyawan']
    },
    {
      id: 'konsumsi',
      label: 'Konsumsi & Snack',
      icon: Coffee,
      color: 'text-orange-400',
      badgeBg: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
      examples: ['Makan siang karyawan', 'Kopi, teh & gula toko', 'Air galon Aqua']
    },
    {
      id: 'maintenance',
      label: 'Perbaikan / Toko',
      icon: Wrench,
      color: 'text-rose-400',
      badgeBg: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      examples: ['Ganti lampu toko', 'Perbaikan printer nota', 'Beli lakban & plastik packing']
    },
    {
      id: 'sewa',
      label: 'Sewa & Gedung',
      icon: Building,
      color: 'text-indigo-400',
      badgeBg: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
      examples: ['Sewa ruko bulanan', 'Kebersihan & keamanan pasar', 'Retribusi toko']
    },
    {
      id: 'lainnya',
      label: 'Lain-lain',
      icon: HelpCircle,
      color: 'text-slate-400',
      badgeBg: 'bg-slate-700/50 text-slate-300 border-slate-600',
      examples: ['Keperluan mendadak toko', 'Biaya administrasi bank', 'Sumbangan warga sekitar']
    }
  ];

  const currentCatMeta = CATEGORIES.find((c) => c.id === category) || CATEGORIES[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFeedbackMsg({ type: 'error', text: 'Deskripsi pengeluaran tidak boleh kosong.' });
      return;
    }

    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      setFeedbackMsg({ type: 'error', text: 'Nominal pengeluaran harus lebih dari Rp0.' });
      return;
    }

    const newExpense: Expense = {
      id: 'EXP-' + Date.now(),
      date: date || todayStr,
      category: category,
      title: cleanTitle,
      amount: numAmount,
      paymentMethod: paymentMethod,
      note: note.trim() || undefined,
      recordedBy: userName || 'Admin'
    };

    onSaveExpense(newExpense);

    // Reset Form
    setTitle('');
    setAmount(0);
    setNote('');
    setFeedbackMsg({
      type: 'success',
      text: `✅ Pengeluaran "${cleanTitle}" sebesar ${formatRupiah(numAmount)} berhasil dicatat.`
    });
    setTimeout(() => setFeedbackMsg(null), 4000);
  };

  const handleDelete = (id: string, expTitle: string, expAmount: number) => {
    if (confirm(`Hapus catatan pengeluaran "${expTitle}" (${formatRupiah(expAmount)})?`)) {
      onDeleteExpense(id);
    }
  };

  // Filtered Expenses
  const filteredExpenses = useMemo(() => {
    return expenses.filter((exp) => {
      const q = searchFilter.trim().toLowerCase();
      const matchSearch =
        !q ||
        exp.title.toLowerCase().includes(q) ||
        exp.id.toLowerCase().includes(q) ||
        (exp.note && exp.note.toLowerCase().includes(q)) ||
        (exp.recordedBy && exp.recordedBy.toLowerCase().includes(q));

      const matchCat = categoryFilter === 'all' || exp.category === categoryFilter;

      let matchDate = true;
      const expDate = getLocalDateKey(exp.date);
      if (dateFrom && expDate < dateFrom) matchDate = false;
      if (dateTo && expDate > dateTo) matchDate = false;

      return matchSearch && matchCat && matchDate;
    });
  }, [expenses, searchFilter, categoryFilter, dateFrom, dateTo]);

  // Summary Metrics
  const currentMonthStr = getLocalMonthKey();
  const monthExpenses = expenses.filter((e) => getLocalMonthKey(e.date) === currentMonthStr);
  const todayExpenses = expenses.filter((e) => getLocalDateKey(e.date) === todayStr);

  const totalMonthAmount = monthExpenses.reduce((s, e) => s + e.amount, 0);
  const totalTodayAmount = todayExpenses.reduce((s, e) => s + e.amount, 0);

  // Group by category for current month
  const categorySummary = useMemo(() => {
    const map: Record<string, number> = {};
    monthExpenses.forEach((e) => {
      map[e.category] = (map[e.category] || 0) + e.amount;
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [monthExpenses]);

  return (
    <div className="space-y-6">
      {/* Top Banner KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-rose-500/20 bg-rose-950/15 p-5">
          <div className="text-xs text-rose-300 font-semibold flex items-center gap-2">
            <TrendingDown className="h-4 w-4 text-rose-400" />
            Total Pengeluaran Bulan Ini
          </div>
          <div className="text-2xl font-black text-rose-400 mt-2">
            {formatRupiah(totalMonthAmount)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {monthExpenses.length} transaksi biaya operasional
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="text-xs text-slate-400 font-semibold flex items-center gap-2">
            <Clock className="h-4 w-4 text-amber-400" />
            Pengeluaran Hari Ini
          </div>
          <div className="text-2xl font-black text-amber-400 mt-2">
            {formatRupiah(totalTodayAmount)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {todayExpenses.length} catatan keluar hari ini
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="text-xs text-slate-400 font-semibold flex items-center gap-2">
            <Wallet className="h-4 w-4 text-emerald-400" />
            Kategori Terbesar Bulan Ini
          </div>
          <div className="text-base font-bold text-white mt-2 truncate">
            {categorySummary[0]
              ? `${CATEGORIES.find((c) => c.id === categorySummary[0][0])?.label || categorySummary[0][0]}: ${formatRupiah(categorySummary[0][1])}`
              : 'Belum ada pengeluaran'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Laporan laba bersih otomatis diperbarui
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
          <CheckCircle2
            className={`h-4 w-4 shrink-0 ${
              feedbackMsg.type === 'success' ? 'text-emerald-400' : 'text-rose-400'
            }`}
          />
          <span>{feedbackMsg.text}</span>
        </div>
      )}

      {/* Main Grid: Form on Left, History on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* INPUT FORM PENGELUARAN */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm space-y-4">
          <div className="border-b border-slate-800 pb-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Wallet className="h-4 w-4 text-amber-400" />
              Catat Biaya &amp; Pengeluaran Toko
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Catat biaya bensin, komisi sales, transport, listrik, makan, dan gaji.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* 1. Kategori Pengeluaran */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Pilih Kategori Biaya <span className="text-rose-400">*</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {CATEGORIES.map((cat) => {
                  const Icon = cat.icon;
                  const isSelected = category === cat.id;
                  return (
                    <button
                      type="button"
                      key={cat.id}
                      onClick={() => {
                        setCategory(cat.id);
                        if (!title) {
                          setTitle(cat.examples[0] || '');
                        }
                      }}
                      className={`p-2 rounded-xl text-center border transition-all flex flex-col items-center justify-center gap-1 ${
                        isSelected
                          ? 'border-amber-400 bg-amber-400/15 text-white shadow-xs'
                          : 'border-slate-800 bg-slate-950/70 hover:bg-slate-800/60 text-slate-400'
                      }`}
                    >
                      <Icon className={`h-4 w-4 ${isSelected ? cat.color : 'text-slate-400'}`} />
                      <span className="text-[11px] font-bold leading-tight line-clamp-1">{cat.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Deskripsi Pengeluaran */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-300">
                  Deskripsi / Keperluan <span className="text-rose-400">*</span>
                </label>
                <div className="text-[10px] text-amber-400 font-medium">Contoh Cepat:</div>
              </div>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Bensin motor pengiriman kurir Pak Budi"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 px-3 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
              {/* Quick suggestion chips */}
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {currentCatMeta.examples.map((ex) => (
                  <button
                    type="button"
                    key={ex}
                    onClick={() => setTitle(ex)}
                    className="text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-300 px-2 py-0.5 rounded-full border border-slate-700 transition-colors"
                  >
                    + {ex}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Nominal Pengeluaran (Bebas Ketik Langsung / Blok) */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Nominal Biaya (Rp) <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-xs">
                  Rp
                </span>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  required
                  value={amount || ''}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setAmount(Math.max(0, parseInt(e.target.value) || 0))}
                  placeholder="0"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-base font-black text-amber-400 focus:border-amber-400 focus:outline-none"
                />
              </div>

              {/* Quick Nominal Buttons */}
              <div className="flex flex-wrap gap-1.5 mt-2">
                {[10000, 20000, 50000, 100000, 200000, 500000].map((quickVal) => (
                  <button
                    type="button"
                    key={quickVal}
                    onClick={() => setAmount(quickVal)}
                    className="text-[10.5px] bg-slate-800 hover:bg-slate-700 text-slate-300 px-2.5 py-1 rounded-lg border border-slate-700 font-semibold transition-colors active:scale-95"
                  >
                    +{quickVal >= 1000 ? `${quickVal / 1000}rb` : quickVal}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setAmount(0)}
                  className="text-[10.5px] bg-slate-800 hover:bg-rose-950/40 text-slate-400 hover:text-rose-400 px-2 py-1 rounded-lg border border-slate-700 transition-colors"
                >
                  Clear
                </button>
              </div>
            </div>

            {/* 4. Tanggal & Metode Bayar */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Tanggal Pengeluaran
                </label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 px-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Sumber Dana
                </label>
                <div className="flex rounded-xl border border-slate-700 bg-slate-950 p-1">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cash')}
                    className={`flex-1 py-1 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1 ${
                      paymentMethod === 'cash'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Banknote className="h-3.5 w-3.5" />
                    <span>Kas Tunai</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('transfer')}
                    className={`flex-1 py-1 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1 ${
                      paymentMethod === 'transfer'
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    <span>Transfer</span>
                  </button>
                </div>
              </div>
            </div>

            {/* 5. Catatan Tambahan (Opsional) */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Catatan / Nomor Nota (Opsional)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Misal: Nota #0928, struk SPBU 34-1123..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 px-3 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 font-bold text-slate-950 text-xs shadow-lg shadow-amber-500/20 transition-all active:scale-98 flex items-center justify-center gap-2"
            >
              <Plus className="h-4 w-4" />
              <span>Simpan Catatan Pengeluaran</span>
            </button>
          </form>
        </div>

        {/* RIWAYAT PENGELUARAN */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Calendar className="h-4 w-4 text-amber-400" />
                Daftar Riwayat Pengeluaran
                <span className="text-[11px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-mono">
                  {filteredExpenses.length} catatan
                </span>
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Semua biaya operasional yang memotong laba bersih toko.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => exportExpensesToExcel(filteredExpenses, 'xlsx')}
                disabled={filteredExpenses.length === 0}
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
                placeholder="Cari pengeluaran..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-1.5 px-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
              >
                <option value="all">Semua Kategori ({expenses.length})</option>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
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

          {/* Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/80 text-[10.5px] uppercase tracking-wider text-slate-400 border-b border-slate-800 font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Tanggal &amp; Kategori</th>
                  <th className="py-2.5 px-3">Deskripsi</th>
                  <th className="py-2.5 px-3 text-right">Nominal</th>
                  <th className="py-2.5 px-2.5 text-center">Metode</th>
                  <th className="py-2.5 px-2 text-center">Hapus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {filteredExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      Belum ada catatan pengeluaran.
                    </td>
                  </tr>
                ) : (
                  filteredExpenses.slice().reverse().map((exp) => {
                    const catMeta = CATEGORIES.find((c) => c.id === exp.category);
                    return (
                      <tr key={exp.id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-2.5 px-3">
                          <div className="font-mono text-slate-300 text-[11px]">
                            {new Date(exp.date).toLocaleDateString('id-ID', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric'
                            })}
                          </div>
                          <span
                            className={`inline-block mt-0.5 px-2 py-0.5 rounded text-[9.5px] font-bold border ${
                              catMeta?.badgeBg || 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {catMeta?.label || exp.category}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-white">{exp.title}</div>
                          <div className="text-[10px] text-slate-400 flex items-center gap-2 mt-0.5">
                            {exp.note && <span className="italic">"{exp.note}" •</span>}
                            <span>Oleh: {exp.recordedBy}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-black text-rose-400 text-sm">
                          {formatRupiah(exp.amount)}
                        </td>
                        <td className="py-2.5 px-2.5 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              exp.paymentMethod === 'transfer'
                                ? 'bg-sky-500/15 text-sky-300'
                                : 'bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {exp.paymentMethod === 'transfer' ? 'Transfer' : 'Kas Tunai'}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleDelete(exp.id, exp.title, exp.amount)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors"
                            title="Hapus Catatan Pengeluaran"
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
      </div>
    </div>
  );
}
