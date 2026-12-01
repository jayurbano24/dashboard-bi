/** Cierra sesión vía cookies en el servidor (sin refresh en el navegador hacia Supabase Auth). */
export async function signOutFromApp(): Promise<void> {
  await fetch('/api/auth/sign-out', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
  });
}