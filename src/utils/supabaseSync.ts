import { createClient, SupabaseClient, RealtimeChannel } from '@supabase/supabase-js';
import {
  Product,
  Transaction,
  TransactionItem,
  Purchase,
  Supplier,
  DeviceConfig,
  User,
  Branding,
  PrinterConfig,
  Expense,
  StockOut,
  PendingSyncOperation
} from '../types';
import { DB } from './storage';

let supabaseInstance: SupabaseClient | null = null;
let activeChannel: RealtimeChannel | null = null;
let currentConfiguredUrl = '';
let currentConfiguredKey = '';

const PENDING_SYNC_QUEUE_KEY = 'pending_sync_queue';

function toSafeDeltaSince(sinceTimestamp?: string): string | undefined {
  if (!sinceTimestamp) return undefined;
  const parsed = Date.parse(sinceTimestamp);
  if (Number.isNaN(parsed)) return undefined;
  // 60-second safety overlap prevents clock-skew gaps between PC, Tablet & Phone
  return new Date(parsed - 60_000).toISOString();
}

export function cleanAndValidateSupabaseUrl(url?: string): string | null {
  if (!url || typeof url !== 'string') return null;
  let clean = url.trim().replace(/\/+$/, '');
  if (!clean) return null;
  if (!/^https?:\/\//i.test(clean)) {
    clean = 'https://' + clean;
  }
  try {
    const parsed = new URL(clean);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname &&
      (parsed.hostname.includes('.') || parsed.hostname === 'localhost')
    ) {
      return clean;
    }
    return null;
  } catch {
    return null;
  }
}

export function getSupabaseClient(url?: string, anonKey?: string): SupabaseClient | null {
  if (!url || !anonKey) {
    return supabaseInstance;
  }

  const validUrl = cleanAndValidateSupabaseUrl(url);
  const cleanKey = anonKey.trim();

  if (!validUrl || !cleanKey) {
    return null;
  }

  if (supabaseInstance && currentConfiguredUrl === validUrl && currentConfiguredKey === cleanKey) {
    return supabaseInstance;
  }

  try {
    if (activeChannel) {
      try {
        activeChannel.unsubscribe();
      } catch {
        // ignore
      }
      activeChannel = null;
    }

    supabaseInstance = createClient(validUrl, cleanKey, {
      realtime: {
        params: {
          eventsPerSecond: 10
        }
      }
    });
    currentConfiguredUrl = validUrl;
    currentConfiguredKey = cleanKey;
    return supabaseInstance;
  } catch (err) {
    console.warn('Gagal menginisialisasi client Supabase:', err);
    supabaseInstance = null;
    return null;
  }
}

export function resetSupabaseClient(url: string, anonKey: string): SupabaseClient | null {
  if (activeChannel) {
    try {
      activeChannel.unsubscribe();
    } catch {
      // ignore
    }
    activeChannel = null;
  }
  supabaseInstance = null;
  currentConfiguredUrl = '';
  currentConfiguredKey = '';
  return getSupabaseClient(url, anonKey);
}

// ----------------------------------------------------------------------------
// MAPPERS
// ----------------------------------------------------------------------------
function mapProductRow(raw: Record<string, unknown>): Product {
  return {
    id: String(raw.id || ''),
    name: String(raw.name || ''),
    sku: String(raw.sku || ''),
    barcode: String(raw.barcode || ''),
    category: String(raw.category || 'Umum'),
    supplierId: String(raw.supplier_id || ''),
    stock: Number(raw.stock ?? 0),
    minStock: Number(raw.min_stock ?? 5),
    buy: Number(raw.buy ?? 0),
    retail: Number(raw.retail ?? 0),
    grosir: Number(raw.grosir ?? 0),
    grosirMin: Number(raw.grosir_min ?? 6),
    updated_at: raw.updated_at ? String(raw.updated_at) : undefined
  };
}

function mapTransactionItemRow(it: Record<string, unknown>): TransactionItem {
  return {
    productId: it.product_id ? String(it.product_id) : undefined,
    name: String(it.name || ''),
    qty: Number(it.qty || 1),
    price: Number(it.price || 0),
    discount: it.discount !== undefined && it.discount !== null ? Number(it.discount) : undefined,
    note: it.note ? String(it.note) : undefined
  };
}

function mapTransactionRow(raw: Record<string, unknown>, fallbackItems?: TransactionItem[]): Transaction {
  let items: TransactionItem[] = fallbackItems || [];
  if (Array.isArray(raw.transaction_items) && raw.transaction_items.length > 0) {
    items = (raw.transaction_items as Record<string, unknown>[]).map(mapTransactionItemRow);
  }
  const pmRaw = raw.payment_method ? String(raw.payment_method) : undefined;
  const paymentMethod: Transaction['paymentMethod'] =
    pmRaw === 'qris' || pmRaw === 'transfer' || pmRaw === 'card' || pmRaw === 'cash' ? pmRaw : undefined;

  return {
    id: String(raw.id || ''),
    date: String(raw.date || new Date().toISOString()),
    cashier: String(raw.cashier || 'Kasir'),
    deviceId: raw.device_id ? String(raw.device_id) : undefined,
    deviceName: raw.device_name ? String(raw.device_name) : undefined,
    mode: raw.mode === 'grosir' ? 'grosir' : 'retail',
    items,
    subtotal: Number(raw.subtotal ?? 0),
    discount: Number(raw.discount ?? 0),
    total: Number(raw.total ?? 0),
    profit: Number(raw.profit ?? 0),
    paymentMethod,
    amountPaid: raw.amount_paid !== undefined && raw.amount_paid !== null ? Number(raw.amount_paid) : undefined,
    change: raw.change !== undefined && raw.change !== null ? Number(raw.change) : undefined,
    customerName: raw.customer_name ? String(raw.customer_name) : undefined
  };
}

function mapUserRow(raw: Record<string, unknown>): User {
  let permissions: string[] | undefined;
  let cleanName = String(raw.name || '');

  if (raw.permissions) {
    try {
      permissions = typeof raw.permissions === 'string' ? JSON.parse(raw.permissions) : (raw.permissions as string[]);
    } catch {
      permissions = undefined;
    }
  }

  if ((!permissions || permissions.length === 0) && cleanName.includes(':::perms:')) {
    try {
      const parts = cleanName.split(':::perms:');
      cleanName = parts[0];
      permissions = JSON.parse(parts[1]);
    } catch {
      // ignore
    }
  }

  return {
    username: String(raw.username || ''),
    password: String(raw.password || ''),
    name: cleanName,
    role: raw.role === 'admin' ? 'admin' : 'kasir',
    permissions
  };
}

function mapExpenseRow(raw: Record<string, unknown>): Expense {
  return {
    id: String(raw.id || ''),
    date: String(raw.date || ''),
    category: (raw.category ? String(raw.category) : 'lainnya') as Expense['category'],
    title: String(raw.title || ''),
    amount: Number(raw.amount ?? 0),
    paymentMethod: raw.payment_method === 'transfer' ? 'transfer' : 'cash',
    note: raw.note ? String(raw.note) : undefined,
    recordedBy: String(raw.recorded_by || 'Kasir'),
    deviceId: raw.device_id ? String(raw.device_id) : undefined
  };
}

function mapStockOutRow(raw: Record<string, unknown>): StockOut {
  return {
    id: String(raw.id || ''),
    date: String(raw.date || new Date().toISOString()),
    productId: String(raw.product_id || ''),
    productName: String(raw.product_name || ''),
    sku: raw.sku ? String(raw.sku) : undefined,
    barcode: raw.barcode ? String(raw.barcode) : undefined,
    qty: Number(raw.qty ?? 1),
    buyPrice: Number(raw.buy_price ?? 0),
    totalValue: Number(raw.total_value ?? 0),
    reason: (raw.reason ? String(raw.reason) : 'penyesuaian') as StockOut['reason'],
    note: raw.note ? String(raw.note) : undefined,
    recordedBy: String(raw.recorded_by || 'Kasir'),
    deviceId: raw.device_id ? String(raw.device_id) : undefined
  };
}

async function fetchTransactionItemsWithRetry(
  client: SupabaseClient,
  trxId: string,
  maxAttempts: number = 3,
  storeId?: string
): Promise<TransactionItem[]> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      let query = client
        .from('transaction_items')
        .select('*')
        .eq('transaction_id', trxId);
      if (storeId) query = query.eq('store_id', storeId);
      const { data: itemRows, error } = await query;
      if (!error && itemRows && itemRows.length > 0) {
        return itemRows.map((it) => mapTransactionItemRow(it as Record<string, unknown>));
      }
    } catch {
      // retry below
    }
    if (attempt < maxAttempts - 1) {
      await new Promise((r) => setTimeout(r, attempt === 0 ? 250 : 600));
    }
  }
  return [];
}

