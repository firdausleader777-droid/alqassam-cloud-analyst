/**
 * Flexible Multi-Brand POS Printer Hardware Manager
 * Supports:
 * 1. Browser System Print (Universal USB, LAN, Wi-Fi, OS Drivers, PDF)
 * 2. Direct USB ESC/POS via WebUSB (Epson, Xprinter, Star, Bixolon, Rongta, Generic)
 * 3. Direct USB-Serial / COM Port ESC/POS via WebSerial (Baud 9600 - 115200)
 * 4. Direct Bluetooth BLE ESC/POS via WebBluetooth (Mobile 58mm / 80mm thermal printers)
 */

import { Transaction, Branding, PrinterConfig, PurchaseOrderSheet, PurchaseOrderItem } from '../types';
import {
  formatReceiptEscPos,
  formatTestReceiptEscPos,
  formatPurchaseOrderEscPos,
  buildCashDrawerKickBuffer
} from './escpos';
import {
  isWebUsbSupported,
  isWebSerialSupported,
  pairUsbPrinter,
  getPairedUsbDevice,
  printViaWebUsb,
  printViaLocalSpooler
} from './escposPrinter';

export interface PrinterCapabilities {
  browserPrint: boolean;
  webusb: boolean;
  webserial: boolean;
  bluetooth: boolean;
}

export interface SpoolerStatusInfo {
  running: boolean;
  defaultPrinter: string;
  printers: string[];
}

export interface HardwareStatus {
  usbConnected: boolean;
  usbName: string;
  serialConnected: boolean;
  serialName: string;
  bluetoothConnected: boolean;
  bluetoothName: string;
  spoolerRunning?: boolean;
  spoolerDefaultPrinter?: string;
  spoolerPrinters?: string[];
}

export interface PrintDispatchResult {
  success: boolean;
  mode: 'browser' | 'webusb' | 'webserial' | 'bluetooth';
  message: string;
  fallbackToBrowser?: boolean;
}

// Common BLE GATT Service UUIDs used by Epson, Xprinter, Rongta, Zjiang, Blueprint, Bixolon, Gprinter
const THERMAL_BLE_SERVICE_UUIDS = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Standard BLE Thermal Printer Service
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Star / Generic BLE Serial
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC Transparent UART (Rongta / Zjiang / Xprinter)
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / JDY / Blueprint BLE
  '0000ff00-0000-1000-8000-00805f9b34fb', // Generic ESC/POS BLE
  '0000ae30-0000-1000-8000-00805f9b34fb'  // Sunmi / Mobile POS BLE
];

// Session handles
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let activeSerialPort: any = null;
let activeSerialLabel = '';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let activeBluetoothDevice: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let activeBluetoothCharacteristic: any = null;
let activeBluetoothName = '';

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export function getPrinterCapabilities(): PrinterCapabilities {
  return {
    browserPrint: typeof window !== 'undefined' && typeof window.print === 'function',
    webusb: isWebUsbSupported(),
    webserial: isWebSerialSupported(),
    bluetooth: isWebBluetoothSupported()
  };
}

export async function checkLocalSpoolerStatus(
  printEndpointUrl = 'http://127.0.0.1:8080/print'
): Promise<SpoolerStatusInfo> {
  try {
    const baseUrl = printEndpointUrl.replace(/\/print\/?$/i, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 900);
    const res = await fetch(`${baseUrl}/status`, {
      method: 'GET',
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { running: false, defaultPrinter: '', printers: [] };
    }
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      return {
        running: true,
        defaultPrinter: typeof json.defaultPrinter === 'string' ? json.defaultPrinter : '',
        printers: Array.isArray(json.printers) ? json.printers.map(String) : []
      };
    } catch {
      return { running: true, defaultPrinter: '', printers: [] };
    }
  } catch {
    return { running: false, defaultPrinter: '', printers: [] };
  }
}

export async function getHardwareStatus(): Promise<HardwareStatus> {
  let usbConnected = false;
  let usbName = '';

  if (isWebUsbSupported()) {
    const dev = await getPairedUsbDevice();
    if (dev) {
      usbConnected = true;
      usbName = dev.productName || dev.manufacturerName || `USB Printer (VID:${dev.vendorId})`;
    }
  }

  let serialConnected = Boolean(activeSerialPort);
  if (!serialConnected && isWebSerialSupported()) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ports = await (navigator as any).serial.getPorts();
      if (ports && ports.length > 0) {
        activeSerialPort = ports[0];
        const info = typeof ports[0].getInfo === 'function' ? ports[0].getInfo() : {};
        activeSerialLabel = info.usbVendorId ? `COM / Serial (VID:${info.usbVendorId})` : 'Port Serial';
        serialConnected = true;
      }
    } catch {
      // ignore
    }
  }

  const bluetoothConnected = Boolean(
    activeBluetoothDevice && activeBluetoothDevice.gatt && activeBluetoothDevice.gatt.connected
  );

  const spoolerInfo = await checkLocalSpoolerStatus();

  return {
    usbConnected,
    usbName,
    serialConnected,
    serialName: activeSerialLabel,
    bluetoothConnected,
    bluetoothName: bluetoothConnected ? activeBluetoothName : '',
    spoolerRunning: spoolerInfo.running,
    spoolerDefaultPrinter: spoolerInfo.defaultPrinter,
    spoolerPrinters: spoolerInfo.printers
  };
}

