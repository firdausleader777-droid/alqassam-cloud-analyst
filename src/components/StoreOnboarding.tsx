import React, { useState } from 'react';
import { Store, Plus, Building2, CheckCircle2, AlertCircle, LogOut } from 'lucide-react';
import { useStore } from '../contexts/StoreContext';

interface StoreOnboardingProps {
  mode?: 'auto' | 'create' | 'switcher';
  onStoreCreated?: (storeId: string) => void;
}

export function StoreOnboarding({
  mode = 'auto',
  onStoreCreated
}: StoreOnboardingProps) {
  const {
    supabase,
    user,
    memberships,
    activeStoreId,
    switchStore,
    refreshStores,
    logout
  } = useStore();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [storeName, setStoreName] = useState('');
  const [address, setAddress] = useState('');
  const [ownerName, setOwnerName] = useState(
    () => (user?.user_metadata?.full_name as string | undefined) || ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const mustOnboard = memberships.length === 0;
  const shouldShowForm = mode === 'create' || mustOnboard || showCreateForm;

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) {
      setErrorMsg('Koneksi Supabase belum terkonfigurasi.');
      return;
    }

    const cleanStore = storeName.trim();
    const cleanOwner = ownerName.trim();
    const cleanAddress = address.trim();

    if (!cleanStore || !cleanOwner) {
      setErrorMsg('Nama toko dan nama pemilik wajib diisi.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const { data: newStoreId, error } = await supabase.rpc(
        'create_new_store_with_owner',
        {
          p_store_name: cleanStore,
          p_address: cleanAddress,
          p_owner_name: cleanOwner
        }
      );

      if (error) {
        throw new Error(error.message);
      }

      if (newStoreId) {
        try {
          localStorage.setItem('aq_active_store_id', String(newStoreId));
        } catch {
          // ignore
        }
      }

      await refreshStores();
      if (newStoreId) {
        switchStore(String(newStoreId));
        onStoreCreated?.(String(newStoreId));
      }

      setStoreName('');
      setAddress('');
      setShowCreateForm(false);
      setSuccessMsg(`Toko "${cleanStore}" berhasil dibuat (Trial 14 hari aktif).`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal membuat toko baru.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Mode dropdown pindah cabang (jika punya > 1 cabang)
  if (!shouldShowForm) {
    if (memberships.length <= 1 && mode === 'switcher') {
      return null;
    }

    return (
      <div className="flex flex-wrap items-center gap-2">
        {memberships.length > 1 && (
          <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5">
            <Building2 className="h-4 w-4 text-amber-400 shrink-0" />
            <label htmlFor="branch-switcher" className="sr-only">
              Pilih Cabang Toko
            </label>
            <select
              id="branch-switcher"
              value={activeStoreId ?? ''}
              onChange={(e) => switchStore(e.target.value)}
              className="bg-transparent text-xs font-semibold text-white focus:outline-none cursor-pointer"
            >
              {memberships.map((m) => (
                <option
                  key={m.store_id}
                  value={m.store_id}
                  className="bg-slate-900 text-white"
                >
                  {m.store.name} ({m.role.toUpperCase()})
                </option>
              ))}
            </select>
          </div>
        )}

        {mode === 'auto' && (
          <button
            type="button"
            onClick={() => setShowCreateForm(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-300 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Cabang Baru
          </button>
        )}
      </div>
    );
  }

  const formCard = (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-xl">
      <div className="flex items-start justify-between gap-3 mb-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
            <Store className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">
              {mustOnboard ? 'Daftarkan Toko Pertama Anda' : 'Tambah Cabang Toko'}
            </h2>
            <p className="text-xs text-slate-400">
              Otomatis aktif paket Trial 14 hari (maks. 2 kasir).
            </p>
          </div>
        </div>

        {mustOnboard ? (
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowCreateForm(false)}
            className="text-xs text-slate-400 hover:text-white"
          >
            Batal
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleCreateStore} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            Nama Toko / Cabang
          </label>
          <input
            type="text"
            required
            placeholder="Contoh: Toko Maju Jaya Cabang Pusat"
            value={storeName}
            onChange={(e) => setStoreName(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            Nama Pemilik (Owner)
          </label>
          <input
            type="text"
            required
            placeholder="Nama lengkap Anda"
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            Alamat Toko
          </label>
          <textarea
            rows={2}
            placeholder="Jl. Pemuda No. 88, Jakarta"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 py-2.5 text-sm font-bold text-slate-950 transition-all shadow-lg shadow-amber-500/20"
        >
          {submitting ? 'Membuat Toko...' : 'Buat Toko & Mulai Trial 14 Hari'}
        </button>
      </form>
    </div>
  );

  if (!mustOnboard && mode !== 'create') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
        {formCard}
      </div>
    );
  }

  return formCard;
}
