import { useState, useEffect } from 'react';
import {
  Branding,
  PrinterConfig,
  PurchaseOrderItem,
  PurchaseOrderSheet,
  Supplier
} from '../types';
import { formatRupiah } from '../utils/storage';
import { dispatchPrintPurchaseOrder } from '../utils/printerManager';
import {
  Printer,
  X,
  FileText,
  Receipt,
  Usb,
  Bluetooth,
  Columns,
  List,
  Copy,
  Check
} from 'lucide-react';

export type PoPrintFormatMode = 'a4' | 'thermal';

interface PurchaseOrderPrintModalProps {
  isOpen: boolean;
  initialMode: PoPrintFormatMode;
  sheet: PurchaseOrderSheet;
  items: PurchaseOrderItem[];
  suppliers: Supplier[];
  branding: Branding;
  printerConfig: PrinterConfig;
  onClose: () => void;
}

export function PurchaseOrderPrintModal({
  isOpen,
  initialMode,
  sheet,
  items,
  suppliers,
  branding,
  printerConfig,
  onClose
}: PurchaseOrderPrintModalProps) {
  const [formatMode, setFormatMode] = useState<PoPrintFormatMode>(initialMode);
  const [thermalPaper, setThermalPaper] = useState<'58mm' | '80mm'>(
    printerConfig.paperWidth === '80mm' ? '80mm' : '58mm'
  );
  const [a4LayoutMode, setA4LayoutMode] = useState<'standard' | 'compact2Col'>('standard');
  const [isPrintingDirect, setIsPrintingDirect] = useState(false);
  const [hwMessage, setHwMessage] = useState<{ text: string; isError?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setFormatMode(initialMode);
      setThermalPaper(printerConfig.paperWidth === '80mm' ? '80mm' : '58mm');
      setHwMessage(null);
    }
  }, [isOpen, initialMode, printerConfig.paperWidth]);

  if (!isOpen) return null;

  const supplierObj = suppliers.find((s) => s.id === sheet.supplierId);
  const supplierLabel = supplierObj?.name || 'Semua Supplier';

  const totalQty = items.reduce((sum, it) => sum + (Number(it.orderQty) || 0), 0);
  const totalEstimated = items.reduce(
    (sum, it) => sum + (Number(it.orderQty) || 0) * (Number(it.estimatedCost) || 0),
    0
  );

  const connectionMode = printerConfig.connectionMode || 'browser';
  const isHardwareDirect = connectionMode !== 'browser';
  const widthClass = thermalPaper === '80mm' ? 'max-w-[80mm]' : 'max-w-[58mm]';
  const fontSizeClass = printerConfig.fontSizeScale === 'large' ? 'text-[13px]' : 'text-[11.5px]';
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

  const half = Math.ceil(items.length / 2);
  const col1Items = items.slice(0, half);
  const col2Items = items.slice(half);

  const handleBrowserPrint = () => {
    window.print();
  };

  const handleDirectThermalPrint = async () => {
    setIsPrintingDirect(true);
    setHwMessage(null);
    const res = await dispatchPrintPurchaseOrder(
      sheet,
      items,
      branding,
      printerConfig,
      thermalPaper,
      supplierLabel
    );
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

  const handleCopyList = () => {
    const lines = [
      `PESANAN PEMBELIAN: ${branding.storeName || 'POS AL-QASSAM'}`,
      `No PO: ${sheet.poNumber} | Tanggal: ${sheet.date}`,
      `Supplier: ${supplierLabel}`,
      sheet.note ? `Catatan: ${sheet.note}` : '',
      '----------------------------------------',
      ...items.map(
        (it, idx) =>
          `${idx + 1}. ${it.name} — Pesan: ${it.orderQty} pcs (Stok sisa: ${it.currentStock}) @ ${formatRupiah(it.estimatedCost)}`
      ),
      '----------------------------------------',
      `Total: ${items.length} produk / ${totalQty} pcs | Est. Modal: ${formatRupiah(totalEstimated)}`
    ].filter(Boolean);

    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const formattedDate = (() => {
    const parsed = new Date(sheet.date + 'T00:00:00');
    if (Number.isNaN(parsed.getTime())) return sheet.date;
    return parsed.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  })();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-2 sm:p-4 backdrop-blur-xs receipt-modal-overlay">
      <div
        className={`w-full ${
          formatMode === 'a4' ? 'max-w-4xl' : 'max-w-lg'
        } rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-5 shadow-2xl max-h-[96vh] flex flex-col animate-fade-in`}
      >
        {/* Modal Header (Hidden on Print) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-800 gap-3">
          <div className="flex items-center gap-2.5 text-white font-bold text-sm">
            <div className="h-8 w-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
              {formatMode === 'a4' ? <FileText className="h-4 w-4" /> : <Receipt className="h-4 w-4" />}
            </div>
            <div>
              <div className="text-sm font-bold text-white">
                {formatMode === 'a4' ? 'Cetak Daftar Pesanan Pembelian (A4)' : `Cetak Struk Pesanan (${thermalPaper})`}
              </div>
              <p className="text-[11px] text-slate-400 font-normal">
                {items.length} item ({totalQty} pcs) · Daftar belanja cetak tanpa ubah stok otomatis
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Switch A4 vs Thermal */}
            <div className="flex items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setFormatMode('a4')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                  formatMode === 'a4' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                <FileText className="h-3 w-3" />
                <span>A4 / PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setFormatMode('thermal')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                  formatMode === 'thermal'
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Receipt className="h-3 w-3" />
                <span>Thermal</span>
              </button>
            </div>

            {formatMode === 'a4' ? (
              <div className="flex items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setA4LayoutMode('standard')}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer flex items-center gap-1 ${
                    a4LayoutMode === 'standard' ? 'bg-slate-800 text-white font-bold' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <List className="h-3 w-3" />
                  <span className="hidden sm:inline">1 Kolom</span>
                </button>
                <button
                  type="button"
                  onClick={() => setA4LayoutMode('compact2Col')}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer flex items-center gap-1 ${
                    a4LayoutMode === 'compact2Col'
                      ? 'bg-slate-800 text-white font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Columns className="h-3 w-3" />
                  <span className="hidden sm:inline">2 Kolom</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setThermalPaper('58mm')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-bold cursor-pointer ${
                    thermalPaper === '58mm' ? 'bg-slate-800 text-amber-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  58mm
                </button>
                <button
                  type="button"
                  onClick={() => setThermalPaper('80mm')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-bold cursor-pointer ${
                    thermalPaper === '80mm' ? 'bg-slate-800 text-amber-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  80mm
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleCopyList}
              className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition-colors cursor-pointer flex items-center gap-1"
              title="Salin teks daftar pesanan ke clipboard"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{copied ? 'Tersalin' : 'Salin'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-white transition-colors p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer"
              title="Tutup"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Preview Area */}
        {formatMode === 'a4' ? (
          <div className="flex-1 overflow-y-auto my-3 bg-slate-950 p-2 sm:p-4 rounded-xl border border-slate-800">
            <div
              id="a4-print-area"
              className="mx-auto bg-white text-black p-6 sm:p-8 rounded-lg shadow-md font-sans text-xs max-w-[210mm] min-h-[260mm]"
              style={{ color: '#000000', backgroundColor: '#ffffff' }}
            >
              {/* A4 Header */}
              <div className="border-b-2 border-black pb-4 mb-4">
                <div className="flex justify-between items-start gap-4">
                  <div className="flex items-start gap-3">
                    {(branding.storeLogo || branding.appLogo) && (
                      <img
                        src={branding.storeLogo || branding.appLogo}
                        alt="Logo"
                        className="h-14 w-14 object-contain filter grayscale contrast-200 shrink-0"
                      />
                    )}
                    <div>
                      <h1 className="text-xl font-black uppercase tracking-tight text-black">
                        {branding.storeName || 'POS AL-QASSAM'}
                      </h1>
                      {printerConfig.address && (
                        <div className="text-[11px] font-medium text-black">{printerConfig.address}</div>
                      )}
                      {printerConfig.phone && (
                        <div className="text-[10.5px] text-black">Telp / WA: {printerConfig.phone}</div>
                      )}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="inline-block px-3 py-1 bg-black text-white font-bold text-xs uppercase tracking-wider rounded">
                      PESANAN PEMBELIAN (PO)
                    </div>
                    <div className="text-xs font-mono font-bold mt-1 text-black">NO: {sheet.poNumber}</div>
                    <div className="text-[10.5px] text-black">{formattedDate}</div>
                  </div>
                </div>

                {/* Meta Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-3 border-t border-slate-300 text-[11px]">
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase">Supplier Target</span>
                    <span className="font-bold text-black uppercase">{supplierLabel}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase">Kontak Supplier</span>
                    <span className="font-bold text-black">{supplierObj?.contact || '-'}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase">Total Baris / Qty</span>
                    <span className="font-bold text-black font-mono tabular-nums">
                      {items.length} item / {totalQty} pcs
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase">Estimasi Total Modal</span>
                    <span className="font-bold text-black font-mono tabular-nums">{formatRupiah(totalEstimated)}</span>
                  </div>
                </div>

                {sheet.note && (
                  <div className="mt-2.5 text-[11px] text-black border-t border-slate-200 pt-2">
                    <span className="font-bold uppercase text-[10px] text-slate-700 mr-1.5">Catatan:</span>
                    <span>{sheet.note}</span>
                  </div>
                )}
              </div>

              {/* A4 Table */}
              {a4LayoutMode === 'standard' ? (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-y-2 border-black bg-slate-100 text-[10px] font-black uppercase text-black">
                      <th className="py-2 px-1.5 text-center w-8">No</th>
                      <th className="py-2 px-1.5 text-center w-9">Cek</th>
                      <th className="py-2 px-2">Nama Produk / Kode</th>
                      <th className="py-2 px-2 w-28">Supplier</th>
                      <th className="py-2 px-1.5 text-center w-16">Stok/Min</th>
                      <th className="py-2 px-1.5 text-center w-16">Order</th>
                      <th className="py-2 px-2 text-right w-24">Est. Harga</th>
                      <th className="py-2 px-2 text-right w-28">Est. Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300 font-mono text-[11px] tabular-nums">
                    {items.map((item, idx) => {
                      const sub = (Number(item.orderQty) || 0) * (Number(item.estimatedCost) || 0);
                      return (
                        <tr key={item.id || idx}>
                          <td className="py-1.5 px-1.5 text-center font-bold text-slate-700">{idx + 1}</td>
                          <td className="py-1.5 px-1.5 text-center font-bold text-black">
                            <span className="inline-block w-3.5 h-3.5 border border-black leading-3 text-[10px]">
                              {item.checked ? '✓' : ''}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 font-sans">
                            <div className="font-bold text-black">{item.name}</div>
                            <div className="text-[9.5px] font-mono text-slate-600">
                              SKU: {item.sku || '-'}
                              {item.barcode ? ` · BC: ${item.barcode}` : ''}
                              {item.note ? ` · Ket: ${item.note}` : ''}
                            </div>
                          </td>
                          <td className="py-1.5 px-2 font-sans text-[10.5px] text-slate-800">
                            {item.supplierName || '-'}
                          </td>
                          <td className="py-1.5 px-1.5 text-center text-[10.5px]">
                            <span className={item.currentStock <= 0 ? 'font-black' : 'font-bold'}>
                              {item.currentStock}
                            </span>
                            <span className="text-slate-500">/{item.minStock}</span>
                          </td>
                          <td className="py-1.5 px-1.5 text-center font-black text-black">{item.orderQty}</td>
                          <td className="py-1.5 px-2 text-right text-slate-800">
                            {formatRupiah(item.estimatedCost)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-black text-black">{formatRupiah(sub)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {[
                    { list: col1Items, offset: 0 },
                    { list: col2Items, offset: half }
                  ].map((col, colIdx) => (
                    <table key={colIdx} className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-y-2 border-black bg-slate-100 text-[9.5px] font-black uppercase text-black">
                          <th className="py-1.5 px-1 text-center w-6">No</th>
                          <th className="py-1.5 px-1 text-center w-6">Cek</th>
                          <th className="py-1.5 px-1">Produk</th>
                          <th className="py-1.5 px-1 text-center w-12">Order</th>
                          <th className="py-1.5 px-1 text-right w-20">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300 font-mono text-[10px] tabular-nums">
                        {col.list.map((item, idx) => (
                          <tr key={item.id || idx}>
                            <td className="py-1 px-1 text-center text-slate-600 font-bold">
                              {col.offset + idx + 1}
                            </td>
                            <td className="py-1 px-1 text-center">
                              <span className="inline-block w-3 h-3 border border-black leading-3 text-[9px]">
                                {item.checked ? '✓' : ''}
                              </span>
                            </td>
                            <td className="py-1 px-1 font-sans font-bold text-black truncate max-w-[140px]">
                              {item.name}
                            </td>
                            <td className="py-1 px-1 text-center font-black">{item.orderQty}</td>
                            <td className="py-1 px-1 text-right font-black">
                              {formatRupiah((Number(item.orderQty) || 0) * (Number(item.estimatedCost) || 0))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ))}
                </div>
              )}

              {/* A4 Totals & Signature */}
              <div className="mt-5 pt-3 border-t-2 border-black flex flex-col sm:flex-row justify-between items-start gap-4">
                <div className="text-[10.5px] text-slate-700 max-w-md space-y-1">
                  <div>
                    Total Rencana Belanja: <b>{totalQty} pcs</b> ({items.length} jenis produk).
                  </div>
                  <div className="text-[10px] leading-relaxed">
                    Lembar ini adalah daftar rencana pesanan pembelian untuk keperluan belanja/order ke supplier dan tidak mengubah stok secara otomatis sebelum dicatat di form Restok.
                  </div>
                </div>

                <div className="w-full sm:w-72 border-y-2 border-black py-2 flex justify-between items-center text-sm font-black">
                  <span>ESTIMASI TOTAL BELANJA:</span>
                  <span className="font-mono text-base tabular-nums">{formatRupiah(totalEstimated)}</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-6 mt-10 pt-4 border-t border-slate-300 text-center text-[10.5px]">
                <div>
                  <div className="text-slate-600 mb-12">Dibuat Oleh</div>
                  <div className="border-b border-black w-32 mx-auto" />
                  <div className="mt-1 font-semibold">( Admin / Gudang )</div>
                </div>
                <div>
                  <div className="text-slate-600 mb-12">Bagian Belanja</div>
                  <div className="border-b border-black w-32 mx-auto" />
                  <div className="mt-1 font-semibold">( Kurir / Pembeli )</div>
                </div>
                <div>
                  <div className="text-slate-600 mb-12">Supplier / Agen</div>
                  <div className="border-b border-black w-32 mx-auto" />
                  <div className="mt-1 font-semibold">{supplierLabel}</div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Thermal 58mm / 80mm Preview */
          <div className="flex-1 overflow-y-auto my-3 bg-white text-black p-3 sm:p-4 rounded-xl shadow-inner font-mono leading-tight">
            <div
              id="receipt-print-area"
              data-paper={thermalPaper}
              data-scale={printerConfig.fontSizeScale || 'normal'}
              className={`mx-auto ${widthClass} ${fontSizeClass}`}
              style={{
                color: '#000000',
                fontWeight: fontWeightVal,
                paddingLeft: `${marginLeft}mm`,
                paddingRight: `${marginRight}mm`
              }}
            >
              <div className="text-center font-black text-sm uppercase tracking-tight text-black leading-tight">
                {branding.storeName || 'POS AL-QASSAM'}
              </div>
              <div className="text-center font-black text-[11px] uppercase text-black leading-tight mt-0.5">
                DAFTAR PESANAN PEMBELIAN
              </div>
              {printerConfig.phone && (
                <div className="text-center text-[10px] font-bold text-black leading-tight">
                  Telp/WA: {printerConfig.phone}
                </div>
              )}

              <div className="my-1 border-b-2 border-black" />

              <div className="text-[10.5px] font-bold space-y-0.5 text-black leading-tight">
                <div className="flex justify-between gap-2">
                  <span>NO PO:</span>
                  <span className="font-mono text-right">{sheet.poNumber}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>TANGGAL:</span>
                  <span className="tabular-nums text-right">{sheet.date}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>SUPPLIER:</span>
                  <span className="uppercase text-right truncate">{supplierLabel}</span>
                </div>
                {sheet.note && (
                  <div className="text-[10px] italic text-black pt-0.5">Cat: {sheet.note}</div>
                )}
              </div>

              <div className="my-1 border-b-2 border-dashed border-black" />

              <div className="space-y-1.5 text-black">
                {items.map((item, idx) => {
                  const sub = (Number(item.orderQty) || 0) * (Number(item.estimatedCost) || 0);
                  const stockTag =
                    item.currentStock <= 0 ? 'HABIS(0)' : `Sisa:${item.currentStock}/${item.minStock}`;
                  return (
                    <div key={item.id || idx} className="leading-tight">
                      <div className="font-black uppercase text-black break-words">
                        {idx + 1}. {item.checked ? '[v]' : '[ ]'} {item.name}
                      </div>
                      <div className="flex justify-between gap-1 font-bold text-[10.5px] text-black pl-1 tabular-nums leading-tight">
                        <span className="truncate">
                          {stockTag} | {item.orderQty}x {formatRupiah(item.estimatedCost)}
                        </span>
                        <span className="font-black text-black whitespace-nowrap shrink-0">
                          {formatRupiah(sub)}
                        </span>
                      </div>
                      {item.note && (
                        <div className="text-[10px] italic text-black pl-2 leading-tight">* {item.note}</div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="my-1 border-b-2 border-black" />

              <div className="space-y-0.5 text-[11px] text-black tabular-nums leading-tight">
                <div className="flex justify-between font-bold">
                  <span>JENIS ITEM:</span>
                  <span>{items.length} produk</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>TOTAL QTY:</span>
                  <span>{totalQty} pcs</span>
                </div>
                <div className="flex justify-between font-black text-sm pt-0.5 border-t-2 border-black text-black">
                  <span>EST. MODAL:</span>
                  <span>{formatRupiah(totalEstimated)}</span>
                </div>
              </div>

              <div className="my-1 border-b-2 border-dashed border-black" />
              <div className="text-center text-[9.5px] font-bold text-black leading-tight">
                Daftar belanja cetak (stok tidak berubah otomatis)
              </div>
              <div className="text-center text-[9px] font-semibold text-black mt-0.5 leading-tight">
                {new Date().toLocaleString('id-ID')}
              </div>
            </div>
          </div>
        )}

        {/* Hardware feedback */}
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

        {/* Modal Footer Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
          <span className="text-[11px] text-slate-400 hidden sm:inline">
            {formatMode === 'a4'
              ? 'Pilih printer standar atau "Save as PDF" ukuran A4 pada dialog cetak.'
              : `Format kertas thermal aktif: ${thermalPaper}.`}
          </span>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {formatMode === 'thermal' && isHardwareDirect && (
              <button
                type="button"
                onClick={handleDirectThermalPrint}
                disabled={isPrintingDirect || items.length === 0}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black py-2 px-3.5 text-xs transition-all cursor-pointer disabled:opacity-50"
              >
                {connectionMode === 'bluetooth' ? (
                  <Bluetooth className="h-4 w-4" />
                ) : (
                  <Usb className="h-4 w-4" />
                )}
                <span>{isPrintingDirect ? 'Mengirim...' : `Cetak Langsung (${thermalPaper})`}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleBrowserPrint}
              disabled={items.length === 0}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-2 px-4 text-xs transition-all shadow-md active:scale-95 cursor-pointer disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              <span>
                {formatMode === 'a4'
                  ? 'Cetak A4 / PDF'
                  : isHardwareDirect
                  ? 'Dialog Browser'
                  : `Cetak Struk (${thermalPaper})`}
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 px-4 py-2 text-xs font-semibold transition-colors cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
