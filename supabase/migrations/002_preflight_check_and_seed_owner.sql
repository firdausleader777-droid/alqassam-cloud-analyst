-- ==============================================================================
-- PRE-FLIGHT CHECK PRODUCTION & VERIFIKASI 3 ALUR INTI MULTI-TENANT SAAS
-- Jalankan per blok di Supabase SQL Editor sebelum mengetes login di production.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- BAGIAN 1: CEK & PERBAIKI `store_settings` LAMA + DAFTARKAN OWNER DI `store_members`
-- ------------------------------------------------------------------------------

-- 1A. Inspeksi cepat kondisi saat ini
SELECT id, store_name, store_id, updated_at
FROM public.store_settings;

SELECT id, name, license_status, license_plan, license_expires_at, max_cashiers, created_at
FROM public.stores
ORDER BY created_at ASC;

SELECT sm.id, sm.store_id, sm.user_id, sm.full_name, sm.role, sm.is_active, au.email
FROM public.store_members sm
LEFT JOIN auth.users au ON au.id = sm.user_id
ORDER BY sm.created_at ASC;

-- 1B. Backfill otomatis 1 baris lama di `store_settings` jika `store_id` masih NULL/kosong
--     (mengambil toko pertama di `public.stores` sebagai toko legacy utama).
DO $$
DECLARE
    v_primary_store_id TEXT;
BEGIN
    SELECT id::text INTO v_primary_store_id
    FROM public.stores
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_primary_store_id IS NULL THEN
        RAISE EXCEPTION 'Tabel public.stores masih kosong. Buat minimal 1 toko atau jalankan ulang migrasi 001 terlebih dahulu.';
    END IF;

    EXECUTE format(
        'UPDATE public.store_settings SET store_id = %L WHERE store_id IS NULL OR NULLIF(TRIM(store_id::text), '''') IS NULL',
        v_primary_store_id
    );
END $$;

-- 1C. Pastikan akun Owner sudah terdaftar di `public.store_members`
INSERT INTO public.store_members (store_id, user_id, full_name, role, is_active)
SELECT
    s.id,
    u.id,
    COALESCE(NULLIF(u.raw_user_meta_data->>'full_name', ''), 'Owner Utama'),
    'owner',
    TRUE
FROM public.stores s
CROSS JOIN auth.users u
WHERE LOWER(u.email) = LOWER('ghazialqassam290325@gmail.com')
ORDER BY s.created_at ASC
LIMIT 1
ON CONFLICT (store_id, user_id) DO UPDATE
SET role = 'owner',
    is_active = TRUE;

-- Verifikasi ulang hasil Bagian 1 (pastikan tidak ada baris dengan store_id NULL)
SELECT COUNT(*) AS store_settings_tanpa_store_id
FROM public.store_settings
WHERE store_id IS NULL;


-- ------------------------------------------------------------------------------
-- BAGIAN 2: VERIFIKASI SQL UNTUK 3 ALUR INTI PRODUCTION
-- ------------------------------------------------------------------------------

-- ALUR 1: Cek toko baru (Trial 14 hari) hasil RPC `create_new_store_with_owner`
SELECT
    s.id AS store_id,
    s.name AS store_name,
    s.license_status,
    s.license_plan,
    s.max_cashiers,
    s.license_expires_at,
    EXTRACT(DAY FROM (s.license_expires_at - NOW())) AS sisa_hari_trial,
    sm.user_id AS owner_user_id,
    sm.full_name AS owner_name,
    sm.role,
    sm.is_active
FROM public.stores s
JOIN public.store_members sm ON sm.store_id = s.id
WHERE sm.role = 'owner'
ORDER BY s.created_at DESC
LIMIT 5;

-- ALUR 2: Cek akun kasir yang ditambahkan via Edge Function `manage-cashier`
SELECT
    s.name AS store_name,
    s.max_cashiers,
    COUNT(*) FILTER (WHERE sm.is_active) AS total_aktif,
    ARRAY_AGG(sm.full_name || ' (' || sm.role || ', active=' || sm.is_active || ')' ORDER BY sm.created_at) AS daftar_anggota
FROM public.stores s
JOIN public.store_members sm ON sm.store_id = s.id
GROUP BY s.id, s.name, s.max_cashiers;

-- ALUR 3: Simulasi Kondisi Lisensi EXPIRED agar `LicenseGuard` & RLS saling mengunci
-- Jalankan langkah 3A untuk menguji penolakan write RLS & layar blokir `LicenseGuard`
-- (GANTI <TARGET_STORE_ID> dengan id toko uji coba).
/*
-- 3A. Set toko menjadi expired:
UPDATE public.stores
SET license_status = 'expired',
    license_expires_at = NOW() - INTERVAL '1 day'
WHERE id::text = '<TARGET_STORE_ID>';

-- Pastikan DB helper mengembalikan FALSE:
SELECT
    id,
    name,
    license_status,
    license_expires_at,
    (license_status IN ('trial', 'active') AND license_expires_at > NOW()) AS expected_licensed
FROM public.stores
WHERE id::text = '<TARGET_STORE_ID>';
*/

-- 3B. Pulihkan kembali lisensi toko setelah selesai menguji Alur 3:
/*
UPDATE public.stores
SET license_status = 'trial',
    license_expires_at = NOW() + INTERVAL '14 days'
WHERE id::text = '<TARGET_STORE_ID>';
*/
