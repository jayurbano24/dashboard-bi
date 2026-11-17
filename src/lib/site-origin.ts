export function siteOrigin(request?: Request): string {
  const fromEnv = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '');
  if (fromEnv) return fromEnv;

  if (request) {
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
    const proto = request.headers.get('x-forwarded-proto') ?? 'http';
    if (host) return `${proto}://${host}`;
  }

  return 'http://localhost:3000';
}

export function authCallbackUrl(request: Request, tipo: 'recovery' | 'invite' = 'recovery') {
  const origin = siteOrigin(request);
  return `${origin}/auth/callback?type=${tipo}&next=/login/reset`;
}