import webpush from 'web-push';
import { allowedPushEndpoint } from '@/lib/push-endpoint';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

type Body = string | ((recipientName: string) => string);

export async function sendPush(title: string, body: Body, userId?: string) {
  const subject = process.env.VAPID_SUBJECT;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;

  if (!subject?.startsWith('mailto:') || !publicKey || !privateKey) {
    throw new Error('Missing VAPID configuration');
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  const supabaseAdmin = getSupabaseAdmin();

  const stats = { accepted: 0, expired: 0, failed: 0 };
  let cursor: string | undefined;

  for (;;) {
    let query = supabaseAdmin
      .from('push_subscriptions')
      .select('endpoint, recipient_name, p256dh, auth, revision')
      .order('endpoint')
      .limit(100);

    if (userId !== undefined) query = query.eq('user_id', userId);
    if (cursor !== undefined) query = query.gt('endpoint', cursor);

    const { data: rows, error } = await query;
    if (error) throw error;
    if (!rows || rows.length === 0) return stats;

    cursor = rows[rows.length - 1].endpoint;

    for (let i = 0; i < rows.length; i += 10) {
      await Promise.all(
        rows.slice(i, i + 10).map(async (row) => {
          if (!allowedPushEndpoint(row.endpoint)) {
            stats.failed++;
            return;
          }
          try {
            await webpush.sendNotification(
              {
                endpoint: row.endpoint,
                keys: { p256dh: row.p256dh, auth: row.auth },
              },
              JSON.stringify({
                title,
                body: typeof body === 'function' ? body(row.recipient_name) : body,
              }),
              { TTL: 3600, timeout: 5000 }
            );
            stats.accepted++;
          } catch (error) {
            const status = (error as { statusCode?: number } | null)?.statusCode;
            if (status !== 404 && status !== 410) {
              stats.failed++;
              return;
            }
            const { error: deleteError } = await supabaseAdmin
              .from('push_subscriptions')
              .delete()
              .eq('endpoint', row.endpoint)
              .eq('revision', row.revision);

            if (deleteError) stats.failed++;
            else stats.expired++;
          }
        })
      );
    }
  }
}