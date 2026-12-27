import { createClient } from '@supabase/supabase-js';
import { authTracingFetch } from './auth-tracing.js';

export function createSupabaseServerClient() {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error('Missing Supabase server configuration');
  }

  return createClient(url, serviceRoleKey, {
    global: { fetch: authTracingFetch },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
