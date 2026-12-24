import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldAlert,
  Building2,
  RefreshCw,
  Search,
  CalendarPlus,
  Edit3,
  PauseCircle,
  PlayCircle,
  CheckCircle2,
  AlertCircle,
  X,
  Crown,
  Users,
  Clock
} from 'lucide-react';
import {
  useStore,
  type LicensePlan,
  type LicenseStatus,
  computeLicenseInfo
} from '../contexts/StoreContext';

interface ManagedStoreRow {
  id: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  license_status: LicenseStatus;
  license_plan: LicensePlan;
  license_expires_at: string;
  max_cashiers: number;
  created_at?: string;
  total_members: number;
  active_members: number;
  owner_name: string;
}

function toLocalDateInput(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function SuperAdminView() {
  const { supabase, isSuperAdmin, refreshStores } = useStore();

  const [stores, setStores] = useState<ManagedStoreRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | LicenseStatus>('all');

  // Edit modal state
  const [editingStore, setEditingStore] = useState<ManagedStoreRow | null>(null);
  const [editStatus, setEditStatus] = useState<LicenseStatus>('active');
  const [editPlan, setEditPlan] = useState<LicensePlan>('basic');
  const [editMaxCashiers, setEditMaxCashiers] = useState<number>(2);
  const [editExpiryDate, setEditExpiryDate] = useState<string>('');

  const invokeManageLicense = useCallback(
    async (body: Record<string, unknown>) => {
      if (!supabase) {
        throw new Error('Koneksi Supabase belum siap.');
      }
      const { data, error } = await supabase.functions.invoke('manage-license', {
        body
      });
      if (error) {
        let detail = error.message;
        try {
          const ctx = (error as { context?: Response }).context;
          if (ctx) {
            const parsed = (await ctx.json()) as { error?: string };
            if (parsed?.error) detail = parsed.error;
          }
        } catch {
          // ignore JSON parse failure
        }
        throw new Error(detail);
      }
      if (data && data.success === false) {
        throw new Error(String(data.error || 'Permintaan gagal diproses.'));
      }
      return data as {
        success: boolean;
        message?: string;
        stores?: ManagedStoreRow[];
      };
    },
    [supabase]
  );

  const loadStores = useCallback(async () => {
    if (!supabase || !isSuperAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await invokeManageLicense({ action: 'list_stores' });
      setStores(res.stores ?? []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat daftar toko.'
      );
    } finally {
      setLoading(false);
    }
  }, [supabase, isSuperAdmin, invokeManageLicense]);

  useEffect(() => {
    void loadStores();
  }, [loadStores]);

  const stats = useMemo(() => {
    let active = 0;
    let trial = 0;
    let blocked = 0;
    let expiringSoon = 0;
    for (const s of stores) {
      const info = computeLicenseInfo(s);
      if (!info.isStoreLicensed) {
        blocked += 1;
      } else if (s.license_status === 'trial') {
        trial += 1;
      } else {
        active += 1;
      }
      if (info.isStoreLicensed && info.daysRemaining <= 5) {
        expiringSoon += 1;
      }
    }
    return {
      total: stores.length,
      active,
      trial,
      blocked,
      expiringSoon
    };
  }, [stores]);

  const filteredStores = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stores.filter((s) => {
      const matchStatus =
        statusFilter === 'all' || s.license_status === statusFilter;
      if (!matchStatus) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.owner_name.toLowerCase().includes(q) ||
        (s.address || '').toLowerCase().includes(q)
      );
    });
  }, [stores, searchQuery, statusFilter]);

  if (!isSuperAdmin) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-slate-900 p-8 text-center">
        <ShieldAlert className="mx-auto mb-3 h-9 w-9 text-rose-400" />
        <h3 className="text-base font-bold text-white">Akses Khusus Super Admin</h3>
        <p className="mt-1 text-xs text-slate-400">
          Panel manajemen lisensi lintas toko hanya dapat diakses oleh akun Super Admin platform.
        </p>
      </div>
    );
  }

  const handleExtend = async (store: ManagedStoreRow, days: number) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyId(`${store.id}-ext-${days}`);
    try {
      const res = await invokeManageLicense({
        action: 'extend_license',
        store_id: store.id,
        days
      });
      setSuccessMsg(res.message || `Masa aktif "${store.name}" diperpanjang +${days} hari.`);
      await loadStores();
      await refreshStores();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memperpanjang lisensi.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickStatus = async (store: ManagedStoreRow, status: LicenseStatus) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyId(`${store.id}-status-${status}`);
    try {
      const res = await invokeManageLicense({
        action: 'update_license',
        store_id: store.id,
        license_status: status
      });
      setSuccessMsg(res.message || `Status toko "${store.name}" diubah ke ${status}.`);
      await loadStores();
      await refreshStores();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengubah status lisensi.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const openEditModal = (store: ManagedStoreRow) => {
    setEditingStore(store);
    setEditStatus(store.license_status);
    setEditPlan(store.license_plan);
    setEditMaxCashiers(store.max_cashiers || 2);
    setEditExpiryDate(toLocalDateInput(store.license_expires_at));
    setErrorMsg(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStore) return;
    setBusyId(`${editingStore.id}-save`);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const expiryIso = editExpiryDate
        ? new Date(`${editExpiryDate}T23:59:59`).toISOString()
        : undefined;

      const res = await invokeManageLicense({
        action: 'update_license',
        store_id: editingStore.id,
        license_status: editStatus,
        license_plan: editPlan,
        max_cashiers: Number(editMaxCashiers),
        ...(expiryIso ? { license_expires_at: expiryIso } : {})
      });
      setSuccessMsg(res.message || 'Lisensi toko berhasil diperbarui.');
      setEditingStore(null);
      await loadStores();
      await refreshStores();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyimpan perubahan lisensi.'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-slate-900 p-5">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Crown className="h-5 w-5 text-amber-400" />
            Panel Super Admin — Manajemen Lisensi Toko
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Pantau semua toko terdaftar, perpanjang masa aktif 1 klik, upgrade kuota kasir, dan suspend akun.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadStores()}
          disabled={loading}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Muat Ulang
        </button>
      </div>

      {/* Ringkasan KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Building2 className="h-4 w-4 text-sky-400" />
            <span>Total Toko</span>
          </div>
          <div className="mt-1.5 text-2xl font-black text-white tabular-nums">
            {stats.total}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>Berlangganan Aktif</span>
          </div>
          <div className="mt-1.5 text-2xl font-black text-emerald-400 tabular-nums">
            {stats.active}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Clock className="h-4 w-4 text-amber-400" />
            <span>Trial / Hampir Habis</span>
          </div>
          <div className="mt-1.5 text-2xl font-black text-amber-400 tabular-nums">
            {stats.trial}
            <span className="ml-1.5 text-xs font-semibold text-slate-400">
              ({stats.expiringSoon} ≤ 5 hr)
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <PauseCircle className="h-4 w-4 text-rose-400" />
            <span>Expired / Suspended</span>
          </div>
          <div className="mt-1.5 text-2xl font-black text-rose-400 tabular-nums">
            {stats.blocked}
          </div>
        </div>
      </div>

      {/* Feedback banners */}
      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
          <input
            type="text"
            placeholder="Cari nama toko, owner, atau ID toko..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-900 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | LicenseStatus)
          }
          className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white focus:border-amber-400 focus:outline-none"
        >
          <option value="all">Semua Status</option>
          <option value="active">Active</option>
          <option value="trial">Trial</option>
          <option value="expired">Expired</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {/* Tabel Daftar Toko */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/70 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3 font-semibold">Toko &amp; Owner</th>
                <th className="px-3 py-3 font-semibold">Paket</th>
                <th className="px-3 py-3 font-semibold">Status</th>
                <th className="px-3 py-3 font-semibold">Kasir</th>
                <th className="px-3 py-3 font-semibold">Masa Aktif</th>
                <th className="px-4 py-3 font-semibold text-right">Aksi Cepat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filteredStores.map((store) => {
                const { isStoreLicensed, daysRemaining } = computeLicenseInfo(store);
                const expiryLabel = store.license_expires_at
                  ? new Date(store.license_expires_at).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric'
                    })
                  : '-';

                return (
                  <tr key={store.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-bold text-white">{store.name}</div>
                      <div className="text-[11px] text-slate-400">
                        Owner: {store.owner_name}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 truncate max-w-[190px]">
                        {store.id}
                      </div>
                    </td>

                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                          store.license_plan === 'pro'
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : 'bg-slate-700/60 text-slate-200'
                        }`}
                      >
                        {store.license_plan}
                      </span>
                    </td>

                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                          !isStoreLicensed
                            ? 'bg-rose-500/15 text-rose-400'
                            : store.license_status === 'trial'
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-400'
                        }`}
                      >
                        {store.license_status}
                      </span>
                    </td>

                    <td className="px-3 py-3">
                      <div className="inline-flex items-center gap-1 font-mono text-slate-200">
                        <Users className="h-3.5 w-3.5 text-slate-400" />
                        <span>
                          {store.active_members} / {store.max_cashiers}
                        </span>
                      </div>
                    </td>

                    <td className="px-3 py-3">
                      <div className="font-semibold text-white">{expiryLabel}</div>
                      <div
                        className={`text-[10px] font-semibold ${
                          !isStoreLicensed
                            ? 'text-rose-400'
                            : daysRemaining <= 5
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {isStoreLicensed
                          ? `Sisa ${daysRemaining} hari`
                          : 'Nonaktif / Habis'}
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void handleExtend(store, 30)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300"
                          title="Perpanjang 30 hari & aktifkan"
                        >
                          <CalendarPlus className="h-3 w-3" />
                          +30h
                        </button>

                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void handleExtend(store, 365)}
                          className="inline-flex items-center gap-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-bold text-sky-300"
                          title="Perpanjang 1 tahun & aktifkan"
                        >
                          +1thn
                        </button>

                        {store.license_status === 'suspended' ? (
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void handleQuickStatus(store, 'active')}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-40 px-2 py-1.5 text-[11px] font-semibold text-emerald-300"
                            title="Aktifkan kembali toko"
                          >
                            <PlayCircle className="h-3 w-3" />
                            Aktifkan
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void handleQuickStatus(store, 'suspended')}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-40 px-2 py-1.5 text-[11px] font-semibold text-rose-300"
                            title="Tangguhkan toko"
                          >
                            <PauseCircle className="h-3 w-3" />
                            Suspend
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => openEditModal(store)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-750 disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200"
                          title="Edit detail paket & kuota kasir"
                        >
                          <Edit3 className="h-3 w-3" />
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredStores.length === 0 && !loading && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Tidak ada toko yang cocok dengan filter pencarian.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Edit Detail Lisensi */}
      {editingStore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Edit Lisensi — {editingStore.name}
                </h3>
                <p className="font-mono text-[10px] text-slate-400">
                  {editingStore.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStore(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Status Lisensi
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as LicenseStatus)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  >
                    <option value="trial">Trial</option>
                    <option value="active">Active</option>
                    <option value="expired">Expired</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Paket
                  </label>
                  <select
                    value={editPlan}
                    onChange={(e) => setEditPlan(e.target.value as LicensePlan)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  >
                    <option value="basic">Basic</option>
                    <option value="pro">Pro</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Kuota Maks. Kasir
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    required
                    value={editMaxCashiers}
                    onChange={(e) => setEditMaxCashiers(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Berakhir Pada
                  </label>
                  <input
                    type="date"
                    required
                    value={editExpiryDate}
                    onChange={(e) => setEditExpiryDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStore(null)}
                  className="rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busyId !== null}
                  className="rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 px-4 py-2 text-xs font-bold text-slate-950"
                >
                  {busyId ? 'Menyimpan...' : 'Simpan Lisensi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
