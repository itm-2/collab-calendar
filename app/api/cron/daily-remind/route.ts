import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { sendPush } from '@/lib/push-server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const actual = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// 현재 한국 시간(Asia/Seoul) 기준 "YYYY-MM-DD" 반환
function todayInSeoul(): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const year = parts.find((p) => p.type === 'year')!.value;
  const month = parts.find((p) => p.type === 'month')!.value;
  const day = parts.find((p) => p.type === 'day')!.value;
  return `${year}-${month}-${day}`;
}

// "YYYY-MM-DD" 간의 일수 차이를 정확히 계산하기 위한 일련번호
function dayNumber(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

// "YYYY-MM-DD" -> "M월 D일"
function monthDay(ymd: string): string {
  return `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`;
}

async function handleDailyRemind(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabaseAdmin = getSupabaseAdmin();
  const date = todayInSeoul();
  const today = dayNumber(date);
  const totals = { accepted: 0, expired: 0, failed: 0 };
  let cursor: string | undefined;

  for (;;) {
    let query = supabaseAdmin
      .from('schedules')
      .select('id, brand_name, upload_start_date, upload_end_date')
      .eq('is_completed', false)
      .order('id')
      .limit(100);

    if (cursor !== undefined) query = query.gt('id', cursor);

    const { data: schedules, error } = await query;
    if (error) {
      console.error('[cron/daily-remind] DB 조회 실패:', error.message);
      return NextResponse.json(
        { error: 'Schedule lookup failed', date, ...totals },
        { status: 500 }
      );
    }

    if (!schedules || schedules.length === 0) break;
    cursor = schedules[schedules.length - 1].id;

    for (const schedule of schedules) {
      const { brand_name: brand, upload_start_date: start } = schedule;
      const messages: Array<(name: string) => string> = [];

      // 1) 시작일이 있는 경우: 시작 하루 전(1) 또는 당일(0) 알림
      if (start !== null) {
        const startRemaining = dayNumber(start) - today;
        if (startRemaining === 1 || startRemaining === 0) {
          messages.push(
            (name) => `${name}님, ${monthDay(start)}부터 ${brand}의 업로드 기간이에요!`
          );
        }
      }

      // 2) 마감일 카운트다운(5, 3, 1일 전) 및 당일(0) 알림
      const endRemaining = dayNumber(schedule.upload_end_date) - today;
      if ([5, 3, 1].includes(endRemaining)) {
        messages.push(
          (name) => `${name}님, ${brand}의 업로드 기한이 ${endRemaining}일 남았어요!`
        );
      } else if (endRemaining === 0) {
        messages.push(
          (name) => `${name}님, 오늘은 ${brand} 업로드 마감일이에요! 잊지 말고 올려주세요.`
        );
      }

      // 3) 구독된 모든 기기(2인 전체)로 발송
      for (const body of messages) {
        try {
          const result = await sendPush('협찬 일정 리마인더', body);
          totals.accepted += result.accepted;
          totals.expired += result.expired;
          totals.failed += result.failed;
        } catch (err) {
          console.error('[cron/daily-remind] 푸시 발송 실패:', err);
          totals.failed++;
        }
      }
    }
  }

  return NextResponse.json({ ok: true, date, ...totals });
}

// Supabase pg_cron(net.http_post)과 수동 테스트(GET) 양쪽 모두 대응
export async function POST(request: Request) {
  return handleDailyRemind(request);
}

export async function GET(request: Request) {
  return handleDailyRemind(request);
}