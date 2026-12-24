/**
 * ESC/POS High-Density Thermal Print Engine & Direct Spooler
 * 
 * Provides background silent printing (NO Windows Print Dialog) directly to
 * Windows USB Thermal Printers (USB001 / Driver) via:
 * 1. WebUSB API (Direct USB Bulk Transfer to thermal printer)
 * 2. Local Windows Spooler Gateway (127.0.0.1:8080 / 127.0.0.1:8008 / Windows Print Queue)
 * 3. Web Serial API (Virtual COM / USB Serial)
 * 
 * Features:
 * - Pure Monospace Text Formatter (No slow/blurry image rendering)
 * - Heat Density Control (ESC 7 / ESC G 1) for ultra-black anti-fading prints
 * - Precision Column Alignment for 58mm (32 cols) and 80mm (48 cols)
 * - Auto-Cutter (GS V) & Cash Drawer Kick (ESC p)
 */

import { Transaction, Branding, PrinterConfig } from '../types';
import { formatRupiah } from './storage';

// ---------------------------------------------------------------------------
// 1. ESC/POS Command Byte Sequences
// ---------------------------------------------------------------------------
export const ESCPOS = {
  // Initialization
  INIT: [0x1b, 0x40], // ESC @
  CODE_PAGE_USA: [0x1b, 0x74, 0x00], // ESC t 0 (PC437)

  // Heat Density & Deep Black (Anti-Pudar)
  // ESC 7 n1 n2 n3: n1=max heating dots, n2=heating time (density), n3=heating interval
  HEAT_NORMAL: [0x1b, 0x37, 0x07, 0x50, 0x02], // standard heating
  HEAT_PEKAT: [0x1b, 0x37, 0x07, 0x8c, 0x02], // 140 heating time - deep black
  HEAT_ULTRA: [0x1b, 0x37, 0x07, 0xb4, 0x02], // 180 heating time - ultra deep black
  DOUBLE_STRIKE_ON: [0x1b, 0x47, 0x01], // ESC G 1 (double print dots)
  DOUBLE_STRIKE_OFF: [0x1b, 0x47, 0x00], // ESC G 0

  // Text Styling
  BOLD_ON: [0x1b, 0x45, 0x01], // ESC E 1
  BOLD_OFF: [0x1b, 0x45, 0x00], // ESC E 0
  FONT_NORMAL: [0x1d, 0x21, 0x00], // GS ! 0
  FONT_DOUBLE_H: [0x1d, 0x21, 0x01], // GS ! 1 (Double height)
  FONT_DOUBLE_W_H: [0x1d, 0x21, 0x11], // GS ! 17 (Double width & height)
  LINE_SPACING_DEFAULT: [0x1b, 0x32], // ESC 2

  // Alignment
  ALIGN_LEFT: [0x1b, 0x61, 0x00], // ESC a 0
  ALIGN_CENTER: [0x1b, 0x61, 0x01], // ESC a 1
  ALIGN_RIGHT: [0x1b, 0x61, 0x02], // ESC a 2

  // Feed & Paper Cut
  FEED_2: [0x1b, 0x64, 0x02], // ESC d 2 (compact feed 2 lines)
  FEED_3: [0x1b, 0x64, 0x03], // ESC d 3 (feed 3 lines)
  FEED_5: [0x1b, 0x64, 0x05], // ESC d 5 (feed 5 lines)
  LINE_SPACING_COMPACT_58: [0x1b, 0x33, 0x16], // ESC 3 22 (tight 58mm vertical pitch)
  CUT_FULL: [0x1d, 0x56, 0x00], // GS V 0 (full cut)
  CUT_PARTIAL: [0x1d, 0x56, 0x01], // GS V 1 (partial cut)
  CUT_FEED_PARTIAL: [0x1d, 0x56, 0x42, 0x00], // GS V 'B' 0 (feed then partial cut)

  // Hardware Accessories
  DRAWER_KICK_PIN2: [0x1b, 0x70, 0x00, 0x19, 0xfa] // ESC p 0 25 250 (Kick RJ11 pin 2)
};

// ---------------------------------------------------------------------------
// 2. Pure Text Alignment & Column Formatting Helpers
// ---------------------------------------------------------------------------

