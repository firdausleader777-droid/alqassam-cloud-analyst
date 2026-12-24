/**
 * ESC/POS Thermal Receipt Protocol Engine
 * Standard for 80mm (48/42 columns) & 58mm (32 columns) thermal printers
 * Direct binary byte generator with High-Density Heat Control
 */

import { Transaction, Branding, PrinterConfig, PurchaseOrderSheet, PurchaseOrderItem } from '../types';
import { formatRupiah } from './storage';

// ESC/POS Command Constants
export const ESC = 0x1b;
export const FS = 0x1c;
export const GS = 0x1d;
export const DLE = 0x10;
export const EOT = 0x04;
export const LF = 0x0a;
export const CR = 0x0d;
export const FF = 0x0c;

export type TextAlignment = 'left' | 'center' | 'right';
export type TextSize = 'normal' | 'double-height' | 'double-width' | 'double-both' | 'large';
export type ThermalDarkness = 'normal' | 'pekat' | 'ultra';

/**
 * Fluent builder for raw ESC/POS binary command buffer
 */
export class EscPosBuilder {
  private buffer: number[] = [];

  constructor() {
    this.init();
  }

  /**
   * ESC @: Initialize printer (resets buffer and modes)
   */
  public init(): this {
    this.buffer.push(ESC, 0x40);
    return this;
  }

  /**
   * Set Head Heating & Darkness Density (Ultra-black thermal receipts)
   * Uses ESC 7 (heating dots, heat time, heat interval) + DC2 # (density) + GS ( K
   */
  public setDarkness(level: ThermalDarkness = 'pekat'): this {
    if (level === 'ultra') {
      // 1. ESC 7 n1 n2 n3: Set heating parameters (Max heat time for deep black)
      // n1 = 7 (64 dots), n2 = 250 (2500µs heating), n3 = 45 (450µs interval for sharp borders)
      this.buffer.push(ESC, 0x37, 0x07, 0xfa, 0x2d);
      // 2. DC2 # n: Density setting for POS-80 / Xprinter / Rongta (n=31 max density)
      this.buffer.push(0x12, 0x23, 0x1f);
      // 3. ESC G 1: Double-strike mode ON (ultra high saturation)
      this.buffer.push(ESC, 0x47, 0x01);
    } else if (level === 'pekat') {
      // High density (Recommended for 80mm thermal receipts)
      this.buffer.push(ESC, 0x37, 0x07, 0xbe, 0x28); // 1900µs heat
      this.buffer.push(0x12, 0x23, 0x19); // Level 25 density
      this.buffer.push(ESC, 0x47, 0x01); // Double strike
    } else {
      // Standard / factory default
      this.buffer.push(ESC, 0x37, 0x07, 0x50, 0x02);
      this.buffer.push(ESC, 0x47, 0x00);
    }
    return this;
  }

  /**
   * Select code page: ESC t 0 (PC437 USA / Standard)
   */
  public setCodePage(page: number = 0): this {
    this.buffer.push(ESC, 0x74, page);
    return this;
  }

  /**
   * ESC 3 n: Set line spacing to n dots (18-24 for compact 58mm, 30 default)
   */
  public lineSpacing(dots: number = 22): this {
    this.buffer.push(ESC, 0x33, Math.max(12, Math.min(255, dots)));
    return this;
  }

  /**
   * ESC 2: Reset default line spacing (1/6 inch)
   */
  public defaultLineSpacing(): this {
    this.buffer.push(ESC, 0x32);
    return this;
  }

  /**
   * ESC a n: Text Alignment (0=Left, 1=Center, 2=Right)
   */
  public align(alignment: TextAlignment): this {
    const code = alignment === 'center' ? 0x01 : alignment === 'right' ? 0x02 : 0x00;
    this.buffer.push(ESC, 0x61, code);
    return this;
  }

  /**
   * ESC E n: Bold / Emphasized mode (1=ON, 0=OFF)
   */
  public bold(enable: boolean = true): this {
    this.buffer.push(ESC, 0x45, enable ? 0x01 : 0x00);
    return this;
  }

  /**
   * ESC G n: Double-strike mode
   */
  public doubleStrike(enable: boolean = true): this {
    this.buffer.push(ESC, 0x47, enable ? 0x01 : 0x00);
    return this;
  }

