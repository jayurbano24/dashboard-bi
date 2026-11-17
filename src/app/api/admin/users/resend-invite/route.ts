import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { authCallbackUrl } from '@/lib/site-origin';

async function assertAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: 'No autenticado', status: 401 };

  const { data: roleData } = await supabase.rpc('get_my_role');
  const role = typeof roleData === 'string' ? roleData : null;
  if (role !== 'admin') return { error: 'No autorizado', status: 403 };

  return { error: null, status: 200 };
}

/** Reenvía correo para que el usuario active la cuenta o defina contraseña. */
export async function POST(request: Request) {
  const check = await assertAdmin();
  if (check.error) {
    return NextResponse.json({ error: check.error }, { status: check.status });
  }

  const body = await request.json();
  const userId = typeof body?.user_id === 'string' ? body.user_id.trim() : '';
  if (!userId) {
    return NextResponse.json({ error: 'user_id requerido' }, { status: 400 });
  }

  const admin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );

  const { data: userData, error: userError } = await admin.auth.admin.getUserById(userId);
  if (userError || !userData.user?.email) {
    return NextResponse.json({ error: 'Usuario no encontrado.' }, { status: 404 });
  }

  const email = userData.user.email;
  const inviteRedirect = authCallbackUrl(request, 'invite');
  const recoveryRedirect = authCallbackUrl(request, 'recovery');

  const pendiente =
    !userData.user.email_confirmed_at ||
    !userData.user.last_sign_in_at;

  if (pendiente) {
    const { error: resendError } = await admin.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: inviteRedirect },
    });

    if (!resendError) {
      return NextResponse.json({ ok: true, method: 'signup', email });
    }

    const { error: recoveryError } = await admin.auth.resetPasswordForEmail(email, {
      redirectTo: recoveryRedirect,
    });
    if (recoveryError) {
      return NextResponse.json({ error: recoveryError.message }, { status: 400 });
    }
    return NextResponse.json({ ok: true, method: 'recovery', email });
  }

  const { error: recoveryError } = await admin.auth.resetPasswordForEmail(email, {
    redirectTo: recoveryRedirect,
  });
  if (recoveryError) {
    return NextResponse.json({ error: recoveryError.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, method: 'recovery', email });
}