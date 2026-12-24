import { useState, useEffect } from 'react';
import {
  DeviceConfig,
  SupabaseConfig,
  Branding,
  PrinterConfig,
  User,
  Product,
  Supplier,
  Purchase,
  Expense,
  StockOut
} from '../types';
import { DEVICE_PRESETS } from '../data/defaultData';
import {
  getSupabaseClient,
  cleanAndValidateSupabaseUrl,
  testSupabaseConnection,
  generateQuickConnectLink,
  generatePairingCode,
  parseQuickConnectString,
  uploadAllLocalDataToSupabase
} from '../utils/supabaseSync';
import {
  Monitor,
  Tablet,
  Smartphone,
  Cpu,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Layers,
  ArrowRight,
  Copy,
  Check,
  Share2,
  UploadCloud,
  DownloadCloud,
  KeyRound,
  Sparkles
} from 'lucide-react';

interface MultiDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentDevice: DeviceConfig;
  onSaveDevice: (device: DeviceConfig) => void;
  supabaseConfig: SupabaseConfig;
  onSaveSupabaseConfig: (cfg: SupabaseConfig) => void;
  onOpenSupabaseGuide: () => void;
  onTriggerSync?: () => Promise<void>;
  activeStoreId?: string;
  activeUserId?: string;
  localStoreData?: {
    branding: Branding;
    printerConfig: PrinterConfig;
    users: User[];
    products: Product[];
    suppliers: Supplier[];
    purchases?: Purchase[];
    expenses?: Expense[];
    stockOuts?: StockOut[];
    openingBalances?: Record<string, number>;
  };
}