  /**
   * GS ! n: Character Size
   */
  public size(size: TextSize): this {
    let code = 0x00;
    switch (size) {
      case 'double-height':
        code = 0x01;
        break;
      case 'double-width':
        code = 0x10;
        break;
      case 'double-both':
      case 'large':
        code = 0x11;
        break;
      case 'normal':
      default:
        code = 0x00;
        break;
    }
    this.buffer.push(GS, 0x21, code);
    return this;
  }

  /**
   * GS B n: Inverse printing (White on Black)
   */
  public invert(enable: boolean = true): this {
    this.buffer.push(GS, 0x42, enable ? 0x01 : 0x00);
    return this;
  }

  /**
   * ESC - n: Underline mode (0=OFF, 1=1 dot, 2=2 dots)
   */
  public underline(mode: 0 | 1 | 2 = 1): this {
    this.buffer.push(ESC, 0x2d, mode);
    return this;
  }

  /**
   * Append raw text string with ASCII/Latin-1 conversion
   */
  public text(str: string): this {
    if (!str) return this;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code < 128) {
        this.buffer.push(code);
      } else {
        // Map common Indonesian / currency characters to ASCII
        if (str[i] === '•') this.buffer.push(0x2a); // *
        else if (str[i] === '’' || str[i] === '‘') this.buffer.push(0x27); // '
        else if (str[i] === '“' || str[i] === '”') this.buffer.push(0x22); // "
        else if (str[i] === '—' || str[i] === '–') this.buffer.push(0x2d); // -
        else if (str[i] === '×') this.buffer.push(0x78); // x
        else {
          this.buffer.push(code & 0x7f); // Fallback to 7-bit
        }
      }
    }
    return this;
  }

  /**
   * Print text followed by Line Feed (LF 0x0A)
   */
  public line(str: string = ''): this {
    if (str) {
      this.text(str);
    }
    this.buffer.push(LF);
    return this;
  }

  /**
   * Feed n lines: ESC d n
   */
  public feed(lines: number = 1): this {
    if (lines <= 0) return this;
    if (lines === 1) {
      this.buffer.push(LF);
    } else {
      this.buffer.push(ESC, 0x64, Math.min(lines, 255));
    }
    return this;
  }

  /**
   * Line separator filling the exact column width
   */
  public separator(char: string = '-', width: number = 48): this {
    const lineStr = (char[0] || '-').repeat(width);
    this.align('left');
    this.bold(false);
    this.line(lineStr);
    return this;
  }

  /**
   * Two columns: Left aligned text and Right aligned text within exact column width.
   * Never wraps to an extra line — smoothly trims left text if combined width exceeds line width.
   */
  public row(left: string, right: string, width: number = 48): this {
    const cleanLeft = left.trimEnd();
    const cleanRight = right.trim();
    const spaceNeeded = width - (cleanLeft.length + cleanRight.length);
    if (spaceNeeded >= 1) {
      this.line(cleanLeft + ' '.repeat(spaceNeeded) + cleanRight);
    } else {
      const maxLeft = Math.max(1, width - cleanRight.length - 1);
      const trimmedLeft = cleanLeft.slice(0, maxLeft);
      const pad = Math.max(1, width - trimmedLeft.length - cleanRight.length);
      this.line((trimmedLeft + ' '.repeat(pad) + cleanRight).slice(0, width));
    }
    return this;
  }

  /**
   * Three columns table row (e.g. Qty, Name, Total)
   */
  public row3Col(
    col1: string,
    col2: string,
    col3: string,
    w1: number,
    w2: number,
    w3: number
  ): this {
    const c1 = col1.padEnd(w1, ' ').slice(0, w1);
    const c2 = col2.padEnd(w2, ' ').slice(0, w2);
    const c3 = col3.padStart(w3, ' ').slice(0, w3);
    this.line(c1 + c2 + c3);
    return this;
  }

  /**
   * Paper Auto-cutter: GS V
   * mode: 'full' (0x00), 'partial' (0x01), or 'feedAndCut' (0x42 + feed lines)
   */
  public cut(partial: boolean = true, feedLines: number = 4): this {
    // Feed paper first to pass the tear bar / cutter blade position
    this.feed(feedLines);
    if (partial) {
      // GS V 1: Partial cut
      this.buffer.push(GS, 0x56, 0x01);
    } else {
      // GS V 0: Full cut
      this.buffer.push(GS, 0x56, 0x00);
    }
    return this;
  }

  /**
   * Kick Cash Drawer RJ11: ESC p m t1 t2
   * m = 0 (pin 2) or 1 (pin 5), t1 = 25 (50ms pulse on), t2 = 250 (500ms pulse off)
   */
  public openCashDrawer(pin: 2 | 5 = 2): this {
    const m = pin === 5 ? 0x01 : 0x00;
    this.buffer.push(ESC, 0x70, m, 0x19, 0xfa);
    return this;
  }

  /**
   * Beep buzzer (Buzzer alert for cashier checkout confirmation)
   * ESC B n t: 2 beeps
   */
  public beep(): this {
    this.buffer.push(ESC, 0x42, 0x02, 0x02);
    return this;
  }

  /**
   * Export the constructed raw command buffer as Uint8Array
   */
  public build(): Uint8Array {
    return new Uint8Array(this.buffer);
  }
}