// ---------------------------------------------------------------------------
// 1. WebUSB Pair & Disconnect
// ---------------------------------------------------------------------------
export async function connectUsbPrinter() {
  return await pairUsbPrinter();
}

export function disconnectUsbPrinterCache(): void {
  localStorage.removeItem('pos_paired_usb_printer');
}

// ---------------------------------------------------------------------------
// 2. WebSerial Pair, Write & Disconnect
// ---------------------------------------------------------------------------
export async function connectSerialPrinter(
  baudRate: number = 9600
): Promise<{ success: boolean; deviceName: string; message: string }> {
  if (!isWebSerialSupported()) {
    return {
      success: false,
      deviceName: '',
      message: 'Browser ini tidak mendukung WebSerial. Gunakan Chrome atau Edge versi desktop.'
    };
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const port = await (navigator as any).serial.requestPort();
    if (!port) {
      return { success: false, deviceName: '', message: 'Pemilihan port serial dibatalkan.' };
    }

    if (!port.readable && !port.writable) {
      await port.open({ baudRate });
    }

    activeSerialPort = port;
    const info = typeof port.getInfo === 'function' ? port.getInfo() : {};
    activeSerialLabel = info.usbVendorId
      ? `COM / Serial (VID:${info.usbVendorId})`
      : `Port Serial (${baudRate} bps)`;

    return {
      success: true,
      deviceName: activeSerialLabel,
      message: `Printer Serial "${activeSerialLabel}" berhasil terhubung (${baudRate} bps)!`
    };
  } catch (err) {
    return {
      success: false,
      deviceName: '',
      message: err instanceof Error ? err.message : 'Gagal membuka port serial printer.'
    };
  }
}

export async function disconnectSerialPrinter(): Promise<void> {
  if (activeSerialPort) {
    try {
      await activeSerialPort.close();
    } catch {
      // ignore close errors
    }
    activeSerialPort = null;
    activeSerialLabel = '';
  }
}

export async function sendBufferViaWebSerial(
  buffer: Uint8Array,
  baudRate: number = 9600
): Promise<{ success: boolean; message: string }> {
  try {
    if (!activeSerialPort) {
      // Try previously granted ports first
      if (isWebSerialSupported()) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const ports = await (navigator as any).serial.getPorts();
        if (ports && ports.length > 0) {
          activeSerialPort = ports[0];
          const info = typeof activeSerialPort.getInfo === 'function' ? activeSerialPort.getInfo() : {};
          activeSerialLabel = info.usbVendorId ? `COM / Serial (VID:${info.usbVendorId})` : 'Port Serial';
        }
      }
    }

    if (!activeSerialPort) {
      return {
        success: false,
        message: 'Port Serial belum terhubung. Silakan pilih port serial di Pengaturan Printer.'
      };
    }

    if (!activeSerialPort.writable) {
      await activeSerialPort.open({ baudRate });
    }

    const writer = activeSerialPort.writable.getWriter();
    try {
      await writer.write(buffer);
    } finally {
      writer.releaseLock();
    }

    return { success: true, message: `Struk terkirim ke ${activeSerialLabel || 'Port Serial'}!` };
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Gagal mengirim data lewat port serial.'
    };
  }
}