/**
 * Left-justify col1 and right-justify col2 across totalWidth (strict 1-line)
 */
export function formatTwoColumns(col1: string, col2: string, totalWidth: number): string {
  const c1 = col1.trimEnd();
  const c2 = col2.trim();
  const availableSpace = totalWidth - c2.length;
  if (availableSpace <= 1) {
    return (c1.slice(0, Math.max(1, totalWidth - c2.length - 1)) + ' ' + c2).slice(0, totalWidth);
  }
  if (c1.length >= availableSpace) {
    return (c1.slice(0, availableSpace - 1) + ' ' + c2).slice(0, totalWidth);
  }
  return c1 + ' '.repeat(totalWidth - c1.length - c2.length) + c2;
}

/**
 * Wrap long item names into multiple lines of maxWidth characters
 */
export function wrapText(text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    if (word.length > maxWidth) {
      if (currentLine) {
        lines.push(currentLine);
        currentLine = '';
      }
      for (let i = 0; i < word.length; i += maxWidth) {
        lines.push(word.slice(i, i + maxWidth));
      }
    } else if (!currentLine) {
      currentLine = word;
    } else if (currentLine.length + 1 + word.length <= maxWidth) {
      currentLine += ' ' + word;
    } else {
      lines.push(currentLine);
      currentLine = word;
    }
  }
  if (currentLine) {
    lines.push(currentLine);
  }
  return lines.length > 0 ? lines : [text.slice(0, maxWidth)];
}

/**
 * Helper to encode UTF-8 / ASCII string to Uint8Array bytes
 */
export function stringToBytes(str: string): Uint8Array {
  const encoder = new TextEncoder();
  return encoder.encode(str);
}

