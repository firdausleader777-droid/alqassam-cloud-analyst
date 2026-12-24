import { useState } from 'react';
import { Transaction, Branding } from '../types';
import { formatRupiah } from '../utils/storage';
import { Printer, X, FileText, Check, Copy, Columns, List } from 'lucide-react';

interface A4GroceryInvoiceProps {
  transaction: Transaction | null;
  branding: Branding;
  onClose: () => void;
}

export function A4GroceryInvoice({
  transaction,
  branding,
  onClose
}: A4GroceryInvoiceProps) {
  const [layoutMode, setLayoutMode] = useState<'standard' | 'compact2Col'>('standard');
  const [copied, setCopied] = useState(false);

  if (!transaction) return null;

  const handlePrint = () => {
    window.print();
  };

  const handleCopySummary = () => {
    const lines = [
      `FAKTUR BELANJA GROCERY: ${branding.storeName || 'POS AL-QASSAM'}`,
      `No. Faktur: ${transaction.id}`,
      `Tanggal: ${new Date(transaction.date).toLocaleString('id-ID')}`,
      `Kasir: ${transaction.cashier}`,
      transaction.customerName ? `Pelanggan: ${transaction.customerName}` : '',
      `Total Item: ${transaction.items.reduce((s, i) => s + i.qty, 0)} pcs (${transaction.items.length} macam)`,
      `Total Belanja: ${formatRupiah(transaction.total)}`,
      '----------------------------------------'
    ].filter(Boolean);

    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const paymentLabel = {
    cash: 'TUNAI / CASH',
    qris: 'QRIS',
    transfer: 'TRANSFER BANK',
    card: 'DEBIT / KREDIT'
  }[transaction.paymentMethod || 'cash'] || 'TUNAI';

  const totalQty = transaction.items.reduce((sum, item) => sum + item.qty, 0);

  // For 2-column compact grocery mode
  const half = Math.ceil(transaction.items.length / 2);
  const col1Items = transaction.items.slice(0, half);
  const col2Items = transaction.items.slice(half);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-2 sm:p-4 backdrop-blur-xs receipt-modal-overlay">
      <div className="w-full max-w-4xl rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-5 shadow-2xl max-h-[96vh] flex flex-col animate-fade-in">
        {/* Top Header & Actions Bar (Hidden during print) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-800 gap-3">
          <div className="flex items-center gap-2.5 text-white font-bold text-sm">
            <div className="h-8 w-8 rounded-lg bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0">
              <FileText className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span>Faktur Kasir &amp; Surat Belanja A4</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-bold">
                  Khusus Pesanan Besar (100+ Item)
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-normal">
                Format standar printer normal kantor / simpan PDF. Anti terpotong saat pesanan panjang.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Layout Mode Toggle */}
            <div className="flex items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setLayoutMode('standard')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1 ${
                  layoutMode === 'standard'
                    ? 'bg-slate-800 text-white font-bold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Tabel 1 Kolom Rinci"
              >
                <List className="h-3 w-3" />
                <span className="hidden sm:inline">1 Kolom</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('compact2Col')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1 ${
                  layoutMode === 'compact2Col'
                    ? 'bg-slate-800 text-white font-bold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Mode 2 Kolom Super Ringkas (Muat 100+ Item dalam 1-2 Lembar)"
              >
                <Columns className="h-3 w-3" />
                <span className="hidden sm:inline">2 Kolom Ringkas</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopySummary}
              className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-750 text-slate-300 text-xs font-medium transition-colors cursor-pointer flex items-center gap-1"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{copied ? 'Tersalin' : 'Salin'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-all shadow-md active:scale-95 cursor-pointer flex items-center gap-1.5"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Cetak A4 / PDF</span>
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

        {/* Scrollable Printable A4 Preview Container */}
        <div className="flex-1 overflow-y-auto my-3 bg-slate-950 p-2 sm:p-4 rounded-xl border border-slate-800">
          <div
            id="a4-print-area"
            className="mx-auto bg-white text-black p-6 sm:p-8 rounded-lg shadow-md font-sans text-xs max-w-[210mm] min-h-[297mm]"
            style={{ color: '#000000', backgroundColor: '#ffffff' }}
          >
            {/* =========================================================
                1. A4 INVOICE HEADER
            ========================================================= */}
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
                    <div className="text-[11px] font-medium text-black">
                      Pusat Grosir &amp; Swalayan Sembako / Belanja Lengkap
                    </div>
                    <div className="text-[10px] text-black mt-0.5">
                      Layanan Kasir Back-Office &amp; Rekap Nota Belanja Besar
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <div className="inline-block px-3 py-1 bg-black text-white font-bold text-xs uppercase tracking-wider rounded">
                    FAKTUR PENJUALAN GROCERY
                  </div>
                  <div className="text-xs font-mono font-bold mt-1 text-black">
                    NO: {transaction.id}
                  </div>
                  <div className="text-[10.5px] text-black">
                    {new Date(transaction.date).toLocaleDateString('id-ID', {
                      weekday: 'long',
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric'
                    })}{' '}
                    {new Date(transaction.date).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </div>
                </div>
              </div>

              {/* Meta Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-3 border-t border-slate-300 text-[11px]">
                <div>
                  <span className="text-slate-600 block text-[10px] uppercase">Kasir / Operator</span>
                  <span className="font-bold text-black uppercase">{transaction.cashier}</span>
                </div>
                <div>
                  <span className="text-slate-600 block text-[10px] uppercase">Pelanggan</span>
                  <span className="font-bold text-black uppercase">
                    {transaction.customerName || 'Konsumen Umum'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-600 block text-[10px] uppercase">Metode Pembayaran</span>
                  <span className="font-bold text-black uppercase font-mono">{paymentLabel}</span>
                </div>
                <div>
                  <span className="text-slate-600 block text-[10px] uppercase">Jenis Tarif</span>
                  <span className="font-bold text-black uppercase font-mono">
                    {transaction.mode === 'grosir' ? 'HARGA GROSIR' : 'HARGA ECERAN'}
                  </span>
                </div>
              </div>
            </div>

            {/* =========================================================
                2. TABLE OF ITEMS (Multi-Page Ready for 100+ Items)
            ========================================================= */}
            {layoutMode === 'standard' ? (
              /* Single Detailed List */
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-y-2 border-black bg-slate-100 text-[10.5px] font-black uppercase text-black">
                    <th className="py-2 px-2 text-center w-8">No</th>
                    <th className="py-2 px-2">Nama Barang / Deskripsi</th>
                    <th className="py-2 px-2 text-center w-16">Jumlah</th>
                    <th className="py-2 px-2 text-right w-24">Harga Satuan</th>
                    <th className="py-2 px-2 text-right w-20">Diskon</th>
                    <th className="py-2 px-2 text-right w-28">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300 font-mono text-[11px]">
                  {transaction.items.map((item, idx) => {
                    const lineDisc = item.discount || 0;
                    const grossUnitPrice = item.price + lineDisc;
                    const lineSubtotal = item.qty * item.price;
                    return (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="py-1.5 px-2 text-center font-bold text-slate-700">
                          {idx + 1}
                        </td>
                        <td className="py-1.5 px-2 font-sans font-bold text-black">
                          {item.name}
                          {item.note && (
                            <span className="block text-[9.5px] text-slate-600 italic font-normal">
                              Catatan: {item.note}
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-center font-bold text-black">
                          {item.qty}
                        </td>
                        <td className="py-1.5 px-2 text-right text-slate-800">
                          {formatRupiah(grossUnitPrice)}
                        </td>
                        <td className="py-1.5 px-2 text-right text-red-600">
                          {lineDisc > 0 ? `-${formatRupiah(lineDisc)}` : '-'}
                        </td>
                        <td className="py-1.5 px-2 text-right font-black text-black">
                          {formatRupiah(lineSubtotal)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              /* 2-Column Compact Super-Density Grocery Mode (100+ items fit in 1-2 sheets) */
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Column 1 */}
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-y-2 border-black bg-slate-100 text-[10px] font-black uppercase text-black">
                      <th className="py-1.5 px-1.5 text-center w-6">No</th>
                      <th className="py-1.5 px-1.5">Nama Barang</th>
                      <th className="py-1.5 px-1.5 text-center w-12">Qty</th>
                      <th className="py-1.5 px-1.5 text-right w-20">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300 font-mono text-[10px]">
                    {col1Items.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-1 px-1.5 text-center text-slate-600 font-bold">{idx + 1}</td>
                        <td className="py-1 px-1.5 font-sans font-bold text-black truncate max-w-[140px]">{item.name}</td>
                        <td className="py-1 px-1.5 text-center font-bold">{item.qty}</td>
                        <td className="py-1 px-1.5 text-right font-black">{formatRupiah(item.qty * item.price)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Column 2 */}
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-y-2 border-black bg-slate-100 text-[10px] font-black uppercase text-black">
                      <th className="py-1.5 px-1.5 text-center w-6">No</th>
                      <th className="py-1.5 px-1.5">Nama Barang</th>
                      <th className="py-1.5 px-1.5 text-center w-12">Qty</th>
                      <th className="py-1.5 px-1.5 text-right w-20">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300 font-mono text-[10px]">
                    {col2Items.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-1 px-1.5 text-center text-slate-600 font-bold">{half + idx + 1}</td>
                        <td className="py-1 px-1.5 font-sans font-bold text-black truncate max-w-[140px]">{item.name}</td>
                        <td className="py-1 px-1.5 text-center font-bold">{item.qty}</td>
                        <td className="py-1 px-1.5 text-right font-black">{formatRupiah(item.qty * item.price)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* =========================================================
                3. TOTALS BREAKDOWN & SUMMARY
            ========================================================= */}
            <div className="mt-4 pt-3 border-t-2 border-black">
              <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                {/* Notes & Packaging info */}
                <div className="text-[10.5px] text-slate-700 max-w-sm space-y-1">
                  <div>
                    Total Kuantitas: <b>{totalQty} pcs</b> ({transaction.items.length} jenis produk).
                  </div>
                  <div className="text-[10px] leading-relaxed">
                    Barang yang sudah dibeli telah diperiksa dengan baik. Harap simpan faktur A4 ini sebagai bukti transaksi resmi grocery Anda.
                  </div>
                </div>

                {/* Calculations */}
                <div className="w-full sm:w-72 space-y-1 text-xs">
                  <div className="flex justify-between py-0.5">
                    <span className="font-semibold text-slate-700">Subtotal Belanja:</span>
                    <span className="font-mono font-bold">{formatRupiah(transaction.subtotal || transaction.total)}</span>
                  </div>

                  {transaction.discount > 0 && (
                    <div className="flex justify-between py-0.5 text-red-600">
                      <span className="font-semibold">Potongan Diskon:</span>
                      <span className="font-mono font-bold">-{formatRupiah(transaction.discount)}</span>
                    </div>
                  )}

                  <div className="flex justify-between py-1.5 border-y-2 border-black text-sm font-black">
                    <span>TOTAL TAGIHAN:</span>
                    <span className="font-mono text-base">{formatRupiah(transaction.total)}</span>
                  </div>

                  {transaction.amountPaid !== undefined && transaction.amountPaid > 0 && (
                    <>
                      <div className="flex justify-between py-0.5 pt-1 text-[11px]">
                        <span className="text-slate-700">Jumlah Dibayar:</span>
                        <span className="font-mono font-bold">{formatRupiah(transaction.amountPaid)}</span>
                      </div>
                      <div className="flex justify-between py-0.5 text-[11px]">
                        <span className="text-slate-700">Kembalian:</span>
                        <span className="font-mono font-bold">{formatRupiah(transaction.change || 0)}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* =========================================================
                4. SIGNATURE / VERIFICATION AREA
            ========================================================= */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 mt-8 pt-4 border-t border-slate-300 text-center text-[10.5px]">
              <div>
                <div className="text-slate-600 mb-10">Penerima / Pembeli</div>
                <div className="border-b border-black w-32 mx-auto"></div>
                <div className="mt-1 font-semibold">{transaction.customerName || '( .................... )'}</div>
              </div>

              <div className="hidden sm:block">
                <div className="text-slate-600 mb-10">Pemeriksa / Checker</div>
                <div className="border-b border-black w-32 mx-auto"></div>
                <div className="mt-1 font-semibold">( Bagian Gudang/Packing )</div>
              </div>

              <div>
                <div className="text-slate-600 mb-10">Kasir Toko</div>
                <div className="border-b border-black w-32 mx-auto"></div>
                <div className="mt-1 font-bold uppercase">{transaction.cashier}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Actions Toolbar */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs">
          <span className="text-slate-400 text-[11px]">
            Tips: Pada dialog cetak browser, pilih printer standar atau <b>&quot;Save as PDF&quot;</b> dengan ukuran kertas <b>A4</b>.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 text-slate-300 font-semibold transition-colors cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
