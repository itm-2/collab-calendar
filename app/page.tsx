'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import koLocale from '@fullcalendar/core/locales/ko';
import type {
  DateSelectArg,
  EventClickArg,
  EventContentArg,
  EventInput,
} from '@fullcalendar/core';
import type { DateClickArg } from '@fullcalendar/interaction';

import { supabase } from '@/lib/supabase';
import { authFetch } from '@/lib/authFetch';
import { enablePush } from '@/lib/push';
import LoginForm from '@/components/LoginForm';
import ScheduleModal, {
  type Schedule,
  type ScheduleFormValues,
} from '@/components/ScheduleModal';

/** 'YYYY-MM-DD' 문자열에 일수를 더함 (타임존 영향 없이 UTC로 계산) */
const shiftDate = (dateStr: string, days: number) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

type ModalState =
  | { mode: 'create'; start: string; end: string }
  | { mode: 'edit'; schedule: Schedule }
  | null;

/* =====================================================================
 * 로그인 게이트
 * ===================================================================== */
export default function HomePage() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    let mounted = true;

    // 저장된 세션 복원 (PWA 재실행 시에도 localStorage에서 자동 복원 + 토큰 자동 갱신)
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setAuthReady(true);
    });

    // 로그인/로그아웃/토큰 갱신 감지 (콜백 안에서 supabase 호출은 하지 말 것 → 상태만 변경)
    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      setAuthReady(true);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  if (!authReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-gray-50 text-sm text-gray-400">
        불러오는 중…
      </div>
    );
  }

  if (!session) return <LoginForm />;

  return <CalendarApp onSignOut={() => supabase.auth.signOut()} />;
}

/* =====================================================================
 * 캘린더 (로그인 후에만 마운트)
 * ===================================================================== */
