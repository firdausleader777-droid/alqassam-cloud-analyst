import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type ActionType = 'create_cashier' | 'toggle_status' | 'reset_password';

interface ManageCashierPayload {
  action: ActionType;
  store_id: string;
  // create_cashier
  email?: string;
  password?: string;
  full_name?: string;
  role?: 'cashier' | 'admin';
  // toggle_status
  member_id?: string;
  is_active?: boolean;
  // reset_password
  target_user_id?: string;
  new_password?: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

function isStoreLicensed(store: {
  license_status?: string | null;
  license_expires_at?: string | null;
}): boolean {
  const status = String(store.license_status ?? '').toLowerCase();
  if (status !== 'trial' && status !== 'active') {
    return false;
  }
  if (!store.license_expires_at) {
    return false;
  }
  const expiresAtMs = Date.parse(store.license_expires_at);
  return !Number.isNaN(expiresAtMs) && expiresAtMs > Date.now();
}

Deno.serve(async (req: Request): Promise<Response> => {
  const corsHeaders = buildCorsHeaders(req);

  // 1. Handle CORS Preflight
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
      console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
      return jsonResponse(
        500,
        {
          success: false,
          error: 'Konfigurasi server Supabase belum lengkap.'
        },
        corsHeaders
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });

    // 2. Validasi Autentikasi JWT dari Header Authorization
    const authHeader = req.headers.get('Authorization') ?? '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = bearerMatch?.[1]?.trim();

    if (!token) {
      return jsonResponse(
        401,
        {
          success: false,
          error: 'Token autentikasi (Authorization Bearer) tidak ditemukan.'
        },
        corsHeaders
      );
    }

    const {
      data: { user: caller },
      error: getUserError
    } = await supabaseAdmin.auth.getUser(token);

    if (getUserError || !caller) {
      return jsonResponse(
        401,
        {
          success: false,
          error: 'Sesi tidak valid atau telah berakhir. Silakan login ulang.'
        },
        corsHeaders
      );
    }

    // 3. Parse Request Body
    let payload: ManageCashierPayload;
    try {
      payload = (await req.json()) as ManageCashierPayload;
    } catch {
      return jsonResponse(
        400,
        { success: false, error: 'Format body JSON tidak valid.' },
        corsHeaders
      );
    }

    const action = payload?.action;
    const storeId =
      typeof payload?.store_id === 'string' ? payload.store_id.trim() : '';

    if (!storeId) {
      return jsonResponse(
        400,
        { success: false, error: 'Parameter store_id wajib diisi.' },
        corsHeaders
      );
    }

    if (
      action !== 'create_cashier' &&
      action !== 'toggle_status' &&
      action !== 'reset_password'
    ) {
      return jsonResponse(
        400,
        {
          success: false,
          error:
            'Aksi tidak valid. Gunakan create_cashier, toggle_status, atau reset_password.'
        },
        corsHeaders
      );
    }

    // 4. Validasi Otorisasi: pastikan pemanggil adalah owner/admin aktif di store_id tersebut
    const { data: callerMember, error: callerErr } = await supabaseAdmin
      .from('store_members')
      .select('id, store_id, user_id, role, is_active')
      .eq('store_id', storeId)
      .eq('user_id', caller.id)
      .eq('is_active', true)
      .in('role', ['owner', 'admin'])
      .maybeSingle();

    if (callerErr) {
      console.error('Error checking caller membership:', callerErr.message);
      return jsonResponse(
        500,
        {
          success: false,
          error: 'Gagal memverifikasi hak akses pengguna pada toko.'
        },
        corsHeaders
      );
    }

    if (!callerMember) {
      return jsonResponse(
        403,
        {
          success: false,
          error:
            'Akses ditolak. Hanya owner atau admin aktif toko yang dapat mengelola kasir.'
        },
        corsHeaders
      );
    }

    // Ambil data toko (kuota max_cashiers & status lisensi)
    const { data: storeData, error: storeErr } = await supabaseAdmin
      .from('stores')
      .select('id, name, max_cashiers, license_status, license_expires_at')
      .eq('id', storeId)
      .maybeSingle();

    if (storeErr) {
      console.error('Error fetching store:', storeErr.message);
      return jsonResponse(
        500,
        { success: false, error: 'Gagal memuat data toko.' },
        corsHeaders
      );
    }

    if (!storeData) {
      return jsonResponse(
        404,
        { success: false, error: 'Toko tidak ditemukan.' },
        corsHeaders
      );
    }

    const storeLicensed = isStoreLicensed(storeData);

    // =========================================================================
    // AKSI 1: create_cashier
    // =========================================================================
    if (action === 'create_cashier') {
      if (!storeLicensed) {
        return jsonResponse(
          403,
          {
            success: false,
            error:
              'Lisensi toko sudah berakhir atau ditangguhkan. Perpanjang lisensi untuk menambah kasir baru.'
          },
          corsHeaders
        );
      }

      const email =
        typeof payload.email === 'string'
          ? payload.email.trim().toLowerCase()
          : '';
      const password =
        typeof payload.password === 'string' ? payload.password : '';
      const fullName =
        typeof payload.full_name === 'string' ? payload.full_name.trim() : '';
      const requestedRole =
        typeof payload.role === 'string' && payload.role.trim() !== ''
          ? payload.role.trim()
          : 'cashier';

      if (!EMAIL_REGEX.test(email)) {
        return jsonResponse(
          400,
          { success: false, error: 'Format email kasir tidak valid.' },
          corsHeaders
        );
      }

      if (password.length < 6 || password.length > 128) {
        return jsonResponse(
          400,
          {
            success: false,
            error: 'Password kasir minimal 6 karakter dan maksimal 128 karakter.'
          },
          corsHeaders
        );
      }

      if (!fullName || fullName.length > 150) {
        return jsonResponse(
          400,
          {
            success: false,
            error: 'Nama lengkap kasir wajib diisi (maksimal 150 karakter).'
          },
          corsHeaders
        );
      }

      if (requestedRole !== 'cashier' && requestedRole !== 'admin') {
        return jsonResponse(
          400,
          {
            success: false,
            error: "Role tidak valid. Pilihan yang diizinkan: 'cashier' atau 'admin'."
          },
          corsHeaders
        );
      }

      if (requestedRole === 'admin' && callerMember.role !== 'owner') {
        return jsonResponse(
          403,
          {
            success: false,
            error: 'Hanya owner toko yang dapat menambahkan akun dengan role admin.'
          },
          corsHeaders
        );
      }

      // Cek jumlah store_members aktif terhadap max_cashiers toko
      const maxCashiers = Number(storeData.max_cashiers ?? 0);
      const { count: activeCount, error: countErr } = await supabaseAdmin
        .from('store_members')
        .select('id', { count: 'exact', head: true })
        .eq('store_id', storeId)
        .eq('is_active', true);

      if (countErr) {
        console.error('Error counting active members:', countErr.message);
        return jsonResponse(
          500,
          { success: false, error: 'Gagal memeriksa kuota kasir toko.' },
          corsHeaders
        );
      }

      if ((activeCount ?? 0) >= maxCashiers) {
        return jsonResponse(
          400,
          {
            success: false,
            code: 'MAX_CASHIERS_REACHED',
            error: `Kuota anggota/kasir aktif sudah penuh (${activeCount}/${maxCashiers}). Silakan nonaktifkan akun yang tidak dipakai atau upgrade paket untuk menambah kuota kasir.`
          },
          corsHeaders
        );
      }

      // Buat user baru di Supabase Auth
      const { data: createdAuth, error: createAuthErr } =
        await supabaseAdmin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: fullName
          }
        });

      if (createAuthErr || !createdAuth?.user) {
        const msg = createAuthErr?.message ?? 'Gagal membuat akun autentikasi.';
        const friendlyMsg = /already registered|already exists/i.test(msg)
          ? 'Email tersebut sudah terdaftar. Gunakan email lain.'
          : msg;
        return jsonResponse(
          400,
          { success: false, error: friendlyMsg },
          corsHeaders
        );
      }

      const newUserId = createdAuth.user.id;

      // Masukkan ke store_members (rollback auth user jika gagal agar tidak orphan)
      const { data: insertedMember, error: insertErr } = await supabaseAdmin
        .from('store_members')
        .insert({
          store_id: storeId,
          user_id: newUserId,
          full_name: fullName,
          role: requestedRole,
          is_active: true
        })
        .select('id, store_id, user_id, full_name, role, is_active, created_at')
        .single();

      if (insertErr || !insertedMember) {
        const { error: rollbackErr } =
          await supabaseAdmin.auth.admin.deleteUser(newUserId);
        if (rollbackErr) {
          console.error(
            'Rollback deleteUser failed for orphan user:',
            newUserId,
            rollbackErr.message
          );
        }
        return jsonResponse(
          400,
          {
            success: false,
            error:
              insertErr?.message ??
              'Gagal menyimpan data kasir ke toko. Pembuatan akun dibatalkan.'
          },
          corsHeaders
        );
      }

      return jsonResponse(
        201,
        {
          success: true,
          message: `Akun ${requestedRole} "${fullName}" berhasil dibuat.`,
          member: insertedMember
        },
        corsHeaders
      );
    }

    // =========================================================================
    // AKSI 2: toggle_status
    // =========================================================================
    if (action === 'toggle_status') {
      const memberId =
        typeof payload.member_id === 'string' ? payload.member_id.trim() : '';

      if (!memberId) {
        return jsonResponse(
          400,
          { success: false, error: 'Parameter member_id wajib diisi.' },
          corsHeaders
        );
      }

      if (typeof payload.is_active !== 'boolean') {
        return jsonResponse(
          400,
          {
            success: false,
            error: 'Parameter is_active wajib berupa boolean (true/false).'
          },
          corsHeaders
        );
      }

      const nextActive = payload.is_active;

      const { data: targetMember, error: targetErr } = await supabaseAdmin
        .from('store_members')
        .select('id, store_id, user_id, full_name, role, is_active')
        .eq('id', memberId)
        .eq('store_id', storeId)
        .maybeSingle();

      if (targetErr) {
        console.error('Error fetching target member:', targetErr.message);
        return jsonResponse(
          500,
          { success: false, error: 'Gagal memuat data anggota toko.' },
          corsHeaders
        );
      }

      if (!targetMember) {
        return jsonResponse(
          404,
          {
            success: false,
            error: 'Anggota kasir tidak ditemukan pada toko ini.'
          },
          corsHeaders
        );
      }

      // Cegah admin/owner menonaktifkan akunnya sendiri
      if (targetMember.user_id === caller.id && !nextActive) {
        return jsonResponse(
          400,
          {
            success: false,
            error: 'Anda tidak dapat menonaktifkan akun Anda sendiri.'
          },
          corsHeaders
        );
      }

      // Cegah admin biasa mengubah status owner
      if (targetMember.role === 'owner' && callerMember.role !== 'owner') {
        return jsonResponse(
          403,
          {
            success: false,
            error: 'Admin tidak diizinkan mengubah status akun owner toko.'
          },
          corsHeaders
        );
      }

      // Jika mengaktifkan kembali anggota yang nonaktif, cek lisensi & kuota max_cashiers
      if (nextActive && !targetMember.is_active) {
        if (!storeLicensed) {
          return jsonResponse(
            403,
            {
              success: false,
              error:
                'Lisensi toko tidak aktif. Perpanjang lisensi untuk mengaktifkan kembali kasir.'
            },
            corsHeaders
          );
        }

        const maxCashiers = Number(storeData.max_cashiers ?? 0);
        const { count: activeCount, error: countErr } = await supabaseAdmin
          .from('store_members')
          .select('id', { count: 'exact', head: true })
          .eq('store_id', storeId)
          .eq('is_active', true);

        if (countErr) {
          return jsonResponse(
            500,
            { success: false, error: 'Gagal memeriksa kuota kasir aktif.' },
            corsHeaders
          );
        }

        if ((activeCount ?? 0) >= maxCashiers) {
          return jsonResponse(
            400,
            {
              success: false,
              code: 'MAX_CASHIERS_REACHED',
              error: `Tidak dapat mengaktifkan akun. Kuota anggota aktif (${activeCount}/${maxCashiers}) sudah penuh; upgrade paket untuk menambah kuota kasir.`
            },
            corsHeaders
          );
        }
      }

      const { data: updatedMember, error: updateErr } = await supabaseAdmin
        .from('store_members')
        .update({ is_active: nextActive })
        .eq('id', memberId)
        .eq('store_id', storeId)
        .select('id, store_id, user_id, full_name, role, is_active')
        .single();

      if (updateErr || !updatedMember) {
        return jsonResponse(
          500,
          {
            success: false,
            error: updateErr?.message ?? 'Gagal memperbarui status anggota.'
          },
          corsHeaders
        );
      }

      return jsonResponse(
        200,
        {
          success: true,
          message: `Status "${updatedMember.full_name}" diubah menjadi ${
            nextActive ? 'aktif' : 'nonaktif'
          }.`,
          member: updatedMember
        },
        corsHeaders
      );
    }

    // =========================================================================
    // AKSI 3: reset_password
    // =========================================================================
    if (!storeLicensed) {
      return jsonResponse(
        403,
        {
          success: false,
          error:
            'Lisensi toko sudah berakhir atau ditangguhkan. Perpanjang lisensi untuk mengelola akun kasir.'
        },
        corsHeaders
      );
    }

    const targetUserId =
      typeof payload.target_user_id === 'string'
        ? payload.target_user_id.trim()
        : '';
    const newPassword =
      typeof payload.new_password === 'string' ? payload.new_password : '';

    if (!targetUserId || !UUID_REGEX.test(targetUserId)) {
      return jsonResponse(
        400,
        { success: false, error: 'Parameter target_user_id (UUID) tidak valid.' },
        corsHeaders
      );
    }

    if (newPassword.length < 6 || newPassword.length > 128) {
      return jsonResponse(
        400,
        {
          success: false,
          error: 'Password baru minimal 6 karakter dan maksimal 128 karakter.'
        },
        corsHeaders
      );
    }

    // Pastikan target_user_id benar-benar anggota dari store_id ini (isolasi tenant)
    const { data: targetMember, error: memberCheckErr } = await supabaseAdmin
      .from('store_members')
      .select('id, user_id, full_name, role')
      .eq('store_id', storeId)
      .eq('user_id', targetUserId)
      .maybeSingle();

    if (memberCheckErr) {
      console.error('Error verifying target_user_id:', memberCheckErr.message);
      return jsonResponse(
        500,
        { success: false, error: 'Gagal memverifikasi anggota kasir.' },
        corsHeaders
      );
    }

    if (!targetMember) {
      return jsonResponse(
        404,
        {
          success: false,
          error: 'Akun kasir tidak ditemukan pada toko ini.'
        },
        corsHeaders
      );
    }

    if (targetMember.role === 'owner' && callerMember.role !== 'owner') {
      return jsonResponse(
        403,
        {
          success: false,
          error: 'Admin tidak diizinkan mereset password akun owner.'
        },
        corsHeaders
      );
    }

    const { error: resetErr } = await supabaseAdmin.auth.admin.updateUserById(
      targetUserId,
      { password: newPassword }
    );

    if (resetErr) {
      return jsonResponse(
        400,
        {
          success: false,
          error: resetErr.message || 'Gagal memperbarui password kasir.'
        },
        corsHeaders
      );
    }

    return jsonResponse(
      200,
      {
        success: true,
        message: `Password untuk "${targetMember.full_name}" berhasil diperbarui.`
      },
      corsHeaders
    );
  } catch (err) {
    console.error('Unhandled error in manage-cashier:', err);
    return jsonResponse(
      500,
      {
        success: false,
        error: 'Terjadi kesalahan internal pada server.'
      },
      corsHeaders
    );
  }
});