/**
 * Options for ESC/POS receipt generation
 */
export interface EscPosReceiptOptions {
  paperWidth?: '58mm' | '76mm' | '80mm';
  darkness?: ThermalDarkness;
  charsPerLine?: number; // 48 (standard 80mm), 42 (compact 80mm), 40 (76mm), 32 (58mm)
  autoCut?: boolean;
  cutMode?: 'partial' | 'full';
  openDrawer?: boolean;
  drawerPin?: 2 | 5;
  feedLinesAfter?: number;
  showLogo?: boolean;
}

/**
 * Standalone Cash Drawer Kick pulse command
 */
export function buildCashDrawerKickBuffer(pin: 2 | 5 = 2): Uint8Array {
  const builder = new EscPosBuilder();
  builder.openCashDrawer(pin);
  return builder.build();
}

/**
 * Resolve effective column width from paperWidth and PrinterConfig
 */
export function resolveCharsPerLine(printerConfig: PrinterConfig, overrideWidth?: '58mm' | '76mm' | '80mm'): number {
  const paperWidth = overrideWidth || printerConfig.paperWidth || '58mm';
  if (printerConfig.charsPerLine && printerConfig.charsPerLine >= 24 && printerConfig.charsPerLine <= 64) {
    return printerConfig.charsPerLine;
  }
  if (paperWidth === '80mm') return printerConfig.charsPerLine80mm || 48;
  if (paperWidth === '76mm') return 40;
  return 32;
}

function wrapEscPosText(text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (word.length > maxWidth) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxWidth) {
        lines.push(word.slice(i, i + maxWidth));
      }
    } else if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxWidth) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generate complete ESC/POS binary buffer for a transaction receipt
 * Formatted with professional alignment, bold headers, and high-density heat control.
 * Note: For 58mm printers (e.g. Eppos), caps printable column width at 31 chars and uses
 * compact ESC 3 22 pitch to avoid hardware 32nd-column auto-wrap double line-feeds.
 */
