import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type ActionType = 'list_stores' | 'update_license' | 'extend_license';
type LicenseStatus = 'trial' | 'active' | 'expired' | 'suspended';
type LicensePlan = 'basic' | 'pro';

interface ManageLicensePayload {
  action: ActionType;
  // update_license / extend_license
  store_id?: string;
  license_status?: LicenseStatus;
  license_plan?: LicensePlan;
  max_cashiers?: number;
  license_expires_at?: string;
  // extend_license
  days?: number;
}

const ALLOWED_STATUSES: LicenseStatus[] = ['trial', 'active', 'expired', 'suspended'];
const ALLOWED_PLANS: LicensePlan[] = ['basic', 'pro'];

function buildCorsHeaders(req: Request): Record<string, string> {
  const requestOrigin = req.headers.get('Origin') ?? '';
  const allowedOriginsEnv = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  let allowOrigin = 'null';
  if (allowedOriginsEnv.length > 0) {
    if (requestOrigin && allowedOriginsEnv.includes(requestOrigin)) {
      allowOrigin = requestOrigin;
    }
  } else if (requestOrigin) {
    allowOrigin = requestOrigin;
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin'
  };
}

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8'
    }
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  const corsHeaders = buildCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse(
      405,
      { success: false, error: 'Method tidak diizinkan. Gunakan POST.' },
      corsHeaders
    );
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse(
        500,
        { success: false, error: 'Konfigurasi server Supabase belum lengkap.' },
        corsHeaders
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });

    // 1. Verifikasi JWT pengguna yang memanggil
    const authHeader = req.headers.get('Authorization') ?? '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = bearerMatch?.[1]?.trim();

    if (!token) {
      return jsonResponse(
        401,
        { success: false, error: 'Token otentikasi tidak ditemukan.' },
        corsHeaders
      );
    }

    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
    if (userErr || !userData?.user) {
      return jsonResponse(
        401,
        { success: false, error: 'Sesi login tidak valid atau telah berakhir.' },
        corsHeaders
      );
    }

    // 2. Pastikan pemanggil terdaftar sebagai Super Admin di tabel `public.super_admins`
    const { data: adminRow, error: adminErr } = await supabaseAdmin
      .from('super_admins')
      .select('user_id')
      .eq('user_id', userData.user.id)
      .maybeSingle();

    if (adminErr) {
      console.error('Error checking super_admins:', adminErr.message);
      return jsonResponse(
        500,
        { success: false, error: 'Gagal memverifikasi hak akses Super Admin.' },
        corsHeaders
      );
    }

    if (!adminRow) {
      return jsonResponse(
        403,
        { success: false, error: 'Akses ditolak. Hanya Super Admin yang dapat mengelola lisensi toko.' },
        corsHeaders
      );
    }

    let body: ManageLicensePayload;
    try {
      body = (await req.json()) as ManageLicensePayload;
    } catch {
      return jsonResponse(
        400,
        { success: false, error: 'Format JSON request tidak valid.' },
        corsHeaders
      );
    }

    const action = body?.action;

    // ------------------------------------------------------------------
    // Aksi 1: list_stores
    // ------------------------------------------------------------------
    if (action === 'list_stores') {
      const { data: stores, error: storesErr } = await supabaseAdmin
        .from('stores')
        .select(
          'id, name, address, phone, license_status, license_plan, license_expires_at, max_cashiers, created_at, updated_at'
        )
        .order('created_at', { ascending: false });

      if (storesErr) {
        return jsonResponse(
          500,
          { success: false, error: `Gagal memuat daftar toko: ${storesErr.message}` },
          corsHeaders
        );
      }

      const { data: members, error: membersErr } = await supabaseAdmin
        .from('store_members')
        .select('store_id, user_id, full_name, role, is_active');

      if (membersErr) {
        return jsonResponse(
          500,
          { success: false, error: `Gagal memuat anggota toko: ${membersErr.message}` },
          corsHeaders
        );
      }

      const memberStats = new Map<
        string,
        { total: number; active: number; ownerName: string }
      >();

      for (const m of members ?? []) {
        const sid = String(m.store_id);
        const cur = memberStats.get(sid) ?? {
          total: 0,
          active: 0,
          ownerName: '-'
        };
        cur.total += 1;
        if (m.is_active) cur.active += 1;
        if (m.role === 'owner' && cur.ownerName === '-') {
          cur.ownerName = String(m.full_name || 'Owner');
        }
        memberStats.set(sid, cur);
      }

      const enriched = (stores ?? []).map((s) => {
        const stats = memberStats.get(String(s.id)) ?? {
          total: 0,
          active: 0,
          ownerName: '-'
        };
        return {
          ...s,
          id: String(s.id),
          total_members: stats.total,
          active_members: stats.active,
          owner_name: stats.ownerName
        };
      });

      return jsonResponse(
        200,
        { success: true, stores: enriched },
        corsHeaders
      );
    }

    // Validasi store_id untuk aksi mutasi
    const storeId = typeof body?.store_id === 'string' ? body.store_id.trim() : '';
    if (!storeId) {
      return jsonResponse(
        400,
        { success: false, error: 'store_id wajib diisi.' },
        corsHeaders
      );
    }

    const { data: targetStore, error: targetErr } = await supabaseAdmin
      .from('stores')
      .select('id, name, license_status, license_plan, license_expires_at, max_cashiers')
      .eq('id', storeId)
      .maybeSingle();

    if (targetErr) {
      return jsonResponse(
        500,
        { success: false, error: `Gagal memeriksa toko: ${targetErr.message}` },
        corsHeaders
      );
    }

    if (!targetStore) {
      return jsonResponse(
        404,
        { success: false, error: 'Toko tidak ditemukan.' },
        corsHeaders
      );
    }

    // ------------------------------------------------------------------
    // Aksi 2: extend_license (perpanjang +N hari dari max(sekarang, expired_at))
    // ------------------------------------------------------------------
    if (action === 'extend_license') {
      const daysNum = Number(body.days);
      if (!Number.isFinite(daysNum) || daysNum < 1 || daysNum > 3650) {
        return jsonResponse(
          400,
          { success: false, error: 'Jumlah hari perpanjangan harus antara 1 hingga 3650.' },
          corsHeaders
        );
      }

      const roundedDays = Math.floor(daysNum);
      const currentExpiryMs = Date.parse(String(targetStore.license_expires_at || ''));
      const baseMs =
        !Number.isNaN(currentExpiryMs) && currentExpiryMs > Date.now()
          ? currentExpiryMs
          : Date.now();
      const nextExpiryIso = new Date(baseMs + roundedDays * 86_400_000).toISOString();

      const updateFields: Record<string, unknown> = {
        license_status: 'active',
        license_expires_at: nextExpiryIso,
        updated_at: new Date().toISOString()
      };

      if (body.license_plan && ALLOWED_PLANS.includes(body.license_plan)) {
        updateFields.license_plan = body.license_plan;
      }

      if (body.max_cashiers !== undefined) {
        const mc = Number(body.max_cashiers);
        if (!Number.isFinite(mc) || mc < 1 || mc > 1000) {
          return jsonResponse(
            400,
            { success: false, error: 'Kuota kasir (max_cashiers) harus antara 1 hingga 1000.' },
            corsHeaders
          );
        }
        updateFields.max_cashiers = Math.floor(mc);
      }

      const { data: updated, error: updErr } = await supabaseAdmin
        .from('stores')
        .update(updateFields)
        .eq('id', storeId)
        .select('id, name, license_status, license_plan, license_expires_at, max_cashiers')
        .single();

      if (updErr) {
        return jsonResponse(
          500,
          { success: false, error: `Gagal memperpanjang lisensi: ${updErr.message}` },
          corsHeaders
        );
      }

      return jsonResponse(
        200,
        {
          success: true,
          message: `Lisensi "${updated.name}" berhasil diperpanjang +${roundedDays} hari.`,
          store: updated
        },
        corsHeaders
      );
    }

    // ------------------------------------------------------------------
    // Aksi 3: update_license (ubah status, paket, kuota kasir, tanggal berakhir)
    // ------------------------------------------------------------------
    if (action === 'update_license') {
      const updateFields: Record<string, unknown> = {
        updated_at: new Date().toISOString()
      };

      if (body.license_status !== undefined) {
        if (!ALLOWED_STATUSES.includes(body.license_status)) {
          return jsonResponse(
            400,
            { success: false, error: 'Status lisensi tidak valid (trial/active/expired/suspended).' },
            corsHeaders
          );
        }
        updateFields.license_status = body.license_status;
      }

      if (body.license_plan !== undefined) {
        if (!ALLOWED_PLANS.includes(body.license_plan)) {
          return jsonResponse(
            400,
            { success: false, error: 'Paket lisensi tidak valid (basic/pro).' },
            corsHeaders
          );
        }
        updateFields.license_plan = body.license_plan;
      }

      if (body.max_cashiers !== undefined) {
        const mc = Number(body.max_cashiers);
        if (!Number.isFinite(mc) || mc < 1 || mc > 1000) {
          return jsonResponse(
            400,
            { success: false, error: 'Kuota kasir (max_cashiers) harus antara 1 hingga 1000.' },
            corsHeaders
          );
        }
        updateFields.max_cashiers = Math.floor(mc);
      }

      if (body.license_expires_at !== undefined) {
        const parsedMs = Date.parse(String(body.license_expires_at));
        if (Number.isNaN(parsedMs)) {
          return jsonResponse(
            400,
            { success: false, error: 'Format tanggal berakhir lisensi tidak valid.' },
            corsHeaders
          );
        }
        updateFields.license_expires_at = new Date(parsedMs).toISOString();
      }

      const { data: updated, error: updErr } = await supabaseAdmin
        .from('stores')
        .update(updateFields)
        .eq('id', storeId)
        .select('id, name, license_status, license_plan, license_expires_at, max_cashiers')
        .single();

      if (updErr) {
        return jsonResponse(
          500,
          { success: false, error: `Gagal memperbarui lisensi: ${updErr.message}` },
          corsHeaders
        );
      }

      return jsonResponse(
        200,
        {
          success: true,
          message: `Lisensi toko "${updated.name}" berhasil diperbarui.`,
          store: updated
        },
        corsHeaders
      );
    }

    return jsonResponse(
      400,
      { success: false, error: 'Aksi tidak dikenali.' },
      corsHeaders
    );
  } catch (err) {
    console.error('Unhandled error in manage-license:', err);
    return jsonResponse(
      500,
      { success: false, error: 'Terjadi kesalahan internal server.' },
      corsHeaders
    );
  }
});
