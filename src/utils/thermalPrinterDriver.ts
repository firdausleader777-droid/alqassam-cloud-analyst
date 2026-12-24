/**
 * Dual-Connection Hardware Driver for ESC/POS Thermal Printers
 * - USB Connection via Web Serial API (navigator.serial) / WebUSB (navigator.usb)
 * - Bluetooth Connection via Web Bluetooth API (navigator.bluetooth)
 * - Safe chunked transmission with MTU pacing to prevent buffer drop
 */

// Common Bluetooth Low Energy (BLE) Thermal Printer Service UUIDs
export const BLE_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Common POS-58 / POS-80 BLE printers
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / Generic BLE POS
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC Transparent UART
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2'  // Custom Chinese BLE printer service
];

export interface PrintResult {
  success: boolean;
  message: string;
  deviceName?: string;
}

/**
 * Check browser support for Web Serial API (USB Virtual COM / Direct USB)
 */
export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

/**
 * Check browser support for Web Bluetooth API
 */
export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

/**
 * Check browser support for WebUSB API
 */
export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in navigator;
}

/**
 * Helper to pause execution
 */
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Print raw ESC/POS binary data via Web Serial API (USB / Virtual COM)
 * Default baudRate is 9600 (or 115200 for newer USB POS printers)
 */
export async function printViaWebSerial(
  data: Uint8Array,
  baudRate: number = 9600
): Promise<PrintResult> {
  if (!isWebSerialSupported()) {
    return {
      success: false,
      message:
        'Browser ini belum mendukung Web Serial API. Gunakan Google Chrome, Microsoft Edge, atau Opera versi desktop.'
    };
  }

  let port: any = null;
  try {
    // 1. Prompt user to select USB printer port
    port = await (navigator as any).serial.requestPort();
    if (!port) {
      return { success: false, message: 'Tidak ada port USB yang dipilih.' };
    }

    // 2. Open serial connection with specified baud rate
    await port.open({
      baudRate: baudRate,
      dataBits: 8,
      stopBits: 1,
      parity: 'none',
      flowControl: 'none'
    });

    // 3. Write binary data via port writable writer
    const writer = port.writable.getWriter();
    try {
      await writer.write(data);
    } finally {
      writer.releaseLock();
    }

    // Brief wait to ensure hardware FIFO buffer is flushed
    await delay(120);

    // 4. Close port cleanly
    await port.close();

    return {
      success: true,
      message: `Berhasil mencetak ke printer USB Serial (${data.length} byte terkirim)!`
    };
  } catch (err: any) {
    // Attempt port closure on error
    if (port && port.readable) {
      try {
        await port.close();
      } catch {
        // ignore secondary close error
      }
    }

    if (err.name === 'NotFoundError') {
      return { success: false, message: 'Pemilihan port USB dibatalkan.' };
    }
    if (err.name === 'InvalidStateError') {
      return {
        success: false,
        message: 'Port USB printer sedang digunakan oleh aplikasi lain.'
      };
    }
    return {
      success: false,
      message: `Gagal mencetak via USB: ${err.message || 'Error koneksi serial'}`
    };
  }
}

/**
 * Print raw ESC/POS binary data via Web Bluetooth API (BLE Thermal Printer)
 * Chunks data into 64-byte packets to prevent BLE MTU buffer overruns
 */
