export interface ProductCostBatch {
  id: string;
  purchaseId?: string;
  date: string;
  qtyRemaining: number;
  unitCost: number;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  supplierId: string;
  stock: number;
  minStock: number; // Kolom Stok Min tepat di samping Stok
  buy: number;
  retail: number;
  grosir: number;
  grosirMin: number;
  costBatches?: ProductCostBatch[];
  updated_at?: string;
}

export interface Supplier {
  id: string;
  name: string;
  contact: string;
  address: string;
}

export interface CartItem {
  id: string;
  name: string;
  qty: number;
  buy: number;
  retail: number;
  grosir: number;
  grosirMin: number;
  customPrice?: number;
  discount?: number;
  note?: string;
}

export interface TransactionItem {
  productId?: string;
  name: string;
  qty: number;
  price: number;
  cogs?: number;
  note?: string;
  discount?: number;
}

export interface Transaction {
  id: string;
  date: string;
  cashier: string;
  deviceId?: string;
  deviceName?: string;
  mode: 'retail' | 'grosir';
  items: TransactionItem[];
  subtotal: number;
  discount: number;
  total: number;
  profit: number;
  paymentMethod?: 'cash' | 'qris' | 'transfer' | 'card';
  amountPaid?: number;
  change?: number;
  customerName?: string;
}

export interface PurchaseItem {
  productId: string;
  name: string;
  qty: number;
  buy: number;
}

export interface Purchase {
  id: string;
  date: string;
  supplierId: string;
  items: PurchaseItem[];
  total: number;
  note: string;
}

export interface PurchaseOrderItem {
  id: string;
  productId: string;
  name: string;
  sku: string;
  barcode?: string;
  category?: string;
  supplierId: string;
  supplierName: string;
  currentStock: number;
  minStock: number;
  orderQty: number;
  estimatedCost: number;
  note?: string;
  checked?: boolean;
}

export interface PurchaseOrderSheet {
  poNumber: string;
  date: string;
  supplierId: string;
  note: string;
  items: PurchaseOrderItem[];
  updatedAt: string;
}

export interface User {
  username: string;
  password: string;
  role: 'admin' | 'kasir';
  name: string;
  permissions?: string[]; // Daftar ID menu yang diizinkan untuk pengguna ini
}

export interface MenuPermissionItem {
  id: string;
  label: string;
  description: string;
  category: 'operasional' | 'manajemen' | 'pengaturan';
}

export interface Branding {
  storeName: string;
  appLogo?: string;
  storeLogo?: string;
  hideDatabaseMenu?: boolean;
}

export interface PrinterConfig {
  printerName?: string;
  brandPreset?: string;
  connectionMode?: 'browser' | 'webusb' | 'webserial' | 'bluetooth';
  paperWidth: '58mm' | '76mm' | '80mm';
  charsPerLine?: number;
  charsPerLine80mm?: number;
  fontSizeScale?: 'small' | 'normal' | 'large';
  marginLeftMm?: number;
  marginRightMm?: number;
  feedLinesAfter?: number;
  copies?: 1 | 2;
  address: string;
  phone: string;
  footer: string;
  showLogo: boolean;
  showCashier?: boolean;
  showCustomer?: boolean;
  darkness?: 'normal' | 'pekat' | 'ultra';
  boldText?: boolean;
  autoPrintOnCheckout?: boolean;
  autoCut?: boolean;
  cutMode?: 'partial' | 'full';
  openDrawer?: boolean;
  drawerPin?: 2 | 5;
  baudRate?: 9600 | 19200 | 38400 | 115200;
  usbDeviceName?: string;
  serialPortLabel?: string;
  bluetoothDeviceName?: string;
  spoolerMode?: 'auto' | 'local_service' | 'rawbt' | 'direct' | boolean | string;
  spoolerServiceUrl?: string;
  windowsPrinterName?: string;
}

export interface DeviceConfig {
  id: string; // e.g. "pc-1", "pc-2", "tab-3", "hp-android"
  name: string; // "PC Kasir 1 (Utama)", "PC Kasir 2 (Reguler)", "Tablet 3 (Gudang/Kasir)", "HP Android (Mobile)"
  type: 'desktop' | 'tablet' | 'mobile';
  lastRegistered?: string;
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  connected?: boolean;
  lastTested?: string;
  autoSync?: boolean;
  lastSyncTime?: string;
  syncStatus?: 'connected' | 'syncing' | 'offline' | 'error';
}

export type StockOutReason =
  | 'rusak'
  | 'kadaluarsa'
  | 'sample'
  | 'hilang'
  | 'internal'
  | 'penyesuaian';

export interface StockOut {
  id: string;
  date: string;
  productId: string;
  productName: string;
  sku?: string;
  barcode?: string;
  qty: number;
  buyPrice: number;
  totalValue: number;
  reason: StockOutReason;
  note?: string;
  recordedBy: string;
  deviceId?: string;
}

export type ExpenseCategory =
  | 'bensin'
  | 'sales'
  | 'transport'
  | 'listrik_air'
  | 'gaji'
  | 'konsumsi'
  | 'maintenance'
  | 'sewa'
  | 'lainnya';

export interface Expense {
  id: string;
  date: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  paymentMethod?: 'cash' | 'transfer';
  note?: string;
  recordedBy: string;
  deviceId?: string;
}

export interface BackupPayload {
  version: string;
  timestamp: string;
  storeName?: string;
  products: Product[];
  transactions: Transaction[];
  purchases: Purchase[];
  stockOuts?: StockOut[];
  expenses?: Expense[];
  suppliers: Supplier[];
  users?: User[];
  branding?: Branding;
  printerConfig?: PrinterConfig;
  openingBalances?: Record<string, number>;
}

export interface PendingSyncOperation {
  id: string;
  type:
    | 'upsert_product'
    | 'delete_product'
    | 'insert_transaction'
    | 'update_transaction'
    | 'delete_transaction'
    | 'stock_deduction'
    | 'upsert_purchase'
    | 'delete_purchase'
    | 'upsert_supplier'
    | 'delete_supplier'
    | 'upsert_user'
    | 'delete_user'
    | 'upsert_store_settings'
    | 'upsert_expense'
    | 'delete_expense'
    | 'upsert_stock_out'
    | 'delete_stock_out'
    | 'upsert_opening_balance';
  payload: unknown;
  createdAt: string;
  attempts?: number;
}


