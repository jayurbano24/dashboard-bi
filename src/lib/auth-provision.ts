import { createClient as createAdminClient } from '@supabase/supabase-js';
import { normalizeAppAreas, type AppArea } from '@/lib/auth-areas';

const VALID_ROLES = ['admin', 'supervisor', 'despacho', 'viewer'] as const;
type AppRole = (typeof VALID_ROLES)[number];

function roleFromMeta(meta: Record<string, unknown>): AppRole {
  const invited = typeof meta.invited_role === 'string' ? meta.invited_role : '';
  return (VALID_ROLES as readonly string[]).includes(invited) ? (invited as AppRole) : 'viewer';
}

function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Configuración de Supabase incompleta.');
  return createAdminClient(url, key);
}

function nameFromMetadata(meta: Record<string, unknown>) {
  const first =
    typeof meta.first_name === 'string' ? meta.first_name.trim() :
    typeof meta.given_name === 'string' ? meta.given_name.trim() :
    typeof meta.name === 'string' ? meta.name.trim().split(/\s+/)[0] ?? '' : '';
  const last =
    typeof meta.last_name === 'string' ? meta.last_name.trim() :
    typeof meta.family_name === 'string' ? meta.family_name.trim() :
    typeof meta.name === 'string'
      ? meta.name.trim().split(/\s+/).slice(1).join(' ').trim()
      : '';
  return {
    firstName: first || 'Usuario',
    lastName: last || 'Nuevo',
  };
}

function areasFromMetadata(meta: Record<string, unknown>, fallback: AppArea[]): AppArea[] {
  const fromMeta = Array.isArray(meta.areas)
    ? meta.areas.filter((item): item is string => typeof item === 'string')
    : [];
  const normalized = normalizeAppAreas(fromMeta);
  return normalized.length > 0 ? normalized : fallback;
}

export async function provisionUserAccess(
  userId: string,
  options?: { firstName?: string; lastName?: string; areas?: string[]; role?: AppRole },
) {
  const admin = adminClient();
  const { data: userData, error: userError } = await admin.auth.admin.getUserById(userId);
  if (userError || !userData.user) {
    throw new Error('No se encontró el usuario.');
  }

  const meta = (userData.user.user_metadata ?? {}) as Record<string, unknown>;
  const parsed = nameFromMetadata(meta);

  const { data: existingRole } = await admin.from('user_roles').select('role').eq('user_id', userId).maybeSingle();
  const { data: existingProfile } = await admin
    .from('user_profiles')
    .select('first_name, last_name, areas')
    .eq('user_id', userId)
    .maybeSingle();

  const roleExplicit = options?.role;
  if (!existingRole) {
    const role = roleExplicit ?? roleFromMeta(meta);
    const { error: roleError } = await admin.from('user_roles').upsert({ user_id: userId, role }, { onConflict: 'user_id' });
    if (roleError) throw new Error(roleError.message);
  } else if (roleExplicit) {
    const { error: roleError } = await admin
      .from('user_roles')
      .upsert({ user_id: userId, role: roleExplicit }, { onConflict: 'user_id' });
    if (roleError) throw new Error(roleError.message);
  }

  const signupCompleto = Boolean(options?.firstName?.trim() && options?.lastName?.trim());
  if (!existingProfile) {
    const firstName = options?.firstName?.trim() || parsed.firstName;
    const lastName = options?.lastName?.trim() || parsed.lastName;
    const areas = areasFromMetadata(meta, normalizeAppAreas(options?.areas ?? []));
    const { error: profileError } = await admin
      .from('user_profiles')
      .upsert({ user_id: userId, first_name: firstName, last_name: lastName, areas }, { onConflict: 'user_id' });
    if (profileError) throw new Error(profileError.message);
    return;
  }

  if (!signupCompleto) return;

  const firstName = options?.firstName?.trim() || existingProfile.first_name;
  const lastName = options?.lastName?.trim() || existingProfile.last_name;
  const areas =
    options?.areas && options.areas.length > 0
      ? normalizeAppAreas(options.areas)
      : (existingProfile.areas?.length ? normalizeAppAreas(existingProfile.areas) : areasFromMetadata(meta, []));

  const { error: profileError } = await admin
    .from('user_profiles')
    .upsert({ user_id: userId, first_name: firstName, last_name: lastName, areas }, { onConflict: 'user_id' });
  if (profileError) throw new Error(profileError.message);
}