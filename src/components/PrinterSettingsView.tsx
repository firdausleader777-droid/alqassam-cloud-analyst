import { useState, useEffect } from 'react';
import { PrinterConfig, Branding } from '../types';
import {
  getPrinterCapabilities,
  getHardwareStatus,
  connectUsbPrinter,
  disconnectUsbPrinterCache,
  connectSerialPrinter,
  disconnectSerialPrinter,
  connectBluetoothPrinter,
  disconnectBluetoothPrinter,
  dispatchTestEscPosPrint,
  dispatchOpenCashDrawer,
  HardwareStatus
} from '../utils/printerManager';
import { downloadWindowsSpoolerScript } from '../utils/escposPrinter';
import { formatRupiah } from '../utils/storage';
import {
  Printer,
  Save,
  Check,
  Laptop,
  Usb,
  Bluetooth,
  Globe,
  Scissors,
  KeyRound,
  Zap,
  AlertTriangle,
  Unplug,
  Download,
  RefreshCw
} from 'lucide-react';

interface PrinterSettingsViewProps {
  printerConfig: PrinterConfig;
  branding?: Branding;
  onSavePrinterConfig: (cfg: PrinterConfig) => void;
  onTestPrint: () => void;
  currentDeviceName?: string;
}

export function PrinterSettingsView({
  printerConfig,
  branding,
  onSavePrinterConfig,
  onTestPrint,
  currentDeviceName
}: PrinterSettingsViewProps) {
  const initialPaper: '58mm' | '80mm' =
    printerConfig.paperWidth === '80mm' ? '80mm' : '58mm';

  const [form, setForm] = useState<PrinterConfig>({
    ...printerConfig,
    brandPreset: initialPaper === '80mm' ? 'generic80' : 'generic58',
    connectionMode:
      printerConfig.connectionMode === 'webusb' || printerConfig.connectionMode === 'bluetooth'
        ? printerConfig.connectionMode
        : 'browser',
    printerName:
      printerConfig.printerName ||
      (initialPaper === '80mm' ? 'Universal Thermal 80mm' : 'Universal Thermal 58mm'),
    paperWidth: initialPaper,
    charsPerLine: initialPaper === '80mm' ? 48 : 32,
    charsPerLine80mm: 48,
    fontSizeScale: printerConfig.fontSizeScale === 'large' ? 'large' : 'normal',
    darkness: printerConfig.darkness || 'ultra',
    boldText: printerConfig.boldText ?? true,
    showCashier: printerConfig.showCashier ?? true,
    showCustomer: printerConfig.showCustomer ?? true,
    autoPrintOnCheckout: printerConfig.autoPrintOnCheckout ?? false,
    autoCut: printerConfig.autoCut ?? initialPaper === '80mm',
    cutMode: 'partial',
    openDrawer: printerConfig.openDrawer ?? false,
    drawerPin: 2
  });

  const [savedFeedback, setSavedFeedback] = useState(false);
  const [hwFeedback, setHwFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [isTestingHardware, setIsTestingHardware] = useState(false);

  const capabilities = getPrinterCapabilities();
  const [hwStatus, setHwStatus] = useState<HardwareStatus>({
    usbConnected: false,
    usbName: '',
    serialConnected: false,
    serialName: '',
    bluetoothConnected: false,
    bluetoothName: ''
  });

  const refreshHardwareStatus = async () => {
    const status = await getHardwareStatus();
    setHwStatus(status);
  };

  useEffect(() => {
    refreshHardwareStatus();
  }, []);

  const handleSelectPaper = (width: '58mm' | '80mm') => {
    setForm((prev) => ({
      ...prev,
      brandPreset: width === '80mm' ? 'generic80' : 'generic58',
      paperWidth: width,
      charsPerLine: width === '80mm' ? 48 : 32,
      charsPerLine80mm: 48,
      printerName:
        width === '80mm' ? 'Universal Thermal 80mm' : 'Universal Thermal 58mm',
      autoCut: width === '80mm' ? true : prev.autoCut
    }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSavePrinterConfig(form);
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 3000);
  };

  const handlePairUsb = async () => {
    setHwFeedback(null);
    const res = await connectUsbPrinter();
    setHwFeedback({ text: res.message, isError: !res.success });
    if (res.success) {
      setForm((prev) => ({ ...prev, usbDeviceName: res.deviceName }));
    }
    await refreshHardwareStatus();
  };

  const handleDisconnectUsb = () => {
    disconnectUsbPrinterCache();
    setForm((prev) => ({ ...prev, usbDeviceName: undefined }));
    setHwFeedback({ text: 'Printer USB dilepas dari perangkat ini.' });
    refreshHardwareStatus();
  };

  const handlePairSerial = async () => {
    setHwFeedback(null);
    const res = await connectSerialPrinter(form.baudRate || 9600);
    setHwFeedback({ text: res.message, isError: !res.success });
    if (res.success) {
      setForm((prev) => ({ ...prev, serialPortLabel: res.deviceName }));
    }
    await refreshHardwareStatus();
  };

  const handleDisconnectSerial = async () => {
    await disconnectSerialPrinter();
    setForm((prev) => ({ ...prev, serialPortLabel: undefined }));
    setHwFeedback({ text: 'Port Serial/COM USB dilepas.' });
    await refreshHardwareStatus();
  };

  const handlePairBluetooth = async () => {
    setHwFeedback(null);
    const res = await connectBluetoothPrinter();
    setHwFeedback({ text: res.message, isError: !res.success });
    if (res.success) {
      setForm((prev) => ({ ...prev, bluetoothDeviceName: res.deviceName }));
    }
    await refreshHardwareStatus();
  };

  const handleDisconnectBluetooth = () => {
    disconnectBluetoothPrinter();
    setForm((prev) => ({ ...prev, bluetoothDeviceName: undefined }));
    setHwFeedback({ text: 'Koneksi Bluetooth diputuskan.' });
    refreshHardwareStatus();
  };

  const handleRunTestPrint = async () => {
    onSavePrinterConfig(form);

    if ((form.connectionMode || 'browser') === 'browser') {
      onTestPrint();
      return;
    }

    setIsTestingHardware(true);
    setHwFeedback(null);
    const res = await dispatchTestEscPosPrint(form);
    setIsTestingHardware(false);

    if (res.success) {
      setHwFeedback({ text: `✓ ${res.message}` });
    } else {
      setHwFeedback({
        text: `${res.message} — Membuka pratinjau cetak browser.`,
        isError: true
      });
      onTestPrint();
    }
  };

  const handleRunTestDrawer = async () => {
    setIsTestingHardware(true);
    setHwFeedback(null);
    const res = await dispatchOpenCashDrawer(form);
    setIsTestingHardware(false);
    setHwFeedback({ text: res.message, isError: !res.success });
  };

  const connectionMode = form.connectionMode || 'browser';
  const is80mm = form.paperWidth === '80mm';

  return (
    <div className="space-y-6">
      {/* Clean Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Printer className="h-5 w-5 text-amber-400" />
            Pengaturan Printer POS Universal
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1 font-mono tabular-nums">
            <span className="text-slate-300 font-sans font-medium">
              {currentDeviceName || 'Perangkat Kasir Lokal'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Universal {form.paperWidth}</span>
            <span aria-hidden="true">·</span>
            <span>{is80mm ? '48 Kolom' : '32 Kolom'}</span>
            <span aria-hidden="true">·</span>
            <span>
              {connectionMode === 'browser'
                ? 'Dialog Sistem Browser'
                : connectionMode === 'webusb'
                ? 'Direct USB'
                : 'Bluetooth'}
            </span>
          </div>
        </div>

        <div className="text-xs text-slate-400 flex items-center gap-1.5">
          <Laptop className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span>Profil tersimpan lokal di perangkat ini</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: FOCUSED UNIVERSAL CONTROLS */}
        <form onSubmit={handleSave} className="lg:col-span-7 space-y-5">
          {/* 1. Universal 58mm / 80mm Selection */}
          <section className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-3.5">
            <div>
              <h3 className="text-sm font-bold text-white">1. Ukuran Kertas Thermal Universal</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Mendukung semua merk printer kasir (Epson, Xprinter, Blueprint, Rongta, Zjiang, Panda, Iware, Sunmi, dll).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleSelectPaper('58mm')}
                className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                  !is80mm
                    ? 'border-amber-400 bg-amber-400/10 text-white'
                    : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white">Universal 58mm</span>
                  <span className="text-xs font-mono text-amber-300 tabular-nums">32 Kolom</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Printer mini USB, Bluetooth mobile, &amp; mesin kasir portabel 58mm.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSelectPaper('80mm')}
                className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                  is80mm
                    ? 'border-amber-400 bg-amber-400/10 text-white'
                    : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white">Universal 80mm</span>
                  <span className="text-xs font-mono text-amber-300 tabular-nums">48 Kolom</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Printer kasir desktop 80mm dengan hasil cetak lebar &amp; auto-cutter.
                </p>
              </button>
            </div>
          </section>

          {/* 2. Jalur Koneksi */}
          <section className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-3.5">
            <div>
              <h3 className="text-sm font-bold text-white">2. Jalur Koneksi</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Gunakan Dialog Browser untuk semua merk printer, atau Direct USB / Bluetooth tanpa dialog.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {[
                { id: 'browser', label: 'Dialog Browser', sub: 'Semua Printer OS', icon: Globe },
                { id: 'webusb', label: 'Direct USB', sub: 'Tanpa Dialog', icon: Usb },
                { id: 'bluetooth', label: 'Bluetooth', sub: 'Printer Mobile', icon: Bluetooth }
              ].map((m) => {
                const Icon = m.icon;
                const active = connectionMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        connectionMode: m.id as PrinterConfig['connectionMode']
                      })
                    }
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'border-amber-400 bg-amber-400/10 text-white'
                        : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <Icon className={`h-4 w-4 mb-1.5 ${active ? 'text-amber-400' : 'text-slate-400'}`} />
                    <div className="text-xs font-bold text-white leading-tight">{m.label}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{m.sub}</div>
                  </button>
                );
              })}
            </div>

            {connectionMode === 'webusb' && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 space-y-3">
                {/* Channel A: Windows PC Driver Bridge */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
                  <div className="text-xs flex-1 min-w-[200px]">
                    <div className="font-semibold text-white flex items-center gap-2">
                      <span>Windows PC Driver Bridge (Eppos / USB001)</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                          hwStatus.spoolerRunning
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {hwStatus.spoolerRunning ? 'Aktif' : 'Belum Jalan'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Cetak langsung ke driver printer USB Windows (winspool.Drv RAW) tanpa bentrok driver.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        downloadWindowsSpoolerScript();
                        setHwFeedback({
                          text: 'File "start_pos_direct_spooler.bat" diunduh. Klik dua kali di Windows PC agar USB cetak langsung tanpa dialog!'
                        });
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 text-xs font-bold cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download Driver Bridge</span>
                    </button>
                    <button
                      type="button"
                      onClick={refreshHardwareStatus}
                      className="p-1.5 rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                      title="Cek Status Bridge Windows"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {hwStatus.spoolerRunning && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pb-3 border-b border-slate-800/80 text-xs">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Pilih Printer Windows Target
                      </label>
                      <select
                        value={form.windowsPrinterName || hwStatus.spoolerDefaultPrinter || 'default'}
                        onChange={(e) =>
                          setForm({ ...form, windowsPrinterName: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                      >
                        <option value="default">
                          Default Windows ({hwStatus.spoolerDefaultPrinter || 'Otomatis'})
                        </option>
                        {(hwStatus.spoolerPrinters || []).map((pname) => (
                          <option key={pname} value={pname}>
                            {pname}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-end text-[11px] text-emerald-300 pb-1">
                      <span>✓ Terhubung ke Bridge Windows (127.0.0.1:8080)</span>
                    </div>
                  </div>
                )}

                {/* Channel B: Direct USB OTG (Android Tablet / WebUSB) */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs">
                    <div className="font-semibold text-white">
                      {hwStatus.usbConnected
                        ? `USB OTG Terhubung: ${hwStatus.usbName}`
                        : form.usbDeviceName
                        ? `USB Tersimpan: ${form.usbDeviceName}`
                        : 'Direct USB OTG (Tablet Android / WebUSB)'}
                    </div>
                    {!capabilities.webusb && (
                      <div className="text-[11px] text-amber-300 mt-1 flex items-center gap-1">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>Gunakan Chrome/Edge untuk WebUSB OTG atau Windows Bridge di atas.</span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePairUsb}
                      disabled={!capabilities.webusb}
                      className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {hwStatus.usbConnected ? 'Ganti USB' : 'Hubungkan USB'}
                    </button>
                    {hwStatus.usbConnected && (
                      <button
                        type="button"
                        onClick={handleDisconnectUsb}
                        className="p-2 rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                        title="Lepas USB"
                      >
                        <Unplug className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Channel C: USB Serial / COM (CH340 / PL2303 virtual COM printers) */}
                {capabilities.webserial && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs">
                    <div className="text-slate-300">
                      <span className="font-medium">Port Serial/COM USB: </span>
                      <span className="text-slate-400">
                        {hwStatus.serialConnected
                          ? hwStatus.serialName
                          : form.serialPortLabel || 'Opsional (untuk driver COM)'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={form.baudRate || 9600}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            baudRate: Number(e.target.value) as PrinterConfig['baudRate']
                          })
                        }
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value={9600}>9600 bps</option>
                        <option value={19200}>19200 bps</option>
                        <option value={38400}>38400 bps</option>
                        <option value={115200}>115200 bps</option>
                      </select>
                      <button
                        type="button"
                        onClick={handlePairSerial}
                        className="px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer"
                      >
                        {hwStatus.serialConnected ? 'Ganti COM' : 'Pilih Port COM'}
                      </button>
                      {hwStatus.serialConnected && (
                        <button
                          type="button"
                          onClick={handleDisconnectSerial}
                          className="p-1.5 rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                          title="Lepas Port COM"
                        >
                          <Unplug className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {connectionMode === 'bluetooth' && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="font-semibold text-white">
                    {hwStatus.bluetoothConnected
                      ? `Terhubung: ${hwStatus.bluetoothName}`
                      : form.bluetoothDeviceName
                      ? `Terakhir: ${form.bluetoothDeviceName}`
                      : 'Pasangkan printer Bluetooth thermal'}
                  </div>
                  {!capabilities.bluetooth && (
                    <div className="text-[11px] text-amber-300 mt-1 flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>WebBluetooth tidak aktif di browser ini, gunakan Dialog Browser.</span>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePairBluetooth}
                    disabled={!capabilities.bluetooth}
                    className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {hwStatus.bluetoothConnected ? 'Ganti BT' : 'Hubungkan Bluetooth'}
                  </button>
                  {hwStatus.bluetoothConnected && (
                    <button
                      type="button"
                      onClick={handleDisconnectBluetooth}
                      className="p-2 rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                      title="Putuskan Bluetooth"
                    >
                      <Unplug className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {hwFeedback && (
              <div
                className={`p-3 rounded-lg border text-xs ${
                  hwFeedback.isError
                    ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                    : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                }`}
              >
                {hwFeedback.text}
              </div>
            )}
          </section>

          {/* 3. Ketajaman & Kejernihan Cetak */}
          <section className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-white">3. Ketajaman &amp; Kejernihan Hasil Cetak</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Atur kepekatan hitam dan ketebalan huruf agar struk terbaca sangat jelas dan tidak pudar.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Kepekatan Tinta Thermal
                </label>
                <select
                  value={form.darkness || 'ultra'}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      darkness: e.target.value as PrinterConfig['darkness']
                    })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="normal">Normal</option>
                  <option value="pekat">Pekat (Tajam)</option>
                  <option value="ultra">Ultra Pekat (Hitam Solid - Rekomendasi)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Ukuran Huruf Struk
                </label>
                <select
                  value={form.fontSizeScale || 'normal'}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      fontSizeScale: e.target.value as PrinterConfig['fontSizeScale']
                    })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="normal">Standar Jelas (11.5px)</option>
                  <option value="large">Besar &amp; Lebih Jelas (13px)</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={form.boldText ?? true}
                onChange={(e) => setForm({ ...form, boldText: e.target.checked })}
                className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-amber-500"
              />
              <span>Tebalkan seluruh huruf &amp; angka (Double-Strike Anti-Pudar)</span>
            </label>
          </section>

          {/* 4. Otomasi Kasir */}
          <section className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">4. Otomasi Kasir</h3>

            <div className="divide-y divide-slate-800">
              <label className="py-2.5 flex items-center justify-between gap-4 cursor-pointer">
                <div className="flex items-center gap-2.5">
                  <Zap className="h-4 w-4 text-amber-400 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-white">Auto-Print Setelah Bayar</div>
                    <div className="text-[11px] text-slate-400">Otomatis mencetak struk saat checkout selesai.</div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.autoPrintOnCheckout)}
                  onChange={(e) => setForm({ ...form, autoPrintOnCheckout: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-amber-500"
                />
              </label>

              <label className="py-2.5 flex items-center justify-between gap-4 cursor-pointer">
                <div className="flex items-center gap-2.5">
                  <Scissors className="h-4 w-4 text-sky-400 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-white">Potong Kertas Otomatis (Auto-Cut)</div>
                    <div className="text-[11px] text-slate-400">Khusus printer 80mm / unit yang memiliki pisau pemotong.</div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={form.autoCut ?? true}
                  onChange={(e) => setForm({ ...form, autoCut: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-amber-500"
                />
              </label>

              <label className="py-2.5 flex items-center justify-between gap-4 cursor-pointer">
                <div className="flex items-center gap-2.5">
                  <KeyRound className="h-4 w-4 text-emerald-400 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-white">Buka Laci Kasir Otomatis</div>
                    <div className="text-[11px] text-slate-400">Membuka laci uang (RJ11) otomatis saat pembayaran tunai.</div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.openDrawer)}
                  onChange={(e) => setForm({ ...form, openDrawer: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-amber-500"
                />
              </label>
            </div>
          </section>

          {/* 5. Informasi Kop & Footer Struk */}
          <section className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">5. Informasi Struk</h3>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Alamat Toko</label>
              <input
                type="text"
                placeholder="Contoh: Jl. Pemuda No. 88, Pusat Niaga"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Telepon / WA</label>
                <input
                  type="text"
                  placeholder="0812-3456-7890"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Pesan Footer</label>
                <input
                  type="text"
                  placeholder="Terima kasih telah berbelanja!"
                  value={form.footer}
                  onChange={(e) => setForm({ ...form, footer: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={form.showLogo}
                onChange={(e) => setForm({ ...form, showLogo: e.target.checked })}
                className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-amber-500"
              />
              <span>Tampilkan logo toko pada bagian atas struk</span>
            </label>
          </section>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-2.5 text-xs font-bold text-slate-950 transition-all shadow-md active:scale-95 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>Simpan Pengaturan</span>
            </button>

            {savedFeedback && (
              <span className="text-xs text-emerald-400 flex items-center gap-1.5 font-medium">
                <Check className="h-4 w-4" /> Pengaturan tersimpan lokal!
              </span>
            )}
          </div>
        </form>

        {/* RIGHT: STICKY CRYSTAL-CLEAR PREVIEW */}
        <div className="lg:col-span-5 lg:sticky lg:top-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-white">Pratinjau Hasil Cetak</h3>
                <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                  Universal {form.paperWidth} · {is80mm ? '48 Kolom' : '32 Kolom'} · Hitam Kontras Tinggi
                </div>
              </div>
            </div>

            <div className="bg-slate-950 rounded-lg p-4 flex justify-center overflow-x-auto">
              <div
                className={`w-full ${
                  is80mm ? 'max-w-[310px]' : 'max-w-[228px]'
                } bg-white text-black rounded shadow-lg font-mono leading-tight py-3 px-2.5 transition-all ${
                  form.fontSizeScale === 'large' ? 'text-[12.5px]' : 'text-[11px]'
                } ${form.boldText === false ? 'font-semibold' : 'font-bold'}`}
              >
                {form.showLogo && (branding?.storeLogo || branding?.appLogo) && (
                  <div className="text-center mb-1">
                    <img
                      src={branding.storeLogo || branding.appLogo}
                      alt="Logo Toko"
                      className="h-9 w-9 mx-auto object-contain filter grayscale contrast-200"
                    />
                  </div>
                )}

                <div className="text-center font-black text-sm uppercase tracking-tight">
                  {branding?.storeName || 'POS AL-QASSAM ANALYST'}
                </div>

                {form.address && (
                  <div className="text-center text-[10px] font-bold mt-0.5 leading-tight">
                    {form.address}
                  </div>
                )}

                {form.phone && (
                  <div className="text-center text-[10px] font-bold">
                    Telp/WA: {form.phone}
                  </div>
                )}

                <div className="my-1 border-b-2 border-black" />

                <div className="text-[10px] space-y-0.5 tabular-nums font-bold">
                  <div className="flex justify-between">
                    <span>NOTA:</span>
                    <span>TRX-20261121-01</span>
                  </div>
                  <div className="flex justify-between">
                    <span>KASIR:</span>
                    <span>ADMINISTRATOR</span>
                  </div>
                </div>

                <div className="my-1 border-b-2 border-dashed border-black" />

                <div className="space-y-1 tabular-nums">
                  <div>
                    <div className="font-black uppercase">SERUM VITAMIN C 30ML</div>
                    <div className="flex justify-between pl-1">
                      <span>1x {formatRupiah(45000)}</span>
                      <span className="font-black">{formatRupiah(45000)}</span>
                    </div>
                  </div>
                  <div>
                    <div className="font-black uppercase">MASKER WAJAH COLLAGEN</div>
                    <div className="flex justify-between pl-1">
                      <span>2x {formatRupiah(8000)}</span>
                      <span className="font-black">{formatRupiah(16000)}</span>
                    </div>
                  </div>
                </div>

                <div className="my-1 border-b-2 border-black" />

                <div className="space-y-0.5 tabular-nums">
                  <div className="flex justify-between font-bold">
                    <span>SUBTOTAL</span>
                    <span>{formatRupiah(61000)}</span>
                  </div>
                  <div className="flex justify-between font-black text-sm pt-0.5 border-t-2 border-black">
                    <span>TOTAL</span>
                    <span>{formatRupiah(61000)}</span>
                  </div>
                  <div className="flex justify-between text-[10.5px] font-bold">
                    <span>TUNAI</span>
                    <span>{formatRupiah(100000)}</span>
                  </div>
                  <div className="flex justify-between text-[10.5px] font-black">
                    <span>KEMBALI</span>
                    <span>{formatRupiah(39000)}</span>
                  </div>
                </div>

                <div className="my-1.5 border-b-2 border-dashed border-black" />

                <div className="text-center text-[10px] font-bold leading-tight">
                  {form.footer || 'Terima kasih telah berbelanja!'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleRunTestPrint}
                disabled={isTestingHardware}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3.5 py-2.5 text-xs font-bold text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                <Printer className="h-4 w-4 text-amber-400" />
                <span>{isTestingHardware ? 'Mengirim...' : 'Tes Cetak Struk'}</span>
              </button>

              {connectionMode !== 'browser' && form.openDrawer && (
                <button
                  type="button"
                  onClick={handleRunTestDrawer}
                  disabled={isTestingHardware}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3.5 py-2.5 text-xs font-semibold text-emerald-300 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>Tes Laci</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