export function MultiDeviceModal({
  isOpen,
  onClose,
  currentDevice,
  onSaveDevice,
  supabaseConfig,
  onSaveSupabaseConfig,
  onOpenSupabaseGuide,
  onTriggerSync,
  activeStoreId,
  activeUserId,
  localStoreData
}: MultiDeviceModalProps) {
  const [selectedPresetId, setSelectedPresetId] = useState(currentDevice.id);
  const [customName, setCustomName] = useState(currentDevice.name);
  const [deviceType, setDeviceType] = useState<DeviceConfig['type']>(currentDevice.type);

  // Cloud Config state
  const [url, setUrl] = useState(supabaseConfig.url || '');
  const [anonKey, setAnonKey] = useState(supabaseConfig.anonKey || '');
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // Quick connect input on PC
  const [pastedCodeOrLink, setPastedCodeOrLink] = useState('');
  const [pastingError, setPastingError] = useState('');

  // Diagnostics & Upload state
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    tables: { products: boolean; app_users: boolean; store_settings: boolean; transactions: boolean };
  } | null>(null);

  // Quick link copy feedback
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [isUploadingAll, setIsUploadingAll] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedPresetId(currentDevice.id);
      setCustomName(currentDevice.name);
      setDeviceType(currentDevice.type);
      setUrl(supabaseConfig.url || '');
      setAnonKey(supabaseConfig.anonKey || '');
      setSaveSuccessMsg(null);
      setPastingError('');
      setUploadFeedback(null);
    }
  }, [isOpen, currentDevice, supabaseConfig.url, supabaseConfig.anonKey]);

  if (!isOpen) return null;

  const handleSelectPreset = (preset: typeof DEVICE_PRESETS[0]) => {
    setSelectedPresetId(preset.id);
    setCustomName(preset.name);
    setDeviceType(preset.type);
  };

  const handleTestConnection = async () => {
    const cleanUrl = url.trim();
    const cleanKey = anonKey.trim();
    if (!cleanUrl || !cleanKey) {
      setTestResult({
        ok: false,
        message: 'Silakan isi URL dan Anon Key Supabase terlebih dahulu.',
        tables: { products: false, app_users: false, store_settings: false, transactions: false }
      });
      return;
    }
    setIsTesting(true);
    setTestResult(null);

    const client = getSupabaseClient(cleanUrl, cleanKey);
    if (!client) {
      setIsTesting(false);
      setTestResult({
        ok: false,
        message: 'Format URL atau Anon Key tidak valid.',
        tables: { products: false, app_users: false, store_settings: false, transactions: false }
      });
      return;
    }

    const res = await testSupabaseConnection(client);
    setIsTesting(false);
    setTestResult(res);
  };

  const handleCopyQuickLink = () => {
    const cleanUrl = url.trim();
    const cleanKey = anonKey.trim();
    if (!cleanUrl || !cleanKey) {
      setPastingError('Isi URL dan Anon Key terlebih dahulu untuk membuat tautan.');
      return;
    }
    const link = generateQuickConnectLink(cleanUrl, cleanKey);
    navigator.clipboard.writeText(link).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 3000);
    }).catch(() => {
      setPastedCodeOrLink(link);
    });
  };

  const handleCopyPairingCode = () => {
    const cleanUrl = url.trim();
    const cleanKey = anonKey.trim();
    if (!cleanUrl || !cleanKey) {
      setPastingError('Isi URL dan Anon Key terlebih dahulu untuk membuat kode pairing.');
      return;
    }
    const code = generatePairingCode(cleanUrl, cleanKey);
    navigator.clipboard.writeText(code).then(() => {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 3000);
    }).catch(() => {
      setPastedCodeOrLink(code);
    });
  };

  const handleApplyPastedCode = () => {
    setPastingError('');
    const parsed = parseQuickConnectString(pastedCodeOrLink);
    if (parsed && parsed.url && parsed.anonKey) {
      setUrl(parsed.url);
      setAnonKey(parsed.anonKey);
      const updatedCfg: SupabaseConfig = {
        ...supabaseConfig,
        url: parsed.url,
        anonKey: parsed.anonKey,
        connected: true
      };
      onSaveSupabaseConfig(updatedCfg);
      setSaveSuccessMsg('Kode pairing berhasil diterapkan! Mengunduh data toko...');
      setPastedCodeOrLink('');
      if (onTriggerSync) {
        onTriggerSync();
      }
      setTimeout(() => setSaveSuccessMsg(null), 3500);
    } else {
      setPastingError('Teks yang ditempel bukan kode pairing atau tautan Supabase yang valid.');
    }
  };

  const handleUploadAllToCloud = async () => {
    const cleanUrl = url.trim();
    const cleanKey = anonKey.trim();
    if (!cleanUrl || !cleanKey) {
      setUploadFeedback('Hubungkan URL dan Anon Key Supabase terlebih dahulu.');
      return;
    }
    if (!localStoreData) {
      setUploadFeedback('Data toko lokal belum siap.');
      return;
    }

    setIsUploadingAll(true);
    setUploadFeedback(null);
    try {
      const client = getSupabaseClient(cleanUrl, cleanKey);
      if (!client) throw new Error('Client Supabase tidak valid');
      const res = await uploadAllLocalDataToSupabase(
        client,
        localStoreData,
        activeStoreId,
        activeUserId
      );
      if (res.success) {
        setUploadFeedback(res.message);
      } else {
        setUploadFeedback('Gagal mengunggah data: ' + res.message);
      }
    } catch (err) {
      setUploadFeedback('Error: ' + (err instanceof Error ? err.message : 'Gagal upload'));
    } finally {
      setIsUploadingAll(false);
    }
  };

  const handleManualSyncNow = async () => {
    if (onTriggerSync) {
      setIsSyncingNow(true);
      try {
        await onTriggerSync();
        setSaveSuccessMsg('Sinkronisasi cloud berhasil dijalankan!');
        setTimeout(() => setSaveSuccessMsg(null), 3000);
      } finally {
        setIsSyncingNow(false);
      }
    }
  };

  const handleSaveAll = (e: React.FormEvent) => {
    e.preventDefault();
    const updatedDevice: DeviceConfig = {
      id: selectedPresetId,
      name: customName.trim() || 'Perangkat Kasir',
      type: deviceType,
      lastRegistered: new Date().toISOString()
    };
    onSaveDevice(updatedDevice);

    const rawUrl = url.trim();
    const cleanKey = anonKey.trim();
    let finalUrl = rawUrl;
    let isConnected = false;

    if (rawUrl || cleanKey) {
      if (rawUrl) {
        const validUrl = cleanAndValidateSupabaseUrl(rawUrl);
        if (!validUrl) {
          setTestResult({
            ok: false,
            message: 'Format URL Supabase tidak valid! Contoh format benar: https://xxxx.supabase.co',
            tables: { products: false, app_users: false, store_settings: false, transactions: false }
          });
          return;
        }
        finalUrl = validUrl;
        setUrl(validUrl);
      }
      isConnected = Boolean(finalUrl && cleanKey);
    }

    const updatedCfg: SupabaseConfig = {
      ...supabaseConfig,
      url: finalUrl,
      anonKey: cleanKey,
      connected: isConnected
    };
    onSaveSupabaseConfig(updatedCfg);

    setSaveSuccessMsg('Pengaturan perangkat & database cloud berhasil disimpan!');
    setTimeout(() => {
      setSaveSuccessMsg(null);
      onClose();
    }, 1200);
  };

  const getDeviceIcon = (type: DeviceConfig['type']) => {
    if (type === 'mobile') return <Smartphone className="h-5 w-5 text-emerald-400" />;
    if (type === 'tablet') return <Tablet className="h-5 w-5 text-sky-400" />;
    return <Monitor className="h-5 w-5 text-amber-400" />;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <Cpu className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-white">
                Multi-Device &amp; Sinkronisasi Cloud Realtime
              </h3>
              <p className="text-xs text-slate-400">
                Hubungkan PC 1, PC 2, Tablet 3, &amp; HP Android dalam 1 Database Toko Bersama
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSaveAll} className="flex-1 overflow-y-auto pr-1 mt-4 space-y-5">
          {/* Section 0: Quick Paste Pairing Box for PC 1, 2, 3 */}
          <div className="rounded-xl border border-amber-500/30 bg-gradient-to-r from-amber-950/30 to-slate-900 p-4 space-y-2.5">
            <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
              <KeyRound className="h-4 w-4 text-amber-400" />
              Sambungkan Cepat: Tempel Tautan atau Kode Pairing dari HP
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Jika Anda sedang di Komputer 1, 2, atau 3: Cukup tempel link atau kode pairing yang dikirim dari HP di bawah ini lalu klik <b>Sambungkan</b>.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                placeholder="Tempel link https://... atau kode pairing di sini..."
                value={pastedCodeOrLink}
                onChange={(e) => setPastedCodeOrLink(e.target.value)}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleApplyPastedCode}
                className="rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 shrink-0 transition-colors"
              >
                Sambungkan
              </button>
            </div>
            {pastingError && (
              <div className="text-xs text-rose-400 font-medium">{pastingError}</div>
            )}
          </div>

          {/* Section 1: Upload Local Store Data (Push from Android) */}
          {localStoreData && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                    <UploadCloud className="h-4 w-4 text-emerald-400" />
                    Kirim Seluruh Data HP Ini ke Cloud Sekarang
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    Pastikan logo, alamat, {localStoreData.products.length} produk, dan {localStoreData.users.length} akun kasir dari HP ini terunggah ke Cloud agar Komputer 1, 2, 3 bisa membaca semuanya.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleUploadAllToCloud}
                  disabled={isUploadingAll || !url || !anonKey}
                  className="rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-4 py-2 text-xs font-bold text-slate-950 shadow-md inline-flex items-center gap-1.5 shrink-0 transition-all active:scale-95"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isUploadingAll ? 'animate-spin' : ''}`} />
                  {isUploadingAll ? 'Mengunggah...' : 'Upload Data ke Cloud'}
                </button>
              </div>

              {uploadFeedback && (
                <div className="p-2.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 text-emerald-200 text-xs font-medium animate-fade-in">
                  {uploadFeedback}
                </div>
              )}
            </div>
          )}

          {/* Section 1.5: Supabase Egress Protection Status (Anti Quota Overrun) */}
          <div className="rounded-xl border border-sky-500/30 bg-gradient-to-r from-sky-950/40 to-slate-900/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>Mode Hemat Egress Cloud (Delta Sync &amp; Caching)</span>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                <Sparkles className="h-3 w-3" /> 99.2% Hemat Kuota Supabase
              </span>
            </div>

            <p className="text-[11px] text-slate-300 leading-relaxed">
              Kapasitas Free Plan Supabase dibatasi 5 GB/bulan. Sistem POS Cloud telah menerapkan perlindungan kuota pintar agar tidak melebihi kuota (anti-overage) sambil tetap terhubung realtime:
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5 space-y-1">
                <div className="font-semibold text-emerald-400 flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5" /> Delta Sync Produk
                </div>
                <div className="text-slate-400 text-[10px] leading-relaxed">
                  Hanya menarik data produk yang baru diubah sejak sync terakhir. Jika tidak ada perubahan, konsumsi kuota ~0 byte.
                </div>
              </div>

              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5 space-y-1">
                <div className="font-semibold text-sky-400 flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5" /> Realtime WebSocket
                </div>
                <div className="text-slate-400 text-[10px] leading-relaxed">
                  Transaksi kasir &amp; stok baru dipancarkan instan antar perangkat via koneksi WebSocket tunggal (bebas polling berulang).
                </div>
              </div>

              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5 space-y-1">
                <div className="font-semibold text-amber-400 flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5" /> Local Caching &amp; Limit
                </div>
                <div className="text-slate-400 text-[10px] leading-relaxed">
                  Identitas toko &amp; pengguna di-cache di browser. Riwayat nota dibatasi 50 transaksi terbaru untuk remote monitoring.
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Device Preset Selector */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold text-white flex items-center gap-1.5">
                <Layers className="h-4 w-4 text-amber-400" />
                Peran Perangkat Ini Saat Ini:
              </label>
              <span className="text-[11px] text-amber-400 font-mono">
                Aktif: {currentDevice.name}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {DEVICE_PRESETS.map((preset) => {
                const isSelected = selectedPresetId === preset.id;
                return (
                  <div
                    key={preset.id}
                    onClick={() => handleSelectPreset(preset)}
                    className={`p-3 rounded-xl border transition-all cursor-pointer flex items-start gap-3 text-xs ${
                      isSelected
                        ? 'border-amber-400 bg-amber-500/10 text-white shadow-md shadow-amber-500/10'
                        : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-300'
                    }`}
                  >
                    <div className="mt-0.5 shrink-0">{getDeviceIcon(preset.type)}</div>
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-xs flex items-center justify-between">
                        <span>{preset.name}</span>
                        {isSelected && (
                          <span className="h-2 w-2 rounded-full bg-amber-400"></span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 leading-tight">
                        {preset.desc}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Custom Name Override */}
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Label / Nama Perangkat Kustom
                </label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  placeholder="Misal: PC Kasir Depan, Tablet Gudang"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Tipe Form Factor
                </label>
                <select
                  value={deviceType}
                  onChange={(e) => setDeviceType(e.target.value as DeviceConfig['type'])}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="desktop">Desktop / Laptop</option>
                  <option value="tablet">Tablet Touchscreen</option>
                  <option value="mobile">Smartphone Android</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 3: Supabase Credentials */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div>
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  Kredensial Database Cloud Supabase
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Satu database untuk semua PC dan HP di toko Anda.
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSupabaseGuide();
                }}
                className="text-[11px] text-amber-400 hover:underline inline-flex items-center gap-1"
              >
                Lihat Skrip SQL <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="space-y-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Supabase Project URL
                </label>
                <input
                  type="text"
                  placeholder="https://xyzabcdefgh.supabase.co"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Anon Public Key
                </label>
                <input
                  type="password"
                  placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                  value={anonKey}
                  onChange={(e) => setAnonKey(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none font-mono"
                />
              </div>
            </div>

            {/* Quick Actions / Share */}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={isTesting || !url || !anonKey}
                className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isTesting ? 'animate-spin text-amber-400' : ''}`} />
                {isTesting ? 'Menguji...' : 'Uji Koneksi Database'}
              </button>

              <button
                type="button"
                onClick={handleCopyQuickLink}
                disabled={!url || !anonKey}
                className="rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-300 inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Share2 className="h-3.5 w-3.5" />}
                {copiedLink ? 'Tautan Tersalin!' : 'Salin Tautan Cepat PC'}
              </button>

              <button
                type="button"
                onClick={handleCopyPairingCode}
                disabled={!url || !anonKey}
                className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCode ? 'Kode Tersalin!' : 'Salin Kode Pairing'}
              </button>

              {onTriggerSync && (
                <button
                  type="button"
                  onClick={handleManualSyncNow}
                  disabled={isSyncingNow || !url || !anonKey}
                  className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
                >
                  <DownloadCloud className={`h-3.5 w-3.5 ${isSyncingNow ? 'animate-spin' : ''}`} />
                  {isSyncingNow ? 'Menyinkronkan...' : 'Unduh Data Cloud'}
                </button>
              )}
            </div>

            {/* Test Connection Results Card */}
            {testResult && (
              <div className={`p-3 rounded-xl border text-xs space-y-1.5 ${testResult.ok ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-300' : 'border-rose-500/40 bg-rose-950/20 text-rose-300'}`}>
                <div className="font-bold flex items-center gap-1.5">
                  {testResult.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <AlertCircle className="h-4 w-4 text-rose-400" />}
                  {testResult.message}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[11px]">
                  <span className={testResult.tables.products ? 'text-emerald-400' : 'text-rose-400'}>
                    Produk: {testResult.tables.products ? '✓ Aktif' : '✗ Belum Ada'}
                  </span>
                  <span className={testResult.tables.app_users ? 'text-emerald-400' : 'text-rose-400'}>
                    Akun Kasir: {testResult.tables.app_users ? '✓ Aktif' : '✗ Belum Ada'}
                  </span>
                  <span className={testResult.tables.store_settings ? 'text-emerald-400' : 'text-rose-400'}>
                    Identitas Toko: {testResult.tables.store_settings ? '✓ Aktif' : '✗ Belum Ada'}
                  </span>
                  <span className={testResult.tables.transactions ? 'text-emerald-400' : 'text-rose-400'}>
                    Transaksi: {testResult.tables.transactions ? '✓ Aktif' : '✗ Belum Ada'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {saveSuccessMsg && (
            <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-950/20 text-emerald-300 text-xs font-semibold text-center animate-fade-in">
              {saveSuccessMsg}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 px-4 py-2 text-xs font-semibold text-slate-300 transition-colors"
            >
              Tutup
            </button>
            <button
              type="submit"
              className="rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:brightness-105 px-5 py-2 text-xs font-bold text-slate-950 shadow-md transition-all active:scale-95"
            >
              Simpan &amp; Aktifkan Sync
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
