const DEFAULT_DOMAIN = 'acceso.dashboard-bi.local';

export function internalAuthEmailDomain(): string {
  return (process.env.INTERNAL_AUTH_EMAIL_DOMAIN ?? DEFAULT_DOMAIN).toLowerCase();
}

/** Convierte usuario (sin @) al correo técnico que usa Supabase Auth. */
export function usernameToAuthEmail(username: string): string {
  const slug = username
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '');
  if (!slug || slug.length < 3) {
    throw new Error('Usuario inválido.');
  }
  return `${slug}@${internalAuthEmailDomain()}`;
}

export function isInternalAuthEmail(email: string): boolean {
  const domain = internalAuthEmailDomain();
  return email.trim().toLowerCase().endsWith(`@${domain}`);
}

/** Normaliza lo que escribe la persona en login (correo real o usuario). */
export function resolveLoginEmail(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (trimmed.includes('@')) return trimmed.toLowerCase();
  return usernameToAuthEmail(trimmed);
}

export function displayLoginIdentifier(
  email: string,
  meta?: Record<string, unknown> | null,
): string {
  const fromMeta = typeof meta?.login_username === 'string' ? meta.login_username.trim() : '';
  if (fromMeta) return fromMeta;
  if (isInternalAuthEmail(email)) return email.split('@')[0] ?? email;
  return email;
}

export function isValidUsername(username: string): boolean {
  const slug = username.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{2,31}$/.test(slug);
}