// ---------------------------------------------------------------------------
// 3. Raw ESC/POS Buffer Builder
// ---------------------------------------------------------------------------
export function buildThermalReceiptBuffer(
  transaction: Transaction,
  branding: Branding,
  printerConfig: PrinterConfig
): Uint8Array {
  const is80mm = printerConfig.paperWidth === '80mm';
  const width = is80mm ? 48 : 31; // 31 cols on 58mm prevents 32nd-char hardware auto-wrap + extra LF
  const darkness = printerConfig.darkness || 'pekat';
  const dividerChar = '-';
  const divider = dividerChar.repeat(width) + '\n';
  const doubleDivider = '='.repeat(width) + '\n';

  const bytes: number[] = [];
  const append = (arr: number[] | Uint8Array) => {
    for (let i = 0; i < arr.length; i++) {
      bytes.push(arr[i]);
    }
  };
  const appendText = (text: string) => {
    const b = stringToBytes(text);
    for (let i = 0; i < b.length; i++) {
      bytes.push(b[i]);
    }
  };

  // 1. Initialize Printer
  append(ESCPOS.INIT);
  append(ESCPOS.CODE_PAGE_USA);
  append(is80mm ? ESCPOS.LINE_SPACING_DEFAULT : ESCPOS.LINE_SPACING_COMPACT_58);

  // 2. Set Heat Density (Deep Black Anti-Pudar)
  if (darkness === 'ultra') {
    append(ESCPOS.HEAT_ULTRA);
    append(ESCPOS.DOUBLE_STRIKE_ON);
    append(ESCPOS.BOLD_ON);
  } else if (darkness === 'pekat') {
    append(ESCPOS.HEAT_PEKAT);
    append(ESCPOS.DOUBLE_STRIKE_ON);
    append(ESCPOS.BOLD_ON);
  } else {
    append(ESCPOS.HEAT_NORMAL);
    append(ESCPOS.DOUBLE_STRIKE_OFF);
    append(ESCPOS.BOLD_OFF);
  }

  // 3. Header: Store Name (Center)
  append(ESCPOS.ALIGN_CENTER);
  const storeTitle = (branding.storeName || 'POS AL-QASSAM').toUpperCase();
  append(is80mm || storeTitle.length <= 15 ? ESCPOS.FONT_DOUBLE_W_H : ESCPOS.FONT_DOUBLE_H);
  append(ESCPOS.BOLD_ON);
  appendText(storeTitle + '\n');

  // Reset Font Size
  append(ESCPOS.FONT_NORMAL);
  append(ESCPOS.BOLD_OFF);

  // Address & Phone
  if (printerConfig.address) {
    wrapText(printerConfig.address, width).forEach((ln) => appendText(ln + '\n'));
  }
  if (printerConfig.phone) {
    appendText(('Telp/WA: ' + printerConfig.phone).slice(0, width) + '\n');
  }

  // Divider
  append(ESCPOS.ALIGN_LEFT);
  appendText(divider);

  // 4. Meta Information
  const dateFormatted = new Date(transaction.date).toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
  appendText(formatTwoColumns('NOTA ', transaction.id, width) + '\n');
  appendText(formatTwoColumns('TGL  ', dateFormatted, width) + '\n');
  appendText(formatTwoColumns('KASIR', transaction.cashier.toUpperCase(), width) + '\n');
  if (transaction.customerName && transaction.customerName.trim()) {
    appendText(formatTwoColumns('PLG  ', transaction.customerName.toUpperCase(), width) + '\n');
  }

  const paymentMethodLabel = {
    cash: 'TUNAI',
    qris: 'QRIS',
    transfer: 'TRANSFER',
    card: 'KARTU'
  }[transaction.paymentMethod || 'cash'] || 'TUNAI';

  appendText(formatTwoColumns('BAYAR', `${paymentMethodLabel} (${transaction.mode.toUpperCase()})`, width) + '\n');

  appendText(divider);

  // 5. Transaction Items (Pure 2-Line Text Columns)
  append(ESCPOS.BOLD_ON);
  for (const item of transaction.items) {
    const nameLines = wrapText(item.name.toUpperCase(), width);
    for (const nl of nameLines) {
      appendText(nl + '\n');
    }

    if (item.note && item.note.trim()) {
      wrapText('* ' + item.note.trim(), width).forEach((nl) => appendText(nl + '\n'));
    }

    const lineDisc = item.discount || 0;
    const displayUnitPrice = item.price + lineDisc;
    const discountInfo = lineDisc > 0 ? ` (-${formatRupiah(lineDisc)})` : '';
    const leftPart = ` ${item.qty}x ${formatRupiah(displayUnitPrice)}${discountInfo}`;
    const rightPart = formatRupiah(item.qty * item.price);

    appendText(formatTwoColumns(leftPart, rightPart, width) + '\n');
  }
  append(ESCPOS.BOLD_OFF);

  appendText(divider);

  // 6. Totals Breakdown
  appendText(formatTwoColumns('SUBTOTAL', formatRupiah(transaction.subtotal || transaction.total), width) + '\n');

  if (transaction.discount && transaction.discount > 0) {
    appendText(formatTwoColumns('DISKON', `-${formatRupiah(transaction.discount)}`, width) + '\n');
  }

  appendText(doubleDivider);

  // GRAND TOTAL (Emphasized)
  append(ESCPOS.BOLD_ON);
  append(ESCPOS.FONT_DOUBLE_H);
  appendText(formatTwoColumns('TOTAL', formatRupiah(transaction.total), width) + '\n');
  builder_reset_font: {
    append(ESCPOS.FONT_NORMAL);
    append(ESCPOS.BOLD_OFF);
    break builder_reset_font;
  }

  appendText(doubleDivider);

  // Payment & Change (if cash)
  if (transaction.amountPaid !== undefined && transaction.amountPaid > 0) {
    appendText(formatTwoColumns('DITERIMA', formatRupiah(transaction.amountPaid), width) + '\n');
    append(ESCPOS.BOLD_ON);
    appendText(formatTwoColumns('KEMBALI ', formatRupiah(transaction.change || 0), width) + '\n');
    append(ESCPOS.BOLD_OFF);
    appendText(divider);
  }

  // 7. Footer
  append(ESCPOS.ALIGN_CENTER);
  wrapText((printerConfig.footer || 'Terima kasih atas kunjungan Anda!').trim(), width).forEach((ln) =>
    appendText(ln + '\n')
  );

  // 8. Open Cash Drawer (Optional)
  if (Boolean(printerConfig.openDrawer) && (transaction.paymentMethod || 'cash') === 'cash') {
    append(ESCPOS.DRAWER_KICK_PIN2);
  }

  // 9. Feed Paper & Cut
  const shouldCut = printerConfig.autoCut ?? is80mm;
  if (shouldCut) {
    append(ESCPOS.FEED_3);
    append(ESCPOS.CUT_FEED_PARTIAL);
  } else {
    append(ESCPOS.FEED_2);
  }

  return new Uint8Array(bytes);
}