function CalendarApp({ onSignOut }: { onSignOut: () => void }) {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [modal, setModal] = useState<ModalState>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  /* ---------------- 데이터 로드 ---------------- */
  const fetchSchedules = useCallback(async () => {
    const { data, error } = await supabase
      .from('schedules')
      .select('*')
      .order('upload_end_date', { ascending: true });

    if (error) {
      setLoadError(error.message);
      return;
    }
    setLoadError(null);
    setSchedules((data ?? []) as Schedule[]);
  }, []);

  /** id 기준 upsert (내 저장 결과와 Realtime 이벤트가 겹쳐도 중복되지 않음) */
  const upsertLocal = useCallback((row: Schedule) => {
    setSchedules((prev) => {
      const idx = prev.findIndex((s) => s.id === row.id);
      if (idx === -1) return [...prev, row];
      const next = [...prev];
      next[idx] = row;
      return next;
    });
  }, []);

  const removeLocal = useCallback((id: string) => {
    setSchedules((prev) => prev.filter((s) => s.id !== id));
  }, []);

  /* ---------------- Realtime 구독 ---------------- */
  useEffect(() => {
    void Promise.resolve().then(fetchSchedules);

    const channel = supabase
      .channel('schedules-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'schedules' },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldRow = payload.old as Partial<Schedule>;
            if (oldRow.id) removeLocal(oldRow.id);
          } else {
            upsertLocal(payload.new as Schedule);
          }
        }
      )
      .subscribe((status) => {
        // (재)연결될 때마다 동기화 → 끊겨 있던 동안의 변경분 보정
        if (status === 'SUBSCRIBED') fetchSchedules();
      });

    // iOS PWA는 백그라운드에서 소켓이 끊기기 쉬우므로, 화면 복귀 시 재조회
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchSchedules();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [fetchSchedules, upsertLocal, removeLocal]);

  /* ---------------- FullCalendar 이벤트 변환 ---------------- */
  const events: EventInput[] = useMemo(
    () =>
      schedules.map((s) => ({
        id: s.id,
        title: s.brand_name,
        // 시작일이 없으면 마감일 하루짜리 일정으로 표시
        start: s.upload_start_date ?? s.upload_end_date,
        // FullCalendar의 end는 exclusive → 마감일 + 1일
        end: shiftDate(s.upload_end_date, 1),
        allDay: true,
        backgroundColor: s.is_completed ? '#9ca3af' : '#ec4899',
        borderColor: s.is_completed ? '#9ca3af' : '#ec4899',
        textColor: '#ffffff',
        extendedProps: { isCompleted: s.is_completed },
      })),
    [schedules]
  );

  const renderEventContent = (arg: EventContentArg) => (
    <div
      className="truncate px-1 text-xs"
      style={{
        textDecoration: arg.event.extendedProps.isCompleted ? 'line-through' : 'none',
      }}
    >
      {arg.event.title}
    </div>
  );

  /* ---------------- 달력 인터랙션 ---------------- */
  // 드래그 선택: endStr은 exclusive → 하루 빼서 inclusive로 변환
  const handleSelect = (info: DateSelectArg) => {
    setModal({
      mode: 'create',
      start: info.startStr.slice(0, 10),
      end: shiftDate(info.endStr.slice(0, 10), -1),
    });
  };

  // 단순 탭/클릭 (터치 기기에서는 select가 길게 눌러야 발생하므로 보완)
  const handleDateClick = (info: DateClickArg) => {
    setModal({ mode: 'create', start: info.dateStr, end: info.dateStr });
  };

  const handleEventClick = (info: EventClickArg) => {
    const target = schedules.find((s) => s.id === info.event.id);
    if (target) setModal({ mode: 'edit', schedule: target });
  };

  /* ---------------- 저장 / 삭제 ---------------- */
  const handleSave = async (values: ScheduleFormValues) => {
    if (modal?.mode === 'edit') {
      const { data, error } = await supabase
        .from('schedules')
        .update(values)
        .eq('id', modal.schedule.id)
        .select()
        .single();

      if (error) throw new Error(error.message);
      upsertLocal(data as Schedule);
      return;
    }

    // 신규 등록
    const { data, error } = await supabase
      .from('schedules')
      .insert(values)
      .select()
      .single();

    if (error) throw new Error(error.message);
    const created = data as Schedule;
    upsertLocal(created);

    // 즉시 푸시 알림 요청 (access_token 포함 / 실패해도 일정 저장은 유지)
    // 서버가 scheduleId로 DB를 다시 조회해 문구를 만들므로 id만 보냄
    authFetch('/api/notify/instant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scheduleId: created.id }),
    }).catch((err) => console.error('[notify/instant] 호출 실패', err));
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('schedules').delete().eq('id', id);
    if (error) throw new Error(error.message);
    removeLocal(id);
  };

  /* ---------------- 푸시 알림 버튼 ---------------- */
  const handleEnablePush = async () => {
    try {
      alert(await enablePush());
    } catch (err) {
      console.error('[enablePush]', err);
      alert('알림 설정 중 오류가 발생했어요.');
    }
  };

  /* ---------------- 렌더 ---------------- */
  return (
    <div className="min-h-dvh bg-gray-50">
      <header className="sticky top-0 z-40 flex items-center justify-between gap-2 border-b bg-white px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
        <h1 className="shrink-0 text-base font-bold sm:text-lg">📅 협찬 일정</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleEnablePush}
            className="rounded-full bg-pink-500 px-3 py-2 text-sm font-semibold text-white active:bg-pink-600"
          >
            🔔 알림 받기 설정
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="rounded-full border border-gray-300 px-3 py-1.5 text-xs text-gray-600 active:bg-gray-100"
          >
            로그아웃
          </button>
        </div>
      </header>

      <main className="p-2 sm:p-4">
        {loadError && (
          <p className="mb-2 rounded-lg bg-red-50 p-3 text-sm text-red-600">
            일정을 불러오지 못했어요: {loadError}
          </p>
        )}

        <div className="rounded-xl bg-white p-2 shadow-sm sm:p-4">
          <FullCalendar
            plugins={[dayGridPlugin, interactionPlugin]}
            initialView="dayGridMonth"
            locale={koLocale}
            height="auto"
            headerToolbar={{ left: 'prev,next today', center: 'title', right: '' }}
            events={events}
            eventContent={renderEventContent}
            selectable
            selectLongPressDelay={300}
            select={handleSelect}
            dateClick={handleDateClick}
            eventClick={handleEventClick}
            dayMaxEvents={3}
            fixedWeekCount={false}
          />
        </div>
      </main>

      {modal && (
        <ScheduleModal
          key={modal.mode === 'edit' ? modal.schedule.id : `new-${modal.start}-${modal.end}`}
          schedule={modal.mode === 'edit' ? modal.schedule : null}
          defaultStart={modal.mode === 'create' ? modal.start : undefined}
          defaultEnd={modal.mode === 'create' ? modal.end : undefined}
          onClose={() => setModal(null)}
          onSave={handleSave}
          onDelete={handleDelete}
        />
      )}
    </div>
  );
}