export const SUPABASE_SQL_SCHEMA = `-- ==============================================================================
-- SKRIP ALL-IN-ONE: BUAT SEMUA TABEL + ENABLE RLS + REALTIME + RPC STOK AMAN
-- Skrip ini otomatis membuat seluruh tabel (termasuk expenses, stock_outs,
-- transaction_items, purchases, opening_balances) & mengaktifkan Multi-Device Sync.
-- ==============================================================================

-- 1. Ekstensi UUID
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ------------------------------------------------------------------------------
-- 2. PEMBUATAN TABEL-TABEL UTAMA (CREATE TABLE IF NOT EXISTS)
-- ------------------------------------------------------------------------------

-- Tabel: suppliers (Pemasok)
CREATE TABLE IF NOT EXISTS public.suppliers (
    id TEXT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    contact VARCHAR(100),
    address TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Tabel: products (Master Produk dengan Kolom min_stock)
CREATE TABLE IF NOT EXISTS public.products (
    id TEXT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    sku VARCHAR(100),
    barcode VARCHAR(100),
    category VARCHAR(100) DEFAULT 'Umum',
    supplier_id TEXT REFERENCES public.suppliers(id) ON DELETE SET NULL,
    stock INTEGER NOT NULL DEFAULT 0,
    min_stock INTEGER NOT NULL DEFAULT 5,
    buy NUMERIC(15, 2) NOT NULL DEFAULT 0,
    retail NUMERIC(15, 2) NOT NULL DEFAULT 0,
    grosir NUMERIC(15, 2) NOT NULL DEFAULT 0,
    grosir_min INTEGER NOT NULL DEFAULT 6,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.products ADD COLUMN IF NOT EXISTS min_stock INTEGER NOT NULL DEFAULT 5;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_products_barcode ON public.products(barcode);
CREATE INDEX IF NOT EXISTS idx_products_sku ON public.products(sku);
CREATE INDEX IF NOT EXISTS idx_products_category ON public.products(category);
CREATE INDEX IF NOT EXISTS idx_products_stock ON public.products(stock);
CREATE INDEX IF NOT EXISTS idx_products_min_stock ON public.products(min_stock);
CREATE INDEX IF NOT EXISTS idx_products_updated_at ON public.products(updated_at);

-- Tabel: transactions (Riwayat Kasir & Multi-Device)
CREATE TABLE IF NOT EXISTS public.transactions (
    id TEXT PRIMARY KEY,
    date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    cashier VARCHAR(100) NOT NULL,
    device_id VARCHAR(50) DEFAULT 'pc-kasir-1',
    device_name VARCHAR(100) DEFAULT 'PC Kasir 1 (Utama)',
    mode VARCHAR(20) NOT NULL DEFAULT 'retail',
    subtotal NUMERIC(15, 2) NOT NULL DEFAULT 0,
    discount NUMERIC(15, 2) NOT NULL DEFAULT 0,
    total NUMERIC(15, 2) NOT NULL DEFAULT 0,
    profit NUMERIC(15, 2) NOT NULL DEFAULT 0,
    payment_method VARCHAR(30) DEFAULT 'cash',
    amount_paid NUMERIC(15, 2),
    change NUMERIC(15, 2),
    customer_name VARCHAR(255),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS device_id VARCHAR(50);
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS device_name VARCHAR(100);
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS payment_method VARCHAR(30) DEFAULT 'cash';
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(15, 2);
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS change NUMERIC(15, 2);
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS customer_name VARCHAR(255);
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
CREATE INDEX IF NOT EXISTS idx_transactions_date ON public.transactions(date);
CREATE INDEX IF NOT EXISTS idx_transactions_device ON public.transactions(device_id);

-- Tabel: transaction_items (Rincian Item Nota Transaksi)
CREATE TABLE IF NOT EXISTS public.transaction_items (
    id BIGSERIAL PRIMARY KEY,
    transaction_id TEXT NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
    product_id TEXT REFERENCES public.products(id) ON DELETE SET NULL,
    name VARCHAR(255) NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1,
    price NUMERIC(15, 2) NOT NULL DEFAULT 0,
    discount NUMERIC(15, 2) DEFAULT 0,
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.transaction_items ADD COLUMN IF NOT EXISTS product_id TEXT;
ALTER TABLE public.transaction_items ADD COLUMN IF NOT EXISTS discount NUMERIC(15, 2) DEFAULT 0;
ALTER TABLE public.transaction_items ADD COLUMN IF NOT EXISTS note TEXT;
CREATE INDEX IF NOT EXISTS idx_trx_items_trx_id ON public.transaction_items(transaction_id);

-- Tabel: purchases (Pembelian Restock)
CREATE TABLE IF NOT EXISTS public.purchases (
    id TEXT PRIMARY KEY,
    date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    supplier_id TEXT REFERENCES public.suppliers(id) ON DELETE SET NULL,
    total NUMERIC(15, 2) NOT NULL DEFAULT 0,
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.purchases ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Tabel: purchase_items (Rincian Item Restock)
CREATE TABLE IF NOT EXISTS public.purchase_items (
    id BIGSERIAL PRIMARY KEY,
    purchase_id TEXT NOT NULL REFERENCES public.purchases(id) ON DELETE CASCADE,
    product_id TEXT REFERENCES public.products(id) ON DELETE SET NULL,
    name VARCHAR(255) NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1,
    buy NUMERIC(15, 2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_purchase_items_pid ON public.purchase_items(purchase_id);

-- Tabel: stock_outs (Barang Keluar / Rusak / Opname)
CREATE TABLE IF NOT EXISTS public.stock_outs (
    id TEXT PRIMARY KEY,
    date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    product_id TEXT,
    product_name VARCHAR(255) NOT NULL,
    sku VARCHAR(100),
    barcode VARCHAR(100),
    qty INTEGER NOT NULL DEFAULT 1,
    buy_price NUMERIC(15, 2) NOT NULL DEFAULT 0,
    total_value NUMERIC(15, 2) NOT NULL DEFAULT 0,
    reason VARCHAR(50) NOT NULL DEFAULT 'penyesuaian',
    note TEXT,
    recorded_by VARCHAR(100) NOT NULL DEFAULT 'Kasir',
    device_id VARCHAR(50),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_stock_outs_date ON public.stock_outs(date);

-- Tabel: expenses (Biaya & Pengeluaran Operasional)
CREATE TABLE IF NOT EXISTS public.expenses (
    id TEXT PRIMARY KEY,
    date VARCHAR(30) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'lainnya',
    title VARCHAR(255) NOT NULL,
    amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
    payment_method VARCHAR(30) DEFAULT 'cash',
    note TEXT,
    recorded_by VARCHAR(100) NOT NULL DEFAULT 'Kasir',
    device_id VARCHAR(50),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON public.expenses(date);

-- Tabel: app_users (Pengguna Aplikasi & Hak Akses Kasir)
CREATE TABLE IF NOT EXISTS public.app_users (
    username VARCHAR(100) PRIMARY KEY,
    password TEXT NOT NULL,
    name VARCHAR(150) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'kasir',
    permissions TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.app_users ADD COLUMN IF NOT EXISTS permissions TEXT;
ALTER TABLE public.app_users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Tabel: opening_balances (Saldo Kas Awal Tahunan)
CREATE TABLE IF NOT EXISTS public.opening_balances (
    year VARCHAR(10) PRIMARY KEY,
    amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Tabel: store_settings (Pengaturan Toko, Logo, Alamat & Printer)
CREATE TABLE IF NOT EXISTS public.store_settings (
    id VARCHAR(50) PRIMARY KEY DEFAULT 'main',
    store_name VARCHAR(255) DEFAULT 'POS Al-Qassam Analyst',
    app_logo TEXT,
    store_logo TEXT,
    hide_database_menu BOOLEAN DEFAULT false,
    printer_paper_width VARCHAR(10) DEFAULT '58mm',
    printer_address TEXT,
    printer_phone VARCHAR(50),
    printer_footer TEXT DEFAULT 'Terima kasih telah berbelanja!',
    printer_show_logo BOOLEAN DEFAULT true,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.store_settings ADD COLUMN IF NOT EXISTS hide_database_menu BOOLEAN DEFAULT false;
ALTER TABLE public.store_settings ADD COLUMN IF NOT EXISTS printer_address TEXT;
ALTER TABLE public.store_settings ADD COLUMN IF NOT EXISTS printer_phone VARCHAR(50);
ALTER TABLE public.store_settings ADD COLUMN IF NOT EXISTS store_logo TEXT;
ALTER TABLE public.store_settings ADD COLUMN IF NOT EXISTS app_logo TEXT;

-- ------------------------------------------------------------------------------
-- 3. FUNGSI RPC PENGURANGAN STOK ATOMIK (ANTI RACE CONDITION MULTI-DEVICE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.decrement_product_stock(p_id TEXT, p_delta INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    new_stock INTEGER;
BEGIN
    UPDATE public.products
    SET stock = GREATEST(0, stock - p_delta),
        updated_at = NOW()
    WHERE id = p_id
    RETURNING stock INTO new_stock;
    RETURN new_stock;
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. ENABLE ROW LEVEL SECURITY (RLS) & POLICIES SECARA AMAN
-- ------------------------------------------------------------------------------
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_outs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opening_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Akses penuh suppliers" ON public.suppliers;
DROP POLICY IF EXISTS "Akses penuh products" ON public.products;
DROP POLICY IF EXISTS "Akses penuh transactions" ON public.transactions;
DROP POLICY IF EXISTS "Akses penuh transaction_items" ON public.transaction_items;
DROP POLICY IF EXISTS "Akses penuh purchases" ON public.purchases;
DROP POLICY IF EXISTS "Akses penuh purchase_items" ON public.purchase_items;
DROP POLICY IF EXISTS "Akses penuh stock_outs" ON public.stock_outs;
DROP POLICY IF EXISTS "Akses penuh expenses" ON public.expenses;
DROP POLICY IF EXISTS "Akses penuh app_users" ON public.app_users;
DROP POLICY IF EXISTS "Akses penuh opening_balances" ON public.opening_balances;
DROP POLICY IF EXISTS "Akses penuh store_settings" ON public.store_settings;

CREATE POLICY "Akses penuh suppliers" ON public.suppliers FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Akses penuh products" ON public.products FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Akses penuh transactions" ON public.transactions FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Akses penuh transaction_items" ON public.transaction_items FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Akses penuh purchases" ON public.purchases FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Akses penuh purchase_items" ON public.purchase_items FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Akses penuh stock_outs" ON public.stock_outs FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Akses penuh expenses" ON public.expenses FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Akses penuh app_users" ON public.app_users FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Akses penuh opening_balances" ON public.opening_balances FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Akses penuh store_settings" ON public.store_settings FOR ALL TO public USING (true) WITH CHECK (true);

-- ------------------------------------------------------------------------------
-- 5. AKTIFKAN SUPABASE REALTIME (WAJIB: AGAR PERANGKAT PC, TABLET & HP SINKRON)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    tbl text;
    rt_tables text[] := ARRAY[
        'products',
        'transactions',
        'transaction_items',
        'purchases',
        'purchase_items',
        'stock_outs',
        'expenses',
        'app_users',
        'store_settings',
        'suppliers',
        'opening_balances'
    ];
BEGIN
    FOREACH tbl IN ARRAY rt_tables LOOP
        BEGIN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', tbl);
        EXCEPTION WHEN duplicate_object THEN NULL;
        END;
        EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL;', tbl);
    END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 6. SEED DATA AWAL (DEFAULT ADMIN & TOKO)
-- ------------------------------------------------------------------------------
INSERT INTO public.app_users (username, password, name, role)
VALUES ('admin', 'admin123', 'Administrator', 'admin')
ON CONFLICT (username) DO NOTHING;

INSERT INTO public.store_settings (id, store_name, printer_paper_width, printer_footer, printer_show_logo)
VALUES ('main', 'POS Al-Qassam Analyst', '58mm', 'Terima kasih telah berbelanja!', true)
ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 7. VERIFIKASI STATUS SELURUH TABEL & REALTIME
-- ------------------------------------------------------------------------------
SELECT tablename, rowsecurity AS rls_enabled
FROM pg_tables 
WHERE schemaname = 'public' 
  AND tablename IN (
    'products', 'suppliers', 'transactions', 'transaction_items',
    'purchases', 'purchase_items', 'stock_outs', 'expenses',
    'app_users', 'opening_balances', 'store_settings'
  )
ORDER BY tablename;
`;

