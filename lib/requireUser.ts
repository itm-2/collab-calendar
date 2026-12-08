import { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

type AuthResult =
  | { user: User; response: null }
  | { user: null; response: NextResponse };

const unauthorized = (): AuthResult => ({
  user: null,
  response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
});

/** Authorization: Bearer <access_token> 을 검증. 실패 시 401 응답을 반환 */
export async function requireUser(req: Request): Promise<AuthResult> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token) return unauthorized();

  const { data, error } = await getSupabaseAdmin().auth.getUser(token);
  if (error || !data.user) return unauthorized();

  return { user: data.user, response: null };
}