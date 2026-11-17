import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { provisionUserAccess } from '@/lib/auth-provision';
import { normalizeAppAreas } from '@/lib/auth-areas';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
    }

    let body: unknown = null;
    try {
      body = await request.json();
    } catch {
      body = null;
    }

    const firstName = body && typeof body === 'object' && 'first_name' in body && typeof body.first_name === 'string' ? body.first_name : undefined;
    const lastName = body && typeof body === 'object' && 'last_name' in body && typeof body.last_name === 'string' ? body.last_name : undefined;
    const areas =
      body && typeof body === 'object' && 'areas' in body && Array.isArray(body.areas)
        ? normalizeAppAreas(body.areas.filter((item): item is string => typeof item === 'string'))
        : undefined;

    await provisionUserAccess(user.id, { firstName, lastName, areas });

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo activar la cuenta.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}