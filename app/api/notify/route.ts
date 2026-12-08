import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireUser';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { sendPush } from '@/lib/push-server';

export const runtime = 'nodejs';

// "YYYY-MM-DD" -> "M월 D일"
const formatMonthDay = (dateStr: string) =>
  `${Number(dateStr.slice(5, 7))}월 ${Number(dateStr.slice(8, 10))}일`;

export async function POST(req: Request) {
  // 1) 로그인 검증
  const { response } = await requireUser(req);
  if (response) return response;

  // 2) scheduleId 검증
  const body = await req.json().catch(() => null);
  const scheduleId = body?.scheduleId;
  if (typeof scheduleId !== 'string' || !scheduleId.trim()) {
    return NextResponse.json({ error: 'scheduleId required' }, { status: 400 });
  }

  // 3) 공용 schedules 테이블에서 일정 조회 (user_id 필터 없음)
  const supabaseAdmin = getSupabaseAdmin();
  const { data: schedule, error } = await supabaseAdmin
    .from('schedules')
    .select('brand_name, upload_start_date, upload_end_date')
    .eq('id', scheduleId)
    .maybeSingle();

  if (error) {
    console.error('[notify/instant] DB 조회 실패:', error.message);
    return NextResponse.json({ error: 'Schedule lookup failed' }, { status: 500 });
  }
  if (!schedule) {
    return NextResponse.json({ error: 'Schedule not found' }, { status: 404 });
  }

  // 4) 시작일 유무에 따른 문구 분기
  const endText = formatMonthDay(schedule.upload_end_date);
  const period = schedule.upload_start_date
    ? `${formatMonthDay(schedule.upload_start_date)}~${endText}`
    : `${endText} 마감`;

  // 5) 구독된 모든 기기(본인 + 여자친구)로 맞춤 푸시 발송 (3번째 인자 userId 생략!)
  try {
    const stats = await sendPush(
      '협찬 일정 등록',
      (name) => `${name}님, [${schedule.brand_name}] 협찬 일정(${period})이 캘린더에 등록됐어요!`
    );

    return NextResponse.json({ ok: true, ...stats });
  } catch (err) {
    console.error('[notify/instant] 푸시 발송 실패:', err);
    return NextResponse.json({ error: 'Push dispatch failed' }, { status: 500 });
  }
}