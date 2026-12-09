import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import webPush from 'web-push';

const vapid = webPush.generateVAPIDKeys();
Object.assign(process.env, {
  RELAY_VAPID_PUBLIC_KEY: vapid.publicKey,
  RELAY_VAPID_PRIVATE_KEY: vapid.privateKey,
  RELAY_VAPID_SUBJECT: 'mailto:test@example.invalid',
  RELAY_BRIDGES: '{}',
});
const { pushAssignment, pushEndpoint, validPushSubscription } = await import('../push.mjs');
const { createNotificationService } = await import('../server/notifications.mjs');
const id = 'f1cb600d-09e9-4f6a-9d27-6f3f76b4ce20';
const origin = 'https://relay.example';
const scope = origin + '/app/';
const endpoint = 'https://fcm.googleapis.com/fcm/send/test-device';
const subscription = {
  endpoint,
  keys: { p256dh: vapid.publicKey, auth: Buffer.alloc(16).toString('base64url') },
};

test('accepts endpoints for the supported web push providers', () => {
  for (const url of [
    endpoint,
    'https://updates.push.services.mozilla.com/test',
    'https://web.push.apple.com/test',
    'https://notify.notify.windows.com/test',
  ]) {
    assert.equal(pushEndpoint(url), url);
  }
});

test('rejects endpoints on other hosts and endpoints with unsafe URL components', () => {
  for (const url of [
    'http://fcm.googleapis.com/send',
    'https://example.invalid/send',
    'https://fcm.googleapis.com.example.invalid/send',
    'https://user:pass@fcm.googleapis.com/send',
    'https://fcm.googleapis.com:8080/send',
    'https://fcm.googleapis.com/send#fragment',
    'invalid-url',
    null,
  ]) {
    assert.equal(pushEndpoint(url), null, String(url));
  }
});

test('copies only the fields Relay needs from a valid subscription', () => {
  assert.deepEqual(validPushSubscription({ ...subscription, expirationTime: null }), subscription);
});

test('rejects subscriptions with missing or malformed device keys', () => {
  assert.equal(validPushSubscription({ endpoint }), null);
  assert.equal(
    validPushSubscription({ ...subscription, keys: { ...subscription.keys, auth: 'short' } }),
    null,
  );
  assert.equal(
    validPushSubscription({ ...subscription, keys: { ...subscription.keys, p256dh: 'wrong' } }),
    null,
  );
});

test('device payload contains the notification ID and excludes customer data', async (t) => {
  const send = t.mock.method(webPush, 'sendNotification', async () => {});
  await pushAssignment(subscription, id);
  assert.deepEqual(send.mock.calls[0].arguments, [
    subscription,
    JSON.stringify({ notificationId: id }),
    { TTL: 3600, timeout: 8000 },
  ]);
});

function pushWorkspace(t, sendNotification, publicOrigin = origin) {
  const send = t.mock.method(webPush, 'sendNotification', sendNotification);
  const data = {
    notifications: {},
    pushSubscriptions: {
      sam: { member: 'sam', subscription },
      alex: { member: 'alex', subscription: { ...subscription, endpoint: endpoint + '-alex' } },
    },
  };
  const persist = t.mock.fn(async () => {});
  const service = createNotificationService({ data, persist, publicOrigin });
  return { send, data, persist, service };
}

test('assignment push targets only devices belonging to the assignee', async (t) => {
  const { send, service } = pushWorkspace(t, async () => {});
  await service.deliverAssignmentPush('sam', id);
  assert.equal(send.mock.callCount(), 1);
  assert.deepEqual(send.mock.calls[0].arguments[0], subscription);
});

test('removes an expired push subscription after the service returns HTTP 410', async (t) => {
  const { data, persist, service } = pushWorkspace(t, async () => {
    throw Object.assign(new Error('Subscription expired'), { statusCode: 410 });
  });
  await service.deliverAssignmentPush('sam', id);
  assert.deepEqual(Object.keys(data.pushSubscriptions), ['alex']);
  assert.equal(persist.mock.callCount(), 1);
});