// ---------------------------------------------------------------------------
// 3. WebBluetooth (BLE) Pair, Chunked Write & Disconnect
// ---------------------------------------------------------------------------
export async function connectBluetoothPrinter(): Promise<{
  success: boolean;
  deviceName: string;
  message: string;
}> {
  if (!isWebBluetoothSupported()) {
    return {
      success: false,
      deviceName: '',
      message: 'Browser ini tidak mendukung WebBluetooth. Gunakan Chrome di Android, macOS, atau Windows.'
    };
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const device = await (navigator as any).bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: THERMAL_BLE_SERVICE_UUIDS
    });

    if (!device || !device.gatt) {
      return { success: false, deviceName: '', message: 'Perangkat Bluetooth tidak dipilih.' };
    }

    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();

    // Find first writable GATT characteristic
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let writableChar: any = null;
    for (const service of services) {
      const chars = await service.getCharacteristics();
      for (const ch of chars) {
        if (ch.properties.writeWithoutResponse || ch.properties.write) {
          writableChar = ch;
          break;
        }
      }
      if (writableChar) break;
    }

    if (!writableChar) {
      try {
        device.gatt.disconnect();
      } catch {
        // ignore
      }
      return {
        success: false,
        deviceName: '',
        message: 'Perangkat Bluetooth ini tidak memiliki layanan cetak BLE yang kompatibel.'
      };
    }

    activeBluetoothDevice = device;
    activeBluetoothCharacteristic = writableChar;
    activeBluetoothName = device.name || 'Printer Bluetooth ESC/POS';

    device.addEventListener('gattserverdisconnected', () => {
      activeBluetoothCharacteristic = null;
    });

    return {
      success: true,
      deviceName: activeBluetoothName,
      message: `Printer Bluetooth "${activeBluetoothName}" berhasil terhubung!`
    };
  } catch (err) {
    return {
      success: false,
      deviceName: '',
      message: err instanceof Error ? err.message : 'Koneksi Bluetooth dibatalkan atau gagal.'
    };
  }
}

export function disconnectBluetoothPrinter(): void {
  if (activeBluetoothDevice && activeBluetoothDevice.gatt && activeBluetoothDevice.gatt.connected) {
    try {
      activeBluetoothDevice.gatt.disconnect();
    } catch {
      // ignore
    }
  }
  activeBluetoothDevice = null;
  activeBluetoothCharacteristic = null;
  activeBluetoothName = '';
}

export async function sendBufferViaBluetooth(
  buffer: Uint8Array
): Promise<{ success: boolean; message: string }> {
  try {
    if (!activeBluetoothDevice || !activeBluetoothCharacteristic) {
      return {
        success: false,
        message: 'Printer Bluetooth belum terhubung. Silakan hubungkan lewat Pengaturan Printer.'
      };
    }

    if (!activeBluetoothDevice.gatt.connected) {
      await activeBluetoothDevice.gatt.connect();
    }

    // Chunk into 80-byte packets to avoid BLE MTU overflow across diverse printer brands
    const CHUNK_SIZE = 80;
    const useWriteWithoutResponse = Boolean(activeBluetoothCharacteristic.properties.writeWithoutResponse);

    for (let offset = 0; offset < buffer.length; offset += CHUNK_SIZE) {
      const chunk = buffer.slice(offset, offset + CHUNK_SIZE);
      if (useWriteWithoutResponse && typeof activeBluetoothCharacteristic.writeValueWithoutResponse === 'function') {
        await activeBluetoothCharacteristic.writeValueWithoutResponse(chunk);
      } else {
        await activeBluetoothCharacteristic.writeValue(chunk);
      }
      // Small breathing interval for slower BLE chips (Rongta/Zjiang)
      await new Promise((r) => setTimeout(r, 15));
    }

    return {
      success: true,
      message: `Struk terkirim ke ${activeBluetoothName || 'Printer Bluetooth'}!`
    };
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Gagal mengirim data ke printer Bluetooth.'
    };
  }
}

