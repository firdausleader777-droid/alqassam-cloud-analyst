-- ==============================================================================
-- MIGRASI MULTI-TENANT SAAS POS (1 PROJECT SUPABASE UNTUK BANYAK TOKO)
-- Kompatibel dengan Supabase SQL Editor & Idempotent (aman dijalankan ulang)
-- Mencakup:
--   1. Tabel `stores` (profil toko, header/footer struk, & sistem lisensi)
--   2. Tabel `store_members` (multi-user & multi-kasir per toko)
--   3. Update seluruh tabel operasional (`store_id`, `cashier_id`, index, & FK)
--   4. RPC Onboarding `create_new_store_with_owner` (trial 14 hari otomatis)
--   5. Helper `is_store_member` & `is_store_licensed` + RLS ketat per tenant
--   6. Proteksi kolom lisensi, limit `max_cashiers`, RPC stok aman, & Realtime
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ------------------------------------------------------------------------------
-- 1. TABEL UTAMA MULTI-TENANT: `stores` & `store_members`
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.stores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    address TEXT,
    phone TEXT,
    receipt_header TEXT,
    receipt_footer TEXT DEFAULT 'Terima kasih telah berbelanja!',
    license_status TEXT NOT NULL DEFAULT 'trial'
        CHECK (license_status IN ('trial', 'active', 'expired', 'suspended')),
    license_plan TEXT NOT NULL DEFAULT 'basic'
        CHECK (license_plan IN ('basic', 'pro')),
    license_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '14 days'),
    max_cashiers INTEGER NOT NULL DEFAULT 2 CHECK (max_cashiers >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stores_license_status ON public.stores(license_status);
CREATE INDEX IF NOT EXISTS idx_stores_license_expires_at ON public.stores(license_expires_at);

CREATE TABLE IF NOT EXISTS public.store_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'cashier'
        CHECK (role IN ('owner', 'admin', 'cashier')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_store_members_store_user UNIQUE (store_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_store_members_store_id ON public.store_members(store_id);
CREATE INDEX IF NOT EXISTS idx_store_members_user_id ON public.store_members(user_id);
CREATE INDEX IF NOT EXISTS idx_store_members_active ON public.store_members(store_id, is_active);

-- ------------------------------------------------------------------------------
-- 2. PASTIKAN TABEL OPERASIONAL ADA & TAMBAHKAN KOLOM `store_id` + `cashier_id`
-- ------------------------------------------------------------------------------

-- 2a. Suppliers
CREATE TABLE IF NOT EXISTS public.suppliers (
    id TEXT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    contact VARCHAR(100),
    address TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.suppliers
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_suppliers_store_id ON public.suppliers(store_id);

-- 2b. Categories (Master Kategori Produk per Toko)
CREATE TABLE IF NOT EXISTS public.categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.categories
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_categories_store_id ON public.categories(store_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_categories_store_name ON public.categories(store_id, LOWER(name));

-- 2c. Products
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
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_products_store_id ON public.products(store_id);
CREATE INDEX IF NOT EXISTS idx_products_store_updated_at ON public.products(store_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_products_store_barcode ON public.products(store_id, barcode);
CREATE INDEX IF NOT EXISTS idx_products_store_sku ON public.products(store_id, sku);

-- 2d. Transactions (dengan `store_id` & `cashier_id`)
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
ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS cashier_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_store_id ON public.transactions(store_id);
CREATE INDEX IF NOT EXISTS idx_transactions_cashier_id ON public.transactions(cashier_id);
CREATE INDEX IF NOT EXISTS idx_transactions_store_date ON public.transactions(store_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_store_updated_at ON public.transactions(store_id, updated_at DESC);

-- 2e. Transaction Items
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
ALTER TABLE public.transaction_items
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_transaction_items_store_id ON public.transaction_items(store_id);
CREATE INDEX IF NOT EXISTS idx_transaction_items_store_trx ON public.transaction_items(store_id, transaction_id);

-- 2f. Purchases (Restock)
CREATE TABLE IF NOT EXISTS public.purchases (
    id TEXT PRIMARY KEY,
    date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    supplier_id TEXT REFERENCES public.suppliers(id) ON DELETE SET NULL,
    total NUMERIC(15, 2) NOT NULL DEFAULT 0,
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.purchases
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
ALTER TABLE public.purchases
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_purchases_store_id ON public.purchases(store_id);
CREATE INDEX IF NOT EXISTS idx_purchases_store_date ON public.purchases(store_id, date DESC);

-- 2g. Purchase Items
CREATE TABLE IF NOT EXISTS public.purchase_items (
    id BIGSERIAL PRIMARY KEY,
    purchase_id TEXT NOT NULL REFERENCES public.purchases(id) ON DELETE CASCADE,
    product_id TEXT REFERENCES public.products(id) ON DELETE SET NULL,
    name VARCHAR(255) NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1,
    buy NUMERIC(15, 2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.purchase_items
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_purchase_items_store_id ON public.purchase_items(store_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_store_pid ON public.purchase_items(store_id, purchase_id);

-- 2h. Stock Outs (Barang Keluar / Rusak / Opname)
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
ALTER TABLE public.stock_outs
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
ALTER TABLE public.stock_outs
    ADD COLUMN IF NOT EXISTS cashier_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_stock_outs_store_id ON public.stock_outs(store_id);
CREATE INDEX IF NOT EXISTS idx_stock_outs_store_date ON public.stock_outs(store_id, date DESC);

-- 2i. Expenses (Biaya & Arus Kas Keluar Operasional)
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
ALTER TABLE public.expenses
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
ALTER TABLE public.expenses
    ADD COLUMN IF NOT EXISTS cashier_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_expenses_store_id ON public.expenses(store_id);
CREATE INDEX IF NOT EXISTS idx_expenses_store_date ON public.expenses(store_id, date DESC);

-- 2j. Shifts / Arus Kas Kasir (`shifts` dengan `store_id` & `cashier_id`)
CREATE TABLE IF NOT EXISTS public.shifts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE,
    cashier_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    cashier_name VARCHAR(150) NOT NULL DEFAULT 'Kasir',
    device_id VARCHAR(50),
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at TIMESTAMPTZ,
    opening_cash NUMERIC(15, 2) NOT NULL DEFAULT 0,
    cash_in NUMERIC(15, 2) NOT NULL DEFAULT 0,
    cash_out NUMERIC(15, 2) NOT NULL DEFAULT 0,
    expected_cash NUMERIC(15, 2) NOT NULL DEFAULT 0,
    actual_cash NUMERIC(15, 2),
    difference NUMERIC(15, 2),
    status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.shifts
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
ALTER TABLE public.shifts
    ADD COLUMN IF NOT EXISTS cashier_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_shifts_store_id ON public.shifts(store_id);
CREATE INDEX IF NOT EXISTS idx_shifts_cashier_id ON public.shifts(cashier_id);
CREATE INDEX IF NOT EXISTS idx_shifts_store_status ON public.shifts(store_id, status, opened_at DESC);

-- 2k. Opening Balances (Saldo Kas Awal Tahunan per Toko)
CREATE TABLE IF NOT EXISTS public.opening_balances (
    year VARCHAR(10) NOT NULL,
    amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.opening_balances
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_opening_balances_store_id ON public.opening_balances(store_id);

-- 2l. Store Settings (Pengaturan Logo, Printer, & UI per Toko)
CREATE TABLE IF NOT EXISTS public.store_settings (
    id VARCHAR(50) NOT NULL DEFAULT 'main',
    store_name VARCHAR(255) DEFAULT 'POS Al-Qassam Analyst',
    app_logo TEXT,
    store_logo TEXT,
    hide_database_menu BOOLEAN DEFAULT FALSE,
    printer_paper_width VARCHAR(10) DEFAULT '58mm',
    printer_address TEXT,
    printer_phone VARCHAR(50),
    printer_footer TEXT DEFAULT 'Terima kasih telah berbelanja!',
    printer_show_logo BOOLEAN DEFAULT TRUE,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.store_settings
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_store_settings_store_id ON public.store_settings(store_id);

-- 2m. App Users (Kompatibilitas PIN/Shift Cepat per Toko)
CREATE TABLE IF NOT EXISTS public.app_users (
    username VARCHAR(100) NOT NULL,
    password TEXT NOT NULL,
    name VARCHAR(150) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'kasir',
    permissions TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.app_users
    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_app_users_store_id ON public.app_users(store_id);

-- ------------------------------------------------------------------------------
-- 3. BACKFILL DATA LAMA (SINGLE-TENANT -> MULTI-TENANT) & KUNCI KOMPOSIT AMAN
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_legacy_store_id UUID;
    v_has_orphan_rows BOOLEAN := FALSE;
    v_pk_name TEXT;
    v_pk_cols TEXT[];
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM public.suppliers WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.categories WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.products WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.transactions WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.transaction_items WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.purchases WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.purchase_items WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.stock_outs WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.expenses WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.shifts WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.opening_balances WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.store_settings WHERE store_id IS NULL
        UNION ALL SELECT 1 FROM public.app_users WHERE store_id IS NULL
    ) INTO v_has_orphan_rows;

    IF v_has_orphan_rows THEN
        SELECT id INTO v_legacy_store_id
        FROM public.stores
        ORDER BY created_at ASC
        LIMIT 1;

        IF v_legacy_store_id IS NULL THEN
            INSERT INTO public.stores (
                name,
                license_status,
                license_plan,
                license_expires_at,
                max_cashiers
            )
            VALUES (
                COALESCE(
                    (SELECT store_name FROM public.store_settings WHERE id = 'main' LIMIT 1),
                    'Toko Utama (Migrasi)'
                ),
                'active',
                'pro',
                NOW() + INTERVAL '365 days',
                10
            )
            RETURNING id INTO v_legacy_store_id;
        END IF;

        UPDATE public.suppliers SET store_id = v_legacy_store_id WHERE store_id IS NULL;
        UPDATE public.categories SET store_id = v_legacy_store_id WHERE store_id IS NULL;
        UPDATE public.products SET store_id = v_legacy_store_id WHERE store_id IS NULL;
        UPDATE public.transactions SET store_id = v_legacy_store_id WHERE store_id IS NULL;
        UPDATE public.transaction_items ti
        SET store_id = COALESCE(
            (SELECT t.store_id FROM public.transactions t WHERE t.id = ti.transaction_id),
            v_legacy_store_id
        )
        WHERE ti.store_id IS NULL;
        UPDATE public.purchases SET store_id = v_legacy_store_id WHERE store_id IS NULL;
        UPDATE public.purchase_items pi
        SET store_id = COALESCE(
            (SELECT p.store_id FROM public.purchases p WHERE p.id = pi.purchase_id),
            v_legacy_store_id
        )
        WHERE pi.store_id IS NULL;
        UPDATE public.stock_outs SET store_id = v_legacy_store_id WHERE store_id IS NULL;
        UPDATE public.expenses SET store_id = v_legacy_store_id WHERE store_id IS NULL;
        UPDATE public.shifts SET store_id = v_legacy_store_id WHERE store_id IS NULL;
        UPDATE public.opening_balances SET store_id = v_legacy_store_id WHERE store_id IS NULL;
        UPDATE public.store_settings SET store_id = v_legacy_store_id WHERE store_id IS NULL;
        UPDATE public.app_users SET store_id = v_legacy_store_id WHERE store_id IS NULL;
    END IF;

    -- Pastikan `store_id` wajib terisi (NOT NULL) di semua tabel operasional
    ALTER TABLE public.suppliers ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.categories ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.products ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.transactions ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.transaction_items ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.purchases ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.purchase_items ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.stock_outs ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.expenses ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.shifts ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.opening_balances ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.store_settings ALTER COLUMN store_id SET NOT NULL;
    ALTER TABLE public.app_users ALTER COLUMN store_id SET NOT NULL;

    -- Upgrade Primary Key `opening_balances` menjadi komposit (store_id, year)
    SELECT c.conname, ARRAY_AGG(a.attname ORDER BY u.ord)
    INTO v_pk_name, v_pk_cols
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN LATERAL UNNEST(c.conkey) WITH ORDINALITY AS u(attnum, ord) ON TRUE
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = u.attnum
    WHERE n.nspname = 'public' AND t.relname = 'opening_balances' AND c.contype = 'p'
    GROUP BY c.conname;

    IF v_pk_name IS NULL THEN
        ALTER TABLE public.opening_balances ADD PRIMARY KEY (store_id, year);
    ELSIF NOT ('store_id' = ANY(v_pk_cols)) THEN
        EXECUTE format('ALTER TABLE public.opening_balances DROP CONSTRAINT %I;', v_pk_name);
        ALTER TABLE public.opening_balances ADD PRIMARY KEY (store_id, year);
    END IF;

    -- Upgrade Primary Key `store_settings` menjadi komposit (store_id, id)
    v_pk_name := NULL;
    v_pk_cols := NULL;
    SELECT c.conname, ARRAY_AGG(a.attname ORDER BY u.ord)
    INTO v_pk_name, v_pk_cols
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN LATERAL UNNEST(c.conkey) WITH ORDINALITY AS u(attnum, ord) ON TRUE
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = u.attnum
    WHERE n.nspname = 'public' AND t.relname = 'store_settings' AND c.contype = 'p'
    GROUP BY c.conname;

    IF v_pk_name IS NULL THEN
        ALTER TABLE public.store_settings ADD PRIMARY KEY (store_id, id);
    ELSIF NOT ('store_id' = ANY(v_pk_cols)) THEN
        EXECUTE format('ALTER TABLE public.store_settings DROP CONSTRAINT %I;', v_pk_name);
        ALTER TABLE public.store_settings ADD PRIMARY KEY (store_id, id);
    END IF;

    -- Upgrade Primary Key `app_users` menjadi komposit (store_id, username)
    v_pk_name := NULL;
    v_pk_cols := NULL;
    SELECT c.conname, ARRAY_AGG(a.attname ORDER BY u.ord)
    INTO v_pk_name, v_pk_cols
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN LATERAL UNNEST(c.conkey) WITH ORDINALITY AS u(attnum, ord) ON TRUE
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = u.attnum
    WHERE n.nspname = 'public' AND t.relname = 'app_users' AND c.contype = 'p'
    GROUP BY c.conname;

    IF v_pk_name IS NULL THEN
        ALTER TABLE public.app_users ADD PRIMARY KEY (store_id, username);
    ELSIF NOT ('store_id' = ANY(v_pk_cols)) THEN
        EXECUTE format('ALTER TABLE public.app_users DROP CONSTRAINT %I;', v_pk_name);
        ALTER TABLE public.app_users ADD PRIMARY KEY (store_id, username);
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 4. FUNGSI HELPER KEAMANAN & LISENSI (SECURITY DEFINER)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_store_member(
    target_store_id UUID,
    allowed_roles TEXT[] DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
    SELECT
        target_store_id IS NOT NULL
        AND auth.uid() IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.store_members sm
            WHERE sm.store_id = target_store_id
              AND sm.user_id = auth.uid()
              AND sm.is_active = TRUE
              AND (allowed_roles IS NULL OR sm.role = ANY(allowed_roles))
        );
$$;

CREATE OR REPLACE FUNCTION public.is_store_licensed(target_store_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        target_store_id IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.stores s
            WHERE s.id = target_store_id
              AND s.license_status IN ('trial', 'active')
              AND s.license_expires_at > NOW()
        );
$$;

REVOKE ALL ON FUNCTION public.is_store_member(UUID, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_store_member(UUID, TEXT[]) TO authenticated;

REVOKE ALL ON FUNCTION public.is_store_licensed(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_store_licensed(UUID) TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. RPC ONBOARDING TOKO BARU + OWNER OTOMATIS
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_new_store_with_owner(
    p_store_name TEXT,
    p_address TEXT,
    p_owner_name TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_user_id UUID;
    v_store_id UUID;
    v_clean_store_name TEXT;
    v_clean_owner_name TEXT;
    v_clean_address TEXT;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Pengguna harus login sebelum membuat toko.';
    END IF;

    v_clean_store_name := NULLIF(BTRIM(p_store_name), '');
    v_clean_owner_name := NULLIF(BTRIM(p_owner_name), '');
    v_clean_address := NULLIF(BTRIM(p_address), '');

    IF v_clean_store_name IS NULL THEN
        RAISE EXCEPTION 'Nama toko wajib diisi.';
    END IF;

    IF v_clean_owner_name IS NULL THEN
        RAISE EXCEPTION 'Nama pemilik (owner) wajib diisi.';
    END IF;

    INSERT INTO public.stores (
        name,
        address,
        receipt_header,
        receipt_footer,
        license_status,
        license_plan,
        license_expires_at,
        max_cashiers
    )
    VALUES (
        v_clean_store_name,
        v_clean_address,
        v_clean_store_name,
        'Terima kasih telah berbelanja!',
        'trial',
        'basic',
        NOW() + INTERVAL '14 days',
        2
    )
    RETURNING id INTO v_store_id;

    INSERT INTO public.store_members (
        store_id,
        user_id,
        full_name,
        role,
        is_active
    )
    VALUES (
        v_store_id,
        v_user_id,
        v_clean_owner_name,
        'owner',
        TRUE
    );

    INSERT INTO public.store_settings (
        store_id,
        id,
        store_name,
        printer_address,
        printer_footer,
        printer_show_logo
    )
    VALUES (
        v_store_id,
        'main',
        v_clean_store_name,
        v_clean_address,
        'Terima kasih telah berbelanja!',
        TRUE
    )
    ON CONFLICT (store_id, id) DO NOTHING;

    RETURN v_store_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_new_store_with_owner(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_new_store_with_owner(TEXT, TEXT, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. RPC ATOMIK PENGURANGAN STOK MULTI-TENANT (TERISOLASI PER TOKO & LISENSI)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.decrement_product_stock(
    p_id TEXT,
    p_delta INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_store_id UUID;
    v_new_stock INTEGER;
BEGIN
    SELECT store_id INTO v_store_id
    FROM public.products
    WHERE id = p_id;

    IF v_store_id IS NULL THEN
        RAISE EXCEPTION 'Produk tidak ditemukan.';
    END IF;

    IF NOT (public.is_store_member(v_store_id) AND public.is_store_licensed(v_store_id)) THEN
        RAISE EXCEPTION 'Akses ditolak atau lisensi toko telah berakhir.';
    END IF;

    UPDATE public.products
    SET stock = GREATEST(0, stock - p_delta),
        updated_at = NOW()
    WHERE id = p_id
      AND store_id = v_store_id
    RETURNING stock INTO v_new_stock;

    RETURN v_new_stock;
END;
$$;

REVOKE ALL ON FUNCTION public.decrement_product_stock(TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.decrement_product_stock(TEXT, INTEGER) TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. TRIGGER INTEGRITAS SAAS (PROTEKSI LISENSI, LIMIT KASIR, & AUTO-CONTEXT)
-- ------------------------------------------------------------------------------

-- 7a. Cegah client (`authenticated`) memodifikasi kolom lisensi toko secara langsung
CREATE OR REPLACE FUNCTION public.protect_store_license_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF auth.role() = 'authenticated' THEN
        IF NEW.license_status IS DISTINCT FROM OLD.license_status
           OR NEW.license_plan IS DISTINCT FROM OLD.license_plan
           OR NEW.license_expires_at IS DISTINCT FROM OLD.license_expires_at
           OR NEW.max_cashiers IS DISTINCT FROM OLD.max_cashiers THEN
            RAISE EXCEPTION 'Kolom lisensi hanya dapat diubah oleh sistem/billing administrator.';
        END IF;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_store_license_columns ON public.stores;
CREATE TRIGGER trg_protect_store_license_columns
    BEFORE UPDATE ON public.stores
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_store_license_columns();

-- 7b. Enforces batas `max_cashiers` per toko saat menambah / mengaktifkan kasir
CREATE OR REPLACE FUNCTION public.enforce_store_max_cashiers()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_max_cashiers INTEGER;
    v_active_cashiers INTEGER;
BEGIN
    IF NEW.role = 'cashier' AND NEW.is_active = TRUE THEN
        SELECT max_cashiers INTO v_max_cashiers
        FROM public.stores
        WHERE id = NEW.store_id;

        SELECT COUNT(*) INTO v_active_cashiers
        FROM public.store_members
        WHERE store_id = NEW.store_id
          AND role = 'cashier'
          AND is_active = TRUE
          AND id IS DISTINCT FROM NEW.id;

        IF v_max_cashiers IS NOT NULL AND v_active_cashiers >= v_max_cashiers THEN
            RAISE EXCEPTION 'Batas maksimum kasir aktif (% kasir) untuk paket toko ini telah tercapai.', v_max_cashiers;
        END IF;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_store_max_cashiers ON public.store_members;
CREATE TRIGGER trg_enforce_store_max_cashiers
    BEFORE INSERT OR UPDATE ON public.store_members
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_store_max_cashiers();

-- 7c. Auto-isi `cashier_id` dari `auth.uid()` jika client tidak mengirim eksplisit
CREATE OR REPLACE FUNCTION public.set_default_cashier_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.cashier_id IS NULL THEN
        NEW.cashier_id := auth.uid();
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_default_cashier ON public.transactions;
CREATE TRIGGER trg_transactions_default_cashier
    BEFORE INSERT ON public.transactions
    FOR EACH ROW
    EXECUTE FUNCTION public.set_default_cashier_id();

DROP TRIGGER IF EXISTS trg_shifts_default_cashier ON public.shifts;
CREATE TRIGGER trg_shifts_default_cashier
    BEFORE INSERT ON public.shifts
    FOR EACH ROW
    EXECUTE FUNCTION public.set_default_cashier_id();

DROP TRIGGER IF EXISTS trg_stock_outs_default_cashier ON public.stock_outs;
CREATE TRIGGER trg_stock_outs_default_cashier
    BEFORE INSERT ON public.stock_outs
    FOR EACH ROW
    EXECUTE FUNCTION public.set_default_cashier_id();

DROP TRIGGER IF EXISTS trg_expenses_default_cashier ON public.expenses;
CREATE TRIGGER trg_expenses_default_cashier
    BEFORE INSERT ON public.expenses
    FOR EACH ROW
    EXECUTE FUNCTION public.set_default_cashier_id();

-- 7d. Auto-inherit `store_id` untuk tabel detail (`transaction_items` & `purchase_items`)
CREATE OR REPLACE FUNCTION public.inherit_transaction_store_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.store_id IS NULL AND NEW.transaction_id IS NOT NULL THEN
        SELECT store_id INTO NEW.store_id
        FROM public.transactions
        WHERE id = NEW.transaction_id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transaction_items_inherit_store ON public.transaction_items;
CREATE TRIGGER trg_transaction_items_inherit_store
    BEFORE INSERT ON public.transaction_items
    FOR EACH ROW
    EXECUTE FUNCTION public.inherit_transaction_store_id();

CREATE OR REPLACE FUNCTION public.inherit_purchase_store_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.store_id IS NULL AND NEW.purchase_id IS NOT NULL THEN
        SELECT store_id INTO NEW.store_id
        FROM public.purchases
        WHERE id = NEW.purchase_id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_purchase_items_inherit_store ON public.purchase_items;
CREATE TRIGGER trg_purchase_items_inherit_store
    BEFORE INSERT ON public.purchase_items
    FOR EACH ROW
    EXECUTE FUNCTION public.inherit_purchase_store_id();

-- ------------------------------------------------------------------------------
-- 8. AKTIFKAN ROW LEVEL SECURITY (RLS) KETAT DI SELURUH TABEL
-- ------------------------------------------------------------------------------

-- 8a. RLS untuk `stores`
ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stores_select_member" ON public.stores;
DROP POLICY IF EXISTS "stores_insert_blocked" ON public.stores;
DROP POLICY IF EXISTS "stores_update_owner_admin" ON public.stores;
DROP POLICY IF EXISTS "stores_delete_owner" ON public.stores;

CREATE POLICY "stores_select_member"
    ON public.stores FOR SELECT
    TO authenticated
    USING (public.is_store_member(id));

-- Pembuatan toko hanya boleh lewat RPC `create_new_store_with_owner`
CREATE POLICY "stores_insert_blocked"
    ON public.stores FOR INSERT
    TO authenticated
    WITH CHECK (FALSE);

CREATE POLICY "stores_update_owner_admin"
    ON public.stores FOR UPDATE
    TO authenticated
    USING (public.is_store_member(id, ARRAY['owner', 'admin']))
    WITH CHECK (public.is_store_member(id, ARRAY['owner', 'admin']));

CREATE POLICY "stores_delete_owner"
    ON public.stores FOR DELETE
    TO authenticated
    USING (public.is_store_member(id, ARRAY['owner']));

-- 8b. RLS untuk `store_members`
ALTER TABLE public.store_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "store_members_select_member" ON public.store_members;
DROP POLICY IF EXISTS "store_members_insert_owner_admin" ON public.store_members;
DROP POLICY IF EXISTS "store_members_update_owner_admin" ON public.store_members;
DROP POLICY IF EXISTS "store_members_delete_owner_admin" ON public.store_members;

CREATE POLICY "store_members_select_member"
    ON public.store_members FOR SELECT
    TO authenticated
    USING (
        public.is_store_member(store_id)
        OR user_id = auth.uid()
    );

CREATE POLICY "store_members_insert_owner_admin"
    ON public.store_members FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_store_member(store_id, ARRAY['owner', 'admin'])
        AND public.is_store_licensed(store_id)
        AND (role <> 'owner' OR public.is_store_member(store_id, ARRAY['owner']))
    );

CREATE POLICY "store_members_update_owner_admin"
    ON public.store_members FOR UPDATE
    TO authenticated
    USING (
        public.is_store_member(store_id, ARRAY['owner', 'admin'])
        AND (role <> 'owner' OR public.is_store_member(store_id, ARRAY['owner']))
    )
    WITH CHECK (
        public.is_store_member(store_id, ARRAY['owner', 'admin'])
        AND (role <> 'owner' OR public.is_store_member(store_id, ARRAY['owner']))
    );

CREATE POLICY "store_members_delete_owner_admin"
    ON public.store_members FOR DELETE
    TO authenticated
    USING (
        public.is_store_member(store_id, ARRAY['owner', 'admin'])
        AND (role <> 'owner' OR public.is_store_member(store_id, ARRAY['owner']))
    );

-- 8c. RLS Ketat untuk Seluruh Tabel Operasional:
--   - SELECT : anggota aktif toko (tetap bisa lihat laporan walau expired)
--   - INSERT : anggota aktif toko DAN lisensi aktif (`is_store_licensed`)
--   - UPDATE : anggota aktif toko DAN lisensi aktif (`is_store_licensed`)
--   - DELETE : hanya role `ARRAY['owner', 'admin']`
DO $$
DECLARE
    v_tbl TEXT;
    v_pol RECORD;
    v_op_tables TEXT[] := ARRAY[
        'suppliers',
        'categories',
        'products',
        'transactions',
        'transaction_items',
        'purchases',
        'purchase_items',
        'stock_outs',
        'expenses',
        'shifts',
        'opening_balances',
        'store_settings',
        'app_users'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_op_tables LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', v_tbl);

        -- Bersihkan SEMUA policy lama (apapun namanya) agar tidak ada celah permissive `USING (true)`
        FOR v_pol IN
            SELECT policyname
            FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename = v_tbl
        LOOP
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', v_pol.policyname, v_tbl);
        END LOOP;

        -- SELECT: hanya anggota aktif toko
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_store_member(store_id));',
            v_tbl || '_select_member', v_tbl
        );

        -- INSERT: anggota aktif toko DAN lisensi toko aktif
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_store_member(store_id) AND public.is_store_licensed(store_id));',
            v_tbl || '_insert_licensed_member', v_tbl
        );

        -- UPDATE: anggota aktif toko DAN lisensi toko aktif
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_store_member(store_id) AND public.is_store_licensed(store_id)) WITH CHECK (public.is_store_member(store_id) AND public.is_store_licensed(store_id));',
            v_tbl || '_update_licensed_member', v_tbl
        );

        -- DELETE: hanya owner atau admin toko
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.is_store_member(store_id, ARRAY[''owner'', ''admin'']));',
            v_tbl || '_delete_owner_admin', v_tbl
        );
    END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 9. AKTIFKAN SUPABASE REALTIME UNTUK MULTI-TENANT & MULTI-DEVICE SYNC
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_tbl TEXT;
    v_rt_tables TEXT[] := ARRAY[
        'stores',
        'store_members',
        'suppliers',
        'categories',
        'products',
        'transactions',
        'transaction_items',
        'purchases',
        'purchase_items',
        'stock_outs',
        'expenses',
        'shifts',
        'opening_balances',
        'store_settings',
        'app_users'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_rt_tables LOOP
        BEGIN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', v_tbl);
        EXCEPTION WHEN duplicate_object THEN NULL;
        END;
        EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL;', v_tbl);
    END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 10. VERIFIKASI AKHIR STATUS RLS & FUNGSI
-- ------------------------------------------------------------------------------
SELECT
    tablename,
    rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
      'stores', 'store_members', 'suppliers', 'categories', 'products',
      'transactions', 'transaction_items', 'purchases', 'purchase_items',
      'stock_outs', 'expenses', 'shifts', 'opening_balances',
      'store_settings', 'app_users'
  )
ORDER BY tablename;
