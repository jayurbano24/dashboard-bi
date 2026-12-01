import { createClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@supabase/supabase-js';

export type SesionPc =
  | { ok: true; supabase: SupabaseClient }
  | { ok: false; status: number; error: string };

export async function requirePc(): Promise<SesionPc> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, status: 401, error: 'No autenticado.' };

  const { data, error } = await supabase.rpc('tiene_area_pc');
  if (error) {
    console.error('[pc/acceso]', error.message);
    return { ok: false, status: 500, error: 'No se pudo comprobar el acceso.' };
  }
  if (data !== true) return { ok: false, status: 403, error: 'Sin acceso al módulo PC.' };
  return { ok: true, supabase };
}
