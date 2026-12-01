import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | undefined;
let legacyStoragePurged = false;

const SUPABASE_FETCH_TIMEOUT_MS = 25_000;

function supabaseBrowserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (init?.signal) {
    return fetch(input, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUPABASE_FETCH_TIMEOUT_MS);
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
}

/** Tokens viejos en localStorage disparan refresh a Supabase aunque la sesión real esté en cookies (SSR). */
function purgeLegacySupabaseBrowserStorage(projectUrl: string) {
  if (typeof window === 'undefined' || legacyStoragePurged) return;
  legacyStoragePurged = true;
  try {
    const ref = new URL(projectUrl).hostname.split('.')[0];
    const prefix = `sb-${ref}-`;
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Cliente de auth en el navegador. Usar solo en login/registro/recuperación.
 * El resto de la app debe usar `/api/*` + middleware; no instanciar en dashboard/despacho.
 */
export function createClient() {
  if (browserClient) return browserClient;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url?.trim() || !key?.trim()) {
    throw new Error('Falta NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY en el build.');
  }

  purgeLegacySupabaseBrowserStorage(url);

  browserClient = createBrowserClient(url, key, {
    global: { fetch: supabaseBrowserFetch },
    auth: {
      // El middleware renueva cookies; un segundo refresh en el cliente duplica tráfico y falla en red.
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: true,
    },
  });

  return browserClient;
}

export function resetBrowserClient() {
  browserClient = undefined;
  legacyStoragePurged = false;
}