export function formatReceiptEscPos(
  transaction: Transaction,
  branding: Branding,
  printerConfig: PrinterConfig,
  options: EscPosReceiptOptions = {}
): Uint8Array {
  const paperWidth = options.paperWidth || printerConfig.paperWidth || '58mm';
  const is80mm = paperWidth === '80mm';
  const rawWidth = options.charsPerLine || resolveCharsPerLine(printerConfig, paperWidth);
  const width = !is80mm ? Math.min(rawWidth, 31) : rawWidth;
  const darkness = options.darkness || printerConfig.darkness || 'pekat';
  const shouldCut = options.autoCut ?? (printerConfig.autoCut ?? is80mm);
  const partialCut = (options.cutMode || printerConfig.cutMode || 'partial') === 'partial';
  const rawFeedLines = options.feedLinesAfter ?? (printerConfig.feedLinesAfter ?? (is80mm ? 4 : 2));
  const feedLines = shouldCut ? rawFeedLines : Math.min(rawFeedLines, 2);
  const drawerPin = options.drawerPin || printerConfig.drawerPin || 2;
  const shouldOpenDrawer =
    options.openDrawer ??
    (Boolean(printerConfig.openDrawer) && (transaction.paymentMethod || 'cash') === 'cash');
  const copies = printerConfig.copies === 2 ? 2 : 1;

  const buildSingleCopy = (includeDrawer: boolean): Uint8Array => {
    const builder = new EscPosBuilder();

    // 1. Kick cash drawer if enabled (only on first copy)
    if (includeDrawer && shouldOpenDrawer) {
      builder.openCashDrawer(drawerPin);
    }

    // 2. Hardware initialization, compact pitch for 58mm, & Heat Density
    builder.init();
    builder.setCodePage(0);
    if (!is80mm) {
      builder.lineSpacing(22);
    } else {
      builder.defaultLineSpacing();
    }
    builder.setDarkness(darkness);

    // 3. Header: Store Name
    builder.align('center');
    builder.bold(true);
    const storeName = (branding.storeName || 'POS AL-QASSAM ANALYST').toUpperCase();
    // Double-width halves column count; only use it if storeName fits nicely
    if (is80mm || storeName.length <= 15) {
      builder.size('double-width');
    } else {
      builder.size('double-height');
    }
    builder.line(storeName);

    // Normal size for address and phone
    builder.size('normal');
    builder.bold(false);

    const address = printerConfig.address || '';
    if (address) {
      wrapEscPosText(address, width).forEach((ln) => builder.line(ln));
    }

    const phone = printerConfig.phone || '';
    if (phone) {
      builder.line(`Telp/WA: ${phone}`.slice(0, width));
    }

    // 4. Separator
    builder.separator('=', width);

    // 5. Transaction Metadata (compact 1-line rows)
    builder.align('left');
    builder.bold(false);

    const dateStr = new Date(transaction.date).toLocaleString('id-ID', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });

    builder.row('TGL   :', dateStr, width);
    builder.row('NOTA  :', transaction.id, width);
    if (printerConfig.showCashier ?? true) {
      builder.row('KASIR :', (transaction.cashier || 'Kasir').toUpperCase(), width);
    }

    if ((printerConfig.showCustomer ?? true) && transaction.customerName) {
      builder.row('PLG   :', transaction.customerName.toUpperCase(), width);
    }

    const paymentMethodLabel = {
      cash: 'TUNAI',
      qris: 'QRIS',
      transfer: 'TRANSFER',
      card: 'KARTU'
    }[transaction.paymentMethod || 'cash'] || 'TUNAI';

    builder.row('BAYAR :', `${paymentMethodLabel} (${transaction.mode === 'grosir' ? 'GROSIR' : 'ECER'})`, width);

    // 6. Separator
    builder.separator('-', width);

    // 7. Column Header for 80mm
    if (is80mm && width >= 48) {
      builder.bold(true);
      builder.row3Col('ITEM / PRODUK', 'QTY x HARGA', 'TOTAL', 22, 14, 12);
      builder.bold(false);
      builder.separator('-', width);
    }

    // Items (Clean 2-Line Layout: Line 1 Name, Line 2 Qty x Price & Total)
    transaction.items.forEach((item) => {
      const lineDisc = item.discount || 0;
      const displayUnitPrice = item.price + lineDisc;
      const itemTotal = item.qty * item.price;
      const itemName = item.name.toUpperCase();

      builder.bold(true);
      wrapEscPosText(itemName, width).forEach((ln) => builder.line(ln));
      builder.bold(false);

      if (item.note) {
        wrapEscPosText(`* ${item.note}`, width).forEach((ln) => builder.line(ln));
      }

      if (is80mm && width >= 48) {
        const qtyPrice = `  ${item.qty} x ${formatRupiah(displayUnitPrice)}${
          lineDisc > 0 ? ` (-${formatRupiah(lineDisc)})` : ''
        }`;
        builder.row(qtyPrice, formatRupiah(itemTotal), width);
      } else {
        const discTag = lineDisc > 0 ? ` (-${formatRupiah(lineDisc)})` : '';
        const qtyPrice = ` ${item.qty}x ${formatRupiah(displayUnitPrice)}${discTag}`;
        builder.row(qtyPrice, formatRupiah(itemTotal), width);
      }
    });

    // 8. Totals Breakdown
    builder.separator('=', width);

    const subtotal = transaction.subtotal || transaction.total;
    builder.row('SUBTOTAL:', formatRupiah(subtotal), width);

    if (transaction.discount && transaction.discount > 0) {
      builder.row('DISKON  :', `-${formatRupiah(transaction.discount)}`, width);
    }

    // Grand Total in Bold Double-Height for maximum readability
    builder.separator('-', width);
    builder.bold(true);
    builder.size('double-height');
    builder.row('TOTAL :', formatRupiah(transaction.total), width);
    builder.size('normal');
    builder.bold(false);

    // Payment Breakdown
    if (transaction.amountPaid !== undefined && transaction.amountPaid > 0) {
      builder.separator('-', width);
      builder.row('DITERIMA:', formatRupiah(transaction.amountPaid), width);
      builder.bold(true);
      builder.row('KEMBALI :', formatRupiah(transaction.change || 0), width);
      builder.bold(false);
    }

    builder.separator('-', width);

    // 9. Footer Notes (compact)
    builder.align('center');
    builder.bold(false);
    const footerMsg = printerConfig.footer || 'Terima kasih atas kunjungan Anda!';
    wrapEscPosText(footerMsg, width).forEach((ln) => builder.line(ln));
    if (is80mm) {
      builder.line('Barang yang sudah dibeli tidak dapat ditukar');
    }

    // 10. Auto-Cut or compact tear-off feed
    if (shouldCut) {
      builder.cut(partialCut, feedLines);
    } else {
      builder.feed(feedLines);
    }

    return builder.build();
  };

  // Build requested number of copies
  const firstCopy = buildSingleCopy(true);
  if (copies === 1) return firstCopy;

  const secondCopy = buildSingleCopy(false);
  const combined = new Uint8Array(firstCopy.length + secondCopy.length);
  combined.set(firstCopy, 0);
  combined.set(secondCopy, firstCopy.length);
  return combined;
}