export const SUPABASE_SAFE_DYNAMIC_RLS_SQL = `-- ==============================================================================
-- SKRIP KHUSUS: ENABLE RLS HANYA PADA TABEL YANG SUDAH ADA (ANTI ERROR 42P01)
-- ==============================================================================

DO $$
DECLARE
    tbl text;
    tables text[] := ARRAY[
        'suppliers', 
        'products', 
        'transactions', 
        'transaction_items', 
        'purchases', 
        'purchase_items',
        'stock_outs',
        'expenses',
        'app_users', 
        'opening_balances', 
        'store_settings'
    ];
BEGIN
    FOREACH tbl IN ARRAY tables LOOP
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = tbl) THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', 'Akses penuh ' || tbl, tbl);
            EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO public USING (true) WITH CHECK (true);', 'Akses penuh ' || tbl, tbl);
            RAISE NOTICE 'RLS berhasil diaktifkan pada tabel: %', tbl;
        ELSE
            RAISE NOTICE 'Tabel % belum dibuat, dilewati dengan aman (tidak error).', tbl;
        END IF;
    END LOOP;
END $$;

SELECT tablename, rowsecurity AS rls_enabled
FROM pg_tables 
WHERE schemaname = 'public' 
  AND tablename IN (
    'suppliers', 'products', 'transactions', 'transaction_items',
    'purchases', 'purchase_items', 'stock_outs', 'expenses',
    'app_users', 'opening_balances', 'store_settings'
  )
ORDER BY tablename;
`;

