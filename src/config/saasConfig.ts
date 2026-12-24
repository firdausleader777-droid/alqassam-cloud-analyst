import { cleanAndValidateSupabaseUrl } from '../utils/supabaseSync';

const rawEnvUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const rawEnvKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const rawSaasFlag = String(import.meta.env.VITE_SAAS_MODE ?? '').trim().toLowerCase();
const rawAppName = String(import.meta.env.VITE_APP_NAME ?? '').trim();
const rawAdminWa = String(import.meta.env.VITE_ADMIN_WA_PHONE ?? '').trim();

const validEnvSupabaseUrl = cleanAndValidateSupabaseUrl(rawEnvUrl) || '';
const cleanEnvAnonKey = (rawEnvKey || '').trim();
const hasEnvSupabase = Boolean(validEnvSupabaseUrl && cleanEnvAnonKey);

/**
 * Mode Komersial SaaS aktif otomatis jika:
 * - VITE_SAAS_MODE="true", ATAU
 * - VITE_SAAS_MODE tidak diset "false" DAN env Supabase (URL + Anon Key) sudah diisi.
 */
const isSaasMode =
  rawSaasFlag === 'true' || (rawSaasFlag !== 'false' && hasEnvSupabase);

export const SAAS_CONFIG = {
  isSaasMode,
  hasEnvSupabase,
  supabaseUrl: validEnvSupabaseUrl,
  supabaseAnonKey: cleanEnvAnonKey,
  appName:
    rawAppName || 'Alqassam-pos cloud analyst',
  adminWaPhone: rawAdminWa.replace(/\D/g, '') || '6281234567890'
} as const;