test('retains device subscriptions after temporary provider failures', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { data, persist, service } = pushWorkspace(t, async () => {
    throw Object.assign(new Error('Temporarily unavailable'), { statusCode: 503 });
  });
  await service.deliverAssignmentPush('sam', id);
  assert.deepEqual(Object.keys(data.pushSubscriptions), ['sam', 'alex']);
  assert.equal(persist.mock.callCount(), 0);
});

test('device delivery stays disabled without an HTTPS origin', async (t) => {
  const { send, service } = pushWorkspace(t, async () => {}, 'http://127.0.0.1');
  await service.deliverAssignmentPush('sam', id);
  assert.equal(service.pushKey, null);
  assert.equal(send.mock.callCount(), 0);
});

const workerSource = readFileSync(new URL('../public/push-worker.js', import.meta.url), 'utf8');

function worker(t, windows = []) {
  const handlers = new Map();
  const clients = {
    claim: t.mock.fn(async () => {}),
    matchAll: t.mock.fn(async () => windows),
    openWindow: t.mock.fn(async () => {}),
  };
  const registration = { scope, showNotification: t.mock.fn(async () => {}) };
  runInNewContext(workerSource, {
    URL,
    self: {
      clients,
      registration,
      addEventListener: (type, action) => handlers.set(type, action),
    },
  });
  return {
    clients,
    registration,
    async dispatch(type, event = {}) {
      let completed;
      handlers.get(type)({
        ...event,
        waitUntil: (pending) => {
          completed = pending;
        },
      });
      assert.ok(completed, 'worker should extend the event lifetime');
      await completed;
    },
  };
}

test('activating the worker claims existing Relay pages', async (t) => {
  const { dispatch, clients } = worker(t);
  await dispatch('activate');
  assert.equal(clients.claim.mock.callCount(), 1);
});

test('receiving a push displays a generic assignment alert with the Relay icon', async (t) => {
  const { dispatch, registration } = worker(t);
  await dispatch('push', {
    data: { json: () => ({ notificationId: id, name: 'Private customer' }) },
  });
  const [title, options] = registration.showNotification.mock.calls[0].arguments;
  assert.equal(title, 'Relay');
  assert.equal(options.body, 'A conversation was assigned to you.');
  assert.equal(options.icon, scope + 'relay-icon-192.png');
  assert.equal(options.data.notificationId, id);
  assert.equal(options.tag, id);
  assert.ok(!JSON.stringify(options).includes('Private customer'));
});

test('a malformed push still displays a generic alert without a deep link ID', async (t) => {
  const { dispatch, registration } = worker(t);
  await dispatch('push', {
    data: {
      json: () => {
        throw new SyntaxError('Bad push body');
      },
    },
  });
  const [, options] = registration.showNotification.mock.calls[0].arguments;
  assert.equal(options.data.notificationId, '');
  assert.equal(Object.hasOwn(options, 'tag'), false);
});

test('clicking a push focuses the open inbox and forwards its notification ID', async (t) => {
  const existing = { url: scope, focus: t.mock.fn(async () => {}), postMessage: t.mock.fn() };
  const { dispatch, clients } = worker(t, [existing]);
  const close = t.mock.fn();
  await dispatch('notificationclick', { notification: { data: { notificationId: id }, close } });
  assert.equal(close.mock.callCount(), 1);
  assert.equal(existing.focus.mock.callCount(), 1);
  const [message] = existing.postMessage.mock.calls[0].arguments;
  assert.equal(message.type, 'relay-assignment');
  assert.equal(message.notificationId, id);
  assert.equal(clients.openWindow.mock.callCount(), 0);
});

test('clicking a push opens a Relay deep link when the inbox is closed', async (t) => {
  const { dispatch, clients } = worker(t, [{ url: 'https://other.example/' }]);
  await dispatch('notificationclick', {
    notification: { data: { notificationId: id }, close() {} },
  });
  assert.equal(clients.openWindow.mock.calls[0].arguments[0], scope + '?notification=' + id);
});