// ---------------------------------------------------------------------------
// 4. Unified POS Print & Cash Drawer Dispatchers
// ---------------------------------------------------------------------------
export async function dispatchRawBuffer(
  buffer: Uint8Array,
  printerConfig: PrinterConfig
): Promise<PrintDispatchResult> {
  const mode = printerConfig.connectionMode || 'browser';

  if (mode === 'webusb') {
    const spoolerUrl = printerConfig.spoolerServiceUrl || 'http://127.0.0.1:8080/print';
    const spoolerStatus = await checkLocalSpoolerStatus(spoolerUrl);

    // 1. Windows PC Direct USB Bridge (winspool.Drv RAW - bypasses Windows driver claim lock)
    if (spoolerStatus.running) {
      const targetPrinter = printerConfig.windowsPrinterName || spoolerStatus.defaultPrinter || 'default';
      const localRes = await printViaLocalSpooler(buffer, spoolerUrl, targetPrinter);
      if (localRes.success) {
        return {
          success: true,
          mode: 'webusb',
          message: `Struk terkirim ke USB Bridge (${targetPrinter === 'default' ? 'Printer Default Windows' : targetPrinter})!`
        };
      }
    }

    // 2. Direct WebUSB (Android Tablet USB OTG or Windows/Linux with WinUSB)
    if (isWebUsbSupported()) {
      const pairedDev = await getPairedUsbDevice();
      if (pairedDev) {
        const usbRes = await printViaWebUsb(buffer);
        if (usbRes.success) {
          return {
            success: true,
            mode: 'webusb',
            message: usbRes.message
          };
        }
        // If WebUSB failed because Windows claimed the interface, let's check WebSerial before failing
        if (!isWebSerialSupported()) {
          return {
            success: false,
            mode: 'webusb',
            message: usbRes.message,
            fallbackToBrowser: true
          };
        }
      }
    }

    // 3. WebSerial Virtual COM fallback (for Eppos / CH340 / PL2303 USB-to-Serial printers)
    if (isWebSerialSupported()) {
      const serialRes = await sendBufferViaWebSerial(buffer, printerConfig.baudRate || 9600);
      if (serialRes.success) {
        return {
          success: true,
          mode: 'webusb',
          message: serialRes.message
        };
      }
    }

    return {
      success: false,
      mode: 'webusb',
      message:
        'Direct USB belum siap: Di Windows PC, jalankan file Bridge Driver (start_pos_direct_spooler.bat). Di Tablet Android, sambungkan kabel USB OTG lalu klik "Hubungkan USB" di Pengaturan Printer.',
      fallbackToBrowser: true
    };
  }

  if (mode === 'webserial') {
    const res = await sendBufferViaWebSerial(buffer, printerConfig.baudRate || 9600);
    return {
      success: res.success,
      mode: 'webserial',
      message: res.message,
      fallbackToBrowser: !res.success
    };
  }

  if (mode === 'bluetooth') {
    const res = await sendBufferViaBluetooth(buffer);
    return {
      success: res.success,
      mode: 'bluetooth',
      message: res.message,
      fallbackToBrowser: !res.success
    };
  }

  return {
    success: true,
    mode: 'browser',
    message: 'Dialihkan ke dialog cetak sistem browser.'
  };
}

export async function dispatchPrintTransaction(
  transaction: Transaction,
  branding: Branding,
  printerConfig: PrinterConfig
): Promise<PrintDispatchResult> {
  const mode = printerConfig.connectionMode || 'browser';
  if (mode === 'browser') {
    return {
      success: true,
      mode: 'browser',
      message: 'Siap cetak via dialog sistem browser.'
    };
  }

  const buffer = formatReceiptEscPos(transaction, branding, printerConfig);
  return await dispatchRawBuffer(buffer, printerConfig);
}

export async function dispatchTestEscPosPrint(
  printerConfig: PrinterConfig
): Promise<PrintDispatchResult> {
  const mode = printerConfig.connectionMode || 'browser';
  if (mode === 'browser') {
    return {
      success: true,
      mode: 'browser',
      message: 'Membuka simulasi struk untuk cetak via dialog browser.'
    };
  }

  const buffer = formatTestReceiptEscPos(printerConfig, printerConfig.paperWidth);
  return await dispatchRawBuffer(buffer, printerConfig);
}

export async function dispatchOpenCashDrawer(
  printerConfig: PrinterConfig
): Promise<PrintDispatchResult> {
  const mode = printerConfig.connectionMode || 'browser';
  if (mode === 'browser') {
    return {
      success: false,
      mode: 'browser',
      message:
        'Buka laci kasir langsung memerlukan jalur Direct USB (WebUSB), Serial, atau Bluetooth. Pada mode Dialog Browser, pastikan fitur "Open Cash Drawer on Print" aktif di driver printer OS Anda.'
    };
  }

  const buffer = buildCashDrawerKickBuffer(printerConfig.drawerPin || 2);
  return await dispatchRawBuffer(buffer, printerConfig);
}

export async function dispatchPrintPurchaseOrder(
  sheet: PurchaseOrderSheet,
  items: PurchaseOrderItem[],
  branding: Branding,
  printerConfig: PrinterConfig,
  paperWidthOverride?: '58mm' | '80mm',
  supplierLabel?: string
): Promise<PrintDispatchResult> {
  const mode = printerConfig.connectionMode || 'browser';
  if (mode === 'browser') {
    return {
      success: true,
      mode: 'browser',
      message: 'Siap cetak daftar pesanan via dialog sistem browser.'
    };
  }

  const effectiveConfig: PrinterConfig = {
    ...printerConfig,
    paperWidth: paperWidthOverride || printerConfig.paperWidth || '58mm'
  };
  const buffer = formatPurchaseOrderEscPos(
    sheet,
    items,
    branding,
    effectiveConfig,
    paperWidthOverride,
    supplierLabel
  );
  return await dispatchRawBuffer(buffer, effectiveConfig);
}
