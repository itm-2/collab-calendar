import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireUser';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  // 1) 기존 헬퍼로 로그인 토큰 검증
  const { user, response } = await requireUser(req);
  if (response) return response;

  const supabaseAdmin = getSupabaseAdmin();

  // 2) 구독 데이터 형식 검증 (iOS Apple Push / Chrome FCM 등 표준 엔드포인트 허용)
  const body = await req.json().catch(() => null);
  const endpoint = body?.endpoint;
  const p256dh = body?.keys?.p256dh;
  const auth = body?.keys?.auth;

  if (
    typeof endpoint !== 'string' ||
    !endpoint.startsWith('https://') ||
    endpoint.length > 2048 ||
    typeof p256dh !== 'string' ||
    typeof auth !== 'string'
  ) {
    return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 });
  }

  // 3) profiles 테이블 없이 Auth 유저 정보에서 수신자 이름 추출
  const recipientName =
    (typeof user.user_metadata?.name === 'string' && user.user_metadata.name.trim()) ||
    (user.email ? user.email.split('@')[0] : '사용자');

  // 4) 새 push_subscriptions 스키마에 맞춰 저장 (같은 기기 재구독 시 갱신)
  const { error } = await supabaseAdmin.from('push_subscriptions').upsert(
    {
      endpoint,
      user_id: user.id,
      recipient_name: recipientName,
      p256dh,
      auth,
      revision: crypto.randomUUID(),
    },
    { onConflict: 'endpoint' }
  );

  if (error) {
    console.error('[push/subscribe]', error.message);
    return NextResponse.json({ error: 'Failed to save subscription' }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}