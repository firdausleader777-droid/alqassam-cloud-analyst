import { useState, useMemo, useEffect } from 'react';
import { Product, CartItem, Transaction, TransactionItem } from '../types';
import { formatRupiah, playBeep, playErrorBeep } from '../utils/storage';
import {
  calculateFifoCogsForQty,
  checkProductPriceHealth,
  getActiveFifoUnitCost
} from '../utils/fifoCost';
import {
  Search,
  Camera,
  Trash2,
  Plus,
  Minus,
  ShoppingBag,
  Receipt,
  Edit3,
  X,
  CreditCard,
  Banknote,
  QrCode,
  ArrowRight,
  User,
  Clock,
  RotateCcw,
  CheckCircle,
  Percent,
  Tag,
  LayoutGrid,
  List,
  Sparkles,
  Zap,
  AlertTriangle
} from 'lucide-react';

interface PosViewProps {
  products: Product[];
  cashierName: string;
  onCheckout: (transaction: Transaction) => void;
  onOpenScanner: () => void;
  onTriggerReceipt?: (trx: Transaction) => void;
  scannerResult?: string | null;
  onClearScannerResult?: () => void;
}

interface HeldOrder {
  id: string;
  heldAt: string;
  customerName: string;
  items: CartItem[];
  priceMode: 'retail' | 'grosir';
  discountAmount: number;
  discountType: 'pct' | 'amt';
}