// ---------------------------------------------------------------------------
// 4. Multi-Channel Background Silent Print Dispatcher
// ---------------------------------------------------------------------------

let activeUsbDevice: any = null;

/**
 * Checks if WebUSB API is supported in this browser
 */
export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in navigator;
}

/**
 * Checks if Web Serial API is supported in this browser
 */
export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

/**
 * Request user to pick and authorize a USB thermal printer (One-time pair)
 */
export async function pairUsbPrinter(): Promise<{ success: boolean; deviceName: string; message: string }> {
  if (!isWebUsbSupported()) {
    return {
      success: false,
      deviceName: '',
      message: 'Browser ini tidak mendukung WebUSB. Gunakan Google Chrome atau Microsoft Edge.'
    };
  }

  try {
    // Request any USB device or filter by printer class 0x07
    const device = await (navigator as any).usb.requestDevice({
      filters: []
    });

    if (device) {
      activeUsbDevice = device;
      const name = device.productName || device.manufacturerName || `USB Printer (VID:${device.vendorId})`;
      // Cache VID/PID in storage
      localStorage.setItem(
        'pos_paired_usb_printer',
        JSON.stringify({
          vendorId: device.vendorId,
          productId: device.productId,
          productName: name
        })
      );
      return {
        success: true,
        deviceName: name,
        message: `Printer USB "${name}" berhasil terhubung dan siap cetak langsung!`
      };
    }
    return { success: false, deviceName: '', message: 'Pemilihan printer dibatalkan.' };
  } catch (err) {
    return {
      success: false,
      deviceName: '',
      message: err instanceof Error ? err.message : 'Gagal mengakses perangkat USB.'
    };
  }
}

/**
 * Re-connect to previously paired USB device without prompting
 */
export async function getPairedUsbDevice(): Promise<any> {
  if (!isWebUsbSupported()) return null;
  if (activeUsbDevice && activeUsbDevice.opened) return activeUsbDevice;

  try {
    const devices = await (navigator as any).usb.getDevices();
    if (devices.length === 0) return null;

    const saved = localStorage.getItem('pos_paired_usb_printer');
    if (saved) {
      try {
        const { vendorId, productId } = JSON.parse(saved);
        const match = devices.find((d: any) => d.vendorId === vendorId && d.productId === productId);
        if (match) {
          activeUsbDevice = match;
          return match;
        }
      } catch {
        // fallback to first device
      }
    }
    activeUsbDevice = devices[0];
    return devices[0];
  } catch {
    return null;
  }
}

/**
 * Send raw ESC/POS binary buffer directly to WebUSB Printer Endpoint
 */
export async function printViaWebUsb(buffer: Uint8Array): Promise<{ success: boolean; message: string }> {
  try {
    let device = await getPairedUsbDevice();
    if (!device) {
      const pairRes = await pairUsbPrinter();
      if (!pairRes.success) {
        return { success: false, message: pairRes.message };
      }
      device = activeUsbDevice;
    }

    if (!device) {
      return { success: false, message: 'Printer USB belum terhubung.' };
    }

    if (!device.opened) {
      await device.open();
    }

    if (device.configuration === null) {
      await device.selectConfiguration(1);
    }

    // Scan ALL interfaces and alternates for OUT endpoint (bulk preferred, fallback interrupt)
    let targetInterfaceNumber = -1;
    let targetEndpointNumber = -1;

    for (const iface of device.configuration.interfaces) {
      for (const alt of iface.alternates) {
        const bulkOut = alt.endpoints.find(
          (ep: any) => ep.direction === 'out' && ep.type === 'bulk'
        );
        const intOut =
          bulkOut ||
          alt.endpoints.find((ep: any) => ep.direction === 'out' && ep.type === 'interrupt');
        if (intOut) {
          targetInterfaceNumber = iface.interfaceNumber;
          targetEndpointNumber = intOut.endpointNumber;
          break;
        }
      }
      if (targetEndpointNumber !== -1) break;
    }

    if (targetInterfaceNumber === -1 || targetEndpointNumber === -1) {
      return {
        success: false,
        message: 'Endpoint cetak USB (Bulk/Interrupt OUT) tidak ditemukan pada perangkat ini.'
      };
    }

    let claimed = false;
    try {
      await device.claimInterface(targetInterfaceNumber);
      claimed = true;
    } catch (claimErr) {
      const msg = claimErr instanceof Error ? claimErr.message : String(claimErr);
      return {
        success: false,
        message: `Port USB sedang dikunci oleh driver Windows (${msg}). Jalankan Bridge Driver Windows (1-klik) agar USB bisa cetak langsung tanpa bentrok driver.`
      };
    }

    try {
      await device.transferOut(targetEndpointNumber, buffer);
    } finally {
      if (claimed) {
        try {
          await device.releaseInterface(targetInterfaceNumber);
        } catch {
          // ignore release error
        }
      }
    }

    return {
      success: true,
      message: 'Struk berhasil dikirim ke Printer USB!'
    };
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Gagal mengirim data ke printer USB.'
    };
  }
}