/**
 * Generate a calibration & diagnostic test receipt
 * Used to verify density, line alignment, column width, and auto-cutter
 */
export function formatTestReceiptEscPos(
  printerConfig: PrinterConfig,
  customWidth?: '58mm' | '76mm' | '80mm'
): Uint8Array {
  const paperWidth = customWidth || printerConfig.paperWidth || '58mm';
  const is80mm = paperWidth === '80mm';
  const rawWidth = resolveCharsPerLine(printerConfig, paperWidth);
  const width = !is80mm ? Math.min(rawWidth, 31) : rawWidth;
  const darkness = printerConfig.darkness || 'pekat';
  const shouldCut = printerConfig.autoCut ?? is80mm;
  const partialCut = (printerConfig.cutMode || 'partial') === 'partial';
  const rawFeed = printerConfig.feedLinesAfter ?? (is80mm ? 4 : 2);
  const feedLines = shouldCut ? rawFeed : Math.min(rawFeed, 2);
  const drawerPin = printerConfig.drawerPin || 2;

  const builder = new EscPosBuilder();

  if (printerConfig.openDrawer) {
    builder.openCashDrawer(drawerPin);
  }

  builder.init();
  builder.setCodePage(0);
  if (!is80mm) {
    builder.lineSpacing(22);
  } else {
    builder.defaultLineSpacing();
  }
  builder.setDarkness(darkness);

  builder.align('center');
  builder.bold(true);
  builder.size(is80mm ? 'double-width' : 'double-height');
  builder.line('TEST CETAK ESC/POS');
  builder.size('normal');
  builder.line((printerConfig.printerName || 'POS PRINTER').slice(0, width));
  builder.bold(false);
  builder.line(`DENSITY: ${darkness.toUpperCase()} | ${paperWidth} (${width} col)`);

  builder.separator('=', width);

  builder.align('left');
  builder.bold(true);
  builder.line('1. UJI KOLOM & HARGA:');
  builder.bold(false);
  builder.row('KIRI .........', '......... KANAN', width);
  builder.row('1x Rp150.000', 'Rp150.000', width);

  builder.separator('-', width);

  builder.bold(true);
  builder.line('2. UJI KETEBALAN FONT:');
  builder.bold(false);
  builder.line('Teks Normal Font A');
  builder.bold(true);
  builder.line('Teks Tebal Bold + Double Strike');
  builder.size('double-height');
  builder.line('Teks Double Height');
  builder.size('normal');
  builder.bold(false);

  builder.separator('-', width);

  builder.align('center');
  builder.line('STATUS: PRINTER SIAP DIGUNAKAN');
  builder.line(new Date().toLocaleString('id-ID'));

  if (shouldCut) {
    builder.cut(partialCut, feedLines);
  } else {
    builder.feed(feedLines);
  }

  return builder.build();
}

/**
 * Generate ESC/POS binary buffer for a Purchase Order / Daftar Belanja Produk (58mm / 80mm).
 * Pure printable shopping sheet — never kicks cash drawer.
 */
