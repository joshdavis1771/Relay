import webPush from 'web-push';

const {
  RELAY_VAPID_PUBLIC_KEY: publicKey,
  RELAY_VAPID_PRIVATE_KEY: privateKey,
  RELAY_VAPID_SUBJECT: subject,
} = process.env;
export const pushKey = publicKey && privateKey && subject ? publicKey : null;
if (pushKey) webPush.setVapidDetails(subject, publicKey, privateKey);

export function pushEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash)
    return null;
  const host = url.hostname;
  if (
    host !== 'fcm.googleapis.com' &&
    !host.endsWith('.push.services.mozilla.com') &&
    !host.endsWith('.push.apple.com') &&
    !host.endsWith('.notify.windows.com')
  )
    return null;
  return url.href;
}

export function validPushSubscription(input) {
  const endpoint = pushEndpoint(input?.endpoint);
  const { p256dh, auth } = input?.keys ?? {};
  if (
    !endpoint ||
    typeof p256dh !== 'string' ||
    !/^B[A-Za-z0-9_-]{86}$/.test(p256dh) ||
    typeof auth !== 'string' ||
    !/^[A-Za-z0-9_-]{22}$/.test(auth)
  )
    return null;
  return { endpoint, keys: { p256dh, auth } };
}

export function pushAssignment(subscription, notificationId) {
  return webPush.sendNotification(subscription, JSON.stringify({ notificationId }), {
    TTL: 3600,
    timeout: 8000,
  });
}