async function fetchPurchaseItemsWithRetry(
  client: SupabaseClient,
  purchaseId: string,
  maxAttempts: number = 3,
  storeId?: string
): Promise<Purchase['items']> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      let query = client
        .from('purchase_items')
        .select('*')
        .eq('purchase_id', purchaseId);
      if (storeId) query = query.eq('store_id', storeId);
      const { data: itemRows, error } = await query;
      if (!error && itemRows && itemRows.length > 0) {
        return itemRows.map((it: Record<string, unknown>) => ({
          productId: String(it.product_id || ''),
          name: String(it.name || ''),
          qty: Number(it.qty || 1),
          buy: Number(it.buy || 0)
        }));
      }
    } catch {
      // retry below
    }
    if (attempt < maxAttempts - 1) {
      await new Promise((r) => setTimeout(r, attempt === 0 ? 250 : 600));
    }
  }
  return [];
}

// ----------------------------------------------------------------------------
// REALTIME SUBSCRIPTION
// ----------------------------------------------------------------------------
export interface RealtimeSyncHandlers {
  onProductUpdate?: (product: Product) => void;
  onProductDelete?: (productId: string) => void;
  onTransactionInsert?: (trx: Transaction) => void;
  onTransactionUpdate?: (trx: Transaction) => void;
  onTransactionDelete?: (trxId: string) => void;
  onTransactionItemsRefresh?: (trxId: string, items: TransactionItem[]) => void;
  onPurchaseInsert?: (purchase: Purchase) => void;
  onPurchaseUpdate?: (purchase: Purchase) => void;
  onPurchaseDelete?: (purchaseId: string) => void;
  onUserUpdate?: (user: User) => void;
  onUserDelete?: (username: string) => void;
  onStoreSettingsUpdate?: (branding: Branding, printerConfig?: Partial<PrinterConfig>) => void;
  onSupplierUpdate?: (supplier: Supplier) => void;
  onSupplierDelete?: (supplierId: string) => void;
  onExpenseUpdate?: (expense: Expense) => void;
  onExpenseDelete?: (expenseId: string) => void;
  onStockOutUpdate?: (stockOut: StockOut) => void;
  onStockOutDelete?: (stockOutId: string) => void;
  onOpeningBalanceUpdate?: (year: string, amount: number) => void;
  onStatusChange?: (status: 'connected' | 'connecting' | 'disconnected' | 'error', message?: string) => void;
}

export function subscribeStoreRealtime(
  client: SupabaseClient,
  _currentDevice: DeviceConfig,
  handlers: RealtimeSyncHandlers,
  storeId?: string
): () => void {
  if (activeChannel) {
    try {
      activeChannel.unsubscribe();
    } catch {
      // ignore
    }
  }

  handlers.onStatusChange?.('connecting', 'Menghubungkan ke saluran realtime Supabase...');

  const itemRefreshTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const recentNonEmptyItemFetchAt = new Map<string, number>();
  const storeFilter = storeId ? { filter: `store_id=eq.${storeId}` } : {};

  const channel = client
    .channel(`pos_alqassam_realtime_${storeId || 'store'}`)
    // 1. Realtime Products
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products', ...storeFilter }, (payload) => {
      if (payload.eventType === 'DELETE' && payload.old) {
        handlers.onProductDelete?.(String((payload.old as Record<string, unknown>).id || ''));
      } else if (payload.new) {
        handlers.onProductUpdate?.(mapProductRow(payload.new as Record<string, unknown>));
      }
    })
    // 2. Realtime Transactions (INSERT, UPDATE, DELETE)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions', ...storeFilter }, async (payload) => {
      if (payload.eventType === 'DELETE' && payload.old) {
        const oldId = String((payload.old as Record<string, unknown>).id || '');
        if (oldId) handlers.onTransactionDelete?.(oldId);
        return;
      }

      if (!payload.new) return;
      const raw = payload.new as Record<string, unknown>;
      const incomingTrxId = String(raw.id || '');
      if (!incomingTrxId) return;

      const items = await fetchTransactionItemsWithRetry(client, incomingTrxId, 2, storeId);
      if (items.length > 0) {
        recentNonEmptyItemFetchAt.set(incomingTrxId, Date.now());
      }
      const mapped = mapTransactionRow(raw, items);

      if (payload.eventType === 'INSERT') {
        handlers.onTransactionInsert?.(mapped);
      } else if (payload.eventType === 'UPDATE') {
        handlers.onTransactionUpdate?.(mapped);
      }
    })
    // 2b. Realtime Transaction Items Backfill (mitigates header-before-items race without double-fetching)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'transaction_items', ...storeFilter }, (payload) => {
      const row = (payload.new || payload.old) as Record<string, unknown> | null;
      const trxId = row?.transaction_id ? String(row.transaction_id) : '';
      if (!trxId) return;

      const existingTimer = itemRefreshTimers.get(trxId);
      if (existingTimer) clearTimeout(existingTimer);

      const timer = setTimeout(async () => {
        itemRefreshTimers.delete(trxId);
        const lastOkAt = recentNonEmptyItemFetchAt.get(trxId) || 0;
        if (payload.eventType === 'INSERT' && Date.now() - lastOkAt < 1800) {
          return;
        }
        const items = await fetchTransactionItemsWithRetry(client, trxId, 2, storeId);
        if (items.length > 0) {
          recentNonEmptyItemFetchAt.set(trxId, Date.now());
          handlers.onTransactionItemsRefresh?.(trxId, items);
        }
      }, 450);
      itemRefreshTimers.set(trxId, timer);
    })
    // 3. Realtime Store Settings
    .on('postgres_changes', { event: '*', schema: 'public', table: 'store_settings', ...storeFilter }, (payload) => {
      if (payload.new) {
        const raw = payload.new as Record<string, unknown>;
        const branding: Branding = {
          storeName: String(raw.store_name || 'POS Al-Qassam Analyst'),
          appLogo: raw.app_logo ? String(raw.app_logo) : '',
          storeLogo: raw.store_logo ? String(raw.store_logo) : '',
          hideDatabaseMenu: Boolean(raw.hide_database_menu ?? false)
        };
        handlers.onStoreSettingsUpdate?.(branding);
      }
    })
    // 4. Realtime App Users
    .on('postgres_changes', { event: '*', schema: 'public', table: 'app_users', ...storeFilter }, (payload) => {
      if (payload.eventType === 'DELETE') {
        if (payload.old && (payload.old as Record<string, unknown>).username) {
          handlers.onUserDelete?.(String((payload.old as Record<string, unknown>).username));
        }
        return;
      }
      if (payload.new) {
        const incomingUser = mapUserRow(payload.new as Record<string, unknown>);
        if (incomingUser.username) {
          handlers.onUserUpdate?.(incomingUser);
        }
      }
    })
    // 5. Realtime Suppliers
    .on('postgres_changes', { event: '*', schema: 'public', table: 'suppliers', ...storeFilter }, (payload) => {
      if (payload.eventType === 'DELETE' && payload.old) {
        const oldId = String((payload.old as Record<string, unknown>).id || '');
        if (oldId) handlers.onSupplierDelete?.(oldId);
        return;
      }
      if (payload.new) {
        const raw = payload.new as Record<string, unknown>;
        const incomingSupplier: Supplier = {
          id: String(raw.id || ''),
          name: String(raw.name || ''),
          contact: String(raw.contact || ''),
          address: String(raw.address || '')
        };
        if (incomingSupplier.id) handlers.onSupplierUpdate?.(incomingSupplier);
      }
    })
    // 6. Realtime Purchases (Restock)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'purchases', ...storeFilter }, async (payload) => {
      if (payload.eventType === 'DELETE' && payload.old) {
        const oldId = String((payload.old as Record<string, unknown>).id || '');
        if (oldId) handlers.onPurchaseDelete?.(oldId);
        return;
      }
      if (!payload.new) return;
      const raw = payload.new as Record<string, unknown>;
      const pid = String(raw.id || '');
      if (!pid) return;
      const items = await fetchPurchaseItemsWithRetry(client, pid, 3, storeId);
      const purchase: Purchase = {
        id: pid,
        date: String(raw.date || new Date().toISOString()),
        supplierId: String(raw.supplier_id || ''),
        total: Number(raw.total || 0),
        note: String(raw.note || ''),
        items
      };
      if (payload.eventType === 'INSERT') {
        handlers.onPurchaseInsert?.(purchase);
      } else {
        handlers.onPurchaseUpdate?.(purchase);
      }
    })
    // 7. Realtime Expenses
    .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses', ...storeFilter }, (payload) => {
      if (payload.eventType === 'DELETE' && payload.old) {
        const oldId = String((payload.old as Record<string, unknown>).id || '');
        if (oldId) handlers.onExpenseDelete?.(oldId);
        return;
      }
      if (payload.new) {
        const exp = mapExpenseRow(payload.new as Record<string, unknown>);
        if (exp.id) handlers.onExpenseUpdate?.(exp);
      }
    })
    // 8. Realtime Stock Outs
    .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_outs', ...storeFilter }, (payload) => {
      if (payload.eventType === 'DELETE' && payload.old) {
        const oldId = String((payload.old as Record<string, unknown>).id || '');
        if (oldId) handlers.onStockOutDelete?.(oldId);
        return;
      }
      if (payload.new) {
        const so = mapStockOutRow(payload.new as Record<string, unknown>);
        if (so.id) handlers.onStockOutUpdate?.(so);
      }
    })
    // 9. Realtime Opening Balances
    .on('postgres_changes', { event: '*', schema: 'public', table: 'opening_balances', ...storeFilter }, (payload) => {
      if (payload.new) {
        const raw = payload.new as Record<string, unknown>;
        const year = String(raw.year || '');
        const amount = Number(raw.amount ?? 0);
        if (year) handlers.onOpeningBalanceUpdate?.(year, amount);
      }
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        handlers.onStatusChange?.('connected', 'Terhubung ke Realtime Cloud (Multi-Device Aktif)');
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        handlers.onStatusChange?.('disconnected', 'Koneksi realtime terputus, beralih ke mode lokal');
      }
    });

  activeChannel = channel;

  return () => {
    itemRefreshTimers.forEach((t) => clearTimeout(t));
    itemRefreshTimers.clear();
    channel.unsubscribe();
    if (activeChannel === channel) {
      activeChannel = null;
    }
  };
}

