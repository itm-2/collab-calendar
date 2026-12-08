import 'server-only'

export function allowedPushEndpoint(value: string): boolean {
  try {
    const u = new URL(value)
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) {
      return false
    }
    return u.hostname === 'push.apple.com' ||
      u.hostname.endsWith('.push.apple.com') ||
      u.hostname === 'fcm.googleapis.com' ||
      u.hostname === 'updates.push.services.mozilla.com'
  } catch {
    return false
  }
}