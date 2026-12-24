-- ==============================================================================
-- MIGRASI 003: SUPER ADMIN SAAS & PENGELOLAAN LISENSI TERPUSAT
-- Jalankan di Supabase SQL Editor SETELAH 001_multi_tenant_saas.sql & 002.
-- ==============================================================================

-- 1. Tabel daftar Super Admin platform SaaS (hanya bisa diubah via SQL Editor / Service Role)
CREATE TABLE IF NOT EXISTS public.super_admins (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT,
    full_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.super_admins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "super_admins_read_own" ON public.super_admins;
CREATE POLICY "super_admins_read_own"
    ON public.super_admins
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());

-- Pastikan client biasa tidak pernah bisa menulis ke tabel super_admins
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.super_admins FROM anon, authenticated;
GRANT SELECT ON public.super_admins TO authenticated;

-- 2. Helper SQL untuk memeriksa apakah user aktif adalah Super Admin
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.super_admins sa
        WHERE sa.user_id = auth.uid()
    );
$$;

REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;

-- 3. Daftarkan akun Super Admin Anda (jalankan setelah akun terdaftar di Authentication -> Users)
INSERT INTO public.super_admins (user_id, email, full_name)
SELECT
    u.id,
    u.email,
    COALESCE(NULLIF(u.raw_user_meta_data->>'full_name', ''), 'Super Admin SaaS')
FROM auth.users u
WHERE LOWER(u.email) = LOWER('ghazialqassam290325@gmail.com')
ON CONFLICT (user_id) DO UPDATE
SET email = EXCLUDED.email,
    full_name = EXCLUDED.full_name;

-- 4. Cek hasil pendaftaran Super Admin
SELECT user_id, email, full_name, created_at
FROM public.super_admins
ORDER BY created_at ASC;
