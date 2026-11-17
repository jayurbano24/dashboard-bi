import { createClient } from '@/lib/supabase/server';
import { provisionUserAccess } from '@/lib/auth-provision';
import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = searchParams.get('next') ?? '/';

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const userId = data.user?.id;
      if (userId) {
        const userMetadata = data.user.user_metadata ?? {};
        const firstName = typeof userMetadata.first_name === 'string' ? userMetadata.first_name : undefined;
        const lastName = typeof userMetadata.last_name === 'string' ? userMetadata.last_name : undefined;
        const areas = Array.isArray(userMetadata.areas)
          ? userMetadata.areas.filter((area): area is string => typeof area === 'string')
          : undefined;

        await provisionUserAccess(userId, { firstName, lastName, areas });
      }
      const tipo = searchParams.get('type');
      if (tipo === 'recovery' || tipo === 'invite') {
        return NextResponse.redirect(`${origin}/login/reset`);
      }
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
}
