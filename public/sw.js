self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data?.json() ?? {}
  } catch {
    // 잘못된 payload에도 기본 알림을 표시한다.
  }

  event.waitUntil(self.registration.showNotification(
    typeof payload.title === 'string' ? payload.title : '협찬 일정 캘린더',
    {
      body: typeof payload.body === 'string' ? payload.body : '새 알림이 있어요.',
      icon: '/icons/icon-192.png',
    },
  ))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const home = new URL('/', self.location.origin).href
    const windows = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    })
    const existing = windows.find((client) => client.url === home)
    if (existing) return existing.focus()
    return self.clients.openWindow(home)
  })())
})