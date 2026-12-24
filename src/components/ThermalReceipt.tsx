import { useEffect, useState } from 'react';
import { Transaction, Branding, PrinterConfig } from '../types';
import { formatRupiah } from '../utils/storage';
import {
  dispatchPrintTransaction,
  dispatchOpenCashDrawer
} from '../utils/printerManager';
import { Printer, X, Usb, Bluetooth, KeyRound } from 'lucide-react';

interface ThermalReceiptProps {
  transaction: Transaction | null;
  branding: Branding;
  printerConfig: PrinterConfig;
  autoTriggerPrint?: boolean;
  onAutoPrintHandled?: () => void;
  onClose: () => void;
}

export function ThermalReceipt({
  transaction,
  branding,
  printerConfig,
  autoTriggerPrint = false,
  onAutoPrintHandled,
  onClose
}: ThermalReceiptProps) {
  const [hwMessage, setHwMessage] = useState<{ text: string; isError?: boolean } | null>(null);
  const [isPrintingDirect, setIsPrintingDirect] = useState(false);

  // Auto-print via browser print dialog when requested by autoPrintOnCheckout
  useEffect(() => {
    if (!transaction || !autoTriggerPrint) return;

    const timer = setTimeout(() => {
      window.print();
      onAutoPrintHandled?.();
    }, 280);

    return () => clearTimeout(timer);
  }, [transaction, autoTriggerPrint, onAutoPrintHandled]);

  if (!transaction) return null;

  const paperWidth = printerConfig.paperWidth || '58mm';
  const widthClass =
    paperWidth === '80mm'
      ? 'max-w-[80mm]'
      : paperWidth === '76mm'
      ? 'max-w-[76mm]'
      : 'max-w-[58mm]';

  const fontSizeClass =
    printerConfig.fontSizeScale === 'large'
      ? 'text-[13px]'
      : 'text-[11.5px]';

  const darkness = printerConfig.darkness || 'ultra';
  const fontWeightVal =
    printerConfig.boldText === false
      ? 600
      : darkness === 'ultra'
      ? 900
      : darkness === 'pekat'
      ? 800
      : 700;

  const marginLeft = printerConfig.marginLeftMm ?? 1;
  const marginRight = printerConfig.marginRightMm ?? 1;

  const connectionMode = printerConfig.connectionMode || 'browser';
  const isHardwareDirect = connectionMode !== 'browser';

  const handlePrintBrowser = () => {
    window.print();
  };

  const handlePrintHardware = async () => {
    setIsPrintingDirect(true);
    setHwMessage(null);
    const res = await dispatchPrintTransaction(transaction, branding, printerConfig);
    setIsPrintingDirect(false);

    if (res.success) {
      setHwMessage({ text: res.message });
    } else {
      setHwMessage({
        text: `${res.message} — Gunakan tombol "Dialog Browser" sebagai cadangan.`,
        isError: true
      });
    }
  };

  const handleKickDrawer = async () => {
    const res = await dispatchOpenCashDrawer(printerConfig);
    setHwMessage({ text: res.message, isError: !res.success });
  };

  const paymentMethodLabel =
    {
      cash: 'TUNAI / CASH',
      qris: 'QRIS',
      transfer: 'TRANSFER BANK',
      card: 'DEBIT / KREDIT'
    }[transaction.paymentMethod || 'cash'] || 'TUNAI';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-4 backdrop-blur-xs receipt-modal-overlay">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-5 shadow-2xl max-h-[95vh] flex flex-col animate-fade-in">
        {/* Top Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2 text-white font-bold text-sm">
            <div className="h-7 w-7 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <Printer className="h-4 w-4" />
            </div>
            <div>
              <span>Struk Belanja Kasir</span>
              <span className="block text-[11px] text-slate-400 font-normal">
                {printerConfig.printerName || 'Printer Lokal'} · Kertas {paperWidth}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono font-bold text-amber-300">
              {paperWidth}
            </span>
            <button
              onClick={onClose}
              className="text-slate-400 hover:text-white transition-colors p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
              title="Tutup"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Paper Preview - Calibrated Thermal Simulation */}
        <div className="flex-1 overflow-y-auto my-3 bg-white text-black p-3 sm:p-4 rounded-xl shadow-inner font-mono leading-tight">
          <div
            id="receipt-print-area"
            data-paper={paperWidth}
            data-scale={printerConfig.fontSizeScale || 'normal'}
            className={`mx-auto ${widthClass} ${fontSizeClass}`}
            style={{
              color: '#000000',
              fontWeight: fontWeightVal,
              paddingLeft: `${marginLeft}mm`,
              paddingRight: `${marginRight}mm`
            }}
          >
            {/* Logo */}
            {printerConfig.showLogo && (branding.storeLogo || branding.appLogo) && (
              <div className="text-center mb-1">
                <img
                  src={branding.storeLogo || branding.appLogo}
                  alt="Logo"
                  className="h-10 w-10 mx-auto object-contain filter grayscale contrast-200"
                />
              </div>
            )}

            {/* Store Name */}
            <div className="text-center font-black text-sm uppercase tracking-tight text-black leading-tight">
              {branding.storeName || 'POS AL-QASSAM ANALYST'}
            </div>

            {/* Address & Phone */}
            {printerConfig.address && (
              <div className="text-center text-[10.5px] font-bold text-black mt-0.5 leading-tight">
                {printerConfig.address}
              </div>
            )}

            {printerConfig.phone && (
              <div className="text-center text-[10.5px] font-bold text-black leading-tight">
                Telp/WA: {printerConfig.phone}
              </div>
            )}

            {/* Solid Dark Separator */}
            <div className="my-1 border-b-2 border-black" />

            {/* Meta Info */}
            <div className="text-[10.5px] font-bold space-y-0.5 text-black leading-tight">
              <div className="flex justify-between gap-2">
                <span>WAKTU:</span>
                <span className="tabular-nums text-right">{new Date(transaction.date).toLocaleString('id-ID')}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>NO. NOTA:</span>
                <span className="font-mono text-right">{transaction.id}</span>
              </div>
              {(printerConfig.showCashier ?? true) && (
                <div className="flex justify-between gap-2">
                  <span>KASIR:</span>
                  <span className="uppercase text-right truncate">{transaction.cashier}</span>
                </div>
              )}
              {(printerConfig.showCustomer ?? true) && transaction.customerName && (
                <div className="flex justify-between gap-2">
                  <span>PELANGGAN:</span>
                  <span className="uppercase text-right truncate">{transaction.customerName}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span>METODE:</span>
                <span className="uppercase font-mono text-right">{paymentMethodLabel}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>HARGA:</span>
                <span className="uppercase text-right">{transaction.mode}</span>
              </div>
            </div>

            <div className="my-1 border-b-2 border-dashed border-black" />

            {/* Items List (Clean 2-Line Layout) */}
            <div className="space-y-1 text-black">
              {transaction.items.map((item, idx) => {
                const lineDisc = item.discount || 0;
                const displayUnitPrice = item.price + lineDisc;
                const lineTotal = item.qty * item.price;
                return (
                  <div key={idx} className="leading-tight">
                    <div className="font-black uppercase text-black break-words">{item.name}</div>
                    {item.note && (
                      <div className="text-[10px] italic text-black pl-1 leading-tight">
                        * {item.note}
                      </div>
                    )}
                    <div className="flex justify-between gap-1 font-bold text-[10.5px] text-black pl-1 tabular-nums leading-tight">
                      <span className="truncate">
                        {item.qty}x {formatRupiah(displayUnitPrice)}
                        {lineDisc > 0 ? ` (-${formatRupiah(lineDisc)})` : ''}
                      </span>
                      <span className="font-black text-black whitespace-nowrap shrink-0">
                        {formatRupiah(lineTotal)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="my-1 border-b-2 border-black" />

            {/* Totals Breakdown */}
            <div className="space-y-0.5 text-[11px] text-black tabular-nums leading-tight">
              <div className="flex justify-between font-bold">
                <span>SUBTOTAL:</span>
                <span>{formatRupiah(transaction.subtotal || transaction.total)}</span>
              </div>

              {transaction.discount > 0 && (
                <div className="flex justify-between font-bold">
                  <span>DISKON:</span>
                  <span>-{formatRupiah(transaction.discount)}</span>
                </div>
              )}

              <div className="flex justify-between font-black text-sm pt-0.5 border-t-2 border-black text-black">
                <span>TOTAL:</span>
                <span>{formatRupiah(transaction.total)}</span>
              </div>

              {transaction.amountPaid !== undefined && transaction.amountPaid > 0 && (
                <>
                  <div className="flex justify-between font-bold text-[10.5px] pt-0.5">
                    <span>DITERIMA:</span>
                    <span>{formatRupiah(transaction.amountPaid)}</span>
                  </div>
                  <div className="flex justify-between font-black text-[11px]">
                    <span>KEMBALI:</span>
                    <span>{formatRupiah(transaction.change || 0)}</span>
                  </div>
                </>
              )}
            </div>

            <div className="my-1 border-b-2 border-dashed border-black" />

            {/* Footer Message */}
            <div className="text-center text-[10px] font-bold text-black leading-tight">
              {printerConfig.footer || 'Terima kasih atas kunjungan Anda!'}
            </div>
            <div className="text-center text-[9px] font-semibold text-black mt-0.5 leading-tight">
              *** Terima Kasih Atas Kepercayaan Anda ***
            </div>
          </div>
        </div>

        {/* Hardware feedback message */}
        {hwMessage && (
          <div
            className={`mb-2.5 px-3 py-2 rounded-lg text-xs border ${
              hwMessage.isError
                ? 'border-rose-500/40 bg-rose-950/40 text-rose-200'
                : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
            }`}
          >
            {hwMessage.text}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800">
          {isHardwareDirect && (
            <button
              type="button"
              onClick={handlePrintHardware}
              disabled={isPrintingDirect}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black py-2.5 px-3 text-xs transition-all cursor-pointer disabled:opacity-60"
            >
              {connectionMode === 'bluetooth' ? (
                <Bluetooth className="h-4 w-4" />
              ) : (
                <Usb className="h-4 w-4" />
              )}
              <span>{isPrintingDirect ? 'Mengirim...' : 'Cetak Langsung'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handlePrintBrowser}
            className={`flex-1 flex items-center justify-center gap-2 rounded-xl font-black py-2.5 px-3 text-xs transition-all active:scale-98 cursor-pointer ${
              isHardwareDirect
                ? 'border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-100'
                : 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20'
            }`}
          >
            <Printer className="h-4 w-4" />
            <span>{isHardwareDirect ? 'Dialog Browser' : 'Cetak Struk Sekarang'}</span>
          </button>

          {isHardwareDirect && printerConfig.openDrawer && (
            <button
              type="button"
              onClick={handleKickDrawer}
              title="Buka Laci Kasir (RJ11)"
              className="rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-amber-300 px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Laci</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 text-slate-300 px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
