import { supabase } from '@/lib/supabase';

/** 현재 세션의 access_token을 Authorization 헤더에 실어 fetch */
export async function authFetch(input: string, init: RequestInit = {}) {
  // getSession()은 만료 임박 시 refresh_token으로 자동 갱신해서 돌려줌
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) throw new Error('로그인이 필요해요.');

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${session.access_token}`);

  return fetch(input, { ...init, headers });
}