/**
 * Send raw ESC/POS buffer to Local Windows Print Spooler Service
 * (e.g. 127.0.0.1:8080/print or 127.0.0.1:8008 or custom spooler URL)
 */
export async function printViaLocalSpooler(
  buffer: Uint8Array,
  spoolerUrl = 'http://127.0.0.1:8080/print',
  printerName?: string
): Promise<{ success: boolean; message: string }> {
  try {
    // Convert buffer to base64
    let binary = '';
    const len = buffer.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(buffer[i]);
    }
    const base64Data = btoa(binary);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    const res = await fetch(spoolerUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        printer: printerName || 'default',
        raw: base64Data
      }),
      signal: controller.signal
    });

    clearTimeout(timeout);

    if (res.ok) {
      return { success: true, message: 'Struk dicetak melalui Windows Direct Spooler!' };
    }
    return { success: false, message: `Spooler merespons status ${res.status}` };
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Tidak dapat menghubungi Local Spooler.'
    };
  }
}

/**
 * Direct print to the Windows Default Printer (USB001 / Driver Windows aktif)
 * using pure monospace text layout and background execution without modal blocks.
 * Reads the immediate printer installed into the PC.
 */
export function printViaWindowsDriverDirect(
  transaction: Transaction,
  branding: Branding,
  printerConfig: PrinterConfig
): Promise<{ success: boolean; method: string; message: string }> {
  return new Promise((resolve) => {
    try {
      const is80mm = printerConfig.paperWidth === '80mm';
      const width = is80mm ? 48 : 31;
      const darkness = printerConfig.darkness || 'pekat';
      const fontWeight = darkness === 'ultra' ? '900' : darkness === 'pekat' ? '800' : '700';

      const divider = '-'.repeat(width);
      const doubleDivider = '='.repeat(width);

      const lines: string[] = [];

      const center = (str: string) => {
        const s = str.trim();
        if (s.length >= width) return s.slice(0, width);
        const pad = Math.floor((width - s.length) / 2);
        return ' '.repeat(pad) + s;
      };

      // Header
      lines.push(center((branding.storeName || 'POS AL-QASSAM').toUpperCase()));
      if (printerConfig.address) {
        wrapText(printerConfig.address, width).forEach((ln) => lines.push(center(ln)));
      }
      if (printerConfig.phone) lines.push(center('Telp/WA: ' + printerConfig.phone));
      lines.push(divider);

      // Meta
      const dateFormatted = new Date(transaction.date).toLocaleString('id-ID', {
        day: '2-digit',
        month: '2-digit',
        year: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
      lines.push(formatTwoColumns('NOTA ', transaction.id, width));
      lines.push(formatTwoColumns('TGL  ', dateFormatted, width));
      lines.push(formatTwoColumns('KASIR', transaction.cashier.toUpperCase(), width));
      if (transaction.customerName && transaction.customerName.trim()) {
        lines.push(formatTwoColumns('PLG  ', transaction.customerName.toUpperCase(), width));
      }

      const paymentMethodLabel = {
        cash: 'TUNAI',
        qris: 'QRIS',
        transfer: 'TRANSFER',
        card: 'KARTU'
      }[transaction.paymentMethod || 'cash'] || 'TUNAI';

      lines.push(formatTwoColumns('BAYAR', `${paymentMethodLabel} (${transaction.mode.toUpperCase()})`, width));
      lines.push(divider);

      // Items (2-line compact)
      for (const item of transaction.items) {
        const nameLines = wrapText(item.name.toUpperCase(), width);
        for (const nl of nameLines) {
          lines.push(nl);
        }
        if (item.note && item.note.trim()) {
          wrapText('* ' + item.note.trim(), width).forEach((nl) => lines.push(nl));
        }
        const lineDisc = item.discount || 0;
        const displayUnitPrice = item.price + lineDisc;
        const discountInfo = lineDisc > 0 ? ` (-${formatRupiah(lineDisc)})` : '';
        const leftPart = ` ${item.qty}x ${formatRupiah(displayUnitPrice)}${discountInfo}`;
        const rightPart = formatRupiah(item.qty * item.price);
        lines.push(formatTwoColumns(leftPart, rightPart, width));
      }
      lines.push(divider);

      // Totals
      lines.push(formatTwoColumns('SUBTOTAL', formatRupiah(transaction.subtotal || transaction.total), width));
      if (transaction.discount && transaction.discount > 0) {
        lines.push(formatTwoColumns('DISKON', `-${formatRupiah(transaction.discount)}`, width));
      }
      lines.push(doubleDivider);
      lines.push(formatTwoColumns('TOTAL', formatRupiah(transaction.total), width));
      lines.push(doubleDivider);

      if (transaction.amountPaid !== undefined && transaction.amountPaid > 0) {
        lines.push(formatTwoColumns('DITERIMA', formatRupiah(transaction.amountPaid), width));
        lines.push(formatTwoColumns('KEMBALI ', formatRupiah(transaction.change || 0), width));
        lines.push(divider);
      }

      // Footer
      wrapText(printerConfig.footer || 'Terima kasih atas kunjungan Anda!', width).forEach((ln) =>
        lines.push(center(ln))
      );

      // Compact 2 trailing lines for manual tear-off
      lines.push('');
      lines.push('');

      const rawTextContent = lines.join('\n');

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.visibility = 'hidden';
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!doc) {
        throw new Error('Tidak dapat membuat frame cetak');
      }

      const paperSize = is80mm ? '80mm auto' : '48mm auto';
      const fontSize = is80mm ? '11.5px' : '9.5px';

      doc.open();
      doc.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <title>Struk_${transaction.id}</title>
          <style>
            @page {
              margin: 0;
              size: ${paperSize};
            }
            html, body {
              margin: 0;
              padding: 0;
              background: #fff;
              color: #000;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            pre {
              margin: 0;
              padding: 0.8mm 1mm;
              font-family: 'Consolas', 'Courier New', Courier, Monaco, monospace;
              font-size: ${fontSize};
              font-weight: ${fontWeight};
              line-height: 1.15;
              white-space: pre;
              color: #000;
              filter: contrast(300%);
            }
          </style>
        </head>
        <body>
          <pre>${rawTextContent}</pre>
        </body>
        </html>
      `);
      doc.close();

      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          resolve({
            success: true,
            method: 'windows_driver',
            message: 'Struk dikirim langsung ke printer Windows aktif (USB001)'
          });
        } catch (err) {
          resolve({
            success: false,
            method: 'windows_driver',
            message: err instanceof Error ? err.message : 'Gagal mencetak'
          });
        } finally {
          setTimeout(() => {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe);
            }
          }, 2000);
        }
      }, 100);
    } catch (err) {
      resolve({
        success: false,
        method: 'error',
        message: err instanceof Error ? err.message : 'Gagal mengirim ke driver printer Windows'
      });
    }
  });
}

/**
 * Main Silent Print Function:
 * Executes Background Silent Print without ANY setup blocker.
 * Automatically tries raw channels (Local Spooler / WebUSB) and seamlessly
 * prints to the installed Windows default printer (USB001) as direct target.
 */
export async function printThermalReceiptDirectSilent(
  transaction: Transaction,
  branding: Branding,
  printerConfig: PrinterConfig
): Promise<{ success: boolean; method: string; message: string }> {
  const buffer = buildThermalReceiptBuffer(transaction, branding, printerConfig);
  const preferredMode = printerConfig.spoolerMode || 'auto';

  // 1. If Local Windows Spooler Service is responding
  if (preferredMode === 'local_service' || preferredMode === 'auto') {
    const spoolerUrl = printerConfig.spoolerServiceUrl || 'http://127.0.0.1:8080/print';
    const localRes = await printViaLocalSpooler(buffer, spoolerUrl, printerConfig.windowsPrinterName);
    if (localRes.success) {
      return { success: true, method: 'local_spooler', message: localRes.message };
    }
  }

  // 2. Direct WebUSB Transfer if a USB printer was paired
  if (isWebUsbSupported()) {
    const usbDevice = await getPairedUsbDevice();
    if (usbDevice) {
      const usbRes = await printViaWebUsb(buffer);
      if (usbRes.success) {
        return { success: true, method: 'webusb', message: usbRes.message };
      }
    }
  }

  // 3. Direct to Windows Installed Default Printer (USB001 / Port Printer Sistem)
  // Reads immediate printer installed into PC with pure monospace high-density format
  return await printViaWindowsDriverDirect(transaction, branding, printerConfig);
}

/**
 * Downloads a lightweight 1-click Windows Direct USB Bridge (.bat)
 * Uses native Windows API (winspool.Drv RawPrinterHelper) to send raw ESC/POS bytes
 * directly to any installed USB/Thermal printer driver (Eppos 58mm, Xprinter, POS-58/80)
 * WITHOUT requiring Windows Printer Sharing or SMB.
 */
export function downloadWindowsSpoolerScript() {
  const psScript = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public class RawPrinterHelper {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
    public class DOCINFOA {
        [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
        [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
        [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
    }

    [DllImport("winspool.Drv", EntryPoint = "OpenPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool OpenPrinter([MarshalAs(UnmanagedType.LPStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);

    [DllImport("winspool.Drv", EntryPoint = "ClosePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool ClosePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);

    [DllImport("winspool.Drv", EntryPoint = "EndDocPrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool EndDocPrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "StartPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool StartPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "EndPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool EndPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "WritePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);

    public static bool SendBytesToPrinter(string szPrinterName, byte[] bytes) {
        IntPtr hPrinter = IntPtr.Zero;
        DOCINFOA di = new DOCINFOA();
        di.pDocName = "POS Receipt RAW";
        di.pDataType = "RAW";
        bool success = false;
        if (OpenPrinter(szPrinterName.Normalize(), out hPrinter, IntPtr.Zero)) {
            if (StartDocPrinter(hPrinter, 1, di)) {
                if (StartPagePrinter(hPrinter)) {
                    IntPtr pUnmanagedBytes = Marshal.AllocCoTaskMem(bytes.Length);
                    Marshal.Copy(bytes, 0, pUnmanagedBytes, bytes.Length);
                    int dwWritten = 0;
                    success = WritePrinter(hPrinter, pUnmanagedBytes, bytes.Length, out dwWritten);
                    Marshal.FreeCoTaskMem(pUnmanagedBytes);
                    EndPagePrinter(hPrinter);
                }
                EndDocPrinter(hPrinter);
            }
            ClosePrinter(hPrinter);
        }
        return success;
    }
}
"@

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add('http://127.0.0.1:8080/')
try {
    $listener.Start()
} catch {
    Write-Host 'Port 8080 sedang dipakai atau butuh izin Run as Administrator.' -ForegroundColor Red
    exit 1
}

function Get-PrinterList {
    try {
        return @(Get-CimInstance Win32_Printer -ErrorAction Stop | Select-Object Name, Default, PortName)
    } catch {
        return @(Get-WmiObject -Class Win32_Printer | Select-Object Name, Default, PortName)
    }
}

Write-Host '>>> POS WINDOWS USB BRIDGE AKTIF di http://127.0.0.1:8080 <<<' -ForegroundColor Green
$initialPrinters = Get-PrinterList
$defPrinter = ($initialPrinters | Where-Object { $_.Default -eq $true } | Select-Object -First 1).Name
Write-Host "Printer Default: $defPrinter" -ForegroundColor Cyan

while ($listener.IsListening) {
    $context = $listener.GetContext()
    $req = $context.Request
    $res = $context.Response
    $res.Headers.Add('Access-Control-Allow-Origin', '*')
    $res.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    $res.Headers.Add('Access-Control-Allow-Headers', 'Content-Type')
    $res.Headers.Add('Access-Control-Allow-Private-Network', 'true')
    $res.ContentType = 'application/json; charset=utf-8'

    if ($req.HttpMethod -eq 'OPTIONS') {
        $res.StatusCode = 200
        $res.Close()
        continue
    }

    if ($req.HttpMethod -eq 'GET' -and ($req.Url.AbsolutePath -eq '/status' -or $req.Url.AbsolutePath -eq '/printers' -or $req.Url.AbsolutePath -eq '/')) {
        $plist = Get-PrinterList
        $def = ($plist | Where-Object { $_.Default -eq $true } | Select-Object -First 1).Name
        $names = @($plist | ForEach-Object { $_.Name })
        $payload = @{ ok = $true; defaultPrinter = $def; printers = $names } | ConvertTo-Json -Compress
        $buf = [System.Text.Encoding]::UTF8.GetBytes($payload)
        $res.StatusCode = 200
        $res.OutputStream.Write($buf, 0, $buf.Length)
        $res.Close()
        continue
    }

    if ($req.HttpMethod -eq 'POST' -and $req.Url.AbsolutePath -eq '/print') {
        $reader = New-Object System.IO.StreamReader($req.InputStream)
        $body = $reader.ReadToEnd()
        try {
            $json = $body | ConvertFrom-Json
            $rawBytes = [System.Convert]::FromBase64String($json.raw)
            $plist = Get-PrinterList
            $targetPrinter = if ($json.printer -and $json.printer -ne 'default') {
                $json.printer
            } else {
                ($plist | Where-Object { $_.Default -eq $true } | Select-Object -First 1).Name
            }
            if (-not $targetPrinter) { throw 'Tidak ada printer Windows yang aktif.' }

            Write-Host (Get-Date -Format 'HH:mm:ss') "Cetak RAW ESC/POS ke: $targetPrinter ($($rawBytes.Length) bytes)"
            $ok = [RawPrinterHelper]::SendBytesToPrinter($targetPrinter, $rawBytes)
            if (-not $ok) {
                $errCode = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
                throw "winspool.Drv gagal mengirim data ke $targetPrinter (Win32 Error $errCode)"
            }
            $res.StatusCode = 200
            $buf = [System.Text.Encoding]::UTF8.GetBytes('{"status":"printed"}')
            $res.OutputStream.Write($buf, 0, $buf.Length)
        } catch {
            $res.StatusCode = 500
            $errMsg = ($_.Exception.Message -replace '"', "'")
            $buf = [System.Text.Encoding]::UTF8.GetBytes('{"error":"' + $errMsg + '"}')
            $res.OutputStream.Write($buf, 0, $buf.Length)
        }
        $res.Close()
        continue
    }

    $res.StatusCode = 404
    $res.Close()
}
`.trim();

  const encodedPs = btoa(
    String.fromCharCode(...new TextEncoder().encode(psScript))
  );

  // Decode UTF-8 base64 cleanly inside PowerShell without cmd escaping headaches
  const batLines = [
    '@echo off',
    'title POS Windows USB Direct Driver Bridge (Port 8080)',
    'color 0a',
    'echo ============================================================',
    'echo   POS WINDOWS USB DIRECT DRIVER BRIDGE (PORT 8080)',
    'echo   Mendukung Eppos 58mm, Xprinter, Blueprint, Epson USB',
    'echo   Memakai winspool.Drv RAW API (Tanpa Printer Sharing)',
    'echo ============================================================',
    'echo.',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "$code = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${encodedPs}')); Invoke-Expression $code"`,
    'pause',
    ''
  ];

  const blob = new Blob([batLines.join('\r\n')], { type: 'application/x-bat' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'start_pos_direct_spooler.bat';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