export const SUPABASE_ALTER_EXISTING_SQL = `-- JIKA ANDA SUDAH MEMILIKI TABEL LAMA DI SUPABASE,
-- JALANKAN PERINTAH INI AGAR KOLOM & TABEL BARU LENGKAP UNTUK SINKRONISASI MULTI-DEVICE:

ALTER TABLE public.products ADD COLUMN IF NOT EXISTS min_stock INTEGER NOT NULL DEFAULT 5;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS device_id VARCHAR(50);
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS device_name VARCHAR(100);
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS payment_method VARCHAR(30) DEFAULT 'cash';
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(15, 2);
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS change NUMERIC(15, 2);
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS customer_name VARCHAR(255);
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.transaction_items ADD COLUMN IF NOT EXISTS product_id TEXT;
ALTER TABLE public.transaction_items ADD COLUMN IF NOT EXISTS discount NUMERIC(15, 2) DEFAULT 0;
ALTER TABLE public.transaction_items ADD COLUMN IF NOT EXISTS note TEXT;

CREATE INDEX IF NOT EXISTS idx_products_min_stock ON public.products(min_stock);
CREATE INDEX IF NOT EXISTS idx_products_updated_at ON public.products(updated_at);
`;

export const SUPABASE_ENABLE_REALTIME_SQL = `-- ==============================================================================
-- SKRIP KHUSUS: AKTIFKAN SINKRONISASI REALTIME ANTAR-PERANGKAT (PC, TABLET & HP)
-- Jalankan skrip ini di SQL Editor Supabase agar perubahan stok, produk,
-- transaksi, restock, pengeluaran, dan user langsung tayang seketika di semua device!
-- ==============================================================================

DO $$
DECLARE
    tbl text;
    rt_tables text[] := ARRAY[
        'products',
        'transactions',
        'transaction_items',
        'purchases',
        'purchase_items',
        'stock_outs',
        'expenses',
        'app_users',
        'store_settings',
        'suppliers',
        'opening_balances'
    ];
BEGIN
    FOREACH tbl IN ARRAY rt_tables LOOP
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = tbl) THEN
            BEGIN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', tbl);
            EXCEPTION WHEN duplicate_object THEN NULL;
            END;
            EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL;', tbl);
        END IF;
    END LOOP;
END $$;

-- Cek tabel yang telah aktif di publikasi realtime Supabase
SELECT schemaname, tablename 
FROM pg_publication_tables 
WHERE pubname = 'supabase_realtime';
`;


