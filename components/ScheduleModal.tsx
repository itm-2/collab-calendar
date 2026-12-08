'use client';

import { FormEvent, useState } from 'react';

export type Schedule = {
  id: string;
  brand_name: string;
  upload_start_date: string | null; // 'YYYY-MM-DD' (선택)
  upload_end_date: string;          // 'YYYY-MM-DD' (필수, DB에는 inclusive로 저장)
  hashtags: string[];
  summary_memo: string | null;
  is_completed: boolean;
  created_at: string;
};

export type ScheduleFormValues = {
  brand_name: string;
  upload_start_date: string | null;
  upload_end_date: string;
  hashtags: string[];
  summary_memo: string | null;
  is_completed: boolean;
};

type Props = {
  /** 수정 모드일 때만 전달 */
  schedule?: Schedule | null;
  /** 신규 등록 시 달력에서 선택한 기본 날짜 */
  defaultStart?: string;
  defaultEnd?: string;
  onClose: () => void;
  onSave: (values: ScheduleFormValues) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
};

/** "a, #b ,, c" -> ['a','b','c'] (공백/빈 값/중복/앞의 # 제거) */
const parseHashtags = (text: string): string[] =>
  Array.from(
    new Set(
      text
        .split(',')
        .map((t) => t.trim().replace(/^#+/, '').trim())
        .filter(Boolean)
    )
  );

export default function ScheduleModal({
  schedule,
  defaultStart = '',
  defaultEnd = '',
  onClose,
  onSave,
  onDelete,
}: Props) {
  const isEdit = !!schedule;

  const [brandName, setBrandName] = useState(schedule?.brand_name ?? '');
  const [startDate, setStartDate] = useState(
    schedule ? schedule.upload_start_date ?? '' : defaultStart
  );
  const [endDate, setEndDate] = useState(schedule?.upload_end_date ?? defaultEnd);
  const [hashtagsText, setHashtagsText] = useState(schedule?.hashtags?.join(', ') ?? '');
  const [memo, setMemo] = useState(schedule?.summary_memo ?? '');
  const [isCompleted, setIsCompleted] = useState(schedule?.is_completed ?? false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!brandName.trim()) return setError('브랜드명을 입력해주세요.');
    if (!endDate) return setError('업로드 마감일을 입력해주세요.');
    if (startDate && endDate < startDate) return setError('마감일은 시작일보다 빠를 수 없어요.');

    setSaving(true);
    try {
      await onSave({
        brand_name: brandName.trim(),
        upload_start_date: startDate || null, // 빈 문자열은 date 컬럼 오류 → null로 변환
        upload_end_date: endDate,
        hashtags: parseHashtags(hashtagsText),
        summary_memo: memo.trim() || null,
        is_completed: isCompleted,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장 중 오류가 발생했어요.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!schedule || !onDelete) return;
    if (!confirm('이 일정을 삭제할까요?')) return;
    setSaving(true);
    try {
      await onDelete(schedule.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '삭제 중 오류가 발생했어요.');
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border border-gray-300 px-3 py-2 text-base outline-none focus:border-pink-500 focus:ring-1 focus:ring-pink-500';
  const labelCls = 'mb-1 block text-sm font-medium text-gray-700';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
      >
        <h2 className="text-lg font-bold">{isEdit ? '협찬 일정 수정' : '협찬 일정 등록'}</h2>

        <div>
          <label className={labelCls} htmlFor="brand_name">브랜드명</label>
          <input
            id="brand_name"
            className={inputCls}
            value={brandName}
            onChange={(e) => setBrandName(e.target.value)}
            placeholder="예) 올리브영"
            autoFocus
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls} htmlFor="start">업로드 시작일 (선택)</label>
            <input
              id="start"
              type="date"
              className={inputCls}
              value={startDate}
              onChange={(e) => {
                const v = e.target.value;
                setStartDate(v);
                if (v && (!endDate || endDate < v)) setEndDate(v);
              }}
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="end">업로드 마감일</label>
            <input
              id="end"
              type="date"
              className={inputCls}
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div>
          <label className={labelCls} htmlFor="hashtags">해시태그 (쉼표로 구분)</label>
          <input
            id="hashtags"
            className={inputCls}
            value={hashtagsText}
            onChange={(e) => setHashtagsText(e.target.value)}
            placeholder="광고, 올영세일, 데일리메이크업"
          />
        </div>

        <div>
          <label className={labelCls} htmlFor="memo">가이드 메모</label>
          <textarea
            id="memo"
            rows={4}
            className={inputCls}
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            placeholder="필수 멘트, 금지 사항, 촬영 포인트 등"
          />
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5 accent-pink-500"
            checked={isCompleted}
            onChange={(e) => setIsCompleted(e.target.checked)}
          />
          업로드 완료
        </label>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex items-center gap-2 pt-1">
          {isEdit && onDelete && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={saving}
              className="rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              삭제
            </button>
          )}
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm disabled:opacity-50"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-pink-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? '저장 중…' : '저장'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
