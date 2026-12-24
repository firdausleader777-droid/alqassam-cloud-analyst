import React from 'react';
import {
  AlertTriangle,
  Lock,
  MessageCircle,
  FileBarChart2,
  LogOut
} from 'lucide-react';
import { useStore } from '../contexts/StoreContext';
import { SAAS_CONFIG } from '../config/saasConfig';

interface LicenseGuardProps {
  children: React.ReactNode;
  /** Nomor WhatsApp Admin SaaS (format internasional tanpa +, mis. 6281234567890) */
  adminWaPhone?: string;
  /** Set true saat user sedang membuka menu Laporan agar tetap bisa read-only */
  isReportView?: boolean;
  /** Callback opsional untuk memindahkan user ke halaman Laporan saat transaksi diblokir */
  onOpenReports?: () => void;
  /** Callback opsional untuk membuka halaman Paket & Harga */
  onOpenPricing?: () => void;
}

export function LicenseGuard({
  children,
  adminWaPhone = SAAS_CONFIG.adminWaPhone,
  isReportView = false,
  onOpenReports,
  onOpenPricing
}: LicenseGuardProps) {
  const {
    currentStore,
    isStoreLicensed,
    daysRemaining,
    loading,
    logout
  } = useStore();

  if (loading || !currentStore) {
    return <>{children}</>;
  }

  const sanitizedWa = adminWaPhone.replace(/\D/g, '') || '6281234567890';
  const waText = encodeURIComponent(
    `Halo Admin, saya ingin perpanjang lisensi toko "${currentStore.name}" (ID: ${currentStore.id}, status: ${currentStore.license_status}).`
  );
  const waUrl = `https://wa.me/${sanitizedWa}?text=${waText}`;

  const expiresDateLabel = currentStore.license_expires_at
    ? new Date(currentStore.license_expires_at).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      })
    : '-';

  // 1. Jika lisensi expired / suspended:
  //    - Tetap izinkan lihat laporan jika `isReportView === true` (mode baca)
  //    - Blokir halaman transaksi / operasional lain
  if (!isStoreLicensed) {
    if (isReportView) {
      return (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
            <div className="flex items-center gap-2.5">
              <Lock className="h-4 w-4 text-rose-400 shrink-0" />
              <span>
                <b>Mode Baca Laporan:</b> Lisensi toko <b>{currentStore.name}</b> berstatus{' '}
                <span className="uppercase font-bold">{currentStore.license_status}</span>. Input transaksi baru dinonaktifkan.
              </span>
            </div>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-bold text-slate-950 shrink-0 transition-colors"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Perpanjang via WA
            </a>
          </div>
          {children}
        </div>
      );
    }

    return (
      <div className="flex min-h-[60vh] items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-2xl border border-rose-500/40 bg-slate-900 p-6 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/15 text-rose-400">
            <Lock className="h-7 w-7" />
          </div>

          <h2 className="text-lg font-bold text-white">
            {currentStore.license_status === 'suspended'
              ? 'Akun Toko Ditangguhkan (Suspended)'
              : 'Masa Aktif Lisensi Toko Berakhir'}
          </h2>

          <p className="mt-2 text-xs text-slate-300 leading-relaxed">
            Toko <b className="text-white">{currentStore.name}</b> saat ini berstatus{' '}
            <span className="font-mono font-bold uppercase text-rose-400">
              {currentStore.license_status}
            </span>{' '}
            (berakhir pada <b>{expiresDateLabel}</b>). Transaksi kasir dan perubahan data diblokir sementara, namun data laporan Anda tetap aman.
          </p>

          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-xs font-bold text-slate-950 transition-all shadow-lg shadow-emerald-500/20"
            >
              <MessageCircle className="h-4 w-4" />
              Hubungi Admin via WhatsApp
            </a>

            {onOpenPricing && (
              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 px-4 py-2.5 text-xs font-semibold text-amber-300 transition-colors"
              >
                Lihat Paket &amp; Harga
              </button>
            )}

            {onOpenReports && (
              <button
                type="button"
                onClick={onOpenReports}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 px-4 py-2.5 text-xs font-semibold text-slate-200 transition-colors"
              >
                <FileBarChart2 className="h-4 w-4 text-amber-400" />
                Lihat Laporan (Read-Only)
              </button>
            )}

            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-slate-800 px-4 py-2.5 text-xs font-medium text-slate-400 hover:text-white transition-colors"
            >
              <LogOut className="h-4 w-4" />
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. Lisensi masih aktif, tetapi sisa masa aktif <= 5 hari -> tampilkan banner peringatan
  return (
    <div className="space-y-4">
      {daysRemaining <= 5 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-xs text-amber-200">
          <div className="flex items-start sm:items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              Masa aktif paket{' '}
              <b className="uppercase">{currentStore.license_plan}</b> (
              {currentStore.license_status === 'trial' ? 'Trial' : 'Aktif'}) tersisa{' '}
              <b className="text-amber-300">{daysRemaining} hari</b> (berakhir{' '}
              {expiresDateLabel}). Perpanjang agar operasional kasir tidak terhenti.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenPricing && (
              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex items-center justify-center rounded-lg border border-amber-500/40 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/15 transition-colors whitespace-nowrap"
              >
                Lihat Paket
              </button>
            )}
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 shrink-0 transition-colors whitespace-nowrap"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Perpanjang Sekarang
            </a>
          </div>
        </div>
      )}

      {children}
    </div>
  );
}