export async function printViaWebBluetooth(data: Uint8Array): Promise<PrintResult> {
  if (!isWebBluetoothSupported()) {
    return {
      success: false,
      message:
        'Browser ini belum mendukung Web Bluetooth API. Gunakan Google Chrome pada Android, Windows, atau macOS.'
    };
  }

  let device: any = null;
  try {
    // 1. Request Bluetooth Device with all common POS printer services
    device = await (navigator as any).bluetooth.requestDevice({
      filters: [
        { services: ['000018f0-0000-1000-8000-00805f9b34fb'] },
        { services: ['0000ffe0-0000-1000-8000-00805f9b34fb'] },
        { services: ['49535343-fe7d-4ae5-8fa9-9fafd205e455'] },
        { services: ['e7810a71-73ae-499d-8c15-faa9aef0c3f2'] }
      ],
      optionalServices: BLE_PRINTER_SERVICES
    }).catch(async (filterErr: any) => {
      // Fallback: If device doesn't advertise standard UUID in beacon, prompt with acceptAllDevices
      if (filterErr.name === 'NotFoundError') {
        throw filterErr;
      }
      return await (navigator as any).bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: BLE_PRINTER_SERVICES
      });
    });

    if (!device) {
      return { success: false, message: 'Tidak ada printer Bluetooth yang dipilih.' };
    }

    // 2. Connect to GATT Server
    const server = await device.gatt.connect();

    // 3. Find writable characteristic
    let writeChar: any = null;
    const services = await server.getPrimaryServices();

    for (const service of services) {
      try {
        const characteristics = await service.getCharacteristics();
        for (const char of characteristics) {
          if (char.properties.write || char.properties.writeWithoutResponse) {
            writeChar = char;
            break;
          }
        }
      } catch {
        // service not accessible, try next
      }
      if (writeChar) break;
    }

    if (!writeChar) {
      throw new Error(
        'Karakteristik write Bluetooth printer tidak ditemukan. Pastikan printer dalam mode siap (tidak pair dengan perangkat lain).'
      );
    }

    // 4. Send data in safe chunks (64 bytes per chunk) with pacing
    const CHUNK_SIZE = 64;
    for (let i = 0; i < data.length; i += CHUNK_SIZE) {
      const chunk = data.slice(i, i + CHUNK_SIZE);
      if (writeChar.properties.writeWithoutResponse) {
        await writeChar.writeValueWithoutResponse(chunk);
      } else {
        await writeChar.writeValue(chunk);
      }
      // Small pause to prevent printer FIFO overflow
      await delay(20);
    }

    // Allow hardware to finish printing before disconnect
    await delay(150);

    // 5. Disconnect GATT cleanly
    if (device.gatt && device.gatt.connected) {
      device.gatt.disconnect();
    }

    return {
      success: true,
      message: `Berhasil mencetak ke Bluetooth ${device.name || 'Printer Thermal'}!`,
      deviceName: device.name || 'Printer Bluetooth'
    };
  } catch (err: any) {
    if (device && device.gatt && device.gatt.connected) {
      try {
        device.gatt.disconnect();
      } catch {
        // ignore
      }
    }

    if (err.name === 'NotFoundError') {
      return { success: false, message: 'Pemilihan printer Bluetooth dibatalkan.' };
    }
    return {
      success: false,
      message: `Gagal mencetak via Bluetooth: ${err.message || 'Koneksi terputus'}`
    };
  }
}

/**
 * Print raw ESC/POS binary data via WebUSB API (USB Printer Class direct)
 */
export async function printViaWebUSB(data: Uint8Array): Promise<PrintResult> {
  if (!isWebUsbSupported()) {
    return {
      success: false,
      message: 'Browser ini belum mendukung WebUSB API.'
    };
  }

  let device: any = null;
  try {
    // Request device of USB Printer Class (classCode 7)
    device = await (navigator as any).usb.requestDevice({
      filters: [{ classCode: 7 }]
    }).catch(async (err: any) => {
      // Fallback: prompt all USB devices if vendor specific
      if (err.name === 'NotFoundError') throw err;
      return await (navigator as any).usb.requestDevice({ filters: [] });
    });

    if (!device) {
      return { success: false, message: 'Tidak ada perangkat USB yang dipilih.' };
    }

    await device.open();
    await device.selectConfiguration(1);

    // Find OUT endpoint on printer interface
    let interfaceNumber = 0;
    let endpointNumber = 1;

    for (const conf of device.configurations) {
      for (const iface of conf.interfaces) {
        for (const alt of iface.alternates) {
          for (const ep of alt.endpoints) {
            if (ep.direction === 'out') {
              interfaceNumber = iface.interfaceNumber;
              endpointNumber = ep.endpointNumber;
              break;
            }
          }
        }
      }
    }

    await device.claimInterface(interfaceNumber);
    await device.transferOut(endpointNumber, data);
    await device.releaseInterface(interfaceNumber);
    await device.close();

    return {
      success: true,
      message: `Berhasil mencetak ke ${device.productName || 'Printer USB'}!`
    };
  } catch (err: any) {
    if (device && device.opened) {
      try {
        await device.close();
      } catch {
        // ignore
      }
    }

    if (err.name === 'NotFoundError') {
      return { success: false, message: 'Pemilihan printer USB dibatalkan.' };
    }
    return {
      success: false,
      message: `Gagal mencetak via WebUSB: ${err.message || 'Error USB'}`
    };
  }
}
