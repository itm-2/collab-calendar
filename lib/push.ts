import { authFetch } from '@/lib/authFetch';

const urlBase64ToUint8Array = (base64: string) => {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

/** 버튼 클릭 핸들러 안에서 호출할 것 (iOS는 사용자 제스처 필수) */
export async function enablePush(): Promise<string> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return '홈 화면에 추가한 앱에서만 알림을 켤 수 있어요. (iOS 16.4 이상)';
  }

  // 권한 요청을 가장 먼저 호출 (앞에 다른 await이 있으면 iOS에서 거부될 수 있음)
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return '알림 권한이 허용되지 않았어요. 설정 앱에서 허용해주세요.';

  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;

  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!),
    }));

  const res = await authFetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sub.toJSON()),
  });

  return res.ok ? '알림이 켜졌어요! 🔔' : '알림 등록에 실패했어요. 잠시 후 다시 시도해주세요.';
}