// ----------------------------------------------------------------------------
// PRODUCTS
// ----------------------------------------------------------------------------
export async function pushProductToSupabase(
  client: SupabaseClient,
  p: Product,
  storeId?: string
): Promise<boolean> {
  try {
    const payload = {
      id: p.id,
      ...(storeId ? { store_id: storeId } : {}),
      name: p.name,
      sku: p.sku || '',
      barcode: p.barcode || '',
      category: p.category || 'Umum',
      supplier_id: p.supplierId || null,
      stock: p.stock,
      min_stock: p.minStock ?? 5,
      buy: p.buy,
      retail: p.retail,
      grosir: p.grosir,
      grosir_min: p.grosirMin,
      updated_at: new Date().toISOString()
    };
    const { error } = await client.from('products').upsert(payload, { onConflict: 'id' });
    if (error) {
      // Fallback: strip supplier_id if foreign key missing on remote
      const { error: fbErr } = await client
        .from('products')
        .upsert({ ...payload, supplier_id: null }, { onConflict: 'id' });
      if (fbErr) {
        console.warn('Gagal push produk ke Supabase:', fbErr.message);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.warn('Error pushProductToSupabase:', err);
    return false;
  }
}

export async function deleteProductFromSupabase(
  client: SupabaseClient,
  productId: string,
  storeId?: string
): Promise<boolean> {
  try {
    let query = client.from('products').delete().eq('id', productId);
    if (storeId) query = query.eq('store_id', storeId);
    const { error } = await query;
    if (error) {
      console.warn('Gagal hapus produk di Supabase:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Error deleteProductFromSupabase:', err);
    return false;
  }
}

export async function pushBatchProductsToSupabase(
  client: SupabaseClient,
  products: Product[],
  storeId?: string
): Promise<{ success: boolean; count: number; error?: string }> {
  try {
    if (!products.length) return { success: true, count: 0 };

    const CHUNK_SIZE = 50;
    let savedCount = 0;

    for (let i = 0; i < products.length; i += CHUNK_SIZE) {
      const chunk = products.slice(i, i + CHUNK_SIZE);
      const payload = chunk.map((p) => ({
        id: p.id,
        ...(storeId ? { store_id: storeId } : {}),
        name: p.name,
        sku: p.sku || '',
        barcode: p.barcode || '',
        category: p.category || 'Umum',
        supplier_id: p.supplierId || null,
        stock: Number(p.stock) || 0,
        min_stock: p.minStock !== undefined ? Number(p.minStock) : 5,
        buy: Number(p.buy) || 0,
        retail: Number(p.retail) || 0,
        grosir: Number(p.grosir) || 0,
        grosir_min: Number(p.grosirMin) || 6,
        updated_at: new Date().toISOString()
      }));

      const { error } = await client.from('products').upsert(payload, { onConflict: 'id' });
      if (error) {
        const safePayload = payload.map((it) => ({ ...it, supplier_id: null }));
        const { error: safeErr } = await client.from('products').upsert(safePayload, { onConflict: 'id' });
        if (safeErr) {
          for (const item of safePayload) {
            const { error: singleErr } = await client.from('products').upsert(item, { onConflict: 'id' });
            if (!singleErr) {
              savedCount++;
            } else {
              let updQuery = client
                .from('products')
                .update({
                  stock: item.stock,
                  buy: item.buy,
                  retail: item.retail,
                  grosir: item.grosir,
                  updated_at: item.updated_at
                })
                .eq('id', item.id);
              if (storeId) updQuery = updQuery.eq('store_id', storeId);
              const { error: updErr } = await updQuery;

              if (!updErr) {
                savedCount++;
              } else if (item.name) {
                let nameQuery = client
                  .from('products')
                  .update({
                    stock: item.stock,
                    buy: item.buy,
                    retail: item.retail,
                    grosir: item.grosir,
                    updated_at: item.updated_at
                  })
                  .eq('name', item.name);
                if (storeId) nameQuery = nameQuery.eq('store_id', storeId);
                const { error: nameErr } = await nameQuery;
                if (!nameErr) savedCount++;
              }
            }
          }
        } else {
          savedCount += chunk.length;
        }
      } else {
        savedCount += chunk.length;
      }
    }
    return { success: savedCount > 0, count: savedCount };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('Error pushBatchProductsToSupabase:', msg);
    return { success: false, count: 0, error: msg };
  }
}

export async function pushStockDeductionsToSupabase(
  client: SupabaseClient,
  items: { id: string; newStock: number; deltaQty?: number }[],
  storeId?: string
): Promise<boolean> {
  try {
    let allOk = true;
    for (const item of items) {
      let updatedViaRpc = false;
      if (typeof item.deltaQty === 'number' && item.deltaQty !== 0) {
        const { error: rpcErr } = await client.rpc('decrement_product_stock', {
          p_id: item.id,
          p_delta: item.deltaQty
        });
        if (!rpcErr) {
          updatedViaRpc = true;
        }
      }
      if (!updatedViaRpc) {
        let updQuery = client
          .from('products')
          .update({ stock: item.newStock, updated_at: new Date().toISOString() })
          .eq('id', item.id);
        if (storeId) updQuery = updQuery.eq('store_id', storeId);
        const { error: updErr } = await updQuery;
        if (updErr) {
          allOk = false;
        }
      }
    }
    return allOk;
  } catch (err) {
    console.warn('Error pushStockDeductionsToSupabase:', err);
    return false;
  }
}

export async function fetchRemoteProducts(
  client: SupabaseClient,
  sinceTimestamp?: string,
  storeId?: string
): Promise<Product[] | null> {
  try {
    const PAGE_SIZE = 1000;
    const allRows: Record<string, unknown>[] = [];
    let from = 0;

    const safeSince = toSafeDeltaSince(sinceTimestamp);

    while (from < 10000) {
      let query = client
        .from('products')
        .select('*')
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      if (storeId) {
        query = query.eq('store_id', storeId);
      }
      if (safeSince) {
        query = query.gte('updated_at', safeSince);
      }

      const { data, error } = await query;
      if (error || !data) {
        return from === 0 ? null : allRows.map(mapProductRow);
      }
      allRows.push(...(data as Record<string, unknown>[]));
      if (data.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }

    return allRows.map(mapProductRow);
  } catch (err) {
    console.warn('Error fetchRemoteProducts:', err);
    return null;
  }
}

// ----------------------------------------------------------------------------
// TRANSACTIONS
// ----------------------------------------------------------------------------
export async function pushTransactionToSupabase(
  client: SupabaseClient,
  trx: Transaction,
  device: DeviceConfig,
  storeId?: string,
  cashierId?: string
): Promise<boolean> {
  try {
    const tenantFields = {
      ...(storeId ? { store_id: storeId } : {}),
      ...(cashierId ? { cashier_id: cashierId } : {})
    };

    const fullHeader = {
      id: trx.id,
      ...tenantFields,
      date: trx.date,
      cashier: trx.cashier,
      mode: trx.mode,
      subtotal: trx.subtotal,
      discount: trx.discount,
      total: trx.total,
      profit: trx.profit,
      device_id: trx.deviceId || device.id,
      device_name: trx.deviceName || device.name,
      payment_method: trx.paymentMethod || 'cash',
      amount_paid: trx.amountPaid ?? null,
      change: trx.change ?? null,
      customer_name: trx.customerName || null,
      updated_at: new Date().toISOString()
    };

    const { error: headerErr } = await client.from('transactions').upsert(fullHeader, { onConflict: 'id' });

    if (headerErr) {
      // Fallback for older DB schema without payment/customer columns
      const basicHeader = {
        id: trx.id,
        ...tenantFields,
        date: trx.date,
        cashier: trx.cashier,
        mode: trx.mode,
        subtotal: trx.subtotal,
        discount: trx.discount,
        total: trx.total,
        profit: trx.profit,
        device_id: trx.deviceId || device.id,
        device_name: trx.deviceName || device.name
      };
      const { error: midErr } = await client.from('transactions').upsert(basicHeader, { onConflict: 'id' });
      if (midErr) {
        const minHeader = {
          id: trx.id,
          ...tenantFields,
          date: trx.date,
          cashier: trx.cashier,
          mode: trx.mode,
          subtotal: trx.subtotal,
          discount: trx.discount,
          total: trx.total,
          profit: trx.profit
        };
        const { error: minErr } = await client.from('transactions').upsert(minHeader, { onConflict: 'id' });
        if (minErr) {
          console.warn('Gagal push transaksi:', minErr.message);
          return false;
        }
      }
    }

    if (trx.items && trx.items.length > 0) {
      // Replace existing items if retrying an upsert to prevent duplicates
      let delQuery = client.from('transaction_items').delete().eq('transaction_id', trx.id);
      if (storeId) delQuery = delQuery.eq('store_id', storeId);
      await delQuery;

      const richItems = trx.items.map((it) => ({
        transaction_id: trx.id,
        ...(storeId ? { store_id: storeId } : {}),
        product_id: it.productId || null,
        name: it.name,
        qty: it.qty,
        price: it.price,
        discount: it.discount ?? 0,
        note: it.note || null
      }));

      const { error: itemErr } = await client.from('transaction_items').insert(richItems).select('id');
      if (itemErr) {
        const basicItems = trx.items.map((it) => ({
          transaction_id: trx.id,
          ...(storeId ? { store_id: storeId } : {}),
          name: it.name,
          qty: it.qty,
          price: it.price
        }));
        const { error: itemFallbackErr } = await client.from('transaction_items').insert(basicItems).select('id');
        if (itemFallbackErr) {
          console.warn('Gagal push item transaksi:', itemFallbackErr.message);
          return false;
        }
      }
    }

    return true;
  } catch (err) {
    console.warn('Error pushTransactionToSupabase:', err);
    return false;
  }
}

export async function updateTransactionInSupabase(
  client: SupabaseClient,
  trx: Transaction,
  storeId?: string
): Promise<boolean> {
  try {
    let headerQuery = client
      .from('transactions')
      .update({
        mode: trx.mode,
        subtotal: trx.subtotal,
        discount: trx.discount,
        total: trx.total,
        profit: trx.profit,
        customer_name: trx.customerName || null,
        payment_method: trx.paymentMethod || 'cash',
        amount_paid: trx.amountPaid ?? null,
        change: trx.change ?? null,
        updated_at: new Date().toISOString()
      })
      .eq('id', trx.id);
    if (storeId) headerQuery = headerQuery.eq('store_id', storeId);
    const { error: headerErr } = await headerQuery;

    if (headerErr) {
      let fbQuery = client
        .from('transactions')
        .update({
          mode: trx.mode,
          subtotal: trx.subtotal,
          discount: trx.discount,
          total: trx.total,
          profit: trx.profit
        })
        .eq('id', trx.id);
      if (storeId) fbQuery = fbQuery.eq('store_id', storeId);
      const { error: fbErr } = await fbQuery;
      if (fbErr) {
        console.warn('Gagal update transaksi header:', fbErr.message);
        return false;
      }
    }

    if (trx.items) {
      let delItems = client.from('transaction_items').delete().eq('transaction_id', trx.id);
      if (storeId) delItems = delItems.eq('store_id', storeId);
      await delItems;
      if (trx.items.length > 0) {
        const richItems = trx.items.map((it) => ({
          transaction_id: trx.id,
          ...(storeId ? { store_id: storeId } : {}),
          product_id: it.productId || null,
          name: it.name,
          qty: it.qty,
          price: it.price,
          discount: it.discount ?? 0,
          note: it.note || null
        }));
        const { error: itemsErr } = await client.from('transaction_items').insert(richItems);
        if (itemsErr) {
          const basicItems = trx.items.map((it) => ({
            transaction_id: trx.id,
            ...(storeId ? { store_id: storeId } : {}),
            name: it.name,
            qty: it.qty,
            price: it.price
          }));
          const { error: itemsFbErr } = await client.from('transaction_items').insert(basicItems);
          if (itemsFbErr) return false;
        }
      }
    }

    return true;
  } catch (err) {
    console.warn('Error updateTransactionInSupabase:', err);
    return false;
  }
}

export async function deleteTransactionFromSupabase(
  client: SupabaseClient,
  trxId: string,
  storeId?: string
): Promise<boolean> {
  try {
    let delItems = client.from('transaction_items').delete().eq('transaction_id', trxId);
    if (storeId) delItems = delItems.eq('store_id', storeId);
    await delItems;

    let delTrx = client.from('transactions').delete().eq('id', trxId);
    if (storeId) delTrx = delTrx.eq('store_id', storeId);
    const { error } = await delTrx;
    if (error) {
      console.warn('Gagal deleteTransactionFromSupabase:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Error deleteTransactionFromSupabase:', err);
    return false;
  }
}

async function hydrateTransactionsWithoutJoin(
  client: SupabaseClient,
  rows: Record<string, unknown>[],
  storeId?: string
): Promise<Transaction[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => String(r.id));
  const itemsByTrx = new Map<string, TransactionItem[]>();
  const CHUNK = 150;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    try {
      let query = client
        .from('transaction_items')
        .select('*')
        .in('transaction_id', chunk);
      if (storeId) query = query.eq('store_id', storeId);
      const { data: itemRows } = await query;
      if (itemRows) {
        itemRows.forEach((it: Record<string, unknown>) => {
          const tid = String(it.transaction_id || '');
          if (!itemsByTrx.has(tid)) itemsByTrx.set(tid, []);
          itemsByTrx.get(tid)!.push(mapTransactionItemRow(it));
        });
      }
    } catch {
      // ignore chunk fetch error
    }
  }
  return rows.map((raw) => mapTransactionRow(raw, itemsByTrx.get(String(raw.id || '')) || []));
}

export async function fetchRemoteTransactions(
  client: SupabaseClient,
  limit: number = 300,
  sinceTimestamp?: string,
  storeId?: string
): Promise<Transaction[] | null> {
  try {
    const safeSince = toSafeDeltaSince(sinceTimestamp);

    let joinedQuery = client
      .from('transactions')
      .select('*, transaction_items(*)')
      .order('date', { ascending: false })
      .limit(limit);
    if (storeId) joinedQuery = joinedQuery.eq('store_id', storeId);
    if (safeSince) joinedQuery = joinedQuery.gte('updated_at', safeSince);

    let { data: joinedData, error: joinedErr } = await joinedQuery;

    // Fallback to `date` column if remote table doesn't have `updated_at`
    if (joinedErr && safeSince) {
      let fbDateQuery = client
        .from('transactions')
        .select('*, transaction_items(*)')
        .gte('date', safeSince)
        .order('date', { ascending: false })
        .limit(limit);
      if (storeId) fbDateQuery = fbDateQuery.eq('store_id', storeId);
      const { data: dateFallbackData, error: dateFallbackErr } = await fbDateQuery;
      joinedData = dateFallbackData;
      joinedErr = dateFallbackErr;
    }

    if (!joinedErr && joinedData) {
      return (joinedData as Record<string, unknown>[]).map((raw) => mapTransactionRow(raw));
    }

    let plainQuery = client
      .from('transactions')
      .select('*')
      .order('date', { ascending: false })
      .limit(limit);
    if (storeId) plainQuery = plainQuery.eq('store_id', storeId);
    if (safeSince) plainQuery = plainQuery.gte('updated_at', safeSince);

    let { data: plainData, error: plainErr } = await plainQuery;
    if (plainErr && safeSince) {
      let plainDateQuery = client
        .from('transactions')
        .select('*')
        .gte('date', safeSince)
        .order('date', { ascending: false })
        .limit(limit);
      if (storeId) plainDateQuery = plainDateQuery.eq('store_id', storeId);
      const { data: plainDateData, error: plainDateErr } = await plainDateQuery;
      plainData = plainDateData;
      plainErr = plainDateErr;
    }
    if (plainErr || !plainData) return null;

    return await hydrateTransactionsWithoutJoin(client, plainData as Record<string, unknown>[], storeId);
  } catch (err) {
    console.warn('Error fetchRemoteTransactions:', err);
    return null;
  }
}

function toLocalStartIso(dateStr: string): string {
  if (dateStr.includes('T')) return dateStr;
  const parsed = new Date(`${dateStr}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? dateStr : parsed.toISOString();
}

function toLocalEndIso(dateStr: string): string {
  if (dateStr.includes('T')) return dateStr;
  const parsed = new Date(`${dateStr}T23:59:59.999`);
  return Number.isNaN(parsed.getTime()) ? `${dateStr}T23:59:59.999Z` : parsed.toISOString();
}

export async function fetchRemoteTransactionsBounded(
  client: SupabaseClient,
  fromDate?: string,
  toDate?: string,
  limit: number = 2000,
  storeId?: string
): Promise<Transaction[] | null> {
  try {
    let query = client
      .from('transactions')
      .select('*, transaction_items(*)')
      .order('date', { ascending: false })
      .limit(limit);

    if (storeId) query = query.eq('store_id', storeId);
    if (fromDate) query = query.gte('date', toLocalStartIso(fromDate));
    if (toDate) query = query.lte('date', toLocalEndIso(toDate));

    const { data: joinedData, error: joinedErr } = await query;
    if (!joinedErr && joinedData) {
      return (joinedData as Record<string, unknown>[]).map((raw) => mapTransactionRow(raw));
    }

    let fallbackQuery = client
      .from('transactions')
      .select('*')
      .order('date', { ascending: false })
      .limit(limit);
    if (storeId) fallbackQuery = fallbackQuery.eq('store_id', storeId);
    if (fromDate) fallbackQuery = fallbackQuery.gte('date', toLocalStartIso(fromDate));
    if (toDate) fallbackQuery = fallbackQuery.lte('date', toLocalEndIso(toDate));
    const { data: plainData, error: plainErr } = await fallbackQuery;
    if (plainErr || !plainData) return null;

    return await hydrateTransactionsWithoutJoin(client, plainData as Record<string, unknown>[], storeId);
  } catch (err) {
    console.warn('Error fetchRemoteTransactionsBounded:', err);
    return null;
  }
}

// ----------------------------------------------------------------------------
// PURCHASES & RESTOCK
// ----------------------------------------------------------------------------
export async function pushPurchaseToSupabase(
  client: SupabaseClient,
  purchase: Purchase,
  storeId?: string
): Promise<boolean> {
  try {
    const purchasePayload = {
      id: purchase.id,
      ...(storeId ? { store_id: storeId } : {}),
      date: purchase.date || new Date().toISOString(),
      supplier_id: purchase.supplierId || null,
      total: Number(purchase.total) || 0,
      note: purchase.note || null,
      updated_at: new Date().toISOString()
    };

    const { error: headerErr } = await client
      .from('purchases')
      .upsert(purchasePayload, { onConflict: 'id' });

    if (headerErr) {
      const fallbackPayload = {
        id: purchase.id,
        ...(storeId ? { store_id: storeId } : {}),
        date: purchase.date || new Date().toISOString(),
        supplier_id: null,
        total: Number(purchase.total) || 0,
        note: purchase.note || null
      };
      const { error: fallbackErr } = await client
        .from('purchases')
        .upsert(fallbackPayload, { onConflict: 'id' });
      if (fallbackErr) {
        console.warn('Gagal push purchase fallback:', fallbackErr.message);
        return false;
      }
    }

    if (purchase.items && purchase.items.length > 0) {
      try {
        let delItems = client.from('purchase_items').delete().eq('purchase_id', purchase.id);
        if (storeId) delItems = delItems.eq('store_id', storeId);
        await delItems;
      } catch {
        // ignore
      }

      const itemsPayload = purchase.items.map((it) => ({
        purchase_id: purchase.id,
        ...(storeId ? { store_id: storeId } : {}),
        product_id: it.productId && !it.productId.startsWith('new-') ? it.productId : null,
        name: it.name,
        qty: Number(it.qty) || 1,
        buy: Number(it.buy) || 0
      }));

      const { error: itemsErr } = await client.from('purchase_items').insert(itemsPayload);
      if (itemsErr) {
        const safeItems = itemsPayload.map((it) => ({ ...it, product_id: null }));
        const { error: safeErr } = await client.from('purchase_items').insert(safeItems);
        if (safeErr) return false;
      }
    }

    return true;
  } catch (err) {
    console.warn('Error pushPurchaseToSupabase:', err);
    return false;
  }
}

export async function deletePurchaseFromSupabase(
  client: SupabaseClient,
  purchaseId: string,
  storeId?: string
): Promise<boolean> {
  try {
    let delItems = client.from('purchase_items').delete().eq('purchase_id', purchaseId);
    if (storeId) delItems = delItems.eq('store_id', storeId);
    await delItems;

    let delPurchase = client.from('purchases').delete().eq('id', purchaseId);
    if (storeId) delPurchase = delPurchase.eq('store_id', storeId);
    const { error } = await delPurchase;
    if (error) {
      console.warn('Gagal deletePurchaseFromSupabase:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Error deletePurchaseFromSupabase:', err);
    return false;
  }
}

export async function fetchRemotePurchases(
  client: SupabaseClient,
  limit: number = 150,
  sinceTimestamp?: string,
  storeId?: string
): Promise<Purchase[] | null> {
  try {
    const safeSince = toSafeDeltaSince(sinceTimestamp);

    let pQuery = client
      .from('purchases')
      .select('*')
      .order('date', { ascending: false })
      .limit(limit);
    if (storeId) pQuery = pQuery.eq('store_id', storeId);
    if (safeSince) pQuery = pQuery.gte('updated_at', safeSince);

    let { data: purchaseRows, error: pErr } = await pQuery;
    if (pErr && safeSince) {
      let dateQuery = client
        .from('purchases')
        .select('*')
        .gte('date', safeSince)
        .order('date', { ascending: false })
        .limit(limit);
      if (storeId) dateQuery = dateQuery.eq('store_id', storeId);
      const { data: dateRows, error: dateErr } = await dateQuery;
      purchaseRows = dateRows;
      pErr = dateErr;
    }

    if (pErr || !purchaseRows) return null;
    if (purchaseRows.length === 0) return [];

    const pids = purchaseRows.map((r) => String(r.id));
    const itemsMap = new Map<string, Purchase['items']>();
    try {
      let itemQuery = client
        .from('purchase_items')
        .select('*')
        .in('purchase_id', pids);
      if (storeId) itemQuery = itemQuery.eq('store_id', storeId);
      const { data: itemRows } = await itemQuery;
      if (itemRows) {
        itemRows.forEach((it: Record<string, unknown>) => {
          const pid = String(it.purchase_id || '');
          if (!itemsMap.has(pid)) itemsMap.set(pid, []);
          itemsMap.get(pid)!.push({
            productId: String(it.product_id || ''),
            name: String(it.name || ''),
            qty: Number(it.qty || 1),
            buy: Number(it.buy || 0)
          });
        });
      }
    } catch {
      // ignore
    }

    return purchaseRows.map((raw) => ({
      id: String(raw.id || ''),
      date: String(raw.date || new Date().toISOString()),
      supplierId: String(raw.supplier_id || ''),
      total: Number(raw.total || 0),
      note: String(raw.note || ''),
      items: itemsMap.get(String(raw.id || '')) || []
    }));
  } catch (err) {
    console.warn('Error fetchRemotePurchases:', err);
    return null;
  }
}

// ----------------------------------------------------------------------------
// EXPENSES (Biaya & Pengeluaran Operasional)
// ----------------------------------------------------------------------------
export async function pushExpenseToSupabase(
  client: SupabaseClient,
  exp: Expense,
  storeId?: string,
  cashierId?: string
): Promise<boolean> {
  try {
    const { error } = await client.from('expenses').upsert(
      {
        id: exp.id,
        ...(storeId ? { store_id: storeId } : {}),
        ...(cashierId ? { cashier_id: cashierId } : {}),
        date: exp.date,
        category: exp.category,
        title: exp.title,
        amount: Number(exp.amount) || 0,
        payment_method: exp.paymentMethod || 'cash',
        note: exp.note || null,
        recorded_by: exp.recordedBy || 'Kasir',
        device_id: exp.deviceId || null,
        updated_at: new Date().toISOString()
      },
      { onConflict: 'id' }
    );
    if (error) {
      console.warn('Gagal push expense ke Supabase:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Error pushExpenseToSupabase:', err);
    return false;
  }
}

export async function deleteExpenseFromSupabase(
  client: SupabaseClient,
  id: string,
  storeId?: string
): Promise<boolean> {
  try {
    let query = client.from('expenses').delete().eq('id', id);
    if (storeId) query = query.eq('store_id', storeId);
    const { error } = await query;
    return !error;
  } catch {
    return false;
  }
}

export async function fetchRemoteExpenses(
  client: SupabaseClient,
  limit: number = 250,
  sinceTimestamp?: string,
  storeId?: string
): Promise<Expense[] | null> {
  try {
    const safeSince = toSafeDeltaSince(sinceTimestamp);
    let query = client
      .from('expenses')
      .select('*')
      .order('date', { ascending: false })
      .limit(limit);
    if (storeId) query = query.eq('store_id', storeId);
    if (safeSince) query = query.gte('updated_at', safeSince);

    let { data, error } = await query;
    if (error && safeSince) {
      const dateKey = safeSince.slice(0, 10);
      let fbQuery = client
        .from('expenses')
        .select('*')
        .gte('date', dateKey)
        .order('date', { ascending: false })
        .limit(limit);
      if (storeId) fbQuery = fbQuery.eq('store_id', storeId);
      const fb = await fbQuery;
      data = fb.data;
      error = fb.error;
    }
    if (error || !data) return null;
    return (data as Record<string, unknown>[]).map(mapExpenseRow);
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------
// STOCK OUTS (Barang Keluar / Rusak / Penyesuaian)
// ----------------------------------------------------------------------------
export async function pushStockOutToSupabase(
  client: SupabaseClient,
  so: StockOut,
  storeId?: string,
  cashierId?: string
): Promise<boolean> {
  try {
    const { error } = await client.from('stock_outs').upsert(
      {
        id: so.id,
        ...(storeId ? { store_id: storeId } : {}),
        ...(cashierId ? { cashier_id: cashierId } : {}),
        date: so.date,
        product_id: so.productId,
        product_name: so.productName,
        sku: so.sku || null,
        barcode: so.barcode || null,
        qty: Number(so.qty) || 1,
        buy_price: Number(so.buyPrice) || 0,
        total_value: Number(so.totalValue) || 0,
        reason: so.reason,
        note: so.note || null,
        recorded_by: so.recordedBy || 'Kasir',
        device_id: so.deviceId || null,
        updated_at: new Date().toISOString()
      },
      { onConflict: 'id' }
    );
    if (error) {
      console.warn('Gagal push stock_out ke Supabase:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Error pushStockOutToSupabase:', err);
    return false;
  }
}

export async function deleteStockOutFromSupabase(
  client: SupabaseClient,
  id: string,
  storeId?: string
): Promise<boolean> {
  try {
    let query = client.from('stock_outs').delete().eq('id', id);
    if (storeId) query = query.eq('store_id', storeId);
    const { error } = await query;
    return !error;
  } catch {
    return false;
  }
}

export async function fetchRemoteStockOuts(
  client: SupabaseClient,
  limit: number = 250,
  sinceTimestamp?: string,
  storeId?: string
): Promise<StockOut[] | null> {
  try {
    const safeSince = toSafeDeltaSince(sinceTimestamp);
    let query = client
      .from('stock_outs')
      .select('*')
      .order('date', { ascending: false })
      .limit(limit);
    if (storeId) query = query.eq('store_id', storeId);
    if (safeSince) query = query.gte('updated_at', safeSince);

    let { data, error } = await query;
    if (error && safeSince) {
      let fbQuery = client
        .from('stock_outs')
        .select('*')
        .gte('date', safeSince)
        .order('date', { ascending: false })
        .limit(limit);
      if (storeId) fbQuery = fbQuery.eq('store_id', storeId);
      const fb = await fbQuery;
      data = fb.data;
      error = fb.error;
    }
    if (error || !data) return null;
    return (data as Record<string, unknown>[]).map(mapStockOutRow);
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------
// OPENING BALANCES (Saldo Awal Kas Tahunan)
// ----------------------------------------------------------------------------
export async function pushOpeningBalanceToSupabase(
  client: SupabaseClient,
  year: string,
  amount: number,
  storeId?: string
): Promise<boolean> {
  try {
    const payload = {
      year,
      ...(storeId ? { store_id: storeId } : {}),
      amount: Number(amount) || 0,
      updated_at: new Date().toISOString()
    };
    const { error } = await client.from('opening_balances').upsert(payload, {
      onConflict: storeId ? 'store_id,year' : 'year'
    });
    if (error && storeId) {
      const { error: fbErr } = await client
        .from('opening_balances')
        .upsert(payload, { onConflict: 'year' });
      return !fbErr;
    }
    return !error;
  } catch {
    return false;
  }
}

export async function fetchRemoteOpeningBalances(
  client: SupabaseClient,
  storeId?: string
): Promise<Record<string, number> | null> {
  try {
    let query = client.from('opening_balances').select('*');
    if (storeId) query = query.eq('store_id', storeId);
    const { data, error } = await query;
    if (error || !data) return null;
    const map: Record<string, number> = {};
    (data as Record<string, unknown>[]).forEach((row) => {
      const yr = String(row.year || '');
      if (yr) map[yr] = Number(row.amount ?? 0);
    });
    return map;
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------
// STORE SETTINGS (Branding, Logo, Menu Config)
// ----------------------------------------------------------------------------
export async function pushStoreSettingsToSupabase(
  client: SupabaseClient,
  branding: Branding,
  _printerConfig?: PrinterConfig,
  storeId?: string
): Promise<boolean> {
  try {
    const payload: Record<string, unknown> = {
      id: 'main',
      ...(storeId ? { store_id: storeId } : {}),
      store_name: branding.storeName,
      app_logo: branding.appLogo || null,
      store_logo: branding.storeLogo || null,
      hide_database_menu: Boolean(branding.hideDatabaseMenu),
      updated_at: new Date().toISOString()
    };

    let { error } = await client
      .from('store_settings')
      .upsert(payload, { onConflict: storeId ? 'store_id,id' : 'id' });
    if (error && storeId) {
      const fb = await client
        .from('store_settings')
        .upsert(payload, { onConflict: 'id' });
      error = fb.error;
    }
    if (error) {
      console.warn('Gagal push store_settings ke Supabase:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Error pushStoreSettingsToSupabase:', err);
    return false;
  }
}

export async function fetchRemoteStoreSettings(
  client: SupabaseClient,
  storeId?: string
): Promise<{ branding: Branding; printerConfig?: Partial<PrinterConfig> } | null> {
  try {
    let query = client.from('store_settings').select('*').eq('id', 'main');
    if (storeId) query = query.eq('store_id', storeId);
    const { data, error } = await query.maybeSingle();
    if (error || !data) return null;
    const raw = data as Record<string, unknown>;
    const branding: Branding = {
      storeName: String(raw.store_name || 'POS Al-Qassam Analyst'),
      appLogo: raw.app_logo ? String(raw.app_logo) : '',
      storeLogo: raw.store_logo ? String(raw.store_logo) : '',
      hideDatabaseMenu: Boolean(raw.hide_database_menu ?? false)
    };
    return { branding };
  } catch (err) {
    console.warn('Error fetchRemoteStoreSettings:', err);
    return null;
  }
}

// ----------------------------------------------------------------------------
// APP USERS & CASHIERS
// ----------------------------------------------------------------------------
export async function pushUserToSupabase(
  client: SupabaseClient,
  user: User,
  storeId?: string
): Promise<boolean> {
  try {
    const cleanUsername = user.username.trim().toLowerCase();
    const permsJson = user.permissions && user.permissions.length > 0 ? JSON.stringify(user.permissions) : null;
    const conflictKey = storeId ? 'store_id,username' : 'username';

    const payload = {
      username: cleanUsername,
      ...(storeId ? { store_id: storeId } : {}),
      password: user.password,
      name: user.name,
      role: user.role,
      permissions: permsJson
    };
    const { error } = await client.from('app_users').upsert(payload, { onConflict: conflictKey });

    if (error) {
      const embeddedName = permsJson ? `${user.name}:::perms:${permsJson}` : user.name;
      const fallbackPayload = {
        username: cleanUsername,
        ...(storeId ? { store_id: storeId } : {}),
        password: user.password,
        name: embeddedName,
        role: user.role
      };
      const { error: fbErr } = await client.from('app_users').upsert(fallbackPayload, { onConflict: conflictKey });
      if (fbErr) {
        console.warn('Gagal push user ke Supabase:', fbErr.message);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.warn('Error pushUserToSupabase:', err);
    return false;
  }
}

export async function deleteUserFromSupabase(
  client: SupabaseClient,
  username: string,
  storeId?: string
): Promise<boolean> {
  try {
    let query = client
      .from('app_users')
      .delete()
      .eq('username', username.trim().toLowerCase());
    if (storeId) query = query.eq('store_id', storeId);
    const { error } = await query;
    if (error) {
      console.warn('Gagal hapus user di Supabase:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Error deleteUserFromSupabase:', err);
    return false;
  }
}

export async function fetchRemoteUsers(
  client: SupabaseClient,
  storeId?: string
): Promise<User[] | null> {
  try {
    let query = client.from('app_users').select('*');
    if (storeId) query = query.eq('store_id', storeId);
    const { data, error } = await query;
    if (error || !data) return null;
    return (data as Record<string, unknown>[]).map(mapUserRow);
  } catch (err) {
    console.warn('Error fetchRemoteUsers:', err);
    return null;
  }
}

// ----------------------------------------------------------------------------
// SUPPLIERS
// ----------------------------------------------------------------------------
export async function pushSupplierToSupabase(
  client: SupabaseClient,
  s: Supplier,
  storeId?: string
): Promise<boolean> {
  try {
    const { error } = await client.from('suppliers').upsert({
      id: s.id,
      ...(storeId ? { store_id: storeId } : {}),
      name: s.name,
      contact: s.contact || null,
      address: s.address || null,
      updated_at: new Date().toISOString()
    });
    if (error) {
      console.warn('Gagal push supplier ke Supabase:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Error pushSupplierToSupabase:', err);
    return false;
  }
}

export async function deleteSupplierFromSupabase(
  client: SupabaseClient,
  supplierId: string,
  storeId?: string
): Promise<boolean> {
  try {
    let query = client.from('suppliers').delete().eq('id', supplierId);
    if (storeId) query = query.eq('store_id', storeId);
    const { error } = await query;
    return !error;
  } catch {
    return false;
  }
}

export async function fetchRemoteSuppliers(
  client: SupabaseClient,
  storeId?: string
): Promise<Supplier[] | null> {
  try {
    let query = client.from('suppliers').select('*');
    if (storeId) query = query.eq('store_id', storeId);
    const { data, error } = await query;
    if (error || !data) return null;
    return data.map((raw: Record<string, unknown>) => ({
      id: String(raw.id || ''),
      name: String(raw.name || ''),
      contact: String(raw.contact || ''),
      address: String(raw.address || '')
    }));
  } catch (err) {
    console.warn('Error fetchRemoteSuppliers:', err);
    return null;
  }
}

// ----------------------------------------------------------------------------
// OFFLINE / FAILED PUSH RETRY QUEUE
// ----------------------------------------------------------------------------
export function getPendingSyncQueue(): PendingSyncOperation[] {
  return DB.get<PendingSyncOperation[]>(PENDING_SYNC_QUEUE_KEY, []);
}

export function enqueuePendingSync(type: PendingSyncOperation['type'], payload: unknown): void {
  const queue = getPendingSyncQueue();
  const id = `${type}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
  // Keep queue bounded cleanly to last 300 ops
  const next = [...queue, { id, type, payload, createdAt: new Date().toISOString(), attempts: 1 }].slice(-300);
  DB.set(PENDING_SYNC_QUEUE_KEY, next);
}

export function getPendingEntityIds(): {
  productIds: Set<string>;
  transactionIds: Set<string>;
  purchaseIds: Set<string>;
  supplierIds: Set<string>;
  expenseIds: Set<string>;
  stockOutIds: Set<string>;
  usernames: Set<string>;
} {
  const queue = getPendingSyncQueue();
  const productIds = new Set<string>();
  const transactionIds = new Set<string>();
  const purchaseIds = new Set<string>();
  const supplierIds = new Set<string>();
  const expenseIds = new Set<string>();
  const stockOutIds = new Set<string>();
  const usernames = new Set<string>();

  queue.forEach((op) => {
    const p = op.payload as Record<string, unknown> | undefined;
    if (!p) return;
    if (op.type === 'upsert_product' && p.id) productIds.add(String(p.id));
    if (op.type === 'insert_transaction' && (p.trx as Record<string, unknown>)?.id) {
      transactionIds.add(String((p.trx as Record<string, unknown>).id));
    }
    if (op.type === 'update_transaction' && p.id) transactionIds.add(String(p.id));
    if (op.type === 'upsert_purchase' && p.id) purchaseIds.add(String(p.id));
    if (op.type === 'upsert_supplier' && p.id) supplierIds.add(String(p.id));
    if (op.type === 'upsert_expense' && p.id) expenseIds.add(String(p.id));
    if (op.type === 'upsert_stock_out' && p.id) stockOutIds.add(String(p.id));
    if (op.type === 'upsert_user' && p.username) usernames.add(String(p.username).toLowerCase());
  });

  return { productIds, transactionIds, purchaseIds, supplierIds, expenseIds, stockOutIds, usernames };
}

export async function flushPendingSyncQueue(
  client: SupabaseClient,
  device: DeviceConfig,
  storeId?: string,
  cashierId?: string
): Promise<{ flushed: number; remaining: number }> {
  const queue = getPendingSyncQueue();
  if (queue.length === 0) return { flushed: 0, remaining: 0 };

  const remainingOps: PendingSyncOperation[] = [];
  let flushed = 0;

  for (const op of queue) {
    let ok = false;
    try {
      switch (op.type) {
        case 'upsert_product':
          ok = await pushProductToSupabase(client, op.payload as Product, storeId);
          break;
        case 'delete_product':
          ok = await deleteProductFromSupabase(client, String(op.payload), storeId);
          break;
        case 'insert_transaction': {
          const data = op.payload as { trx: Transaction; device?: DeviceConfig };
          ok = await pushTransactionToSupabase(client, data.trx, data.device || device, storeId, cashierId);
          break;
        }
        case 'update_transaction':
          ok = await updateTransactionInSupabase(client, op.payload as Transaction, storeId);
          break;
        case 'delete_transaction':
          ok = await deleteTransactionFromSupabase(client, String(op.payload), storeId);
          break;
        case 'stock_deduction':
          ok = await pushStockDeductionsToSupabase(
            client,
            op.payload as { id: string; newStock: number; deltaQty?: number }[],
            storeId
          );
          break;
        case 'upsert_purchase':
          ok = await pushPurchaseToSupabase(client, op.payload as Purchase, storeId);
          break;
        case 'delete_purchase':
          ok = await deletePurchaseFromSupabase(client, String(op.payload), storeId);
          break;
        case 'upsert_supplier':
          ok = await pushSupplierToSupabase(client, op.payload as Supplier, storeId);
          break;
        case 'delete_supplier':
          ok = await deleteSupplierFromSupabase(client, String(op.payload), storeId);
          break;
        case 'upsert_user':
          ok = await pushUserToSupabase(client, op.payload as User, storeId);
          break;
        case 'delete_user':
          ok = await deleteUserFromSupabase(client, String(op.payload), storeId);
          break;
        case 'upsert_store_settings':
          ok = await pushStoreSettingsToSupabase(client, op.payload as Branding, undefined, storeId);
          break;
        case 'upsert_expense':
          ok = await pushExpenseToSupabase(client, op.payload as Expense, storeId, cashierId);
          break;
        case 'delete_expense':
          ok = await deleteExpenseFromSupabase(client, String(op.payload), storeId);
          break;
        case 'upsert_stock_out':
          ok = await pushStockOutToSupabase(client, op.payload as StockOut, storeId, cashierId);
          break;
        case 'delete_stock_out':
          ok = await deleteStockOutFromSupabase(client, String(op.payload), storeId);
          break;
        case 'upsert_opening_balance': {
          const ob = op.payload as { year: string; amount: number };
          ok = await pushOpeningBalanceToSupabase(client, ob.year, ob.amount, storeId);
          break;
        }
      }
    } catch {
      ok = false;
    }

    if (ok) {
      flushed++;
    } else if ((op.attempts || 1) < 20) {
      remainingOps.push({ ...op, attempts: (op.attempts || 1) + 1 });
    }
  }

  DB.set(PENDING_SYNC_QUEUE_KEY, remainingOps);
  return { flushed, remaining: remainingOps.length };
}

// ----------------------------------------------------------------------------
// CONNECTION DIAGNOSTICS & TEST
// ----------------------------------------------------------------------------
export async function testSupabaseConnection(
  client: SupabaseClient
): Promise<{
  ok: boolean;
  message: string;
  tables: {
    products: boolean;
    app_users: boolean;
    store_settings: boolean;
    transactions: boolean;
  };
}> {
  const result = {
    ok: false,
    message: '',
    tables: {
      products: false,
      app_users: false,
      store_settings: false,
      transactions: false
    }
  };

  try {
    const { error: pErr } = await client.from('products').select('id').limit(1);
    result.tables.products = !pErr;

    const { error: uErr } = await client.from('app_users').select('username').limit(1);
    result.tables.app_users = !uErr;

    const { error: sErr } = await client.from('store_settings').select('id').limit(1);
    result.tables.store_settings = !sErr;

    const { error: tErr } = await client.from('transactions').select('id').limit(1);
    result.tables.transactions = !tErr;

    if (result.tables.products && result.tables.app_users && result.tables.store_settings) {
      result.ok = true;
      result.message = 'Semua tabel cloud terhubung sempurna!';
    } else if (result.tables.products) {
      result.ok = true;
      result.message =
        'Terhubung ke database, namun beberapa tabel (app_users/store_settings) belum ada. Jalankan skrip SQL di menu Panduan Supabase.';
    } else {
      result.ok = false;
      result.message = pErr?.message || 'Gagal membaca tabel dari Supabase. Cek URL dan Anon Key Anda.';
    }
  } catch (err) {
    result.ok = false;
    result.message = err instanceof Error ? err.message : 'Koneksi gagal ke Supabase.';
  }

  return result;
}

// ----------------------------------------------------------------------------
// BATCH PRODUCTS PUSH
// ----------------------------------------------------------------------------
export async function batchPushProductsToSupabase(
  client: SupabaseClient,
  products: Product[],
  storeId?: string
): Promise<number> {
  const res = await pushBatchProductsToSupabase(client, products, storeId);
  return res.count;
}

// ----------------------------------------------------------------------------
// UPLOAD ALL LOCAL DATA (LOCAL -> SUPABASE CLOUD)
// ----------------------------------------------------------------------------
export async function uploadAllLocalDataToSupabase(
  client: SupabaseClient,
  data: {
    branding: Branding;
    printerConfig: PrinterConfig;
    users: User[];
    products: Product[];
    suppliers: Supplier[];
    purchases?: Purchase[];
    expenses?: Expense[];
    stockOuts?: StockOut[];
    openingBalances?: Record<string, number>;
  },
  storeId?: string,
  cashierId?: string
): Promise<{
  success: boolean;
  storeSettingsOk: boolean;
  usersUploaded: number;
  productsUploaded: number;
  suppliersUploaded: number;
  purchasesUploaded: number;
  expensesUploaded: number;
  stockOutsUploaded: number;
  message: string;
}> {
  const result = {
    success: false,
    storeSettingsOk: false,
    usersUploaded: 0,
    productsUploaded: 0,
    suppliersUploaded: 0,
    purchasesUploaded: 0,
    expensesUploaded: 0,
    stockOutsUploaded: 0,
    message: ''
  };

  try {
    result.storeSettingsOk = await pushStoreSettingsToSupabase(client, data.branding, data.printerConfig, storeId);

    for (const u of data.users) {
      const ok = await pushUserToSupabase(client, u, storeId);
      if (ok) result.usersUploaded++;
    }

    result.productsUploaded = await batchPushProductsToSupabase(client, data.products, storeId);

    for (const s of data.suppliers) {
      const ok = await pushSupplierToSupabase(client, s, storeId);
      if (ok) result.suppliersUploaded++;
    }

    if (data.purchases && data.purchases.length > 0) {
      for (const p of data.purchases) {
        const ok = await pushPurchaseToSupabase(client, p, storeId);
        if (ok) result.purchasesUploaded++;
      }
    }

    if (data.expenses && data.expenses.length > 0) {
      for (const e of data.expenses) {
        const ok = await pushExpenseToSupabase(client, e, storeId, cashierId);
        if (ok) result.expensesUploaded++;
      }
    }

    if (data.stockOuts && data.stockOuts.length > 0) {
      for (const so of data.stockOuts) {
        const ok = await pushStockOutToSupabase(client, so, storeId, cashierId);
        if (ok) result.stockOutsUploaded++;
      }
    }

    if (data.openingBalances) {
      for (const [yr, amt] of Object.entries(data.openingBalances)) {
        await pushOpeningBalanceToSupabase(client, yr, amt, storeId);
      }
    }

    result.success =
      result.storeSettingsOk ||
      result.productsUploaded > 0 ||
      result.usersUploaded > 0 ||
      result.purchasesUploaded > 0 ||
      result.expensesUploaded > 0 ||
      result.stockOutsUploaded > 0;
    result.message = `Berhasil mengunggah ${result.productsUploaded} produk, ${result.purchasesUploaded} nota restok, ${result.expensesUploaded} biaya, ${result.stockOutsUploaded} barang keluar, ${result.usersUploaded} akun pengguna, dan identitas toko ke Cloud!`;
  } catch (err) {
    result.message = err instanceof Error ? err.message : 'Gagal mengunggah data ke Cloud';
  }

  return result;
}

// ----------------------------------------------------------------------------
// QUICK PAIRING & CODE HELPERS (1-Click Connect Link & Code)
// ----------------------------------------------------------------------------
export function generatePairingCode(url: string, anonKey: string): string {
  try {
    const payload = JSON.stringify({ u: url.trim(), k: anonKey.trim() });
    return btoa(payload);
  } catch {
    return '';
  }
}

export function generateQuickConnectLink(url: string, anonKey: string): string {
  try {
    const code = generatePairingCode(url, anonKey);
    const origin = window.location.origin + window.location.pathname;
    return `${origin}?connect=${encodeURIComponent(code)}`;
  } catch {
    return '';
  }
}

export function parseQuickConnectString(input?: string): { url: string; anonKey: string } | null {
  try {
    const target = input ? input.trim() : window.location.search + window.location.hash;
    if (!target) return null;

    const validatePair = (u?: unknown, k?: unknown) => {
      if (!u || !k) return null;
      const validUrl = cleanAndValidateSupabaseUrl(String(u));
      const validKey = String(k).trim();
      if (validUrl && validKey) {
        return { url: validUrl, anonKey: validKey };
      }
      return null;
    };

    if (target.startsWith('{') && target.endsWith('}')) {
      const obj = JSON.parse(target);
      const res = validatePair(obj.u || obj.url, obj.k || obj.anonKey);
      if (res) return res;
    }

    if (target.includes('connect=')) {
      const match = target.match(/connect=([^&#\s]+)/);
      if (match && match[1]) {
        const rawCode = decodeURIComponent(match[1]);
        const jsonStr = atob(rawCode);
        const obj = JSON.parse(jsonStr);
        const res = validatePair(obj.u || obj.url, obj.k || obj.anonKey);
        if (res) return res;
      }
    }

    if (target.includes('sb_url=') && target.includes('sb_key=')) {
      const urlMatch = target.match(/sb_url=([^&#\s]+)/);
      const keyMatch = target.match(/sb_key=([^&#\s]+)/);
      if (urlMatch && keyMatch) {
        const res = validatePair(decodeURIComponent(urlMatch[1]), decodeURIComponent(keyMatch[1]));
        if (res) return res;
      }
    }

    if (/^[A-Za-z0-9+/=]+$/.test(target) && target.length > 20) {
      try {
        const jsonStr = atob(target);
        const obj = JSON.parse(jsonStr);
        const res = validatePair(obj.u || obj.url, obj.k || obj.anonKey);
        if (res) return res;
      } catch {
        // Not a base64 json
      }
    }
  } catch (err) {
    console.warn('parseQuickConnectString error:', err);
  }
  return null;
}

export const parseQuickConnectHash = parseQuickConnectString;
