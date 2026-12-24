import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  UserPlus,
  KeyRound,
  Power,
  ShieldAlert,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  X
} from 'lucide-react';
import { useStore, type StoreRole } from '../contexts/StoreContext';

interface MemberRow {
  id: string;
  store_id: string;
  user_id: string;
  full_name: string;
  role: StoreRole;
  is_active: boolean;
  created_at: string;
}

export function CashierManagement() {
  const { supabase, user, currentStore, activeStoreId, userRole, isStoreLicensed } =
    useStore();

  const [members, setMembers] = useState<MemberRow[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Form tambah kasir
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newRole, setNewRole] = useState<'cashier' | 'admin'>('cashier');

  // State modal reset password
  const [resetTarget, setResetTarget] = useState<MemberRow | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const isAuthorized = userRole === 'owner' || userRole === 'admin';

  const fetchMembers = useCallback(async () => {
    if (!supabase || !activeStoreId || !isAuthorized) return;
    setLoadingList(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase
        .from('store_members')
        .select('id, store_id, user_id, full_name, role, is_active, created_at')
        .eq('store_id', activeStoreId)
        .order('created_at', { ascending: true });

      if (error) throw new Error(error.message);
      setMembers((data ?? []) as MemberRow[]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat daftar kasir.'
      );
    } finally {
      setLoadingList(false);
    }
  }, [supabase, activeStoreId, isAuthorized]);

  useEffect(() => {
    void fetchMembers();
  }, [fetchMembers]);

  const invokeManageCashier = async (body: Record<string, unknown>) => {
    if (!supabase) throw new Error('Koneksi Supabase belum siap.');

    const { data, error } = await supabase.functions.invoke('manage-cashier', {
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
        // ignore JSON parse error
      }
      throw new Error(detail);
    }

    if (data && data.success === false) {
      throw new Error(String(data.error || 'Operasi gagal diproses.'));
    }

    return data as { success: boolean; message?: string; member?: MemberRow };
  };

  if (!isAuthorized) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-slate-900 p-6 text-center">
        <ShieldAlert className="mx-auto mb-2 h-8 w-8 text-rose-400" />
        <h3 className="text-sm font-bold text-white">Akses Terbatas</h3>
        <p className="mt-1 text-xs text-slate-400">
          Halaman manajemen kasir hanya dapat diakses oleh Owner atau Admin toko.
        </p>
      </div>
    );
  }

  if (!currentStore || !activeStoreId) {
    return null;
  }

  const activeCount = members.filter((m) => m.is_active).length;
  const maxCashiers = currentStore.max_cashiers ?? 2;
  const isQuotaFull = activeCount >= maxCashiers;

  const handleCreateCashier = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (password.length < 6) {
      setErrorMsg('Password minimal 6 karakter.');
      return;
    }

    setBusyAction('create');
    try {
      const res = await invokeManageCashier({
        action: 'create_cashier',
        store_id: activeStoreId,
        email: email.trim(),
        password,
        full_name: fullName.trim(),
        role: newRole
      });

      setFullName('');
      setEmail('');
      setPassword('');
      setNewRole('cashier');
      setSuccessMsg(res.message || 'Akun kasir berhasil ditambahkan.');
      await fetchMembers();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menambahkan kasir.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleStatus = async (member: MemberRow) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyAction(`toggle-${member.id}`);

    try {
      const res = await invokeManageCashier({
        action: 'toggle_status',
        store_id: activeStoreId,
        member_id: member.id,
        is_active: !member.is_active
      });
      setSuccessMsg(res.message || 'Status anggota diperbarui.');
      await fetchMembers();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengubah status kasir.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (newPassword.length < 6) {
      setErrorMsg('Password baru minimal 6 karakter.');
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyAction(`reset-${resetTarget.id}`);

    try {
      const res = await invokeManageCashier({
        action: 'reset_password',
        store_id: activeStoreId,
        target_user_id: resetTarget.user_id,
        new_password: newPassword
      });
      setSuccessMsg(res.message || 'Password berhasil direset.');
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mereset password.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Kuota Kasir */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Users className="h-5 w-5 text-amber-400" />
            Manajemen Kasir &amp; Staf — {currentStore.name}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Paket <span className="uppercase font-semibold text-slate-200">{currentStore.license_plan}</span> • Kuota akun aktif:{' '}
            <b className={isQuotaFull ? 'text-rose-400' : 'text-emerald-400'}>
              {activeCount} / {maxCashiers}
            </b>
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="w-36 h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all ${
                isQuotaFull ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
              style={{
                width: `${Math.min(100, Math.round((activeCount / Math.max(1, maxCashiers)) * 100))}%`
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => void fetchMembers()}
            disabled={loadingList}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 px-3 py-1.5 text-xs font-semibold text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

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

      {/* Form Tambah Kasir */}
      <form
        onSubmit={handleCreateCashier}
        className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-amber-400" />
            Tambah Akun Kasir Baru
          </h3>
          {isQuotaFull && (
            <span className="text-[11px] font-semibold text-rose-400">
              Kuota penuh — upgrade paket untuk tambah kasir
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            required
            placeholder="Nama Lengkap Kasir"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
          />
          <input
            type="email"
            required
            placeholder="Email Login (kasir@toko.com)"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="Password (min. 6 karakter)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
          />
          <div className="flex gap-2">
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as 'cashier' | 'admin')}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
            >
              <option value="cashier">Kasir</option>
              {userRole === 'owner' && <option value="admin">Admin</option>}
            </select>
            <button
              type="submit"
              disabled={busyAction === 'create' || isQuotaFull || !isStoreLicensed}
              className="flex-1 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 px-4 py-2 text-xs font-bold text-slate-950 transition-all"
            >
              {busyAction === 'create' ? 'Menyimpan...' : 'Tambah'}
            </button>
          </div>
        </div>
      </form>

      {/* Daftar Anggota Toko */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/70 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3 font-semibold">Nama</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {members.map((m) => {
                const isSelf = m.user_id === user?.id;
                const lockedOwnerForAdmin =
                  m.role === 'owner' && userRole !== 'owner';

                return (
                  <tr key={m.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-white">
                      {m.full_name}
                      {isSelf && (
                        <span className="ml-2 text-[10px] font-medium text-amber-400">
                          (Anda)
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 uppercase font-mono text-slate-300">
                      {m.role}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          m.is_active
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-slate-700/50 text-slate-400'
                        }`}
                      >
                        {m.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={
                            isSelf ||
                            lockedOwnerForAdmin ||
                            busyAction === `toggle-${m.id}`
                          }
                          onClick={() => void handleToggleStatus(m)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-750 disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200"
                        >
                          <Power className="h-3 w-3" />
                          {m.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>

                        <button
                          type="button"
                          disabled={lockedOwnerForAdmin || !isStoreLicensed}
                          onClick={() => {
                            setResetTarget(m);
                            setNewPassword('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300"
                        >
                          <KeyRound className="h-3 w-3" />
                          Reset Password
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {members.length === 0 && !loadingList && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    Belum ada data anggota toko.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Reset Password */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-amber-400" />
                Reset Password: {resetTarget.full_name}
              </h4>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleResetPassword} className="space-y-3">
              <input
                type="password"
                required
                minLength={6}
                placeholder="Password baru (min. 6 karakter)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busyAction === `reset-${resetTarget.id}`}
                  className="rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 px-4 py-2 text-xs font-bold text-slate-950"
                >
                  {busyAction === `reset-${resetTarget.id}`
                    ? 'Menyimpan...'
                    : 'Simpan Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
