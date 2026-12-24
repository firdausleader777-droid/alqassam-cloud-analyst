import { useState, useEffect, useRef, useMemo } from 'react';
import {
  Product,
  Transaction,
  Purchase,
  Supplier,
  User,
  Branding,
  PrinterConfig,
  DeviceConfig,
  SupabaseConfig,
  StockOut,
  Expense,
  BackupPayload,
  PurchaseOrderItem,
  PurchaseOrderSheet
} from './types';
import {
  DEFAULT_PRODUCTS,
  DEFAULT_SUPPLIERS,
  DEFAULT_USERS,
  DEFAULT_BRANDING,
  DEFAULT_PRINTER,
  DEFAULT_DEVICE,
  ALL_MENU_IDS,
  CASHIER_DEFAULT_MENU_IDS
} from './data/defaultData';
import { DB, getLocalDateKey } from './utils/storage';
import {
  saveProductBatchesCache,
  getProductBatchesCache,
  normalizeBatchesForProduct,
  reconcileRemoteProductWithLocalBatches,
  consumeFifoFromProduct,
  restoreFifoToProduct,
  applyManualStockAndCostEdit
} from './utils/fifoCost';
import {
  getSupabaseClient,
  cleanAndValidateSupabaseUrl,
  subscribeStoreRealtime,
  pushTransactionToSupabase,
  pushStockDeductionsToSupabase,
  pushProductToSupabase,
  deleteProductFromSupabase,
  pushBatchProductsToSupabase,
  batchPushProductsToSupabase,
  fetchRemoteProducts,
  fetchRemoteTransactions,
  fetchRemoteTransactionsBounded,
  fetchRemoteStoreSettings,
  pushStoreSettingsToSupabase,
  fetchRemoteUsers,
  pushUserToSupabase,
  deleteUserFromSupabase,
  fetchRemoteSuppliers,
  pushSupplierToSupabase,
  deleteSupplierFromSupabase,
  pushPurchaseToSupabase,
  deletePurchaseFromSupabase,
  fetchRemotePurchases,
  pushExpenseToSupabase,
  deleteExpenseFromSupabase,
  fetchRemoteExpenses,
  pushStockOutToSupabase,
  deleteStockOutFromSupabase,
  fetchRemoteStockOuts,
  pushOpeningBalanceToSupabase,
  fetchRemoteOpeningBalances,
  enqueuePendingSync,
  flushPendingSyncQueue,
  getPendingEntityIds,
  parseQuickConnectString,
  updateTransactionInSupabase,
  deleteTransactionFromSupabase
} from './utils/supabaseSync';
import { dispatchPrintTransaction } from './utils/printerManager';

// Views & Components
import { DashboardView } from './components/DashboardView';
import { PosView } from './components/PosView';
import { ProductManagement } from './components/ProductManagement';
import { PurchasesView } from './components/PurchasesView';
import { StockOutView } from './components/StockOutView';
import { ExpensesView } from './components/ExpensesView';
import { ReportsView } from './components/ReportsView';
import { YearlyModalView } from './components/YearlyModalView';
import { SuppliersView } from './components/SuppliersView';
import { ImportExportView } from './components/ImportExportView';
import { AiInsightView } from './components/AiInsightView';
import { SupabaseGuideView } from './components/SupabaseGuideView';
import { PrinterSettingsView } from './components/PrinterSettingsView';
import { StoreSettingsView } from './components/StoreSettingsView';
import { UsersView } from './components/UsersView';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { ThermalReceipt } from './components/ThermalReceipt';
import { MultiDeviceModal } from './components/MultiDeviceModal';
import { A4GroceryInvoice } from './components/A4GroceryInvoice';
import { EditTransactionModal } from './components/EditTransactionModal';
import { StoreProvider, useStore } from './contexts/StoreContext';
import { StoreOnboarding } from './components/StoreOnboarding';
import { LicenseGuard } from './components/LicenseGuard';
import { CashierManagement } from './components/CashierManagement';
import { SuperAdminView } from './components/SuperAdminView';
import { PricingView } from './components/PricingView';
import { SAAS_CONFIG } from './config/saasConfig';

import {
  LayoutDashboard,
  ReceiptText,
  Package,
  ShoppingCart,
  PackageMinus,
  Wallet,
  TrendingUp,
  Coins,
  Truck,
  FileSpreadsheet,
  Sparkles,
  Database,
  Printer,
  Settings,
  Users,
  LogOut,
  Menu,
  X,
  Lock,
  User as UserIcon,
  Wifi,
  WifiOff,
  AlertTriangle,
  Monitor,
  Tablet,
  Smartphone,
  Cpu,
  Camera,
  ExternalLink,
  FileText,
  Check,
  ShieldCheck,
  Store,
  Crown
} from 'lucide-react';

function getInitialSupabaseConfig(): SupabaseConfig {
  // Di mode komersial SaaS, selalu utamakan kredensial env produksi agar pembeli tidak mengatur URL/Key manual
  if (SAAS_CONFIG.isSaasMode && SAAS_CONFIG.hasEnvSupabase) {
    return {
      url: SAAS_CONFIG.supabaseUrl,
      anonKey: SAAS_CONFIG.supabaseAnonKey,
      connected: true
    };
  }
  const saved = DB.get<SupabaseConfig>('supabaseConfig', { url: '', anonKey: '', connected: false });
  const validSavedUrl = cleanAndValidateSupabaseUrl(saved.url);
  if (validSavedUrl && saved.anonKey) {
    return {
      ...saved,
      url: validSavedUrl,
      connected: Boolean(saved.connected)
    };
  }
  if (SAAS_CONFIG.hasEnvSupabase) {
    return {
      url: SAAS_CONFIG.supabaseUrl,
      anonKey: SAAS_CONFIG.supabaseAnonKey,
      connected: true
    };
  }
  if (saved.url && !validSavedUrl) {
    const sanitized = { ...saved, url: '', connected: false };
    DB.set('supabaseConfig', sanitized);
    return sanitized;
  }
  return { url: '', anonKey: '', connected: false };
}

export default function App() {
  const [supabaseConfig, setSupabaseConfig] = useState<SupabaseConfig>(getInitialSupabaseConfig);

  useEffect(() => {
    const handleCheckQuickConnect = () => {
      const quick = parseQuickConnectString();
      if (quick && quick.url && quick.anonKey) {
        const updatedCfg: SupabaseConfig = {
          url: quick.url,
          anonKey: quick.anonKey,
          connected: true
        };
        setSupabaseConfig(updatedCfg);
        DB.set('supabaseConfig', updatedCfg);
        const cleanPath = window.location.pathname;
        window.history.replaceState(null, '', cleanPath);
      }
    };

    handleCheckQuickConnect();
    window.addEventListener('hashchange', handleCheckQuickConnect);
    window.addEventListener('popstate', handleCheckQuickConnect);
    return () => {
      window.removeEventListener('hashchange', handleCheckQuickConnect);
      window.removeEventListener('popstate', handleCheckQuickConnect);
    };
  }, []);

  const handleSaveSupabaseConfig = (cfg: SupabaseConfig) => {
    setSupabaseConfig(cfg);
    DB.set('supabaseConfig', cfg);
  };

  const liveSupabaseClient = useMemo(() => {
    const validUrl = cleanAndValidateSupabaseUrl(supabaseConfig.url);
    if (validUrl && supabaseConfig.anonKey && supabaseConfig.connected) {
      return getSupabaseClient(validUrl, supabaseConfig.anonKey);
    }
    const envUrl = cleanAndValidateSupabaseUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined);
    const envKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
    if (envUrl && envKey) {
      return getSupabaseClient(envUrl, envKey);
    }
    return null;
  }, [supabaseConfig.url, supabaseConfig.anonKey, supabaseConfig.connected]);

  return (
    <StoreProvider supabaseClient={liveSupabaseClient}>
      <PosWorkspace
        supabaseConfig={supabaseConfig}
        onSaveSupabaseConfig={handleSaveSupabaseConfig}
      />
    </StoreProvider>
  );
}

interface PosWorkspaceProps {
  supabaseConfig: SupabaseConfig;
  onSaveSupabaseConfig: (cfg: SupabaseConfig) => void;
}