export function formatPurchaseOrderEscPos(
  sheet: PurchaseOrderSheet,
  items: PurchaseOrderItem[],
  branding: Branding,
  printerConfig: PrinterConfig,
  paperWidthOverride?: '58mm' | '80mm',
  supplierLabel?: string
): Uint8Array {
  const paperWidth = paperWidthOverride || (printerConfig.paperWidth === '80mm' ? '80mm' : '58mm');
  const is80mm = paperWidth === '80mm';
  const rawWidth = resolveCharsPerLine({ ...printerConfig, paperWidth }, paperWidth);
  const width = !is80mm ? Math.min(rawWidth, 31) : Math.max(42, rawWidth);
  const darkness = printerConfig.darkness || 'pekat';
  const shouldCut = printerConfig.autoCut ?? is80mm;
  const partialCut = (printerConfig.cutMode || 'partial') === 'partial';
  const rawFeed = printerConfig.feedLinesAfter ?? (is80mm ? 4 : 2);
  const feedLines = shouldCut ? rawFeed : Math.min(rawFeed, 2);

  const builder = new EscPosBuilder();
  builder.init();
  builder.setCodePage(0);
  if (!is80mm) {
    builder.lineSpacing(22);
  } else {
    builder.defaultLineSpacing();
  }
  builder.setDarkness(darkness);

  // Header
  builder.align('center');
  builder.bold(true);
  const storeName = (branding.storeName || 'POS AL-QASSAM').toUpperCase();
  builder.size(is80mm || storeName.length <= 15 ? 'double-width' : 'double-height');
  builder.line(storeName);
  builder.size('normal');
  builder.line('DAFTAR PESANAN PEMBELIAN');
  builder.bold(false);

  if (printerConfig.phone) {
    builder.line(`Telp/WA: ${printerConfig.phone}`.slice(0, width));
  }

  builder.separator('=', width);

  // Metadata
  builder.align('left');
  builder.row('NO PO   :', sheet.poNumber || '-', width);
  builder.row('TANGGAL :', sheet.date || new Date().toLocaleDateString('id-ID'), width);
  builder.row('SUPPLIER:', (supplierLabel || 'Semua Supplier').toUpperCase(), width);
  if (sheet.note && sheet.note.trim()) {
    wrapEscPosText(`CATATAN : ${sheet.note.trim()}`, width).forEach((ln) => builder.line(ln));
  }

  builder.separator('-', width);

  let totalQty = 0;
  let totalEst = 0;

  items.forEach((item, index) => {
    const qty = Math.max(1, Number(item.orderQty) || 1);
    const estCost = Math.max(0, Number(item.estimatedCost) || 0);
    const subtotal = qty * estCost;
    totalQty += qty;
    totalEst += subtotal;

    const checkPrefix = item.checked ? '[v]' : '[ ]';
    const title = `${index + 1}. ${checkPrefix} ${item.name.toUpperCase()}`;
    builder.bold(true);
    wrapEscPosText(title, width).forEach((ln) => builder.line(ln));
    builder.bold(false);

    const stockTag = item.currentStock <= 0 ? 'HABIS(0)' : `Sisa:${item.currentStock}/${item.minStock}`;
    const leftInfo = is80mm
      ? `   ${stockTag} | Pesan: ${qty}x ${formatRupiah(estCost)}`
      : `  ${stockTag} | ${qty}x ${formatRupiah(estCost)}`;
    const rightInfo = estCost > 0 ? formatRupiah(subtotal) : `${qty} pcs`;
    builder.row(leftInfo, rightInfo, width);

    if (item.note && item.note.trim()) {
      wrapEscPosText(`   * ${item.note.trim()}`, width).forEach((ln) => builder.line(ln));
    }
  });

  builder.separator('=', width);
  builder.row('JENIS ITEM :', `${items.length} produk`, width);
  builder.row('TOTAL QTY  :', `${totalQty} pcs`, width);
  builder.bold(true);
  builder.size('double-height');
  builder.row('EST. MODAL :', formatRupiah(totalEst), width);
  builder.size('normal');
  builder.bold(false);
  builder.separator('-', width);

  builder.align('center');
  builder.line('Daftar belanja cetak (non-stok)');
  builder.line(new Date().toLocaleString('id-ID'));

  if (shouldCut) {
    builder.cut(partialCut, feedLines);
  } else {
    builder.feed(feedLines);
  }

  return builder.build();
}