export function PosView({
  products,
  cashierName,
  onCheckout,
  onOpenScanner,
  scannerResult,
  onClearScannerResult
}: PosViewProps) {
  // Navigation & Catalog States
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [catalogLayout, setCatalogLayout] = useState<'grid' | 'list'>('grid');
  const [priceMode, setPriceMode] = useState<'retail' | 'grosir'>('retail');
  const [scannerFeedback, setScannerFeedback] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<'catalog' | 'cart'>('catalog');

  // Cart & Order States
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerName, setCustomerName] = useState('Pelanggan Umum');
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [discountType, setDiscountType] = useState<'pct' | 'amt'>('pct');

  // Hold / Recall Orders (Fitur khas Accurate POS)
  const [heldOrders, setHeldOrders] = useState<HeldOrder[]>([]);
  const [isHeldModalOpen, setIsHeldModalOpen] = useState(false);

  // Quick Item Edit Modal State (Edit Qty, Harga Khusus, Diskon, Catatan)
  const [editingItem, setEditingItem] = useState<{
    item: CartItem;
    qty: number;
    customPrice: number;
    discount: number;
    note: string;
  } | null>(null);

  // Payment / Checkout Modal State (Accurate POS Style)
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'qris' | 'transfer' | 'card'>('cash');
  const [cashReceived, setCashReceived] = useState<number>(0);

  // Extract unique categories
  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return ['all', ...Array.from(set)];
  }, [products]);

  // Filtered Products
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchCategory = selectedCategory === 'all' || p.category === selectedCategory;
      const term = searchTerm.trim().toLowerCase();
      const matchSearch =
        !term ||
        p.name.toLowerCase().includes(term) ||
        p.sku.toLowerCase().includes(term) ||
        (p.barcode || '').toLowerCase().includes(term);
      return matchCategory && matchSearch;
    });
  }, [products, selectedCategory, searchTerm]);

  // Add to Cart
  const handleAddToCart = (product: Product) => {
    if (product.stock <= 0) {
      playErrorBeep();
      setScannerFeedback(`⚠️ Stok produk "${product.name}" sudah habis (0 pcs).`);
      setTimeout(() => setScannerFeedback(null), 3200);
      return;
    }

    let reachedMax = false;
    setCart((prev) => {
      const existing = prev.find((item) => item.id === product.id);
      if (existing) {
        if (existing.qty >= product.stock) {
          reachedMax = true;
          return prev;
        }
        return prev.map((item) =>
          item.id === product.id ? { ...item, qty: item.qty + 1 } : item
        );
      }
      return [
        ...prev,
        {
          id: product.id,
          name: product.name,
          qty: 1,
          buy: getActiveFifoUnitCost(product),
          retail: product.retail,
          grosir: product.grosir,
          grosirMin: product.grosirMin,
          customPrice: undefined,
          discount: 0,
          note: ''
        }
      ];
    });
    if (reachedMax) {
      playErrorBeep();
      setScannerFeedback(`⚠️ Maksimal kuantitas "${product.name}" adalah ${product.stock} pcs sesuai stok.`);
      setTimeout(() => setScannerFeedback(null), 3200);
      return;
    }
    playBeep();
  };

  // Change Qty by delta (+1 / -1)
  const handleQtyChange = (productId: string, delta: number) => {
    const product = products.find((p) => p.id === productId);
    let exceeded = false;
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.id === productId) {
            const nextQty = item.qty + delta;
            if (product && nextQty > product.stock) {
              exceeded = true;
              return item;
            }
            return { ...item, qty: nextQty };
          }
          return item;
        })
        .filter((item) => item.qty > 0)
    );
    if (exceeded && product) {
      playErrorBeep();
      setScannerFeedback(`⚠️ Kuantitas melebihi stok tersedia (${product.stock} pcs).`);
      setTimeout(() => setScannerFeedback(null), 3000);
    }
  };

  // Set direct quantity (input text/number)
  const handleSetDirectQty = (productId: string, val: number) => {
    const product = products.find((p) => p.id === productId);
    const safeQty = Math.max(1, Math.floor(val || 1));
    if (product && safeQty > product.stock) {
      playErrorBeep();
      setScannerFeedback(`⚠️ Kuantitas melebihi stok (${product.stock} pcs). Disetel ke ${product.stock}.`);
      setTimeout(() => setScannerFeedback(null), 3000);
      setCart((prev) =>
        prev.map((item) => (item.id === productId ? { ...item, qty: product.stock } : item))
      );
      return;
    }
    setCart((prev) =>
      prev.map((item) => (item.id === productId ? { ...item, qty: safeQty } : item))
    );
  };

  // Remove single item from cart (1-click trash)
  const handleRemoveItem = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.id !== productId));
  };

  // Handle Barcode Scan / Enter
  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const code = searchTerm.trim().toLowerCase();
      if (!code) return;

      const found = products.find(
        (p) =>
          p.barcode?.toLowerCase() === code ||
          p.sku.toLowerCase() === code ||
          p.id.toLowerCase() === code
      );

      if (found) {
        handleAddToCart(found);
        setSearchTerm('');
        setScannerFeedback(`✓ Ditambahkan: ${found.name}`);
        setTimeout(() => setScannerFeedback(null), 2500);
      } else {
        setScannerFeedback(`Kode "${code}" tidak ditemukan dalam daftar produk.`);
        setTimeout(() => setScannerFeedback(null), 3000);
      }
    }
  };

  // Handle Barcode Scanned by Camera
  useEffect(() => {
    if (scannerResult) {
      const code = scannerResult.trim().toLowerCase();
      const found = products.find(
        (p) =>
          p.barcode?.toLowerCase() === code ||
          p.sku.toLowerCase() === code ||
          p.id.toLowerCase() === code
      );

      if (found) {
        if (found.stock > 0) {
          handleAddToCart(found);
          setScannerFeedback(`✓ Berhasil memindai "${found.name}" ke keranjang!`);
          setTimeout(() => setScannerFeedback(null), 3000);
        } else {
          setScannerFeedback(`⚠️ Stok produk "${found.name}" habis (0 pcs).`);
          setTimeout(() => setScannerFeedback(null), 3500);
        }
      } else {
        setScannerFeedback(`⚠️ Produk dengan kode "${scannerResult}" tidak ditemukan.`);
        setTimeout(() => setScannerFeedback(null), 3500);
      }
      onClearScannerResult?.();
    }
  }, [scannerResult, products, onClearScannerResult]);

  // Support for Physical USB/Bluetooth Handheld Barcode Scanners (HID keyboard emulation)
  useEffect(() => {
    let buffer = '';
    let lastKeyTime = Date.now();

    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      const isInput = activeTag === 'input' || activeTag === 'textarea';

      const now = Date.now();
      const timeDiff = now - lastKeyTime;
      lastKeyTime = now;

      if (e.key === 'Enter') {
        if (buffer.length >= 3) {
          const scannedCode = buffer.trim().toLowerCase();
          buffer = '';
          const found = products.find(
            (p) =>
              p.barcode?.toLowerCase() === scannedCode ||
              p.sku.toLowerCase() === scannedCode ||
              p.id.toLowerCase() === scannedCode
          );

          if (found) {
            handleAddToCart(found);
            setScannerFeedback(`✓ Scan USB: "${found.name}"`);
            setTimeout(() => setScannerFeedback(null), 3000);
          } else {
            setScannerFeedback(`⚠️ Barcode "${scannedCode}" tidak ditemukan.`);
            setTimeout(() => setScannerFeedback(null), 3500);
          }
        }
        return;
      }

      // If user is manually typing into another form field slowly, clear buffer
      if (isInput && timeDiff > 60) {
        buffer = '';
        return;
      }

      if (e.key.length === 1) {
        if (timeDiff > 65) {
          buffer = e.key;
        } else {
          buffer += e.key;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [products]);

  // F2 Shortcut to open camera barcode scanner
  useEffect(() => {
    const handleF2 = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        onOpenScanner();
      }
    };
    window.addEventListener('keydown', handleF2);
    return () => window.removeEventListener('keydown', handleF2);
  }, [onOpenScanner]);

  // Cart Calculations
  const subtotal = useMemo(() => {
    return cart.reduce((sum, item) => {
      const isUsingGrosir = priceMode === 'grosir' && item.qty >= item.grosirMin;
      const basePrice = item.customPrice !== undefined ? item.customPrice : (isUsingGrosir ? item.grosir : item.retail);
      const effectivePrice = Math.max(0, basePrice - (item.discount || 0));
      return sum + effectivePrice * item.qty;
    }, 0);
  }, [cart, priceMode]);

  const discountValue = useMemo(() => {
    if (discountType === 'pct') {
      return subtotal * (Math.min(discountAmount, 100) / 100);
    }
    return Math.min(discountAmount, subtotal);
  }, [subtotal, discountAmount, discountType]);

  const grandTotal = Math.max(0, subtotal - discountValue);
  const totalCartQty = cart.reduce((sum, item) => sum + item.qty, 0);

  // Live FIFO COGS & Price-Below-Cost Analysis across Cart
  const cartFifoAnalysis = useMemo(() => {
    let totalCartCogs = 0;
    let anyItemBelowCost = false;

    for (const item of cart) {
      const prod = products.find((p) => p.id === item.id);
      const fifo = calculateFifoCogsForQty(prod, item.qty, item.buy);
      const isUsingGrosir = priceMode === 'grosir' && item.qty >= item.grosirMin;
      const basePrice =
        item.customPrice !== undefined ? item.customPrice : isUsingGrosir ? item.grosir : item.retail;
      const effectiveUnitPrice = Math.max(0, basePrice - (item.discount || 0));
      const lineTotal = effectiveUnitPrice * item.qty;

      totalCartCogs += fifo.totalCost;
      if (fifo.totalCost > 0 && lineTotal < fifo.totalCost) {
        anyItemBelowCost = true;
      }
    }

    const totalBelowCost = totalCartCogs > 0 && grandTotal < totalCartCogs;
    const totalLoss = Math.max(0, totalCartCogs - grandTotal);

    return {
      totalCartCogs,
      anyItemBelowCost,
      totalBelowCost,
      hasPriceWarning: anyItemBelowCost || totalBelowCost,
      totalLoss
    };
  }, [cart, products, priceMode, grandTotal]);

  // Cash Change Calculation
  const cashChange = Math.max(0, cashReceived - grandTotal);
  const isCashSufficient = paymentMethod !== 'cash' || cashReceived >= grandTotal;

  // Open Payment Modal
  const handleOpenPayment = () => {
    if (cart.length === 0) {
      playErrorBeep();
      setScannerFeedback('Keranjang belanja masih kosong.');
      setTimeout(() => setScannerFeedback(null), 2500);
      return;
    }
    setPaymentMethod('cash');
    setCashReceived(grandTotal); // default to exact amount
    setIsPayModalOpen(true);
  };

  // Complete Transaction using exact FIFO COGS
  const handleFinalCheckout = () => {
    if (paymentMethod === 'cash' && cashReceived < grandTotal) {
      playErrorBeep();
      setScannerFeedback(`⚠️ Uang diterima (${formatRupiah(cashReceived)}) kurang dari total tagihan!`);
      setTimeout(() => setScannerFeedback(null), 3000);
      return;
    }

    let calculatedProfit = 0;
    const trxItems: TransactionItem[] = cart.map((item) => {
      const prod = products.find((p) => p.id === item.id);
      const fifo = calculateFifoCogsForQty(prod, item.qty, item.buy);
      const isUsingGrosir = priceMode === 'grosir' && item.qty >= item.grosirMin;
      const basePrice = item.customPrice !== undefined ? item.customPrice : (isUsingGrosir ? item.grosir : item.retail);
      const effectivePrice = Math.max(0, basePrice - (item.discount || 0));
      const lineRevenue = effectivePrice * item.qty;

      calculatedProfit += lineRevenue - fifo.totalCost;
      return {
        productId: item.id,
        name: item.name,
        qty: item.qty,
        price: effectivePrice,
        discount: item.discount,
        note: item.note,
        cogs: fifo.totalCost
      };
    });

    calculatedProfit -= discountValue;

    const newTransaction: Transaction = {
      id: 'TRX' + Date.now(),
      date: new Date().toISOString(),
      cashier: cashierName,
      customerName: customerName.trim() || 'Pelanggan Umum',
      paymentMethod,
      amountPaid: paymentMethod === 'cash' ? cashReceived : grandTotal,
      change: paymentMethod === 'cash' ? cashChange : 0,
      mode: priceMode,
      items: trxItems,
      subtotal,
      discount: discountValue,
      total: grandTotal,
      profit: calculatedProfit
    };

    onCheckout(newTransaction);
    setIsPayModalOpen(false);
    setCart([]);
    setDiscountAmount(0);
    setCustomerName('Pelanggan Umum');
  };

  // Hold Bill / Tahan Pesanan (Accurate POS Style)
  const handleHoldOrder = () => {
    if (cart.length === 0) {
      playErrorBeep();
      setScannerFeedback('Keranjang masih kosong, tidak ada pesanan untuk ditahan.');
      setTimeout(() => setScannerFeedback(null), 2500);
      return;
    }
    const newHold: HeldOrder = {
      id: 'HOLD-' + Date.now(),
      heldAt: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
      customerName: customerName.trim() || 'Pelanggan Umum',
      items: [...cart],
      priceMode,
      discountAmount,
      discountType
    };
    setHeldOrders((prev) => [newHold, ...prev]);
    setCart([]);
    setDiscountAmount(0);
    setCustomerName('Pelanggan Umum');
    setScannerFeedback(`✓ Pesanan "${newHold.customerName}" ditahan sementara.`);
    setTimeout(() => setScannerFeedback(null), 3000);
  };

  // Recall Held Order
  const handleRestoreHeldOrder = (order: HeldOrder) => {
    if (cart.length > 0) {
      if (!confirm('Keranjang saat ini berisi barang. Timpa keranjang dengan pesanan yang ditahan?')) {
        return;
      }
    }
    setCart(order.items);
    setCustomerName(order.customerName);
    setPriceMode(order.priceMode);
    setDiscountAmount(order.discountAmount);
    setDiscountType(order.discountType);
    setHeldOrders((prev) => prev.filter((h) => h.id !== order.id));
    setIsHeldModalOpen(false);
    if (mobileTab === 'catalog') setMobileTab('cart');
  };

  // Quick Edit Item Save
  const handleSaveItemEdit = () => {
    if (!editingItem) return;
    setCart((prev) =>
      prev.map((it) => {
        if (it.id === editingItem.item.id) {
          return {
            ...it,
            qty: editingItem.qty,
            customPrice: editingItem.customPrice > 0 ? editingItem.customPrice : undefined,
            discount: editingItem.discount,
            note: editingItem.note.trim()
          };
        }
        return it;
      })
    );
    setEditingItem(null);
  };

  return (
    <div className="flex flex-col h-full space-y-3 font-sans">
      {/* Mobile Tab Switcher */}
      <div className="lg:hidden flex rounded-xl bg-slate-900 p-1 border border-slate-800">
        <button
          onClick={() => setMobileTab('catalog')}
          className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
            mobileTab === 'catalog'
              ? 'bg-amber-400 text-slate-950 shadow-sm'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <span>📦 Katalog Produk</span>
        </button>
        <button
          onClick={() => setMobileTab('cart')}
          className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
            mobileTab === 'cart'
              ? 'bg-amber-400 text-slate-950 shadow-sm'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <ShoppingBag className="h-3.5 w-3.5" />
          <span>Keranjang ({totalCartQty})</span>
          {cart.length > 0 && (
            <span className="text-[10px] bg-slate-950 text-amber-400 px-2 py-0.5 rounded-full font-bold ml-1">
              {formatRupiah(grandTotal)}
            </span>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0">
        {/* ============================================================= */}
        {/* LEFT COLUMN: PRODUCT CATALOG (7 COLS)                          */}
        {/* ============================================================= */}
        <div
          className={`lg:col-span-7 flex flex-col space-y-3 ${
            mobileTab === 'cart' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Top Search & Actions Bar */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="🔍 Cari nama / SKU / scan barcode (tekan Enter)..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={handleBarcodeEnter}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 py-2.5 pl-10 pr-9 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none transition-colors"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <button
              onClick={onOpenScanner}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-3.5 py-2.5 text-xs font-bold text-slate-950 transition-all shadow-md active:scale-95 shrink-0"
              title="Pindai barcode lewat kamera"
            >
              <Camera className="h-4 w-4" />
              <span className="hidden sm:inline">Kamera</span>
            </button>

            {/* Layout Toggle (Grid vs Compact List) */}
            <div className="flex rounded-xl bg-slate-900 p-1 border border-slate-800 shrink-0">
              <button
                onClick={() => setCatalogLayout('grid')}
                className={`p-1.5 rounded-lg transition-colors ${
                  catalogLayout === 'grid' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
                title="Tampilan Grid Kartu"
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                onClick={() => setCatalogLayout('list')}
                className={`p-1.5 rounded-lg transition-colors ${
                  catalogLayout === 'list' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
                title="Tampilan Daftar Padat Cepat"
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
            {categories.map((cat) => {
              const isSelected = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg font-semibold shrink-0 transition-all ${
                    isSelected
                      ? 'bg-amber-400 text-slate-950 shadow-sm'
                      : 'bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800'
                  }`}
                >
                  {cat === 'all' ? '✨ Semua Kategori' : cat}
                </button>
              );
            })}
          </div>

          {/* Scanner Feedback Notification */}
          {scannerFeedback && (
            <div className="text-xs px-3 py-2 rounded-xl bg-amber-950/40 text-amber-300 border border-amber-500/30 flex items-center gap-2 animate-fade-in">
              <Sparkles className="h-4 w-4 shrink-0 text-amber-400" />
              <span>{scannerFeedback}</span>
            </div>
          )}

          {/* Products Catalog View */}
          <div className="flex-1 overflow-y-auto max-h-[calc(100vh-250px)] pr-1">
            {filteredProducts.length === 0 ? (
              <div className="py-16 text-center text-slate-500 text-xs">
                Tidak ada produk ditemukan untuk kata kunci atau kategori ini.
              </div>
            ) : catalogLayout === 'grid' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {filteredProducts.map((p) => {
                  const isUsingGrosir = priceMode === 'grosir';
                  const price = isUsingGrosir ? p.grosir : p.retail;
                  const isEmpty = p.stock <= 0;
                  const isLow = !isEmpty && p.stock <= (p.minStock ?? 5);
                  const health = checkProductPriceHealth(p);
                  const modeBelowCost = isUsingGrosir && p.grosir > 0 ? health.grosirBelowCost : health.retailBelowCost;

                  return (
                    <button
                      key={p.id}
                      onClick={() => handleAddToCart(p)}
                      disabled={isEmpty}
                      className={`flex flex-col text-left p-3 rounded-2xl border transition-all text-xs relative group ${
                        isEmpty
                          ? 'border-slate-800 bg-slate-950/40 opacity-40 cursor-not-allowed'
                          : modeBelowCost
                          ? 'border-red-500/40 bg-red-950/15 hover:border-red-400 active:scale-98 shadow-sm'
                          : 'border-slate-800 bg-slate-900 hover:border-amber-400 hover:bg-slate-850 active:scale-98 shadow-sm'
                      }`}
                    >
                      <div className="font-bold text-white line-clamp-2 min-h-[34px] leading-tight">
                        {p.name}
                      </div>

                      <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                        <span className={`text-sm font-black ${modeBelowCost ? 'text-red-400' : 'text-amber-400'}`}>
                          {formatRupiah(price)}
                        </span>
                        {modeBelowCost && (
                          <span className="rounded bg-red-500/20 border border-red-500/40 px-1 py-0.5 text-[9px] font-bold text-red-300">
                            &lt; Modal
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-mono text-[10px] text-slate-400 truncate max-w-[70px]">
                          {p.sku}
                        </span>
                        <span
                          className={`font-bold px-1.5 py-0.5 rounded text-[10px] ${
                            isEmpty
                              ? 'bg-rose-500/20 text-rose-300'
                              : isLow
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {isEmpty ? 'Habis' : `Stok: ${p.stock}`}
                        </span>
                      </div>

                      {/* Grosir Tag */}
                      {p.grosir > 0 && (
                        <div className={`mt-1 text-[9.5px] ${health.grosirBelowCost ? 'text-red-300 font-semibold' : 'text-slate-400'}`}>
                          Grosir: {formatRupiah(p.grosir)} (&ge;{p.grosirMin})
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              /* Compact List View (Fast Retail) */
              <div className="space-y-1.5">
                {filteredProducts.map((p) => {
                  const isUsingGrosir = priceMode === 'grosir';
                  const price = isUsingGrosir ? p.grosir : p.retail;
                  const isEmpty = p.stock <= 0;
                  const isLow = !isEmpty && p.stock <= (p.minStock ?? 5);
                  const health = checkProductPriceHealth(p);
                  const modeBelowCost = isUsingGrosir && p.grosir > 0 ? health.grosirBelowCost : health.retailBelowCost;

                  return (
                    <button
                      key={p.id}
                      onClick={() => handleAddToCart(p)}
                      disabled={isEmpty}
                      className={`w-full flex items-center justify-between p-2.5 rounded-xl border text-xs transition-all ${
                        isEmpty
                          ? 'border-slate-800 bg-slate-950/40 opacity-40 cursor-not-allowed'
                          : modeBelowCost
                          ? 'border-red-500/40 bg-red-950/15 hover:border-red-400 active:scale-98'
                          : 'border-slate-800 bg-slate-900 hover:border-amber-400 hover:bg-slate-850 active:scale-98'
                      }`}
                    >
                      <div className="text-left flex-1 min-w-0 pr-3">
                        <div className="font-bold text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{p.name}</span>
                          {modeBelowCost && (
                            <span className="rounded bg-red-500/20 border border-red-500/40 px-1.5 py-0.5 text-[9px] font-bold text-red-300 shrink-0">
                              &lt; Modal
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-slate-400 flex items-center gap-2 mt-0.5">
                          <span className="font-mono">{p.sku}</span>
                          <span>&bull;</span>
                          <span>{p.category || 'Umum'}</span>
                        </div>
                      </div>

                      <div className="text-right flex items-center gap-3 shrink-0">
                        <div>
                          <div className={`font-black text-sm ${modeBelowCost ? 'text-red-400' : 'text-amber-400'}`}>
                            {formatRupiah(price)}
                          </div>
                          <div
                            className={`text-[10px] font-bold ${
                              isEmpty ? 'text-rose-400' : isLow ? 'text-amber-400' : 'text-emerald-400'
                            }`}
                          >
                            {isEmpty ? 'Habis (0)' : `Stok: ${p.stock}`}
                          </div>
                        </div>
                        <div className="h-7 w-7 rounded-lg bg-amber-500/15 text-amber-300 flex items-center justify-center font-bold">
                          +
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* ============================================================= */}
        {/* RIGHT COLUMN: ACCURATE POS CART & CHECKOUT (5 COLS)           */}
        {/* ============================================================= */}
        <div
          className={`lg:col-span-5 rounded-3xl border border-slate-800 bg-slate-900 p-4 sm:p-5 flex flex-col justify-between shadow-2xl ${
            mobileTab === 'catalog' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="flex flex-col min-h-0 flex-1">
            {/* Cart Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 gap-2">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                  <ShoppingBag className="h-4 w-4" />
                </div>
                <div>
                  <div className="font-bold text-white text-sm flex items-center gap-1.5">
                    <span>Keranjang Transaksi</span>
                    <span className="text-[10.5px] bg-amber-400 text-slate-950 font-black px-1.5 py-0.2 rounded-md">
                      {totalCartQty}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Kasir: <b className="text-slate-300">{cashierName}</b>
                  </div>
                </div>
              </div>

              {/* Price Mode: Eceran vs Grosir */}
              <div className="flex rounded-xl bg-slate-950 p-1 border border-slate-800 shrink-0">
                <button
                  type="button"
                  onClick={() => setPriceMode('retail')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                    priceMode === 'retail'
                      ? 'bg-amber-400 text-slate-950 shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Eceran
                </button>
                <button
                  type="button"
                  onClick={() => setPriceMode('grosir')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                    priceMode === 'grosir'
                      ? 'bg-amber-400 text-slate-950 shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Grosir
                </button>
              </div>
            </div>

            {/* Customer & Hold Bill Toolbar (Accurate POS Feature) */}
            <div className="py-2.5 border-b border-slate-800/80 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nama Pelanggan (Umum)"
                  className="bg-transparent border-none text-slate-200 text-xs focus:outline-none focus:ring-0 w-full truncate placeholder-slate-500 font-medium"
                />
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {/* Hold Bill */}
                <button
                  type="button"
                  onClick={handleHoldOrder}
                  disabled={cart.length === 0}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-750 text-slate-300 text-[11px] font-semibold border border-slate-700 disabled:opacity-40 transition-colors"
                  title="Tahan transaksi pelanggan ini sementara"
                >
                  <Clock className="h-3 w-3 text-amber-400" />
                  <span>Tahan</span>
                </button>

                {/* Recall Held Orders */}
                {heldOrders.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsHeldModalOpen(true)}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/20 text-amber-300 text-[11px] font-bold border border-amber-500/40 animate-pulse"
                    title="Buka pesanan yang sedang ditahan"
                  >
                    <span>Nota Ditahan ({heldOrders.length})</span>
                  </button>
                )}
              </div>
            </div>

            {/* Cart Items List - Clean, Spacious, Professional Layout */}
            <div className="flex-1 overflow-y-auto max-h-[300px] sm:max-h-[330px] my-2 pr-1 divide-y divide-slate-800/60">
              {cart.length === 0 ? (
                <div className="py-16 text-center text-slate-500 text-xs">
                  <ShoppingBag className="h-9 w-9 mx-auto mb-2 text-slate-700" />
                  Keranjang masih kosong.<br />
                  Klik produk dari katalog atau scan barcode untuk menambah.
                </div>
              ) : (
                cart.map((item) => {
                  const prod = products.find((p) => p.id === item.id);
                  const fifo = calculateFifoCogsForQty(prod, item.qty, item.buy);
                  const isUsingGrosir = priceMode === 'grosir' && item.qty >= item.grosirMin;
                  const basePrice = item.customPrice !== undefined ? item.customPrice : (isUsingGrosir ? item.grosir : item.retail);
                  const effectiveUnitPrice = Math.max(0, basePrice - (item.discount || 0));
                  const lineTotal = effectiveUnitPrice * item.qty;
                  const isBelowCost = fifo.totalCost > 0 && lineTotal < fifo.totalCost;

                  return (
                    <div
                      key={item.id}
                      className={`py-2.5 flex items-center justify-between gap-2 text-xs group rounded-xl px-1.5 transition-colors ${
                        isBelowCost
                          ? 'bg-red-950/25 border border-red-500/35 my-0.5'
                          : 'hover:bg-slate-850/50'
                      }`}
                    >
                      {/* Product Name & Details */}
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-white text-xs leading-snug truncate">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className={isBelowCost ? 'text-red-300 font-semibold' : ''}>
                            {formatRupiah(basePrice)}
                          </span>
                          {isUsingGrosir && (
                            <span className="rounded bg-amber-400/20 text-amber-300 px-1 py-0.2 text-[9.5px] font-bold">
                              Grosir
                            </span>
                          )}
                          {item.discount && item.discount > 0 ? (
                            <span className="rounded bg-rose-500/20 text-rose-300 px-1 py-0.2 text-[9.5px] font-bold">
                              Diskon -{formatRupiah(item.discount)}
                            </span>
                          ) : null}
                          {item.note ? (
                            <span className="text-[10px] text-amber-300/80 italic truncate max-w-[100px]">
                              *{item.note}
                            </span>
                          ) : null}
                        </div>
                        {isBelowCost && (
                          <div className="text-[10px] text-red-400 font-semibold mt-0.5">
                            &lt; Modal FIFO ({formatRupiah(fifo.activeUnitCost)}) &middot; Rugi {formatRupiah(fifo.totalCost - lineTotal)}
                          </div>
                        )}
                        {fifo.breakdown.length > 1 && (
                          <div className="text-[10px] text-amber-300/80 mt-0.5">
                            FIFO: {fifo.breakdown.map((b) => `${b.qty}×${formatRupiah(b.unitCost)}`).join(' + ')}
                          </div>
                        )}
                      </div>

                      {/* Direct Quantity Stepper & Manual Input */}
                      <div className="flex items-center gap-1 bg-slate-950 rounded-lg p-1 border border-slate-800 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleQtyChange(item.id, -1)}
                          className="h-6 w-6 rounded bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center transition-colors"
                          title="Kurangi 1"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <input
                          type="number"
                          min="1"
                          value={item.qty}
                          onChange={(e) => handleSetDirectQty(item.id, Number(e.target.value))}
                          className="w-8 text-center font-bold text-white text-xs bg-transparent border-none focus:outline-none focus:ring-0 p-0"
                          title="Klik untuk ketik kuantitas langsung"
                        />
                        <button
                          type="button"
                          onClick={() => handleQtyChange(item.id, 1)}
                          className="h-6 w-6 rounded bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center transition-colors"
                          title="Tambah 1"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>

                      {/* Subtotal */}
                      <div className={`w-20 text-right font-black text-xs shrink-0 ${isBelowCost ? 'text-red-400' : 'text-amber-400'}`}>
                        {formatRupiah(lineTotal)}
                      </div>

                      {/* Quick Actions: Edit Item & Direct Trash Delete */}
                      <div className="flex items-center gap-1 shrink-0">
                        {/* Edit Button */}
                        <button
                          type="button"
                          onClick={() =>
                            setEditingItem({
                              item,
                              qty: item.qty,
                              customPrice: item.customPrice || basePrice,
                              discount: item.discount || 0,
                              note: item.note || ''
                            })
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-amber-400 hover:bg-slate-800 transition-colors"
                          title="Edit harga khusus, diskon per item, atau catatan"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>

                        {/* Direct Delete (1-Click Trash) */}
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 transition-colors"
                          title="Hapus item dari keranjang"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* ============================================================= */}
          {/* BOTTOM SUMMARY & ACTIONS                                     */}
          {/* ============================================================= */}
          <div className="pt-3 border-t border-slate-800 space-y-3 shrink-0">
            {/* Quick Discount Controls */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-400 flex items-center gap-1">
                <Tag className="h-3 w-3 text-amber-400" />
                Diskon Nota
              </span>
              <div className="flex items-center gap-1">
                {/* Presets */}
                <div className="hidden sm:flex gap-1 mr-1">
                  {[5, 10, 15].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => {
                        setDiscountType('pct');
                        setDiscountAmount(pct);
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                        discountType === 'pct' && discountAmount === pct
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min="0"
                  value={discountAmount || ''}
                  placeholder="0"
                  onChange={(e) => setDiscountAmount(Number(e.target.value) || 0)}
                  className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-right text-white focus:border-amber-400 focus:outline-none"
                />
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as 'pct' | 'amt')}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-300 focus:border-amber-400 focus:outline-none"
                >
                  <option value="pct">%</option>
                  <option value="amt">Rp</option>
                </select>
              </div>
            </div>

            {/* Calculations Breakdown */}
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Subtotal ({totalCartQty} item)</span>
                <span>{formatRupiah(subtotal)}</span>
              </div>
              {discountValue > 0 && (
                <div className="flex justify-between text-rose-400 font-semibold">
                  <span>Potongan Diskon</span>
                  <span>-{formatRupiah(discountValue)}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline pt-2 border-t border-slate-800">
                <span className="font-bold text-sm text-white">Total Tagihan</span>
                <span className="text-xl font-black text-amber-400 tracking-tight">
                  {formatRupiah(grandTotal)}
                </span>
              </div>
            </div>

            {cart.length > 0 && cartFifoAnalysis.hasPriceWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/50 bg-red-950/40 px-3 py-2 text-[11px] text-red-200">
                <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-red-300">
                    Peringatan: Harga Jual di Bawah Modal FIFO
                  </div>
                  <div className="text-red-200/90">
                    {cartFifoAnalysis.totalBelowCost
                      ? `Total tagihan lebih rendah dari modal FIFO (${formatRupiah(cartFifoAnalysis.totalCartCogs)}) · Estimasi rugi ${formatRupiah(cartFifoAnalysis.totalLoss)}.`
                      : 'Terdapat item di keranjang dengan harga jual di bawah modal batch FIFO.'}{' '}
                    Transaksi tetap dapat dilanjutkan.
                  </div>
                </div>
              </div>
            )}

            {/* Main Action Buttons */}
            <div className="grid grid-cols-12 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (cart.length > 0 && confirm('Kosongkan semua item di keranjang belanja?')) {
                    setCart([]);
                    setDiscountAmount(0);
                  }
                }}
                disabled={cart.length === 0}
                className="col-span-4 flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 text-slate-300 py-3 text-xs font-semibold disabled:opacity-40 transition-colors"
                title="Kosongkan seluruh keranjang"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>

              <button
                type="button"
                onClick={handleOpenPayment}
                disabled={cart.length === 0}
                className="col-span-8 flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:brightness-105 text-slate-950 py-3 text-xs font-black shadow-lg shadow-amber-500/20 disabled:opacity-40 transition-all active:scale-98"
              >
                <Receipt className="h-4 w-4" />
                <span>Bayar {cart.length > 0 ? `(${formatRupiah(grandTotal)})` : ''}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ============================================================= */}
      {/* MODAL 1: ACCURATE POS PAYMENT MODAL                           */}
      {/* ============================================================= */}
      {isPayModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-md rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-amber-400" />
                <div>
                  <h3 className="text-base font-black text-white">Pembayaran Kasir</h3>
                  <p className="text-[11px] text-slate-400">Atas nama: {customerName}</p>
                </div>
              </div>
              <button
                onClick={() => setIsPayModalOpen(false)}
                className="text-slate-400 hover:text-white transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Prominent Grand Total Display */}
            <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4 text-center">
              <div className="text-xs text-slate-400 uppercase tracking-widest font-semibold">
                Total Tagihan Belanja
              </div>
              <div className="text-3xl font-black text-amber-400 mt-1">
                {formatRupiah(grandTotal)}
              </div>
            </div>

            {cartFifoAnalysis.hasPriceWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/50 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200">
                <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-red-300">
                    Peringatan: Harga Jual / Diskon di Bawah Modal FIFO
                  </div>
                  <div className="text-[11px] text-red-200/90">
                    {cartFifoAnalysis.totalBelowCost
                      ? `Total tagihan di bawah modal FIFO (${formatRupiah(cartFifoAnalysis.totalCartCogs)}) · Rugi ${formatRupiah(cartFifoAnalysis.totalLoss)}.`
                      : 'Ada barang di keranjang yang dijual di bawah modal batch FIFO.'}{' '}
                    Tetap bisa dibayar jika disengaja.
                  </div>
                </div>
              </div>
            )}

            {/* Payment Method Selector */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                Pilih Metode Pembayaran
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'cash', label: 'Tunai', icon: Banknote },
                  { id: 'qris', label: 'QRIS', icon: QrCode },
                  { id: 'transfer', label: 'Transfer', icon: ArrowRight },
                  { id: 'card', label: 'Kartu', icon: CreditCard }
                ].map((m) => {
                  const Icon = m.icon;
                  const isActive = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(m.id as any);
                        if (m.id !== 'cash') setCashReceived(grandTotal);
                      }}
                      className={`flex flex-col items-center justify-center p-2.5 rounded-xl border text-xs font-bold transition-all ${
                        isActive
                          ? 'border-amber-400 bg-amber-400/20 text-white shadow-sm'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Icon className={`h-4 w-4 mb-1 ${isActive ? 'text-amber-400' : 'text-slate-400'}`} />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cash Denominations & Kembalian Calculator */}
            {paymentMethod === 'cash' && (
              <div className="space-y-3 rounded-2xl bg-slate-950/80 border border-slate-800 p-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Uang Tunai Diterima (Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={cashReceived || ''}
                    onChange={(e) => setCashReceived(Number(e.target.value) || 0)}
                    placeholder="Masukkan nominal uang..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-lg font-black text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>

                {/* Quick Cash Buttons */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCashReceived(grandTotal)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-750 text-amber-300 text-xs font-bold transition-colors"
                  >
                    Uang Pas
                  </button>
                  {[50000, 100000, 200000, 500000].map((nominal) => {
                    if (nominal < grandTotal && nominal * 2 < grandTotal) return null;
                    return (
                      <button
                        key={nominal}
                        type="button"
                        onClick={() => setCashReceived(nominal)}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-750 text-slate-300 text-xs font-semibold transition-colors"
                      >
                        {formatRupiah(nominal)}
                      </button>
                    );
                  })}
                </div>

                {/* Kembalian Highlight */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-sm">
                  <span className="font-semibold text-slate-300">Kembalian:</span>
                  <span
                    className={`font-black text-lg ${
                      cashReceived >= grandTotal ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {cashReceived >= grandTotal
                      ? formatRupiah(cashChange)
                      : `Kurang ${formatRupiah(grandTotal - cashReceived)}`}
                  </span>
                </div>
              </div>
            )}

            {/* Complete Payment Button */}
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsPayModalOpen(false)}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 text-slate-300 py-3 text-xs font-semibold transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleFinalCheckout}
                disabled={!isCashSufficient}
                className="flex-[2] flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 py-3 text-xs font-black shadow-lg shadow-amber-500/20 disabled:opacity-40 transition-all active:scale-98"
              >
                <Zap className="h-4 w-4 fill-slate-950" />
                <span>Bayar &amp; Cetak</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* MODAL 2: QUICK EDIT ITEM (Accurate POS Style)                  */}
      {/* ============================================================= */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-sm rounded-3xl border border-slate-700 bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="font-bold text-white text-sm truncate max-w-[240px]">
                {editingItem.item.name}
              </div>
              <button
                onClick={() => setEditingItem(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Kuantitas (Qty)</label>
                <input
                  type="number"
                  min="1"
                  value={editingItem.qty}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, qty: Math.max(1, Number(e.target.value) || 1) })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white font-bold text-sm focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Harga Satuan Khusus (Rp)</label>
                <input
                  type="number"
                  min="0"
                  step="500"
                  value={editingItem.customPrice}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, customPrice: Number(e.target.value) || 0 })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white font-bold text-sm focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Potongan Diskon per Item (Rp)</label>
                <input
                  type="number"
                  min="0"
                  step="500"
                  value={editingItem.discount}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, discount: Number(e.target.value) || 0 })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white font-bold text-sm focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Catatan Khusus (Varian / Permintaan)</label>
                <input
                  type="text"
                  placeholder="Contoh: Tanpa gula, Warna merah"
                  value={editingItem.note}
                  onChange={(e) => setEditingItem({ ...editingItem, note: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white text-xs focus:border-amber-400 focus:outline-none"
                />
              </div>

              {(() => {
                const editProd = products.find((p) => p.id === editingItem.item.id);
                const editFifo = calculateFifoCogsForQty(editProd, editingItem.qty, editingItem.item.buy);
                const netUnit = Math.max(0, editingItem.customPrice - editingItem.discount);
                const editLineTotal = netUnit * editingItem.qty;
                const isEditBelowCost = editFifo.totalCost > 0 && editLineTotal < editFifo.totalCost;

                return (
                  <div className="space-y-2">
                    <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-[11px] text-slate-300 flex items-center justify-between">
                      <span>Modal FIFO ({editingItem.qty} pcs)</span>
                      <span className="font-mono font-bold text-white">
                        {formatRupiah(editFifo.totalCost)} ({formatRupiah(editFifo.activeUnitCost)}/pcs)
                      </span>
                    </div>
                    {isEditBelowCost && (
                      <div className="flex items-start gap-2 rounded-xl border border-red-500/50 bg-red-950/40 px-3 py-2 text-[11px] text-red-200">
                        <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-red-300">
                            Peringatan: Harga Bersih di Bawah Modal FIFO
                          </div>
                          <div>
                            Estimasi rugi {formatRupiah(editFifo.totalCost - editLineTotal)}. Tetap bisa disimpan jika promo.
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="flex gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 text-slate-300 py-2.5 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveItemEdit}
                className="flex-1 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 py-2.5 text-xs font-bold"
              >
                Simpan Perubahan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* MODAL 3: HELD ORDERS LIST (Accurate POS Hold Feature)         */}
      {/* ============================================================= */}
      {isHeldModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-md rounded-3xl border border-slate-700 bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-amber-400" />
                <h3 className="text-base font-bold text-white">Daftar Transaksi Ditahan</h3>
              </div>
              <button
                onClick={() => setIsHeldModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1 text-xs">
              {heldOrders.length === 0 ? (
                <div className="py-8 text-center text-slate-500">
                  Tidak ada transaksi yang sedang ditahan.
                </div>
              ) : (
                heldOrders.map((ord) => {
                  const itemsCount = ord.items.reduce((s, it) => s + it.qty, 0);
                  const heldSubtotal = ord.items.reduce((s, it) => s + it.retail * it.qty, 0);

                  return (
                    <div
                      key={ord.id}
                      className="p-3 rounded-2xl border border-slate-800 bg-slate-950 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-bold text-white flex items-center gap-1.5">
                          <span>{ord.customerName}</span>
                          <span className="text-[10px] text-slate-400 font-normal">
                            ({ord.heldAt})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {itemsCount} item &bull; Total: {formatRupiah(heldSubtotal)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleRestoreHeldOrder(ord)}
                          className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors"
                        >
                          Buka
                        </button>
                        <button
                          type="button"
                          onClick={() => setHeldOrders((prev) => prev.filter((h) => h.id !== ord.id))}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setIsHeldModalOpen(false)}
                className="w-full rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-750 text-slate-300 py-2.5 text-xs font-semibold"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