function PosWorkspace({ supabaseConfig, onSaveSupabaseConfig }: PosWorkspaceProps) {
  const {
    supabase: storeSupabase,
    user: authUser,
    loading: storeLoading,
    memberships,
    activeStoreId,
    currentStore,
    currentMember,
    userRole,
    isSuperAdmin,
    isStoreLicensed,
    logout: storeLogout,
    signInWithEmail,
    signUpWithEmail
  } = useStore();

  const effectiveStoreId = activeStoreId || undefined;
  const effectiveCashierId = authUser?.id || undefined;
  // Database States
  const [products, setProducts] = useState<Product[]>(() => {
    const saved = DB.get<Product[]>('products', DEFAULT_PRODUCTS);
    const batchCache = getProductBatchesCache();
    return saved.map((p) => {
      const withMin = {
        ...p,
        minStock: p.minStock !== undefined ? p.minStock : 5,
        costBatches: p.costBatches && p.costBatches.length > 0 ? p.costBatches : batchCache[p.id]
      };
      const normalized = normalizeBatchesForProduct(withMin);
      return {
        ...withMin,
        costBatches: normalized,
        buy: normalized.length > 0 ? normalized[0].unitCost : withMin.buy
      };
    });
  });

  const [transactions, setTransactions] = useState<Transaction[]>(() =>
    DB.get<Transaction[]>('transactions', [])
  );

  const [purchases, setPurchases] = useState<Purchase[]>(() =>
    DB.get<Purchase[]>('purchases', [])
  );

  const [stockOuts, setStockOuts] = useState<StockOut[]>(() =>
    DB.get<StockOut[]>('stockOuts', [])
  );

  const [expenses, setExpenses] = useState<Expense[]>(() =>
    DB.get<Expense[]>('expenses', [])
  );

  const [suppliers, setSuppliers] = useState<Supplier[]>(() =>
    DB.get<Supplier[]>('suppliers', DEFAULT_SUPPLIERS)
  );

  const [users, setUsers] = useState<User[]>(() => {
    const saved = DB.get<User[]>('users', DEFAULT_USERS);
    return saved.map((u) => ({
      ...u,
      permissions:
        u.permissions && u.permissions.length > 0
          ? u.permissions
          : u.role === 'admin'
          ? ALL_MENU_IDS
          : CASHIER_DEFAULT_MENU_IDS
    }));
  });

  const [branding, setBranding] = useState<Branding>(() =>
    DB.get<Branding>('branding', DEFAULT_BRANDING)
  );

  const [printerConfig, setPrinterConfig] = useState<PrinterConfig>(() =>
    DB.get<PrinterConfig>('printerConfig', DEFAULT_PRINTER)
  );

  const [openingBalances, setOpeningBalances] = useState<Record<string, number>>(() =>
    DB.get<Record<string, number>>('openingBalances', {})
  );

  // Multi-Device & Supabase States
  const [currentDevice, setCurrentDevice] = useState<DeviceConfig>(() =>
    DB.get<DeviceConfig>('currentDevice', DEFAULT_DEVICE)
  );
  const [isDeviceModalOpen, setIsDeviceModalOpen] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    'connected' | 'connecting' | 'disconnected' | 'offline' | 'error'
  >(supabaseConfig.connected ? 'connecting' : 'offline');
  const [cloudSyncMsg, setCloudSyncMsg] = useState('');
  const [realtimeNotification, setRealtimeNotification] = useState<string | null>(null);

  // App Session States
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const sess = DB.get<User | null>('session', null);
    if (!sess) return null;
    return {
      ...sess,
      permissions:
        sess.permissions && sess.permissions.length > 0
          ? sess.permissions
          : sess.role === 'admin'
          ? ALL_MENU_IDS
          : CASHIER_DEFAULT_MENU_IDS
    };
  });
  const [loginUsername, setLoginUsername] = useState('admin');
  const [loginPassword, setLoginPassword] = useState('admin123');
  const [loginError, setLoginError] = useState('');

  const [currentPage, setCurrentPage] = useState<string>('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  // Scanner & Receipt States
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<'cart' | 'barcode' | 'purchase'>('cart');
  const [scannerResult, setScannerResult] = useState<string | null>(null);
  const [currentReceipt, setCurrentReceipt] = useState<Transaction | null>(null);
  const [autoTriggerPrint, setAutoTriggerPrint] = useState(false);
  const [selectedA4Invoice, setSelectedA4Invoice] = useState<Transaction | null>(null);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [purchasesActiveTab, setPurchasesActiveTab] = useState<'history' | 'sheet'>('history');
  const [purchaseOrderSheet, setPurchaseOrderSheet] = useState<PurchaseOrderSheet>(() => {
    const today = getLocalDateKey();
    const fallback: PurchaseOrderSheet = {
      poNumber: `PO-${today.replace(/-/g, '')}-01`,
      date: today,
      supplierId: '',
      note: '',
      items: [],
      updatedAt: new Date().toISOString()
    };
    const saved = DB.get<PurchaseOrderSheet>('purchaseOrderSheet', fallback);
    if (!saved || !Array.isArray(saved.items)) return fallback;
    return saved;
  });

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginQuickPaste, setLoginQuickPaste] = useState('');
  const [loginQuickPasteMsg, setLoginQuickPasteMsg] = useState('');
  const [loginMode, setLoginMode] = useState<'saas_login' | 'saas_register' | 'local'>(() =>
    SAAS_CONFIG.isSaasMode || supabaseConfig.connected || Boolean(storeSupabase)
      ? 'saas_login'
      : 'local'
  );
  const [saasEmail, setSaasEmail] = useState('');
  const [saasPassword, setSaasPassword] = useState('');
  const [saasFullName, setSaasFullName] = useState('');
  const [saasNotice, setSaasNotice] = useState('');
  const [showPricingPage, setShowPricingPage] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = window.location.pathname.toLowerCase();
    return p === '/pricing' || p === '/harga';
  });

  useEffect(() => {
    const onPopState = () => {
      const p = window.location.pathname.toLowerCase();
      setShowPricingPage(p === '/pricing' || p === '/harga');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openPricingPage = () => {
    setShowPricingPage(true);
    if (typeof window !== 'undefined') {
      const p = window.location.pathname.toLowerCase();
      if (p !== '/pricing' && p !== '/harga') {
        window.history.pushState({}, '', '/pricing');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const closePricingPage = (nextMode?: 'saas_login' | 'saas_register') => {
    setShowPricingPage(false);
    if (nextMode) {
      setLoginMode(nextMode);
      setLoginError('');
      setSaasNotice('');
    }
    if (typeof window !== 'undefined') {
      const p = window.location.pathname.toLowerCase();
      if (p === '/pricing' || p === '/harga') {
        window.history.pushState({}, '', '/');
      }
    }
  };

  // Derive authenticated session user seamlessly for SaaS Auth OR Local mode
  const activeSessionUser: User | null = useMemo(() => {
    if (authUser && currentStore && currentMember) {
      const mappedRole: 'admin' | 'kasir' =
        userRole === 'cashier' ? 'kasir' : 'admin';
      const basePerms =
        mappedRole === 'admin'
          ? [...ALL_MENU_IDS.filter((id) => (SAAS_CONFIG.isSaasMode && !isSuperAdmin ? id !== 'cloud' : true)), 'cashiers']
          : CASHIER_DEFAULT_MENU_IDS;
      return {
        username: authUser.email || currentMember.user_id,
        password: '',
        name: currentMember.full_name || authUser.email || 'Pengguna',
        role: mappedRole,
        permissions: isSuperAdmin ? [...basePerms, 'super_admin'] : basePerms
      };
    }
    if (authUser && isSuperAdmin) {
      return {
        username: authUser.email || authUser.id,
        password: '',
        name: (authUser.user_metadata?.full_name as string | undefined) || authUser.email || 'Super Admin',
        role: 'admin',
        permissions: ['super_admin']
      };
    }
    return SAAS_CONFIG.isSaasMode ? null : currentUser;
  }, [authUser, currentStore, currentMember, userRole, isSuperAdmin, currentUser]);

  // Real-time Today Transaction Counter (Local Timezone)
  const todayDateStr = getLocalDateKey();
  const todayTransactionsCount = useMemo(() => {
    return transactions.filter((t) => getLocalDateKey(t.date) === todayDateStr).length;
  }, [transactions, todayDateStr]);

  const syncInFlightRef = useRef(false);
  const lastSyncAttemptAtRef = useRef<number>(0);
  const prevStoreIdRef = useRef<string | null>(null);

  // Reset tenant caches cleanly when switching branches/stores
  useEffect(() => {
    if (!activeStoreId) {
      prevStoreIdRef.current = null;
      return;
    }

    if (prevStoreIdRef.current && prevStoreIdRef.current !== activeStoreId) {
      DB.remove('last_product_sync_time');
      DB.remove('last_transaction_sync_time');
      DB.remove('last_purchase_sync_time');
      DB.remove('last_expense_sync_time');
      DB.remove('last_stock_out_sync_time');
      DB.remove('has_seeded_cloud_products');

      setProducts([]);
      DB.set('products', []);
      setTransactions([]);
      DB.set('transactions', []);
      setPurchases([]);
      DB.set('purchases', []);
      setStockOuts([]);
      DB.set('stockOuts', []);
      setExpenses([]);
      DB.set('expenses', []);
      setOpeningBalances({});
      DB.set('openingBalances', {});
    }

    prevStoreIdRef.current = activeStoreId;
  }, [activeStoreId]);

  // Keep store name synced with active SaaS store
  useEffect(() => {
    if (currentStore && currentStore.name) {
      setBranding((prev) => {
        if (prev.storeName === currentStore.name) return prev;
        const next = { ...prev, storeName: currentStore.name };
        DB.set('branding', next);
        return next;
      });
    }
  }, [currentStore?.id, currentStore?.name]);

  // Listen to Online/Offline & flush pending sync queue when back online
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      const validUrl = cleanAndValidateSupabaseUrl(supabaseConfig.url);
      if (validUrl && supabaseConfig.anonKey && supabaseConfig.connected) {
        const client = getSupabaseClient(validUrl, supabaseConfig.anonKey);
        if (client && (!authUser || activeStoreId)) {
          const hasInitialSync = Boolean(DB.get<string>('last_transaction_sync_time', ''));
          syncAllDataFromCloud(client, hasInitialSync, activeStoreId || undefined);
        }
      }
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [supabaseConfig.url, supabaseConfig.anonKey, supabaseConfig.connected, activeStoreId, authUser]);

  // Show notification when quick-connected via URL
  useEffect(() => {
    if (supabaseConfig.connected && (window.location.search.includes('connect=') || window.location.hash.includes('connect='))) {
      setRealtimeNotification('✅ Berhasil terhubung ke database cloud toko!');
      setTimeout(() => setRealtimeNotification(null), 4000);
    }
  }, [supabaseConfig.connected]);

  // Always keep currentUser permissions in real-time sync with the users state
  useEffect(() => {
    if (currentUser) {
      const liveUser = users.find(
        (u) => u.username.toLowerCase() === currentUser.username.toLowerCase()
      );
      if (liveUser) {
        const livePerms =
          liveUser.permissions && liveUser.permissions.length > 0
            ? liveUser.permissions
            : liveUser.role === 'admin'
            ? ALL_MENU_IDS
            : CASHIER_DEFAULT_MENU_IDS;
        const currPerms = currentUser.permissions || [];
        if (
          liveUser.name !== currentUser.name ||
          liveUser.role !== currentUser.role ||
          JSON.stringify(livePerms) !== JSON.stringify(currPerms)
        ) {
          const syncedUser: User = {
            ...currentUser,
            name: liveUser.name,
            role: liveUser.role,
            permissions: livePerms
          };
          setCurrentUser(syncedUser);
          DB.set('session', syncedUser);
        }
      }
    }
  }, [users, currentUser]);

  // Full / Delta Cloud Sync function with Per-Table Timestamp Cursors, Offline Queue Flush & Bounded Initial Load
  const syncAllDataFromCloud = async (
    client: any,
    isBackground: boolean = false,
    storeIdOverride?: string
  ) => {
    const targetStoreId = storeIdOverride ?? effectiveStoreId;
    if (authUser && !targetStoreId) return;
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    lastSyncAttemptAtRef.current = Date.now();
    const syncStartedIso = new Date().toISOString();

    try {
      if (!isBackground) {
        setCloudSyncStatus('connecting');
        setCloudSyncMsg('Menyinkronkan data toko (Cloud Sync)...');
      }

      // 0. Flush any pending offline mutations BEFORE pulling from cloud
      await flushPendingSyncQueue(client, currentDevice, targetStoreId, effectiveCashierId);
      const pendingIds = getPendingEntityIds();

      // 1. Products with Server-Timestamp Delta Sync (60s safety overlap handled in fetchRemoteProducts)
      const lastProductSync = isBackground ? DB.get<string>('last_product_sync_time', '') : '';
      const remoteProds = await fetchRemoteProducts(client, lastProductSync || undefined, targetStoreId);
      const currentLocalProds = DB.get<Product[]>('products', products);

      const getMaxUpdatedAt = (list: Product[]) => {
        let maxIso = '';
        let maxMs = 0;
        list.forEach((item) => {
          if (item.updated_at) {
            const ms = Date.parse(item.updated_at);
            if (!Number.isNaN(ms) && ms > maxMs) {
              maxMs = ms;
              maxIso = item.updated_at;
            }
          }
        });
        return maxIso || syncStartedIso;
      };

      if (remoteProds !== null) {
        const batchCache = getProductBatchesCache();
        const localProdMap = new Map<string, Product>();
        currentLocalProds.forEach((lp) => localProdMap.set(lp.id, lp));

        if (!authUser && !lastProductSync && remoteProds.length === 0 && currentLocalProds.length > 0 && !DB.get<boolean>('has_seeded_cloud_products', false)) {
          // Initial setup (single-tenant legacy): remote has 0 products, seed local products to Supabase
          await batchPushProductsToSupabase(client, currentLocalProds, targetStoreId);
          DB.set('has_seeded_cloud_products', true);
          DB.set('last_product_sync_time', syncStartedIso);
        } else if (!isBackground && !lastProductSync) {
          // Authoritative full pull: reconcile deleted products from other devices (preserving pending offline writes & FIFO batches)
          const remoteMap = new Map<string, Product>();
          remoteProds.forEach((rp) => {
            const localMatch = localProdMap.get(rp.id);
            const reconciled = reconcileRemoteProductWithLocalBatches(
              rp,
              localMatch?.costBatches || batchCache[rp.id]
            );
            remoteMap.set(rp.id, reconciled);
          });
          currentLocalProds.forEach((lp) => {
            if (!remoteMap.has(lp.id) && pendingIds.productIds.has(lp.id)) {
              remoteMap.set(lp.id, lp);
            }
          });
          const merged = Array.from(remoteMap.values());
          setProducts(merged);
          DB.set('products', merged);
          saveProductBatchesCache(merged);
          DB.set('has_seeded_cloud_products', true);
          DB.set('last_product_sync_time', remoteProds.length > 0 ? getMaxUpdatedAt(remoteProds) : syncStartedIso);
        } else if (remoteProds.length > 0) {
          // Incremental delta merge preserving FIFO batches
          const prodMap = new Map<string, Product>();
          currentLocalProds.forEach((p) => prodMap.set(p.id, p));
          remoteProds.forEach((rp) => {
            const existing = prodMap.get(rp.id);
            const mergedBase = { ...existing, ...rp };
            const reconciled = reconcileRemoteProductWithLocalBatches(
              mergedBase,
              existing?.costBatches || batchCache[rp.id]
            );
            prodMap.set(rp.id, reconciled);
          });
          const merged = Array.from(prodMap.values());
          setProducts(merged);
          DB.set('products', merged);
          saveProductBatchesCache(merged);
          DB.set('last_product_sync_time', getMaxUpdatedAt(remoteProds));
        } else {
          DB.set('last_product_sync_time', syncStartedIso);
        }
      }

      // 2. Transactions Sync (Bounded to 300 latest on initial/manual pull; true delta in background)
      const INITIAL_TRX_LIMIT = 300;
      const lastTrxSync = isBackground ? DB.get<string>('last_transaction_sync_time', '') : '';
      const remoteTrxs = await fetchRemoteTransactions(
        client,
        INITIAL_TRX_LIMIT,
        lastTrxSync || undefined,
        targetStoreId
      );
      const currentLocalTrxs = DB.get<Transaction[]>('transactions', transactions);
      if (remoteTrxs !== null) {
        const remoteMap = new Map<string, Transaction>();
        const localMap = new Map<string, Transaction>();
        currentLocalTrxs.forEach((t) => localMap.set(t.id, t));

        const isDeltaMode = isBackground || Boolean(lastTrxSync);
        if (isDeltaMode) {
          currentLocalTrxs.forEach((lt) => remoteMap.set(lt.id, lt));
        }

        remoteTrxs.forEach((t) => {
          const existing = localMap.get(t.id);
          if ((!t.items || t.items.length === 0) && existing?.items && existing.items.length > 0) {
            t.items = existing.items;
          }
          remoteMap.set(t.id, t);
        });

        if (!isDeltaMode) {
          const oldestRemoteMs =
            remoteTrxs.length >= INITIAL_TRX_LIMIT
              ? Math.min(...remoteTrxs.map((r) => new Date(r.date).getTime()).filter((ms) => !Number.isNaN(ms)))
              : 0;

          currentLocalTrxs.forEach((lt) => {
            if (remoteMap.has(lt.id)) return;
            if (pendingIds.transactionIds.has(lt.id)) {
              remoteMap.set(lt.id, lt);
            } else if (remoteTrxs.length >= INITIAL_TRX_LIMIT && new Date(lt.date).getTime() < oldestRemoteMs) {
              remoteMap.set(lt.id, lt);
            }
          });
        }

        if (remoteTrxs.length > 0 || !isDeltaMode) {
          const list = Array.from(remoteMap.values()).sort(
            (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
          );
          setTransactions(list);
          DB.set('transactions', list);
        }
        DB.set('last_transaction_sync_time', syncStartedIso);
      }

      // 3. Purchases Sync (Bounded 150 on initial/manual pull; true delta in background)
      const lastPurchaseSync = isBackground ? DB.get<string>('last_purchase_sync_time', '') : '';
      const remotePurchases = await fetchRemotePurchases(client, 150, lastPurchaseSync || undefined, targetStoreId);
      const currentLocalPurchases = DB.get<Purchase[]>('purchases', purchases);
      if (remotePurchases !== null) {
        const isDeltaPurchase = isBackground || Boolean(lastPurchaseSync);
        const pMap = new Map<string, Purchase>();
        if (isDeltaPurchase) {
          currentLocalPurchases.forEach((p) => pMap.set(p.id, p));
        } else {
          currentLocalPurchases.forEach((p) => {
            if (pendingIds.purchaseIds.has(p.id)) pMap.set(p.id, p);
          });
        }
        remotePurchases.forEach((p) => pMap.set(p.id, p));
        if (remotePurchases.length > 0 || !isDeltaPurchase) {
          const pList = Array.from(pMap.values()).sort(
            (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
          );
          setPurchases(pList);
          DB.set('purchases', pList);
        }
        DB.set('last_purchase_sync_time', syncStartedIso);
      }

      // 4. Expenses Sync (Delta in background, 250 cap on initial/manual pull)
      const lastExpenseSync = isBackground ? DB.get<string>('last_expense_sync_time', '') : '';
      const remoteExpenses = await fetchRemoteExpenses(client, 250, lastExpenseSync || undefined, targetStoreId);
      if (remoteExpenses !== null) {
        const isDeltaExp = isBackground || Boolean(lastExpenseSync);
        const currentLocalExpenses = DB.get<Expense[]>('expenses', expenses);
        const eMap = new Map<string, Expense>();
        if (isDeltaExp) {
          currentLocalExpenses.forEach((le) => eMap.set(le.id, le));
        } else {
          currentLocalExpenses.forEach((le) => {
            if (pendingIds.expenseIds.has(le.id)) eMap.set(le.id, le);
          });
        }
        remoteExpenses.forEach((e) => eMap.set(e.id, e));
        if (remoteExpenses.length > 0 || !isDeltaExp) {
          const eList = Array.from(eMap.values()).sort(
            (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
          );
          setExpenses(eList);
          DB.set('expenses', eList);
        }
        DB.set('last_expense_sync_time', syncStartedIso);
      }

      // 5. Stock Outs Sync (Delta in background, 250 cap on initial/manual pull)
      const lastStockOutSync = isBackground ? DB.get<string>('last_stock_out_sync_time', '') : '';
      const remoteStockOuts = await fetchRemoteStockOuts(client, 250, lastStockOutSync || undefined, targetStoreId);
      if (remoteStockOuts !== null) {
        const isDeltaSo = isBackground || Boolean(lastStockOutSync);
        const currentLocalStockOuts = DB.get<StockOut[]>('stockOuts', stockOuts);
        const soMap = new Map<string, StockOut>();
        if (isDeltaSo) {
          currentLocalStockOuts.forEach((lso) => soMap.set(lso.id, lso));
        } else {
          currentLocalStockOuts.forEach((lso) => {
            if (pendingIds.stockOutIds.has(lso.id)) soMap.set(lso.id, lso);
          });
        }
        remoteStockOuts.forEach((so) => soMap.set(so.id, so));
        if (remoteStockOuts.length > 0 || !isDeltaSo) {
          const soList = Array.from(soMap.values()).sort(
            (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
          );
          setStockOuts(soList);
          DB.set('stockOuts', soList);
        }
        DB.set('last_stock_out_sync_time', syncStartedIso);
      }

      // 6. Startup-only / Manual-only Metadata & Logos (NEVER pulled on background 30m timer or tab switches; Realtime handles live updates)
      if (!isBackground) {
        // Store Settings (Branding & Logo only; printer stays strictly in localStorage)
        const remoteSettings = await fetchRemoteStoreSettings(client, targetStoreId);
        const currentBranding = DB.get<Branding>('branding', branding);
        if (remoteSettings && (remoteSettings.branding.appLogo || remoteSettings.branding.storeLogo || remoteSettings.branding.storeName !== 'POS Al-Qassam Analyst')) {
          setBranding((prev) => {
            const merged = { ...prev, ...remoteSettings.branding };
            DB.set('branding', merged);
            return merged;
          });
        } else if (currentBranding.appLogo || currentBranding.storeLogo || currentBranding.storeName !== 'POS Al-Qassam Analyst') {
          await pushStoreSettingsToSupabase(client, currentBranding, undefined, targetStoreId);
        }

        // Users (reconcile additions, edits, permissions, and deletions)
        const remoteUsers = await fetchRemoteUsers(client, targetStoreId);
        const currentLocalUsers = DB.get<User[]>('users', users);
        if (remoteUsers !== null && remoteUsers.length > 0) {
          const mergedMap = new Map<string, User>();
          const localMap = new Map<string, User>();
          currentLocalUsers.forEach((u) => localMap.set(u.username.toLowerCase(), u));

          remoteUsers.forEach((ru) => {
            const localMatch = localMap.get(ru.username.toLowerCase());
            const permissions =
              ru.permissions && ru.permissions.length > 0
                ? ru.permissions
                : localMatch?.permissions && localMatch.permissions.length > 0
                ? localMatch.permissions
                : ru.role === 'admin'
                ? ALL_MENU_IDS
                : CASHIER_DEFAULT_MENU_IDS;
            mergedMap.set(ru.username.toLowerCase(), { ...ru, permissions });
          });

          currentLocalUsers.forEach((lu) => {
            const key = lu.username.toLowerCase();
            if (!mergedMap.has(key) && pendingIds.usernames.has(key)) {
              mergedMap.set(key, lu);
            }
          });

          const list = Array.from(mergedMap.values());
          setUsers(list);
          DB.set('users', list);
        }

        // Suppliers
        const remoteSuppliers = await fetchRemoteSuppliers(client, targetStoreId);
        if (remoteSuppliers !== null) {
          const sMap = new Map<string, Supplier>();
          remoteSuppliers.forEach((s) => sMap.set(s.id, s));
          const currentLocalSuppliers = DB.get<Supplier[]>('suppliers', suppliers);
          currentLocalSuppliers.forEach((ls) => {
            if (!sMap.has(ls.id) && pendingIds.supplierIds.has(ls.id)) {
              sMap.set(ls.id, ls);
            }
          });
          if (sMap.size > 0 || remoteSuppliers.length === 0) {
            const list = Array.from(sMap.values());
            if (list.length > 0) {
              setSuppliers(list);
              DB.set('suppliers', list);
            }
          }
        }

        // Opening Balances
        const remoteBalances = await fetchRemoteOpeningBalances(client, targetStoreId);
        if (remoteBalances !== null && Object.keys(remoteBalances).length > 0) {
          setOpeningBalances((prev) => {
            const merged = { ...prev, ...remoteBalances };
            DB.set('openingBalances', merged);
            return merged;
          });
        }
      }

      setCloudSyncStatus('connected');
      setCloudSyncMsg('Terhubung ke Realtime Cloud (Multi-Device Aktif)');
    } catch (err) {
      console.warn('Gagal sinkronisasi data cloud:', err);
      setCloudSyncStatus('error');
      setCloudSyncMsg('Gagal menyinkronkan data cloud');
    } finally {
      syncInFlightRef.current = false;
    }
  };

  // Realtime Supabase Multi-Device Synchronization
  useEffect(() => {
    const validUrl = cleanAndValidateSupabaseUrl(supabaseConfig.url);
    if (validUrl && supabaseConfig.anonKey && supabaseConfig.connected) {
      if (authUser && !activeStoreId) {
        setCloudSyncStatus('connecting');
        setCloudSyncMsg('Menunggu pemilihan toko...');
        return;
      }
      const client = getSupabaseClient(validUrl, supabaseConfig.anonKey);
      if (client) {
        // Always run a full authoritative sync on startup / credential connect / store switch so other devices never stay stale
        syncAllDataFromCloud(client, false, activeStoreId || undefined);

        const unsubscribe = subscribeStoreRealtime(client, currentDevice, {
          onProductUpdate: (updatedProd) => {
            setProducts((prev) => {
              // Match strictly by ID first; only fallback to SKU/name when ID doesn't exist
              let idx = updatedProd.id ? prev.findIndex((p) => p.id === updatedProd.id) : -1;
              if (idx < 0) {
                const cleanSku = updatedProd.sku ? updatedProd.sku.trim().toLowerCase() : '';
                const cleanName = updatedProd.name ? updatedProd.name.trim().toLowerCase() : '';
                idx = prev.findIndex(
                  (p) =>
                    (cleanSku && p.sku && p.sku.trim().toLowerCase() === cleanSku) ||
                    (cleanName && p.name && p.name.trim().toLowerCase() === cleanName)
                );
              }
              let nextList: Product[];
              const batchCache = getProductBatchesCache();
              if (idx >= 0) {
                nextList = [...prev];
                const mergedProd: Product = {
                  ...prev[idx],
                  ...updatedProd,
                  id: prev[idx].id || updatedProd.id
                };
                nextList[idx] = reconcileRemoteProductWithLocalBatches(
                  mergedProd,
                  prev[idx].costBatches || batchCache[mergedProd.id]
                );
              } else {
                nextList = [
                  ...prev,
                  reconcileRemoteProductWithLocalBatches(updatedProd, batchCache[updatedProd.id])
                ];
              }
              DB.set('products', nextList);
              saveProductBatchesCache(nextList);
              return nextList;
            });
            setRealtimeNotification(`⚡ Stok ${updatedProd.name} disinkronkan (${updatedProd.stock} pcs)`);
            setTimeout(() => setRealtimeNotification(null), 3500);
          },
          onProductDelete: (prodId) => {
            setProducts((prev) => {
              const nextList = prev.filter((p) => p.id !== prodId);
              DB.set('products', nextList);
              return nextList;
            });
          },
          onTransactionInsert: (incomingTrx) => {
            setTransactions((prev) => {
              const idx = prev.findIndex((t) => t.id === incomingTrx.id);
              let nextList: Transaction[];
              if (idx >= 0) {
                nextList = [...prev];
                const existing = prev[idx];
                nextList[idx] = {
                  ...existing,
                  ...incomingTrx,
                  items: incomingTrx.items.length > 0 ? incomingTrx.items : existing.items
                };
              } else {
                nextList = [incomingTrx, ...prev];
              }
              DB.set('transactions', nextList);
              return nextList;
            });
            setRealtimeNotification(`🛒 Transaksi dari ${incomingTrx.deviceName || incomingTrx.cashier} (Rp ${incomingTrx.total.toLocaleString('id-ID')})`);
            setTimeout(() => setRealtimeNotification(null), 3500);
          },
          onTransactionUpdate: (updatedTrx) => {
            setTransactions((prev) => {
              const idx = prev.findIndex((t) => t.id === updatedTrx.id);
              let nextList: Transaction[];
              if (idx >= 0) {
                nextList = [...prev];
                const existing = prev[idx];
                nextList[idx] = {
                  ...existing,
                  ...updatedTrx,
                  items: updatedTrx.items.length > 0 ? updatedTrx.items : existing.items
                };
              } else {
                nextList = [updatedTrx, ...prev];
              }
              DB.set('transactions', nextList);
              return nextList;
            });
            setRealtimeNotification(`✏️ Nota #${updatedTrx.id.slice(-6)} diperbarui dari perangkat lain`);
            setTimeout(() => setRealtimeNotification(null), 3500);
          },
          onTransactionDelete: (trxId) => {
            setTransactions((prev) => {
              const nextList = prev.filter((t) => t.id !== trxId);
              DB.set('transactions', nextList);
              return nextList;
            });
          },
          onTransactionItemsRefresh: (trxId, items) => {
            setTransactions((prev) => {
              const idx = prev.findIndex((t) => t.id === trxId);
              if (idx < 0) return prev;
              const nextList = [...prev];
              nextList[idx] = { ...prev[idx], items };
              DB.set('transactions', nextList);
              return nextList;
            });
          },
          onPurchaseInsert: (incomingPu) => {
            setPurchases((prev) => {
              const idx = prev.findIndex((p) => p.id === incomingPu.id);
              const nextList =
                idx >= 0
                  ? prev.map((p) => (p.id === incomingPu.id ? incomingPu : p))
                  : [incomingPu, ...prev];
              DB.set('purchases', nextList);
              return nextList;
            });
          },
          onPurchaseUpdate: (updatedPu) => {
            setPurchases((prev) => {
              const idx = prev.findIndex((p) => p.id === updatedPu.id);
              const nextList =
                idx >= 0
                  ? prev.map((p) => (p.id === updatedPu.id ? { ...p, ...updatedPu, items: updatedPu.items.length > 0 ? updatedPu.items : p.items } : p))
                  : [updatedPu, ...prev];
              DB.set('purchases', nextList);
              return nextList;
            });
          },
          onPurchaseDelete: (puId) => {
            setPurchases((prev) => {
              const nextList = prev.filter((p) => p.id !== puId);
              DB.set('purchases', nextList);
              return nextList;
            });
          },
          onStoreSettingsUpdate: (remoteBranding) => {
            setBranding((prev) => {
              const merged = { ...prev, ...remoteBranding };
              DB.set('branding', merged);
              return merged;
            });
            setRealtimeNotification('🏷️ Identitas toko & logo diperbarui dari perangkat lain');
            setTimeout(() => setRealtimeNotification(null), 3500);
          },
          onUserUpdate: (incomingUser) => {
            let resolvedPerms = incomingUser.permissions;
            setUsers((prev) => {
              const idx = prev.findIndex((u) => u.username.toLowerCase() === incomingUser.username.toLowerCase());
              let nextList: User[];
              if (idx >= 0) {
                const existing = prev[idx];
                resolvedPerms =
                  incomingUser.permissions && incomingUser.permissions.length > 0
                    ? incomingUser.permissions
                    : existing.permissions;
                const safeUser: User = {
                  ...incomingUser,
                  permissions: resolvedPerms
                };
                nextList = [...prev];
                nextList[idx] = safeUser;
              } else {
                nextList = [...prev, incomingUser];
              }
              DB.set('users', nextList);
              return nextList;
            });
            setCurrentUser((curr) => {
              if (curr && curr.username.toLowerCase() === incomingUser.username.toLowerCase()) {
                const safeUpdated: User = {
                  ...curr,
                  name: incomingUser.name,
                  role: incomingUser.role,
                  permissions: resolvedPerms && resolvedPerms.length > 0 ? resolvedPerms : curr.permissions
                };
                DB.set('session', safeUpdated);
                return safeUpdated;
              }
              return curr;
            });
            setRealtimeNotification(`👤 Akun pengguna ${incomingUser.name} disinkronkan`);
            setTimeout(() => setRealtimeNotification(null), 3500);
          },
          onUserDelete: (delUsername) => {
            setUsers((prev) => {
              const nextList = prev.filter((u) => u.username.toLowerCase() !== delUsername.toLowerCase());
              DB.set('users', nextList);
              return nextList;
            });
          },
          onSupplierUpdate: (incomingSupplier) => {
            setSuppliers((prev) => {
              const idx = prev.findIndex((s) => s.id === incomingSupplier.id);
              const nextList =
                idx >= 0
                  ? prev.map((s) => (s.id === incomingSupplier.id ? incomingSupplier : s))
                  : [...prev, incomingSupplier];
              DB.set('suppliers', nextList);
              return nextList;
            });
          },
          onSupplierDelete: (supId) => {
            setSuppliers((prev) => {
              const nextList = prev.filter((s) => s.id !== supId);
              DB.set('suppliers', nextList);
              return nextList;
            });
          },
          onExpenseUpdate: (incomingExp) => {
            setExpenses((prev) => {
              const idx = prev.findIndex((e) => e.id === incomingExp.id);
              const nextList =
                idx >= 0
                  ? prev.map((e) => (e.id === incomingExp.id ? incomingExp : e))
                  : [incomingExp, ...prev];
              DB.set('expenses', nextList);
              return nextList;
            });
          },
          onExpenseDelete: (expId) => {
            setExpenses((prev) => {
              const nextList = prev.filter((e) => e.id !== expId);
              DB.set('expenses', nextList);
              return nextList;
            });
          },
          onStockOutUpdate: (incomingSo) => {
            setStockOuts((prev) => {
              const idx = prev.findIndex((s) => s.id === incomingSo.id);
              const nextList =
                idx >= 0
                  ? prev.map((s) => (s.id === incomingSo.id ? incomingSo : s))
                  : [incomingSo, ...prev];
              DB.set('stockOuts', nextList);
              return nextList;
            });
          },
          onStockOutDelete: (soId) => {
            setStockOuts((prev) => {
              const nextList = prev.filter((s) => s.id !== soId);
              DB.set('stockOuts', nextList);
              return nextList;
            });
          },
          onOpeningBalanceUpdate: (yr, amount) => {
            setOpeningBalances((prev) => {
              const next = { ...prev, [yr]: amount };
              DB.set('openingBalances', next);
              return next;
            });
          },
          onStatusChange: (status, msg) => {
            setCloudSyncStatus(status);
            setCloudSyncMsg(msg || '');
          }
        }, activeStoreId || undefined);

        return () => {
          unsubscribe();
        };
      }
    } else {
      setCloudSyncStatus('offline');
      setCloudSyncMsg('Supabase belum dihubungkan');
    }
  }, [supabaseConfig.url, supabaseConfig.anonKey, supabaseConfig.connected, currentDevice.id, activeStoreId, authUser]);

  // Periodic Background Delta Synchronization (Every 30 mins + 5-min focus/visibility cooldown)
  useEffect(() => {
    if (!supabaseConfig.url || !supabaseConfig.anonKey || !supabaseConfig.connected) return;
    if (authUser && !activeStoreId) return;

    const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
    if (!client) return;

    const DELTA_POLL_INTERVAL_MS = 30 * 60 * 1000;
    const FOCUS_SYNC_COOLDOWN_MS = 5 * 60 * 1000;

    // Every 30 minutes run true delta sync across operational tables (only rows changed since last cursor)
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncAllDataFromCloud(client, true, activeStoreId || undefined);
      }
    }, DELTA_POLL_INTERVAL_MS);

    // Lightweight delta check when returning to tab or waking mobile screen, protected by 5-min cooldown
    const handleActive = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncAttemptAtRef.current < FOCUS_SYNC_COOLDOWN_MS) return;
      syncAllDataFromCloud(client, true, activeStoreId || undefined);
    };

    window.addEventListener('focus', handleActive);
    document.addEventListener('visibilitychange', handleActive);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleActive);
      document.removeEventListener('visibilitychange', handleActive);
    };
  }, [supabaseConfig.url, supabaseConfig.anonKey, supabaseConfig.connected, activeStoreId, authUser]);

  // Save to DB on change & push to Supabase if connected
  const updateProducts = (newProds: Product[]) => {
    setProducts(newProds);
    DB.set('products', newProds);
    saveProductBatchesCache(newProds);
  };

  const updateTransactions = (newTrxs: Transaction[]) => {
    setTransactions(newTrxs);
    DB.set('transactions', newTrxs);
  };

  const updatePurchases = (newPurchases: Purchase[]) => {
    setPurchases(newPurchases);
    DB.set('purchases', newPurchases);
  };

  const updateStockOuts = (newStockOuts: StockOut[]) => {
    setStockOuts(newStockOuts);
    DB.set('stockOuts', newStockOuts);
  };

  const updateExpenses = (newExpenses: Expense[]) => {
    setExpenses(newExpenses);
    DB.set('expenses', newExpenses);
  };

  const updateSuppliers = (newSuppliers: Supplier[]) => {
    setSuppliers(newSuppliers);
    DB.set('suppliers', newSuppliers);
  };

  const updateUsers = (newUsers: User[]) => {
    setUsers(newUsers);
    DB.set('users', newUsers);
  };

  const updateBranding = (newBranding: Branding) => {
    setBranding(newBranding);
    DB.set('branding', newBranding);
    const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
    if (supabaseConfig.connected) {
      if (client) {
        pushStoreSettingsToSupabase(client, newBranding, undefined, effectiveStoreId).then((ok) => {
          if (!ok) enqueuePendingSync('upsert_store_settings', newBranding);
        });
      } else {
        enqueuePendingSync('upsert_store_settings', newBranding);
      }
      setRealtimeNotification('✅ Identitas toko & logo disinkronkan ke Cloud Supabase');
      setTimeout(() => setRealtimeNotification(null), 3000);
    }
  };

  const updatePrinter = (newCfg: PrinterConfig) => {
    setPrinterConfig(newCfg);
    DB.set('printerConfig', newCfg);
    setRealtimeNotification(`✅ Pengaturan printer ${newCfg.paperWidth} tersimpan lokal di komputer ini`);
    setTimeout(() => setRealtimeNotification(null), 3000);
  };

  // Pure printable Purchase Order Sheet state handlers (NEVER modifies stock or purchases)
  const updatePurchaseOrderSheet = (updater: (prev: PurchaseOrderSheet) => PurchaseOrderSheet) => {
    setPurchaseOrderSheet((prev) => {
      const next = updater(prev);
      DB.set('purchaseOrderSheet', next);
      return next;
    });
  };

  const toPurchaseOrderItem = (p: Product): PurchaseOrderItem => {
    const minStk = p.minStock ?? 5;
    const isLowOrEmpty = p.stock <= minStk;
    const suggestedQty = isLowOrEmpty ? Math.max(1, minStk * 2 - Math.max(0, p.stock)) : 1;
    const supName = suppliers.find((s) => s.id === p.supplierId)?.name || '-';
    return {
      id: `poi-${p.id}`,
      productId: p.id,
      name: p.name,
      sku: p.sku || '',
      barcode: p.barcode || '',
      category: p.category || '',
      supplierId: p.supplierId || '',
      supplierName: supName,
      currentStock: Number(p.stock || 0),
      minStock: minStk,
      orderQty: suggestedQty,
      estimatedCost: Number(p.buy || 0),
      note: '',
      checked: false
    };
  };

  const handleAddProductToPurchaseOrder = (prod: Product) => {
    updatePurchaseOrderSheet((prev) => {
      const exists = prev.items.some((it) => it.productId === prod.id);
      if (exists) {
        return {
          ...prev,
          items: prev.items.map((it) =>
            it.productId === prod.id
              ? {
                  ...it,
                  currentStock: Number(prod.stock || 0),
                  minStock: prod.minStock ?? 5,
                  orderQty: (Number(it.orderQty) || 0) + 1
                }
              : it
          ),
          updatedAt: new Date().toISOString()
        };
      }
      return {
        ...prev,
        items: [...prev.items, toPurchaseOrderItem(prod)],
        updatedAt: new Date().toISOString()
      };
    });
  };

  const handleAddBulkProductsToPurchaseOrder = (
    mode: 'empty' | 'low_and_empty',
    supplierFilterId?: string
  ): number => {
    const candidates = products.filter((p) => {
      if (supplierFilterId && p.supplierId !== supplierFilterId) return false;
      const minStk = p.minStock ?? 5;
      if (mode === 'empty') return p.stock <= 0;
      return p.stock <= minStk;
    });

    const existingIds = new Set(purchaseOrderSheet.items.map((it) => it.productId));
    const toAdd = candidates.filter((p) => !existingIds.has(p.id)).map(toPurchaseOrderItem);

    if (toAdd.length === 0) return 0;

    updatePurchaseOrderSheet((prev) => {
      const prevIds = new Set(prev.items.map((it) => it.productId));
      const freshItems = toAdd.filter((item) => !prevIds.has(item.productId));
      return {
        ...prev,
        items: [...prev.items, ...freshItems],
        updatedAt: new Date().toISOString()
      };
    });
    return toAdd.length;
  };

  const handleClearPurchaseOrderSheet = () => {
    const today = getLocalDateKey();
    updatePurchaseOrderSheet((prev) => ({
      ...prev,
      date: today,
      items: [],
      note: '',
      updatedAt: new Date().toISOString()
    }));
  };

  const updateOpeningBalances = (year: string, amount: number) => {
    const updated = { ...openingBalances, [year]: amount };
    setOpeningBalances(updated);
    DB.set('openingBalances', updated);
    if (supabaseConfig.connected) {
      const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
      if (client) {
        pushOpeningBalanceToSupabase(client, year, amount, effectiveStoreId).then((ok) => {
          if (!ok) enqueuePendingSync('upsert_opening_balance', { year, amount });
        });
      } else {
        enqueuePendingSync('upsert_opening_balance', { year, amount });
      }
    }
  };

  // Full Database Backup & Restore Handler
  const handleRestoreBackup = async (backup: BackupPayload, mode: 'replace' | 'merge') => {
    if (mode === 'replace') {
      if (backup.products && Array.isArray(backup.products)) {
        updateProducts(backup.products);
      }
      if (backup.transactions && Array.isArray(backup.transactions)) {
        updateTransactions(backup.transactions);
      }
      if (backup.purchases && Array.isArray(backup.purchases)) {
        updatePurchases(backup.purchases);
      }
      if (backup.stockOuts && Array.isArray(backup.stockOuts)) {
        updateStockOuts(backup.stockOuts);
      }
      if (backup.expenses && Array.isArray(backup.expenses)) {
        updateExpenses(backup.expenses);
      }
      if (backup.suppliers && Array.isArray(backup.suppliers)) {
        updateSuppliers(backup.suppliers);
      }
      if (backup.users && Array.isArray(backup.users) && backup.users.length > 0) {
        updateUsers(backup.users);
      }
      if (backup.branding) {
        updateBranding(backup.branding);
      }
      if (backup.printerConfig) {
        updatePrinter(backup.printerConfig);
      }
      if (backup.openingBalances) {
        setOpeningBalances(backup.openingBalances);
        DB.set('openingBalances', backup.openingBalances);
      }
    } else {
      // Merge mode
      if (backup.products && Array.isArray(backup.products)) {
        const pMap = new Map<string, Product>();
        products.forEach((p) => pMap.set(p.id, p));
        backup.products.forEach((p) => pMap.set(p.id, p));
        updateProducts(Array.from(pMap.values()));
      }
      if (backup.transactions && Array.isArray(backup.transactions)) {
        const tMap = new Map<string, Transaction>();
        transactions.forEach((t) => tMap.set(t.id, t));
        backup.transactions.forEach((t) => tMap.set(t.id, t));
        updateTransactions(Array.from(tMap.values()));
      }
      if (backup.purchases && Array.isArray(backup.purchases)) {
        const puMap = new Map<string, Purchase>();
        purchases.forEach((p) => puMap.set(p.id, p));
        backup.purchases.forEach((p) => puMap.set(p.id, p));
        updatePurchases(Array.from(puMap.values()));
      }
      if (backup.stockOuts && Array.isArray(backup.stockOuts)) {
        const soMap = new Map<string, StockOut>();
        stockOuts.forEach((s) => soMap.set(s.id, s));
        backup.stockOuts.forEach((s) => soMap.set(s.id, s));
        updateStockOuts(Array.from(soMap.values()));
      }
      if (backup.expenses && Array.isArray(backup.expenses)) {
        const expMap = new Map<string, Expense>();
        expenses.forEach((e) => expMap.set(e.id, e));
        backup.expenses.forEach((e) => expMap.set(e.id, e));
        updateExpenses(Array.from(expMap.values()));
      }
      if (backup.suppliers && Array.isArray(backup.suppliers)) {
        const sMap = new Map<string, Supplier>();
        suppliers.forEach((s) => sMap.set(s.id, s));
        backup.suppliers.forEach((s) => sMap.set(s.id, s));
        updateSuppliers(Array.from(sMap.values()));
      }
    }

    // Push restored products to Supabase if connected
    const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
    if (client && supabaseConfig.connected && backup.products && backup.products.length > 0) {
      await batchPushProductsToSupabase(client, backup.products, effectiveStoreId);
    }
  };


  // Auth Handlers with Online Fallback
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    setLoginError('');

    const cleanUser = loginUsername.trim().toLowerCase();
    const found = users.find(
      (u) =>
        u.username.toLowerCase() === cleanUser &&
        u.password === loginPassword
    );

    if (found) {
      const perms =
        found.permissions && found.permissions.length > 0
          ? found.permissions
          : found.role === 'admin'
          ? ALL_MENU_IDS
          : CASHIER_DEFAULT_MENU_IDS;
      const userWithPerms: User = { ...found, permissions: perms };
      setCurrentUser(userWithPerms);
      DB.set('session', userWithPerms);
      setLoginError('');
      const targetPage = perms.includes('pos') ? 'pos' : perms[0] || 'dashboard';
      setCurrentPage(targetPage);
      setIsLoggingIn(false);
      return;
    }

    // If not found in local cache, verify online from Supabase app_users table
    if (supabaseConfig.url && supabaseConfig.anonKey) {
      try {
        const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
        if (client) {
          const { data, error } = await client
            .from('app_users')
            .select('*')
            .eq('username', cleanUser)
            .single();

          if (data && data.password === loginPassword) {
            let permissions: string[] | undefined;
            let cleanName = String(data.name || data.username);
            if (data.permissions) {
              try {
                permissions = typeof data.permissions === 'string' ? JSON.parse(data.permissions) : data.permissions;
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

            const localMatch = users.find((u) => u.username.toLowerCase() === cleanUser);
            const resolvedPerms =
              permissions && permissions.length > 0
                ? permissions
                : localMatch?.permissions && localMatch.permissions.length > 0
                ? localMatch.permissions
                : data.role === 'admin'
                ? ALL_MENU_IDS
                : CASHIER_DEFAULT_MENU_IDS;

            const remoteUser: User = {
              username: data.username,
              password: data.password,
              name: cleanName,
              role: data.role === 'admin' ? 'admin' : 'kasir',
              permissions: resolvedPerms
            };

            const updatedUsers = [...users.filter((u) => u.username.toLowerCase() !== cleanUser), remoteUser];
            setUsers(updatedUsers);
            DB.set('users', updatedUsers);

            setCurrentUser(remoteUser);
            DB.set('session', remoteUser);
            setLoginError('');
            const targetPage = resolvedPerms.includes('pos') ? 'pos' : resolvedPerms[0] || 'dashboard';
            setCurrentPage(targetPage);
            setIsLoggingIn(false);
            return;
          }
        }
      } catch (err) {
        console.warn('Gagal verifikasi login online:', err);
      }
    }

    setIsLoggingIn(false);
    setLoginError('Username atau password salah.');
  };

  const handleLogout = async () => {
    setCurrentUser(null);
    DB.remove('session');
    if (authUser) {
      await storeLogout();
    }
  };

  // Reset Database
  const handleResetDatabase = () => {
    if (
      confirm(
        'Yakin ingin MENGHAPUS SEMUA DATA?\nProduk, transaksi, barang keluar, biaya pengeluaran, supplier, dan pengaturan akan dihapus. Akun default admin tetap ada.'
      )
    ) {
      const confirmText = prompt('Ketik "RESET" dengan huruf besar untuk mengonfirmasi:');
      if (confirmText === 'RESET') {
        const resetAdmin = DEFAULT_USERS.filter((u) => u.username === 'admin');
        updateProducts(DEFAULT_PRODUCTS);
        updateTransactions([]);
        updatePurchases([]);
        updateStockOuts([]);
        updateExpenses([]);
        updateSuppliers(DEFAULT_SUPPLIERS);
        updateUsers(resetAdmin);
        updateOpeningBalances(new Date().getFullYear().toString(), 0);
        alert('Semua data berhasil di-reset.');
        setCurrentPage('dashboard');
      }
    }
  };

  // Scanner Handler
  const handleScanCode = (code: string) => {
    setScannerResult(null);
    setTimeout(() => {
      setScannerResult(code);
    }, 10);
  };

  // Device & Cloud Handlers
  const handleSaveDevice = (dev: DeviceConfig) => {
    setCurrentDevice(dev);
    DB.set('currentDevice', dev);
  };

  const handleSaveSupabaseConfig = (cfg: SupabaseConfig) => {
    onSaveSupabaseConfig(cfg);
  };

  // Checkout Handler (Preserves existing FIFO & thermal/A4 receipt printing; tags store_id & cashier_id)
  const handleCheckout = (trx: Transaction) => {
    if (authUser && currentStore && !isStoreLicensed) {
      setRealtimeNotification('⛔ Lisensi toko berakhir/ditangguhkan. Transaksi dinonaktifkan.');
      setTimeout(() => setRealtimeNotification(null), 4000);
      return;
    }

    const taggedTrx: Transaction = {
      ...trx,
      deviceId: currentDevice.id,
      deviceName: currentDevice.name
    };

    const stockDeductions: { id: string; newStock: number; deltaQty: number }[] = [];

    // 1. Deduct product stocks via FIFO batches (oldest cost layer consumed first)
    const updatedProds = products.map((prod) => {
      const matchedItems = taggedTrx.items.filter((item) =>
        item.productId ? item.productId === prod.id : item.name === prod.name
      );
      if (matchedItems.length > 0) {
        const totalQty = matchedItems.reduce((sum, it) => sum + it.qty, 0);
        const { updatedProduct } = consumeFifoFromProduct(prod, totalQty);
        stockDeductions.push({ id: prod.id, newStock: updatedProduct.stock, deltaQty: totalQty });
        return updatedProduct;
      }
      return prod;
    });
    updateProducts(updatedProds);

    // 2. Save transaction
    const updatedTrxs = [...transactions, taggedTrx];
    updateTransactions(updatedTrxs);

    // 3. Push to Supabase with automatic offline retry queue fallback
    if (supabaseConfig.connected) {
      const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
      if (client) {
        pushTransactionToSupabase(client, taggedTrx, currentDevice, effectiveStoreId, effectiveCashierId).then((ok) => {
          if (!ok) enqueuePendingSync('insert_transaction', { trx: taggedTrx, device: currentDevice });
        });
        if (stockDeductions.length > 0) {
          pushStockDeductionsToSupabase(client, stockDeductions, effectiveStoreId).then((ok) => {
            if (!ok) enqueuePendingSync('stock_deduction', stockDeductions);
          });
        }
      } else {
        enqueuePendingSync('insert_transaction', { trx: taggedTrx, device: currentDevice });
        if (stockDeductions.length > 0) enqueuePendingSync('stock_deduction', stockDeductions);
      }
    }

    // 4. Open receipt or auto-print according to printer configuration
    const connMode = printerConfig.connectionMode || 'browser';
    if (printerConfig.autoPrintOnCheckout && connMode !== 'browser') {
      dispatchPrintTransaction(taggedTrx, branding, printerConfig).then((res) => {
        if (res.success) {
          setRealtimeNotification(`🖨️ ${res.message}`);
          setTimeout(() => setRealtimeNotification(null), 3500);
        } else {
          setRealtimeNotification(`⚠️ ${res.message} — Membuka pratinjau cetak browser.`);
          setTimeout(() => setRealtimeNotification(null), 4500);
          setAutoTriggerPrint(false);
          setCurrentReceipt(taggedTrx);
        }
      });
    } else if (printerConfig.autoPrintOnCheckout && connMode === 'browser') {
      setAutoTriggerPrint(true);
      setCurrentReceipt(taggedTrx);
    } else {
      setAutoTriggerPrint(false);
      setCurrentReceipt(taggedTrx);
    }
  };

  // Test Print
  const handleTestPrint = () => {
    setCurrentReceipt({
      id: 'TEST-' + Date.now(),
      date: new Date().toISOString(),
      cashier: currentUser?.name || 'Administrator',
      mode: 'retail',
      items: [
        { name: 'Contoh Produk Skincare 30ml', qty: 1, price: 45000 },
        { name: 'Masker Wajah Sheet Collagen', qty: 2, price: 8000 }
      ],
      subtotal: 61000,
      discount: 1000,
      total: 60000,
      profit: 22000
    });
  };

  // Handle Save Edited Transaction (Admin) with automatic inventory balancing
  const handleSaveEditedTransaction = (originalTrx: Transaction, updatedTrx: Transaction) => {
    const getItemKey = (it: Transaction['items'][0], prodList: Product[]) => {
      if (it.productId) return `id:${it.productId}`;
      const matched = prodList.find((p) => p.name === it.name);
      return matched ? `id:${matched.id}` : `name:${it.name}`;
    };

    const origMap = new Map<string, number>();
    originalTrx.items.forEach((it) => {
      const k = getItemKey(it, products);
      origMap.set(k, (origMap.get(k) || 0) + it.qty);
    });

    const newMap = new Map<string, number>();
    updatedTrx.items.forEach((it) => {
      const k = getItemKey(it, products);
      newMap.set(k, (newMap.get(k) || 0) + it.qty);
    });

    const stockAdjustments: { id: string; newStock: number; deltaQty: number }[] = [];

    const updatedProds = products.map((p) => {
      const k = `id:${p.id}`;
      const origQty = origMap.get(k) || 0;
      const newQty = newMap.get(k) || 0;
      const delta = newQty - origQty;
      if (delta > 0) {
        const { updatedProduct } = consumeFifoFromProduct(p, delta);
        stockAdjustments.push({ id: p.id, newStock: updatedProduct.stock, deltaQty: delta });
        return updatedProduct;
      }
      if (delta < 0) {
        const restored = restoreFifoToProduct(p, Math.abs(delta));
        stockAdjustments.push({ id: p.id, newStock: restored.stock, deltaQty: delta });
        return restored;
      }
      return p;
    });

    updateProducts(updatedProds);

    const updatedTrxs = transactions.map((t) => (t.id === originalTrx.id ? updatedTrx : t));
    updateTransactions(updatedTrxs);

    if (supabaseConfig.connected) {
      const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
      if (client) {
        updateTransactionInSupabase(client, updatedTrx, effectiveStoreId).then((ok) => {
          if (!ok) enqueuePendingSync('update_transaction', updatedTrx);
        });
        if (stockAdjustments.length > 0) {
          pushStockDeductionsToSupabase(client, stockAdjustments, effectiveStoreId).then((ok) => {
            if (!ok) enqueuePendingSync('stock_deduction', stockAdjustments);
          });
        }
      } else {
        enqueuePendingSync('update_transaction', updatedTrx);
        if (stockAdjustments.length > 0) enqueuePendingSync('stock_deduction', stockAdjustments);
      }
    }

    setEditingTransaction(null);
  };

  // Handle Void/Cancel Transaction (Admin) - restores all inventory items
  const handleVoidTransaction = (trx: Transaction) => {
    const restoreMap = new Map<string, number>();
    trx.items.forEach((it) => {
      const matched = it.productId ? products.find((p) => p.id === it.productId) : products.find((p) => p.name === it.name);
      const key = matched ? matched.id : it.name;
      restoreMap.set(key, (restoreMap.get(key) || 0) + it.qty);
    });

    const stockAdjustments: { id: string; newStock: number; deltaQty: number }[] = [];

    const updatedProds = products.map((p) => {
      const restoreQty = restoreMap.get(p.id) ?? restoreMap.get(p.name);
      if (restoreQty !== undefined && restoreQty > 0) {
        const matchedOrig = trx.items.find(
          (it) => (it.productId && it.productId === p.id) || it.name === p.name
        );
        const unitCost =
          matchedOrig?.cogs !== undefined && matchedOrig.qty > 0
            ? Math.round(matchedOrig.cogs / matchedOrig.qty)
            : undefined;
        const restored = restoreFifoToProduct(p, restoreQty, unitCost, trx.date);
        stockAdjustments.push({ id: p.id, newStock: restored.stock, deltaQty: -restoreQty });
        return restored;
      }
      return p;
    });

    updateProducts(updatedProds);

    const updatedTrxs = transactions.filter((t) => t.id !== trx.id);
    updateTransactions(updatedTrxs);

    if (supabaseConfig.connected) {
      const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
      if (client) {
        deleteTransactionFromSupabase(client, trx.id, effectiveStoreId).then((ok) => {
          if (!ok) enqueuePendingSync('delete_transaction', trx.id);
        });
        if (stockAdjustments.length > 0) {
          pushStockDeductionsToSupabase(client, stockAdjustments, effectiveStoreId).then((ok) => {
            if (!ok) enqueuePendingSync('stock_deduction', stockAdjustments);
          });
        }
      } else {
        enqueuePendingSync('delete_transaction', trx.id);
        if (stockAdjustments.length > 0) enqueuePendingSync('stock_deduction', stockAdjustments);
      }
    }

    setEditingTransaction(null);
  };

  // On-Demand Fetch for Reports custom date range
  const handleFetchTransactionsForRange = async (from: string, to: string): Promise<number> => {
    const validUrl = cleanAndValidateSupabaseUrl(supabaseConfig.url);
    if (!validUrl || !supabaseConfig.anonKey || !supabaseConfig.connected) return 0;
    const client = getSupabaseClient(validUrl, supabaseConfig.anonKey);
    if (!client) return 0;

    const fetched = await fetchRemoteTransactionsBounded(client, from, to, 2000, effectiveStoreId);
    if (fetched && fetched.length > 0) {
      setTransactions((prev) => {
        const mergedMap = new Map<string, Transaction>();
        prev.forEach((t) => mergedMap.set(t.id, t));
        fetched.forEach((t) => {
          const existing = mergedMap.get(t.id);
          if ((!t.items || t.items.length === 0) && existing?.items && existing.items.length > 0) {
            t.items = existing.items;
          }
          mergedMap.set(t.id, t);
        });
        const list = Array.from(mergedMap.values()).sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
        );
        DB.set('transactions', list);
        return list;
      });
      return fetched.length;
    }
    return 0;
  };

  // Save or Update User with custom menu permissions
  const handleSaveUser = (u: User) => {
    const existingIdx = users.findIndex((x) => x.username.toLowerCase() === u.username.toLowerCase());
    let updatedUsers: User[];
    if (existingIdx >= 0) {
      updatedUsers = [...users];
      updatedUsers[existingIdx] = u;
    } else {
      updatedUsers = [...users, u];
    }
    updateUsers(updatedUsers);

    if (currentUser?.username.toLowerCase() === u.username.toLowerCase()) {
      setCurrentUser(u);
      DB.set('session', u);
    }

    if (supabaseConfig.connected) {
      const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
      if (client) {
        pushUserToSupabase(client, u, effectiveStoreId).then((ok) => {
          if (!ok) enqueuePendingSync('upsert_user', u);
        });
      } else {
        enqueuePendingSync('upsert_user', u);
      }
      setRealtimeNotification(`✅ Akun pengguna ${u.name} disinkronkan ke Cloud`);
      setTimeout(() => setRealtimeNotification(null), 3000);
    }
  };

  const handleDeleteUser = (delUsername: string) => {
    const updated = users.filter((u) => u.username.toLowerCase() !== delUsername.toLowerCase());
    updateUsers(updated);
    if (supabaseConfig.connected) {
      const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
      if (client) {
        deleteUserFromSupabase(client, delUsername, effectiveStoreId).then((ok) => {
          if (!ok) enqueuePendingSync('delete_user', delUsername);
        });
      } else {
        enqueuePendingSync('delete_user', delUsername);
      }
      setRealtimeNotification(`🗑️ Akun pengguna ${delUsername} dihapus dari Cloud`);
      setTimeout(() => setRealtimeNotification(null), 3000);
    }
  };

  // Low stock badge count for sidebar (Memoized for optimal performance)
  const lowStockCount = useMemo(
    () => products.filter((p) => p.stock <= (p.minStock ?? 5)).length,
    [products]
  );

  // Daftar hak akses menu pengguna yang sedang login (dikonfigurasi oleh Admin)
  const userPermissions = useMemo(() => {
    if (!activeSessionUser) return [];
    return activeSessionUser.permissions && activeSessionUser.permissions.length > 0
      ? activeSessionUser.permissions
      : activeSessionUser.role === 'admin'
      ? ALL_MENU_IDS
      : CASHIER_DEFAULT_MENU_IDS;
  }, [activeSessionUser]);

  const allPossibleNavItems = useMemo(() => [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'pos', label: 'Kasir (POS)', icon: ReceiptText },
    {
      id: 'products',
      label: 'Produk (Stok & Min)',
      icon: Package,
      badge: lowStockCount > 0 ? `${lowStockCount}` : undefined
    },
    { id: 'purchases', label: 'Pembelian (Restock)', icon: ShoppingCart },
    { id: 'stock_out', label: 'Barang Keluar', icon: PackageMinus },
    { id: 'expenses', label: 'Pengeluaran (Biaya)', icon: Wallet },
    { id: 'reports', label: 'Laporan Penjualan', icon: TrendingUp },
    { id: 'modal', label: 'Modal & Tahunan', icon: Coins },
    { id: 'suppliers', label: 'Data Supplier', icon: Truck },
    { id: 'io', label: 'Import / Export & Backup', icon: FileSpreadsheet },
    { id: 'insight', label: 'AI Insight', icon: Sparkles },
    ...(!branding.hideDatabaseMenu && (!SAAS_CONFIG.isSaasMode || isSuperAdmin)
      ? [
          {
            id: 'cloud',
            label: 'Panduan Supabase (SQL)',
            icon: Database,
            highlight: true
          }
        ]
      : []),
    { id: 'printer', label: 'Setting Printer', icon: Printer },
    { id: 'settings', label: 'Identitas & Logo', icon: Settings },
    { id: 'users', label: 'Pengguna & Akses', icon: Users },
    ...(authUser && (userRole === 'owner' || userRole === 'admin')
      ? [{ id: 'cashiers', label: 'Kasir & Staf (SaaS)', icon: ShieldCheck, highlight: true }]
      : []),
    ...(authUser && isSuperAdmin
      ? [{ id: 'super_admin', label: 'Super Admin Lisensi', icon: Crown, highlight: true }]
      : [])
  ], [lowStockCount, branding.hideDatabaseMenu, authUser, userRole, isSuperAdmin]);

  // Filter menu navigasi berdasarkan izin hak akses yang ditentukan oleh Admin
  const navItems = useMemo(
    () => allPossibleNavItems.filter((item) => userPermissions.includes(item.id)),
    [allPossibleNavItems, userPermissions]
  );

  // Proteksi otomatis: jika halaman aktif tidak diizinkan, arahkan ke menu pertama yang diizinkan
  useEffect(() => {
    if (activeSessionUser && userPermissions.length > 0) {
      if (!userPermissions.includes(currentPage)) {
        const fallback = userPermissions.includes('pos')
          ? 'pos'
          : navItems[0]?.id || 'dashboard';
        setCurrentPage(fallback);
      }
    }
  }, [activeSessionUser, currentPage, userPermissions, navItems]);

  const handleSaasSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    setLoginError('');
    setSaasNotice('');

    if (loginMode === 'saas_register') {
      if (saasPassword.length < 6) {
        setLoginError('Password minimal 6 karakter.');
        setIsLoggingIn(false);
        return;
      }
      const res = await signUpWithEmail(saasEmail, saasPassword, saasFullName);
      if (!res.ok) {
        setLoginError(res.error || 'Gagal mendaftar akun baru.');
      } else if (res.needsEmailConfirm) {
        setSaasNotice('Pendaftaran berhasil! Cek email Anda untuk verifikasi, lalu masuk.');
        setLoginMode('saas_login');
      }
      setIsLoggingIn(false);
      return;
    }

    const res = await signInWithEmail(saasEmail, saasPassword);
    if (!res.ok) {
      setLoginError(res.error || 'Email atau password salah.');
    }
    setIsLoggingIn(false);
  };

  // -------------------------------------------------------------
  // 0. PUBLIC PRICING PAGE (/pricing or /harga)
  // -------------------------------------------------------------
  if (showPricingPage) {
    return (
      <PricingView
        onGoToLogin={() => closePricingPage('saas_login')}
        onGoToRegister={() => closePricingPage('saas_register')}
        onBackToApp={activeSessionUser ? () => closePricingPage() : undefined}
        currentStoreName={currentStore?.name || null}
        currentStoreId={currentStore?.id || null}
      />
    );
  }

  // -------------------------------------------------------------
  // 1. SAAS LOADING / ONBOARDING / LOGIN SCREEN
  // -------------------------------------------------------------
  if (authUser && storeLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 text-slate-200">
        <div className="rounded-2xl border border-slate-800 bg-slate-900 px-8 py-6 text-center shadow-xl">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-amber-400 border-t-transparent" />
          <p className="text-sm font-semibold">Memuat data toko &amp; status lisensi...</p>
        </div>
      </div>
    );
  }

  if (authUser && !storeLoading && memberships.length === 0 && !isSuperAdmin) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950/30 flex items-center justify-center p-4">
        <StoreOnboarding
          mode="create"
          onStoreCreated={() => {
            setCurrentPage('dashboard');
          }}
        />
      </div>
    );
  }

  if (!activeSessionUser) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950/40 flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-3xl border border-amber-500/20 bg-slate-900/90 p-8 shadow-2xl backdrop-blur-md">
          {/* Logo Mark & Store Branding */}
          <div className="flex flex-col items-center text-center mb-6">
            <div className="h-16 w-16 rounded-2xl bg-gradient-to-tr from-amber-600 to-amber-400 p-0.5 shadow-lg shadow-amber-500/20 flex items-center justify-center mb-3">
              {branding.appLogo ? (
                <img
                  src={branding.appLogo}
                  alt="Logo Toko"
                  className="h-full w-full object-cover rounded-[14px]"
                />
              ) : (
                <span className="text-3xl">💎</span>
              )}
            </div>
            <h1 className="text-xl font-black tracking-tight text-white">
              {SAAS_CONFIG.isSaasMode
                ? SAAS_CONFIG.appName
                : branding.storeName || SAAS_CONFIG.appName}
            </h1>
            <p className="text-xs text-slate-400 mt-1 uppercase tracking-widest font-semibold">
              {SAAS_CONFIG.isSaasMode
                ? 'Aplikasi Kasir Cloud Multi-Toko'
                : 'Sistem Kasir & Multi-Device Toko'}
            </p>
          </div>

          {/* Cloud Connection Quick Badge & Fast Paste on Login (disembunyikan di mode komersial SaaS) */}
          {!SAAS_CONFIG.isSaasMode && (
          <div className="mb-4 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-xs space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${supabaseConfig.connected ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'}`} />
                <span className="text-slate-300 font-medium text-[11px]">
                  {supabaseConfig.connected ? 'Cloud Terhubung (Database Toko Aktif)' : 'Cloud: Mode Lokal Offline'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsDeviceModalOpen(true)}
                className="text-[11px] font-bold text-amber-400 hover:text-amber-300 underline underline-offset-2"
              >
                {supabaseConfig.connected ? 'Atur Device' : 'Pengaturan'}
              </button>
            </div>

            {!supabaseConfig.connected && (
              <div className="pt-1.5 border-t border-slate-800/80">
                <div className="text-[10.5px] text-slate-400 mb-1">
                  Punya tautan atau kode pairing dari HP?
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Tempel link / kode pairing..."
                    value={loginQuickPaste}
                    onChange={(e) => setLoginQuickPaste(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const parsed = parseQuickConnectString(loginQuickPaste);
                      if (parsed && parsed.url && parsed.anonKey) {
                        const updatedCfg: SupabaseConfig = {
                          url: parsed.url,
                          anonKey: parsed.anonKey,
                          connected: true
                        };
                        handleSaveSupabaseConfig(updatedCfg);
                        setLoginMode('saas_login');
                        setLoginQuickPaste('');
                        setLoginQuickPasteMsg('✅ Terhubung! Silakan masuk akun SaaS toko.');
                        const client = getSupabaseClient(parsed.url, parsed.anonKey);
                        if (client && (!authUser || effectiveStoreId)) {
                          syncAllDataFromCloud(client, false, effectiveStoreId);
                        }
                        setTimeout(() => setLoginQuickPasteMsg(''), 4000);
                      } else {
                        setLoginQuickPasteMsg('❌ Kode atau tautan tidak valid.');
                        setTimeout(() => setLoginQuickPasteMsg(''), 3000);
                      }
                    }}
                    className="rounded-lg bg-amber-500 hover:bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 transition-colors"
                  >
                    Sambungkan
                  </button>
                </div>
                {loginQuickPasteMsg && (
                  <div className="text-[10.5px] mt-1 font-semibold text-amber-300 animate-fade-in">
                    {loginQuickPasteMsg}
                  </div>
                )}
              </div>
            )}
          </div>
          )}

          {/* Mode Switcher: Di mode komersial SaaS hanya tampilkan Masuk & Daftar Toko */}
          <div className={`mb-4 grid gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1 text-[11px] font-semibold ${SAAS_CONFIG.isSaasMode ? 'grid-cols-2' : 'grid-cols-3'}`}>
            <button
              type="button"
              onClick={() => {
                setLoginMode('saas_login');
                setLoginError('');
                setSaasNotice('');
              }}
              className={`rounded-lg py-1.5 transition-colors ${
                loginMode === 'saas_login'
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {SAAS_CONFIG.isSaasMode ? 'Masuk' : 'Masuk SaaS'}
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginMode('saas_register');
                setLoginError('');
                setSaasNotice('');
              }}
              className={`rounded-lg py-1.5 transition-colors ${
                loginMode === 'saas_register'
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Daftar Toko
            </button>
            {!SAAS_CONFIG.isSaasMode && (
              <button
                type="button"
                onClick={() => {
                  setLoginMode('local');
                  setLoginError('');
                  setSaasNotice('');
                }}
                className={`rounded-lg py-1.5 transition-colors ${
                  loginMode === 'local'
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Mode Lokal
              </button>
            )}
          </div>

          {loginMode === 'local' ? (
            <>
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Username (Admin / Kasir)
                  </label>
                  <div className="relative">
                    <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                    <input
                      type="text"
                      required
                      placeholder="admin atau nama kasir"
                      value={loginUsername}
                      onChange={(e) => setLoginUsername(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                    <input
                      type="password"
                      required
                      placeholder="••••••••"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>

                {loginError && (
                  <div className="text-xs text-red-400 bg-red-950/30 p-2.5 rounded-lg border border-red-500/20 text-center animate-fade-in">
                    {loginError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="w-full rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-105 transition-all active:scale-98 disabled:opacity-60"
                >
                  {isLoggingIn ? 'Memverifikasi Akun...' : 'Masuk ke Aplikasi'}
                </button>
              </form>

              <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-center text-[11px] text-slate-400 leading-relaxed">
                Akun lokal default: <b className="text-amber-400 font-mono">admin</b> /{' '}
                <b className="text-amber-400 font-mono">admin123</b>
                <div className="text-[10px] text-slate-500 mt-1">
                  Gunakan tab <b>Masuk SaaS</b> untuk login multi-toko &amp; multi-kasir Supabase.
                </div>
              </div>
            </>
          ) : (
            <form onSubmit={handleSaasSubmit} className="space-y-3.5">
              {loginMode === 'saas_register' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nama Lengkap Pemilik
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Nama Owner"
                    value={saasFullName}
                    onChange={(e) => setSaasFullName(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Email Akun Toko / Kasir
                </label>
                <input
                  type="email"
                  required
                  placeholder="owner@toko.com"
                  value={saasEmail}
                  onChange={(e) => setSaasEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="••••••••"
                  value={saasPassword}
                  onChange={(e) => setSaasPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              {saasNotice && (
                <div className="text-xs text-emerald-300 bg-emerald-950/30 p-2.5 rounded-lg border border-emerald-500/30 text-center">
                  {saasNotice}
                </div>
              )}

              {loginError && (
                <div className="text-xs text-red-400 bg-red-950/30 p-2.5 rounded-lg border border-red-500/20 text-center">
                  {loginError}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoggingIn || (!supabaseConfig.connected && !storeSupabase)}
                className="w-full rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-105 transition-all disabled:opacity-50"
              >
                {isLoggingIn
                  ? 'Memproses...'
                  : loginMode === 'saas_register'
                  ? 'Daftar & Buat Toko (Trial 14 Hari)'
                  : 'Masuk Akun SaaS'}
              </button>

              {!supabaseConfig.connected && !storeSupabase && (
                <p className="text-[11px] text-center text-amber-300">
                  {SAAS_CONFIG.isSaasMode
                    ? 'Layanan cloud belum dikonfigurasi. Hubungi administrator platform untuk mengisi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.'
                    : (
                      <>
                        Klik <b>Pengaturan</b> di atas untuk menghubungkan URL &amp; Anon Key Supabase terlebih dahulu.
                      </>
                    )}
                </p>
              )}
            </form>
          )}

          <div className="mt-5 pt-4 border-t border-slate-800/80 text-center">
            <button
              type="button"
              onClick={openPricingPage}
              className="text-xs font-medium text-amber-400 hover:text-amber-300 underline decoration-amber-500/40 underline-offset-4 transition-colors"
            >
              Lihat Paket &amp; Harga Langganan
            </button>
          </div>
        </div>

        {/* Modal Multi-Device can be opened directly from Login screen */}
        <MultiDeviceModal
          isOpen={isDeviceModalOpen}
          onClose={() => setIsDeviceModalOpen(false)}
          currentDevice={currentDevice}
          onSaveDevice={handleSaveDevice}
          supabaseConfig={supabaseConfig}
          onSaveSupabaseConfig={handleSaveSupabaseConfig}
          onOpenSupabaseGuide={() => {
            setIsDeviceModalOpen(false);
          }}
          onTriggerSync={async () => {
            const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
            if (client) await syncAllDataFromCloud(client, false, effectiveStoreId);
          }}
          activeStoreId={effectiveStoreId}
          activeUserId={effectiveCashierId}
          localStoreData={{
            branding,
            printerConfig,
            users,
            products,
            suppliers,
            purchases,
            expenses,
            stockOuts,
            openingBalances
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-slate-950 text-slate-100 overflow-hidden font-sans">
      {/* Backdrop overlay for mobile drawer */}
      {isSidebarOpen && (
        <div
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 bg-black/75 backdrop-blur-xs z-30 lg:hidden transition-opacity cursor-pointer"
          title="Klik di luar untuk menutup menu"
        />
      )}

      {/* -------------------------------------------------------------
          2. SIDEBAR
      ------------------------------------------------------------- */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 max-w-[85vw] transform bg-slate-900 border-r border-slate-800 flex flex-col transition-all duration-200 ease-in-out ${
          isSidebarOpen
            ? 'translate-x-0 shadow-2xl'
            : '-translate-x-full'
        } ${
          isDesktopSidebarCollapsed
            ? 'lg:-translate-x-full lg:w-0 lg:border-none lg:overflow-hidden'
            : 'lg:static lg:translate-x-0 lg:w-64'
        }`}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between p-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-amber-600 to-amber-400 flex items-center justify-center font-bold text-white shadow-md shadow-amber-500/20 overflow-hidden shrink-0">
              {branding.appLogo ? (
                <img src={branding.appLogo} alt="Logo" className="h-full w-full object-cover" />
              ) : (
                '💎'
              )}
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-sm text-white tracking-tight truncate max-w-[130px]">
                {currentStore?.name || (SAAS_CONFIG.isSaasMode ? SAAS_CONFIG.appName : 'Al-Qassam')}
              </div>
              <div className="text-[10px] text-amber-400 font-semibold tracking-wider uppercase">
                {currentStore ? `Paket ${currentStore.license_plan}` : (SAAS_CONFIG.isSaasMode ? 'Multi-Toko Cloud' : 'POS Analyst')}
              </div>
            </div>
          </div>
          <button
            onClick={() => {
              setIsSidebarOpen(false);
              setIsDesktopSidebarCollapsed(true);
            }}
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 text-xs transition-colors"
            title="Tutup Menu"
          >
            <span className="text-[11px] font-medium">Tutup</span>
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mobile Branch Switcher */}
        {authUser && currentStore && (
          <div className="px-3 py-2 border-b border-slate-800 sm:hidden">
            <StoreOnboarding mode="switcher" />
          </div>
        )}

        {/* Navigation Items */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentPage === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setCurrentPage(item.id);
                  setIsSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                  isActive
                    ? 'bg-amber-400 text-slate-950 shadow-md shadow-amber-400/10 font-bold'
                    : item.highlight
                    ? 'text-amber-300 bg-amber-400/10 hover:bg-amber-400/20 border border-amber-500/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-slate-950' : item.highlight ? 'text-amber-400' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </div>
                {item.badge && (
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    isActive ? 'bg-slate-950 text-amber-400' : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                  }`}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Quick Tools & Device Info in Sidebar */}
        <div className="p-3 border-t border-slate-800 space-y-1.5 bg-slate-900/40">
          <button
            onClick={() => {
              setIsDeviceModalOpen(true);
              setIsSidebarOpen(false);
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-750 text-slate-200 border border-slate-700/80 text-xs transition-colors"
          >
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-amber-400 shrink-0" />
              <div className="text-left">
                <div className="font-semibold text-white truncate max-w-[130px]">
                  {currentDevice.name}
                </div>
                <div className="text-[10px] text-slate-400">Multi-Device Cloud</div>
              </div>
            </div>
            <span
              className={`h-2 w-2 rounded-full ${
                cloudSyncStatus === 'connected' ? 'bg-emerald-400' : 'bg-slate-500'
              }`}
            />
          </button>

          <a
            href="/privacy.html"
            target="_blank"
            rel="noreferrer"
            className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-slate-400 hover:text-emerald-300 text-[11px] transition-colors"
          >
            <span className="flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5" />
              Kebijakan Privasi (AAB)
            </span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        {/* User Foot */}
        <div className="p-3 border-t border-slate-800 bg-slate-900/60">
          <div className="flex items-center justify-between mb-2 px-1">
            <div className="text-xs">
              <div className="font-bold text-white truncate max-w-[130px]">{activeSessionUser.name}</div>
              <div className="text-[10px] text-amber-400 uppercase font-mono font-semibold">
                {userRole || activeSessionUser.role}
              </div>
            </div>
            <button
              onClick={() => void handleLogout()}
              className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors"
              title="Keluar / Logout"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          <button
            onClick={() => {
              setIsSidebarOpen(false);
              setIsDesktopSidebarCollapsed(true);
            }}
            className="w-full mt-1 py-1.5 text-center text-[11px] text-slate-400 hover:text-amber-400 hover:bg-slate-800/80 rounded-lg transition-colors flex items-center justify-center gap-1.5"
            title="Sembunyikan menu agar preview lebih luas"
          >
            <span>◀ Sembunyikan Menu (Layar Penuh)</span>
          </button>
        </div>
      </aside>

      {/* -------------------------------------------------------------
          3. MAIN CONTENT
      ------------------------------------------------------------- */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header */}
        <header className="h-16 border-b border-slate-800 bg-slate-900 px-3 sm:px-6 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={() => {
                if (window.innerWidth >= 1024) {
                  setIsDesktopSidebarCollapsed((prev) => !prev);
                } else {
                  setIsSidebarOpen((prev) => !prev);
                }
              }}
              className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-750 transition-colors flex items-center gap-1.5 active:scale-95 shrink-0"
              title={
                isDesktopSidebarCollapsed
                  ? 'Tampilkan Menu'
                  : 'Sembunyikan Menu'
              }
            >
              <Menu className="h-5 w-5 text-amber-400" />
              <span className="text-xs font-semibold text-slate-200">
                Menu
              </span>
            </button>
            <h1 className="text-sm sm:text-base font-bold text-white tracking-tight truncate max-w-[150px] sm:max-w-none">
              {navItems.find((n) => n.id === currentPage)?.label ||
                (currentPage === 'cloud' ? 'Panduan Supabase (SQL)' : 'Dashboard')}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 text-xs">
            {/* Multi-Tenant Branch Switcher & Cabang Baru */}
            {authUser && currentStore && (
              <div className="hidden sm:flex items-center">
                <StoreOnboarding mode="auto" />
              </div>
            )}

            {/* Multi-Device & Cloud Realtime Pill */}
            <button
              onClick={() => setIsDeviceModalOpen(true)}
              className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-750 border border-slate-750 hover:border-amber-400 text-xs text-white transition-all shadow-sm active:scale-95"
              title="Klik untuk ganti identitas perangkat atau setting cloud realtime"
            >
              {currentDevice.type === 'mobile' ? (
                <Smartphone className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              ) : currentDevice.type === 'tablet' ? (
                <Tablet className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              ) : (
                <Monitor className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              )}
              <span className="font-bold truncate max-w-[85px] sm:max-w-[150px]">
                {currentDevice.name}
              </span>
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  cloudSyncStatus === 'connected'
                    ? 'bg-emerald-400 animate-pulse shadow-sm shadow-emerald-400/50'
                    : cloudSyncStatus === 'connecting'
                    ? 'bg-amber-400 animate-ping'
                    : 'bg-slate-500'
                }`}
                title={
                  cloudSyncStatus === 'connected'
                    ? 'Cloud Realtime Aktif'
                    : cloudSyncStatus === 'connecting'
                    ? 'Menghubungkan...'
                    : 'Mode Offline / Lokal'
                }
              />
            </button>

            {/* On-Screen Transaction Telemetry & Sync Counter (Confirmed User Requirement) */}
            <div
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-800/90 border border-slate-750 text-xs text-slate-200 shadow-sm"
              title={`${todayTransactionsCount} transaksi kasir hari ini (${transactions.length} total transaksi termuat dari cloud/lokal)`}
            >
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="font-mono font-bold text-emerald-400 tabular-nums">
                {todayTransactionsCount}
              </span>
              <span className="text-slate-300 font-semibold">Trx Hari Ini</span>
              <span className="text-slate-500 hidden sm:inline">·</span>
              <span className="text-slate-400 font-mono tabular-nums hidden sm:inline">
                {transactions.length} Total
              </span>
            </div>

            {/* Quick 1-Click Manual Sync Button */}
            {supabaseConfig.connected && (
              <button
                onClick={() => {
                  const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                  if (client) {
                    syncAllDataFromCloud(client, false, effectiveStoreId);
                    setRealtimeNotification(`⚡ Memperbarui data dari Cloud Supabase... (${todayTransactionsCount} trx hari ini)`);
                    setTimeout(() => setRealtimeNotification(null), 3500);
                  }
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold text-xs transition-colors active:scale-95 shadow-xs cursor-pointer"
                title="Klik untuk menyinkronkan data toko saat ini dari Cloud Supabase"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">Sync Cloud</span>
              </button>
            )}

            {/* Online Status */}
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-800/80 border border-slate-700/60 text-slate-300">
              {isOnline ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  <span>Online</span>
                </>
              ) : (
                <>
                  <span className="h-2 w-2 rounded-full bg-red-400"></span>
                  <span className="text-red-300">Offline</span>
                </>
              )}
            </div>

            <span className="hidden md:inline text-slate-400">
              {new Date().toLocaleDateString('id-ID', {
                weekday: 'long',
                day: 'numeric',
                month: 'short',
                year: 'numeric'
              })}
            </span>
          </div>
        </header>

        {/* Realtime Broadcast Alert Banner */}
        {realtimeNotification && (
          <div className="bg-gradient-to-r from-amber-500/25 via-emerald-500/20 to-slate-900 border-b border-amber-500/30 px-4 py-2 text-xs font-semibold text-amber-300 flex items-center gap-2 animate-fade-in shrink-0">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
            <span className="truncate">{realtimeNotification}</span>
          </div>
        )}

        {/* Scrollable View Area */}
        <main className="flex-1 overflow-y-auto p-3 sm:p-6 bg-slate-950 pb-24 lg:pb-6">
          <LicenseGuard
            isReportView={currentPage === 'reports' || currentPage === 'super_admin'}
            onOpenReports={() => setCurrentPage('reports')}
            onOpenPricing={openPricingPage}
          >
          {currentPage === 'dashboard' && (
            <DashboardView
              products={products}
              transactions={transactions}
              expenses={expenses}
              onNavigate={(page) => setCurrentPage(page)}
            />
          )}

          {currentPage === 'pos' && (
            <PosView
              products={products}
              cashierName={activeSessionUser.name}
              onCheckout={handleCheckout}
              onOpenScanner={() => {
                setScannerTarget('cart');
                setIsScannerOpen(true);
              }}
              scannerResult={scannerResult}
              onClearScannerResult={() => setScannerResult(null)}
              onTriggerReceipt={(trx) => setCurrentReceipt(trx)}
            />
          )}

          {currentPage === 'products' && (
            <ProductManagement
              products={products}
              suppliers={suppliers}
              onSaveProduct={(p) => {
                const idx = products.findIndex((x) => x.id === p.id);
                let updated: Product[];
                if (idx >= 0) {
                  updated = [...products];
                  updated[idx] = p;
                } else {
                  updated = [...products, p];
                }
                updateProducts(updated);
                if (supabaseConfig.connected) {
                  const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                  if (client) {
                    pushProductToSupabase(client, p, effectiveStoreId).then((ok) => {
                      if (!ok) enqueuePendingSync('upsert_product', p);
                    });
                  } else {
                    enqueuePendingSync('upsert_product', p);
                  }
                }
              }}
              onDeleteProduct={(id) => {
                updateProducts(products.filter((p) => p.id !== id));
                if (supabaseConfig.connected) {
                  const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                  if (client) {
                    deleteProductFromSupabase(client, id, effectiveStoreId).then((ok) => {
                      if (!ok) enqueuePendingSync('delete_product', id);
                    });
                  } else {
                    enqueuePendingSync('delete_product', id);
                  }
                }
              }}
              onOpenScanner={(target) => {
                setScannerTarget(target);
                setIsScannerOpen(true);
              }}
              scannerResult={scannerResult}
              onClearScannerResult={() => setScannerResult(null)}
              onNavigate={(page) => setCurrentPage(page)}
              purchaseOrderProductIds={purchaseOrderSheet.items.map((i) => i.productId)}
              purchaseOrderCount={purchaseOrderSheet.items.length}
              onAddProductToPurchaseOrder={handleAddProductToPurchaseOrder}
              onAddProductsBulkToPurchaseOrder={(mode) => handleAddBulkProductsToPurchaseOrder(mode)}
              onOpenPurchaseOrderSheet={() => {
                setPurchasesActiveTab('sheet');
                setCurrentPage('purchases');
              }}
            />
          )}

          {currentPage === 'purchases' && (
            <PurchasesView
              purchases={purchases}
              products={products}
              suppliers={suppliers}
              branding={branding}
              printerConfig={printerConfig}
              purchaseOrderSheet={purchaseOrderSheet}
              activeTab={purchasesActiveTab}
              onTabChange={setPurchasesActiveTab}
              onUpdatePurchaseOrderSheet={updatePurchaseOrderSheet}
              onAddProductToPurchaseOrder={handleAddProductToPurchaseOrder}
              onAddBulkProductsToPurchaseOrder={handleAddBulkProductsToPurchaseOrder}
              onClearPurchaseOrderSheet={handleClearPurchaseOrderSheet}
              onSavePurchase={async (newPu, newProds) => {
                const existingIdx = purchases.findIndex((p) => p.id === newPu.id);
                let updatedPurchases: Purchase[];
                if (existingIdx >= 0) {
                  updatedPurchases = [...purchases];
                  updatedPurchases[existingIdx] = newPu;
                } else {
                  updatedPurchases = [...purchases, newPu];
                }
                updatePurchases(updatedPurchases);
                updateProducts(newProds);

                if (supabaseConfig.connected) {
                  const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                  if (client) {
                    const puOk = await pushPurchaseToSupabase(client, newPu, effectiveStoreId);
                    if (!puOk) enqueuePendingSync('upsert_purchase', newPu);

                    const restockedProds = newProds.filter((p) =>
                      newPu.items.some(
                        (it) =>
                          it.productId === p.id ||
                          (p.name && it.name && p.name.trim().toLowerCase() === it.name.trim().toLowerCase())
                      )
                    );
                    if (restockedProds.length > 0) {
                      const res = await pushBatchProductsToSupabase(client, restockedProds, effectiveStoreId);
                      if (res.success && res.count > 0) {
                        setRealtimeNotification(`📦 ${res.count} produk restok & nota berhasil disinkronkan ke Supabase Cloud!`);
                        setTimeout(() => setRealtimeNotification(null), 4000);
                      } else {
                        restockedProds.forEach((rp) => enqueuePendingSync('upsert_product', rp));
                      }
                    }
                  } else {
                    enqueuePendingSync('upsert_purchase', newPu);
                  }
                }
              }}
              onResyncPurchase={async (pu) => {
                const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                if (client && supabaseConfig.connected) {
                  await pushPurchaseToSupabase(client, pu, effectiveStoreId);

                  const currentProds = DB.get<Product[]>('products', products) || products;
                  const restockedProds = currentProds.filter((p) =>
                    pu.items.some(
                      (it) =>
                        it.productId === p.id ||
                        (p.name && it.name && p.name.trim().toLowerCase() === it.name.trim().toLowerCase())
                    )
                  );
                  if (restockedProds.length > 0) {
                    const res = await pushBatchProductsToSupabase(client, restockedProds, effectiveStoreId);
                    if (res.success) {
                      setRealtimeNotification(`⚡ ${res.count} produk restok & nota berhasil disinkronkan ulang ke Cloud!`);
                      setTimeout(() => setRealtimeNotification(null), 4000);
                    }
                  }
                }
              }}
              onDeletePurchase={async (id) => {
                updatePurchases(purchases.filter((p) => p.id !== id));
                if (supabaseConfig.connected) {
                  const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                  if (client) {
                    const ok = await deletePurchaseFromSupabase(client, id, effectiveStoreId);
                    if (!ok) enqueuePendingSync('delete_purchase', id);
                  } else {
                    enqueuePendingSync('delete_purchase', id);
                  }
                }
              }}
              onOpenScanner={() => {
                setScannerTarget('purchase');
                setIsScannerOpen(true);
              }}
              scannerResult={scannerResult}
            />
          )}

          {currentPage === 'stock_out' && (
            <StockOutView
              products={products}
              stockOuts={stockOuts}
              userName={activeSessionUser.name}
              onSaveStockOut={(record, updatedProds) => {
                const taggedRecord: StockOut = { ...record, deviceId: currentDevice.id };
                const nextStockOuts = [...stockOuts, taggedRecord];
                updateStockOuts(nextStockOuts);
                updateProducts(updatedProds);

                if (supabaseConfig.connected) {
                  const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                  const affected = updatedProds.find((p) => p.id === record.productId);
                  if (client) {
                    pushStockOutToSupabase(client, taggedRecord, effectiveStoreId, effectiveCashierId).then((ok) => {
                      if (!ok) enqueuePendingSync('upsert_stock_out', taggedRecord);
                    });
                    if (affected) {
                      pushProductToSupabase(client, affected, effectiveStoreId).then((ok) => {
                        if (!ok) enqueuePendingSync('upsert_product', affected);
                      });
                    }
                  } else {
                    enqueuePendingSync('upsert_stock_out', taggedRecord);
                    if (affected) enqueuePendingSync('upsert_product', affected);
                  }
                }
              }}
              onRevertStockOut={(id, updatedProds) => {
                const targetRecord = stockOuts.find((s) => s.id === id);
                const nextStockOuts = stockOuts.filter((s) => s.id !== id);
                updateStockOuts(nextStockOuts);
                updateProducts(updatedProds);

                if (supabaseConfig.connected) {
                  const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                  const affected = targetRecord ? updatedProds.find((p) => p.id === targetRecord.productId) : undefined;
                  if (client) {
                    deleteStockOutFromSupabase(client, id, effectiveStoreId).then((ok) => {
                      if (!ok) enqueuePendingSync('delete_stock_out', id);
                    });
                    if (affected) {
                      pushProductToSupabase(client, affected, effectiveStoreId).then((ok) => {
                        if (!ok) enqueuePendingSync('upsert_product', affected);
                      });
                    }
                  } else {
                    enqueuePendingSync('delete_stock_out', id);
                    if (affected) enqueuePendingSync('upsert_product', affected);
                  }
                }
              }}
              onOpenScanner={() => {
                setScannerTarget('cart');
                setIsScannerOpen(true);
              }}
              scannerResult={scannerResult}
            />
          )}

          {currentPage === 'expenses' && (
            <ExpensesView
              expenses={expenses}
              userName={activeSessionUser.name}
              onSaveExpense={(exp) => {
                const taggedExp: Expense = { ...exp, deviceId: currentDevice.id };
                const nextExpenses = [...expenses, taggedExp];
                updateExpenses(nextExpenses);
                if (supabaseConfig.connected) {
                  const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                  if (client) {
                    pushExpenseToSupabase(client, taggedExp, effectiveStoreId, effectiveCashierId).then((ok) => {
                      if (!ok) enqueuePendingSync('upsert_expense', taggedExp);
                    });
                  } else {
                    enqueuePendingSync('upsert_expense', taggedExp);
                  }
                }
              }}
              onDeleteExpense={(id) => {
                const nextExpenses = expenses.filter((e) => e.id !== id);
                updateExpenses(nextExpenses);
                if (supabaseConfig.connected) {
                  const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                  if (client) {
                    deleteExpenseFromSupabase(client, id, effectiveStoreId).then((ok) => {
                      if (!ok) enqueuePendingSync('delete_expense', id);
                    });
                  } else {
                    enqueuePendingSync('delete_expense', id);
                  }
                }
              }}
            />
          )}

          {currentPage === 'reports' && (
            <ReportsView
              transactions={transactions}
              expenses={expenses}
              isCloudConnected={Boolean(supabaseConfig.connected)}
              currentUser={activeSessionUser}
              onFetchRangeFromCloud={handleFetchTransactionsForRange}
              onReprintThermal={(trx) => setCurrentReceipt(trx)}
              onPrintA4={(trx) => setSelectedA4Invoice(trx)}
              onEditTransaction={
                !authUser || !currentStore || isStoreLicensed
                  ? (trx) => setEditingTransaction(trx)
                  : undefined
              }
              onVoidTransaction={
                !authUser || !currentStore || isStoreLicensed
                  ? handleVoidTransaction
                  : undefined
              }
            />
          )}

          {currentPage === 'modal' && (
            <YearlyModalView
              products={products}
              transactions={transactions}
              openingBalances={openingBalances}
              onSaveOpeningBalance={updateOpeningBalances}
            />
          )}

          {currentPage === 'suppliers' && (
            <SuppliersView
              suppliers={suppliers}
              onSaveSupplier={(s) => {
                const idx = suppliers.findIndex((x) => x.id === s.id);
                let updated: Supplier[];
                if (idx >= 0) {
                  updated = [...suppliers];
                  updated[idx] = s;
                } else {
                  updated = [...suppliers, s];
                }
                updateSuppliers(updated);
                if (supabaseConfig.connected) {
                  const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                  if (client) {
                    pushSupplierToSupabase(client, s, effectiveStoreId).then((ok) => {
                      if (!ok) enqueuePendingSync('upsert_supplier', s);
                    });
                  } else {
                    enqueuePendingSync('upsert_supplier', s);
                  }
                }
              }}
              onDeleteSupplier={(id) => {
                updateSuppliers(suppliers.filter((s) => s.id !== id));
                if (supabaseConfig.connected) {
                  const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                  if (client) {
                    deleteSupplierFromSupabase(client, id, effectiveStoreId).then((ok) => {
                      if (!ok) enqueuePendingSync('delete_supplier', id);
                    });
                  } else {
                    enqueuePendingSync('delete_supplier', id);
                  }
                }
              }}
            />
          )}

          {currentPage === 'io' && (
            <ImportExportView
              products={products}
              transactions={transactions}
              purchases={purchases}
              stockOuts={stockOuts}
              expenses={expenses}
              suppliers={suppliers}
              users={users}
              branding={branding}
              printerConfig={printerConfig}
              openingBalances={openingBalances}
              onRestoreBackup={handleRestoreBackup}
              isCloudConnected={Boolean(supabaseConfig.connected)}
              onImportProducts={async (newProds) => {
                // Read from DB storage to avoid any stale closure
                const baseList = DB.get<Product[]>('products', products) || products;
                const mergedList = [...baseList];
                const toUpsertCloud: Product[] = [];

                for (let i = 0; i < newProds.length; i++) {
                  const np = newProds[i];
                  const cleanName = np.name ? np.name.trim().toLowerCase() : '';
                  const cleanBarcode = np.barcode ? np.barcode.trim() : '';
                  const cleanSku = np.sku ? np.sku.trim().toLowerCase() : '';
                  const cleanId = np.id ? String(np.id).trim() : '';

                  const idx = mergedList.findIndex((p) => {
                    if (cleanId && p.id === cleanId) return true;
                    if (cleanBarcode && p.barcode && p.barcode.trim() === cleanBarcode) return true;
                    if (cleanSku && p.sku && p.sku.trim().toLowerCase() === cleanSku) return true;
                    if (cleanName && p.name && p.name.trim().toLowerCase() === cleanName) return true;
                    return false;
                  });

                  if (idx >= 0) {
                    const existing = mergedList[idx];
                    const nextStock = typeof np.stock === 'number' && !isNaN(np.stock) ? np.stock : (Number(np.stock) || 0);
                    const nextBuy = typeof np.buy === 'number' && np.buy > 0 ? np.buy : (Number(np.buy) || existing.buy || 0);
                    const { costBatches, activeBuy } = applyManualStockAndCostEdit(existing, nextStock, nextBuy, existing.id);
                    const updated: Product = {
                      ...existing,
                      name: np.name && np.name.trim() ? np.name.trim() : existing.name,
                      category: np.category && np.category.trim() ? np.category.trim() : existing.category,
                      sku: np.sku && np.sku.trim() ? np.sku.trim() : existing.sku,
                      barcode: np.barcode && np.barcode.trim() ? np.barcode.trim() : existing.barcode,
                      stock: nextStock,
                      minStock: typeof np.minStock === 'number' && !isNaN(np.minStock) ? np.minStock : (Number(np.minStock) || existing.minStock || 5),
                      buy: activeBuy,
                      retail: typeof np.retail === 'number' && np.retail > 0 ? np.retail : (Number(np.retail) || existing.retail || 0),
                      grosir: typeof np.grosir === 'number' && np.grosir > 0 ? np.grosir : (Number(np.grosir) || existing.grosir || 0),
                      grosirMin: typeof np.grosirMin === 'number' && np.grosirMin > 0 ? np.grosirMin : (Number(np.grosirMin) || existing.grosirMin || 6),
                      supplierId: np.supplierId || existing.supplierId || '',
                      costBatches,
                      id: existing.id // Strictly preserve original primary ID
                    };
                    mergedList[idx] = updated;
                    toUpsertCloud.push(updated);
                  } else {
                    const newId = cleanId || `prod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${i}`;
                    const newSku = np.sku && np.sku.trim() ? np.sku.trim() : `SKU-${Date.now().toString(36).toUpperCase()}-${mergedList.length + 1}`;
                    const initStock = typeof np.stock === 'number' && !isNaN(np.stock) ? np.stock : (Number(np.stock) || 0);
                    const initBuy = typeof np.buy === 'number' ? np.buy : (Number(np.buy) || 0);
                    const { costBatches, activeBuy } = applyManualStockAndCostEdit(undefined, initStock, initBuy, newId);
                    const newProd: Product = {
                      id: newId,
                      name: np.name && np.name.trim() ? np.name.trim() : 'Produk Baru',
                      sku: newSku,
                      barcode: np.barcode ? np.barcode.trim() : '',
                      category: np.category && np.category.trim() ? np.category.trim() : 'Umum',
                      stock: initStock,
                      minStock: typeof np.minStock === 'number' && !isNaN(np.minStock) ? np.minStock : (Number(np.minStock) || 5),
                      buy: activeBuy,
                      retail: typeof np.retail === 'number' ? np.retail : (Number(np.retail) || 0),
                      grosir: typeof np.grosir === 'number' ? np.grosir : (Number(np.grosir) || 0),
                      grosirMin: typeof np.grosirMin === 'number' ? np.grosirMin : (Number(np.grosirMin) || 6),
                      supplierId: np.supplierId || '',
                      costBatches
                    };
                    mergedList.push(newProd);
                    toUpsertCloud.push(newProd);
                  }
                }

                // Immediately update local state & localStorage so the UI reflects the new stock without delay
                updateProducts(mergedList);

                // Push batch to Supabase Cloud if connected
                const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
                if (client && supabaseConfig.connected && toUpsertCloud.length > 0) {
                  const uploadedCount = await batchPushProductsToSupabase(client, toUpsertCloud, effectiveStoreId);
                  if (uploadedCount > 0) {
                    setRealtimeNotification(`⚡ ${uploadedCount} produk & stok berhasil disinkronkan ke Supabase Cloud!`);
                    setTimeout(() => setRealtimeNotification(null), 4000);
                  }
                }
              }}
              onResetDatabase={handleResetDatabase}
            />
          )}

          {currentPage === 'insight' && (
            <AiInsightView
              products={products}
              transactions={transactions}
              onNavigate={(page) => setCurrentPage(page)}
              suppliers={suppliers}
            />
          )}

          {currentPage === 'cloud' && (
            <SupabaseGuideView
              supabaseConfig={supabaseConfig}
              onSaveSupabaseConfig={handleSaveSupabaseConfig}
            />
          )}

          {currentPage === 'printer' && (
            <PrinterSettingsView
              printerConfig={printerConfig}
              branding={branding}
              onSavePrinterConfig={updatePrinter}
              onTestPrint={handleTestPrint}
              currentDeviceName={currentDevice.name}
            />
          )}

          {currentPage === 'settings' && (
            <StoreSettingsView
              branding={branding}
              onSaveBranding={updateBranding}
              onNavigateToDatabase={() => setCurrentPage('cloud')}
            />
          )}

          {currentPage === 'users' && (
            <UsersView
              users={users}
              currentUser={activeSessionUser}
              onSaveUser={handleSaveUser}
              onDeleteUser={handleDeleteUser}
            />
          )}

          {currentPage === 'cashiers' && authUser && (
            <CashierManagement />
          )}

          {currentPage === 'super_admin' && authUser && isSuperAdmin && (
            <SuperAdminView />
          )}
          </LicenseGuard>
        </main>
      </div>

      {/* -------------------------------------------------------------
          4. MODALS: Barcode Scanner, Thermal Receipt & MultiDevice
      ------------------------------------------------------------- */}
      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScan={handleScanCode}
        products={products}
        continuous={scannerTarget === 'cart'}
        title={
          scannerTarget === 'cart'
            ? 'Scan Barcode Kasir'
            : scannerTarget === 'purchase'
            ? 'Scan Barcode Pembelian Masuk'
            : 'Scan Barcode Produk'
        }
      />

      <ThermalReceipt
        transaction={currentReceipt}
        branding={branding}
        printerConfig={printerConfig}
        autoTriggerPrint={autoTriggerPrint}
        onAutoPrintHandled={() => setAutoTriggerPrint(false)}
        onClose={() => {
          setCurrentReceipt(null);
          setAutoTriggerPrint(false);
        }}
      />

      <A4GroceryInvoice
        transaction={selectedA4Invoice}
        branding={branding}
        onClose={() => setSelectedA4Invoice(null)}
      />

      <EditTransactionModal
        transaction={editingTransaction}
        products={products}
        onSave={handleSaveEditedTransaction}
        onVoid={handleVoidTransaction}
        onClose={() => setEditingTransaction(null)}
      />

      <MultiDeviceModal
        isOpen={isDeviceModalOpen}
        onClose={() => setIsDeviceModalOpen(false)}
        currentDevice={currentDevice}
        onSaveDevice={handleSaveDevice}
        supabaseConfig={supabaseConfig}
        onSaveSupabaseConfig={handleSaveSupabaseConfig}
        onOpenSupabaseGuide={() => setCurrentPage('cloud')}
        onTriggerSync={async () => {
          const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.anonKey);
          if (client) await syncAllDataFromCloud(client, false, effectiveStoreId);
        }}
        activeStoreId={effectiveStoreId}
        activeUserId={effectiveCashierId}
        localStoreData={{
          branding,
          printerConfig,
          users,
          products,
          suppliers,
          purchases,
          expenses,
          stockOuts,
          openingBalances
        }}
      />

      {/* -------------------------------------------------------------
          5. MOBILE BOTTOM NAVIGATION (Android Smartphone Experience)
      ------------------------------------------------------------- */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-900/95 border-t border-slate-800 px-2 py-1.5 flex items-center justify-around backdrop-blur-md shadow-2xl">
        <button
          onClick={() => setCurrentPage('pos')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${
            currentPage === 'pos' ? 'text-amber-400 font-black' : 'text-slate-400 hover:text-white'
          }`}
        >
          <ReceiptText className="h-4 w-4" />
          <span>Kasir POS</span>
        </button>

        <button
          onClick={() => setCurrentPage('products')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${
            currentPage === 'products' ? 'text-amber-400 font-black' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Package className="h-4 w-4" />
          <span>Produk</span>
        </button>

        {/* Quick Camera Scan Center Floating Button */}
        <button
          onClick={() => {
            setScannerTarget('cart');
            setIsScannerOpen(true);
          }}
          className="flex flex-col items-center justify-center h-11 w-11 rounded-2xl bg-gradient-to-tr from-amber-500 to-amber-400 text-slate-950 font-black shadow-lg shadow-amber-500/30 active:scale-95 -mt-3.5 border-2 border-slate-900"
          title="Scan Barcode Cepat Kamera"
        >
          <Camera className="h-5 w-5" />
        </button>

        <button
          onClick={() => setCurrentPage('reports')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${
            currentPage === 'reports' ? 'text-amber-400 font-black' : 'text-slate-400 hover:text-white'
          }`}
        >
          <TrendingUp className="h-4 w-4" />
          <span>Laporan</span>
        </button>

        <button
          onClick={() => setIsSidebarOpen(true)}
          className="flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-bold text-slate-400 hover:text-white transition-all"
        >
          <Menu className="h-4 w-4" />
          <span>Menu Lain</span>
        </button>
      </div>
    </div>
  );
}
