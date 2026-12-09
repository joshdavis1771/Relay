import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, describe, test } from 'node:test';
import webPush from 'web-push';

const bridgeSecret = 'test-bridge-secret';

function suiteResources() {
  const cleanups = [];
  after(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
  });
  return { after: (cleanup) => cleanups.push(cleanup) };
}

async function testDataFile(t) {
  const directory = await mkdtemp(join(tmpdir(), 'relay-api-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return join(directory, 'inbox.json');
}

async function startInbox(t, dataFile, settings = {}) {
  const server = spawn(
    process.execPath,
    ['--import', './test/support/provider-fetch.mjs', 'server.mjs'],
    {
      cwd: new URL('../', import.meta.url),
      env: {
        PORT: '0',
        RELAY_DATA: dataFile,
        RELAY_PASSWORD: 'test-alex',
        RELAY_TEAM_PASSWORDS: JSON.stringify({ sam: 'test-sam' }),
        RELAY_BRIDGES: JSON.stringify({
          website: {
            name: 'Website',
            secret: bridgeSecret,
            replyUrl: 'https://example.invalid/reply',
          },
        }),
        ...settings,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit');
      if (server.kill()) await exited;
    }
  });

  let errors = '';
  server.stderr.setEncoding('utf8').on('data', (chunk) => {
    errors += chunk;
  });
  const logs = createInterface({ input: server.stdout });
  for await (const line of logs) {
    if (line.startsWith('Relay available at ')) return line.slice('Relay available at '.length);
  }
  assert.fail('Relay closed before listening. ' + errors);
}

function basicAuth(username, password) {
  return 'Basic ' + Buffer.from(username + ':' + password).toString('base64');
}

function inboxClient(origin, defaultAuthorization) {
  return async function request(
    path,
    status,
    { method = 'GET', authorization = defaultAuthorization, body, raw, headers } = {},
  ) {
    const response = await fetch(origin + path, {
      method,
      headers: {
        ...(authorization && { Authorization: authorization }),
        ...((body || raw) && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: raw ?? JSON.stringify(body),
      signal: AbortSignal.timeout(3_000),
    });
    const payload = await response.json();
    assert.equal(response.status, status, method + ' ' + path + ' ' + JSON.stringify(payload));
    return payload;
  };
}

test(
  'the live inbox imports messages, assigns them, and keeps each teammate’s alerts private',
  { timeout: 10_000 },
  async (t) => {
    const origin = await startInbox(t, await testDataFile(t));
    const alex = basicAuth('relay', 'test-alex');
    const sam = basicAuth('sam', 'test-sam');

    const request = inboxClient(origin);

    await request('/api/bootstrap', 401);
    const inbound = {
      method: 'POST',
      authorization: 'Bearer ' + bridgeSecret,
      body: {
        threadId: 'customer-thread',
        messageId: 'first-message',
        recipient: 'customer-id',
        name: 'Taylor Brooks',
        text: 'Could you check my order?',
      },
    };
    const webhook = '/webhooks/bridge/website';
    await request(webhook, 403, { ...inbound, authorization: undefined });
    assert.deepEqual(await request(webhook, 200, inbound), { received: true });
    assert.deepEqual(await request(webhook, 200, inbound), { received: false });

    const inbox = await request('/api/bootstrap', 200, { authorization: alex });
    assert.equal(inbox.mode, 'live');
    assert.equal(inbox.threads.length, 1);
    const [thread] = inbox.threads;
    assert.equal(thread.messages.length, 1);
    assert.equal(thread.messages[0].id, inbound.body.messageId);
    assert.equal(Object.hasOwn(thread, 'recipient'), false);

    const threadPath = '/api/threads/' + thread.id;
    const assignment = { method: 'PATCH', authorization: alex, body: { assignee: 'sam' } };
    const assigned = await request(threadPath, 200, assignment);
    assert.equal(assigned.thread.assignee, 'sam');
    assert.equal(assigned.assignmentNotified, true);
    assert.equal((await request(threadPath, 200, assignment)).assignmentNotified, false);

    const alexInbox = await request('/api/bootstrap', 200, { authorization: alex });
    const samInbox = await request('/api/bootstrap', 200, { authorization: sam });
    assert.deepEqual(alexInbox.notifications, []);
    assert.equal(samInbox.notifications.length, 1);
    const [notice] = samInbox.notifications;
    assert.equal(notice.threadId, thread.id);
    assert.equal(notice.read, false);

    const markRead = { method: 'POST', body: { id: notice.id } };
    await request('/api/notifications/read', 404, { ...markRead, authorization: alex });
    const read = await request('/api/notifications/read', 200, { ...markRead, authorization: sam });
    assert.equal(read.notifications[0].read, true);

    const note = {
      method: 'POST',
      authorization: sam,
      body: { kind: 'note', text: 'Waiting on the warehouse.', requestId: randomUUID() },
    };
    const saved = await request(threadPath + '/messages', 201, note);
    assert.equal(saved.thread.messages.at(-1).author, 'sam');
    assert.equal(saved.thread.messages.at(-1).kind, 'note');
    const retried = await request(threadPath + '/messages', 200, note);
    assert.equal(retried.thread.messages.length, 2);
  },
);

const alex = basicAuth('relay', 'test-alex');
const sam = basicAuth('sam', 'test-sam');
const webhook = '/webhooks/bridge/website';

function inbound(threadId, overrides = {}) {
  return {
    method: 'POST',
    authorization: 'Bearer ' + bridgeSecret,
    body: {
      threadId,
      messageId: threadId + '-first',
      recipient: 'customer-id',
      name: 'Taylor Brooks',
      text: 'Could you check my order?',
      ...overrides,
    },
  };
}

function outbound(text) {
  return { method: 'POST', body: { kind: 'outbound', text, requestId: randomUUID() } };
}

describe('live inbox HTTP routes', () => {
  const resources = suiteResources();
  let origin;
  let request;
  before(async () => {
    origin = await startInbox(resources, await testDataFile(resources));
    request = inboxClient(origin, alex);
  });

  async function importThread(subject, fields = {}) {
    const id = randomUUID();
    await request(webhook, 200, inbound(id, { subject, ...fields }));
    const { threads } = await request('/api/bootstrap', 200);
    return (
      '/api/threads/' +
      threads.find((thread) => thread.messages.some((message) => message.id === id + '-first')).id
    );
  }

  test('rejects incorrect passwords', async () => {
    await request('/api/bootstrap', 401, { authorization: basicAuth('sam', 'wrong-password') });
  });

  test('advertises configured channels without exposing the bridge secret', async () => {
    const { mode, viewer, channels, ready } = await request('/api/bootstrap', 200);
    assert.equal(mode, 'live');
    assert.equal(viewer, 'alex');
    assert.deepEqual(channels, [{ id: 'website', name: 'Website', icon: 'chat' }]);
    assert.deepEqual(ready, ['website']);
  });

  test('rejects cross-site write requests', async () => {
    const path = await importThread('Origin verification');
    for (const headers of [
      { Origin: 'https://other.example' },
      { 'Sec-Fetch-Site': 'cross-site' },
    ]) {
      await request(path, 403, { method: 'PATCH', body: { assignee: 'sam' }, headers });
    }
    const { threads } = await request('/api/bootstrap', 200);
    assert.equal(threads.find((thread) => path.endsWith(thread.id)).assignee, '');
  });

  test('accepts an explicit same-origin write', async () => {
    const path = await importThread('Same-origin request');
    const { thread } = await request(path, 200, {
      method: 'PATCH',
      body: { unread: false },
      headers: { Origin: origin },
    });
    assert.equal(thread.unread, false);
  });

  test('rejects an unknown webhook path', async () => {
    await request('/webhooks/invalid/website', 404, inbound('unsupported'));
  });

  test('rejects missing inbound text and timestamps outside the accepted range', async () => {
    await request(webhook, 400, inbound('empty', { text: '   ' }));
    await request(webhook, 400, inbound('timestamp', { timestamp: -1 }));
  });

  test('rejects malformed JSON and non-object bodies', async () => {
    const { body, ...options } = inbound('invalid-json');
    for (const raw of ['{', '[]', 'null']) {
      assert.deepEqual(await request(webhook, 400, { ...options, raw }), {
        error: 'Invalid JSON.',
      });
    }
  });

  test('returns not found for a conversation ID that does not exist', async () => {
    await request('/api/threads/' + '0'.repeat(32), 404);
  });

  test('returns method not allowed for an unsupported action on a known conversation', async () => {
    const path = await importThread('Method verification');
    await request(path, 405, { method: 'DELETE' });
  });

  for (const [field, value] of [
    ['assignee', 'former-teammate'],
    ['status', 'archived'],
    ['unread', 'false'],
    ['tags', ['x'.repeat(25)]],
  ]) {
    test('rejects invalid ' + field + ' without applying other fields', async () => {
      const path = await importThread('Invalid ' + field);
      await request(path, 400, { method: 'PATCH', body: { assignee: 'sam', [field]: value } });
      const { threads } = await request('/api/bootstrap', 200);
      assert.equal(threads.find((thread) => path.endsWith(thread.id)).assignee, '');
    });
  }

  test('saves tags, resolves the conversation, and clears its unread flag', async () => {
    const path = await importThread('Resolve conversation');
    const fields = { status: 'resolved', tags: ['Shipping', 'Follow up'], unread: false };
    const { thread } = await request(path, 200, { method: 'PATCH', body: fields });
    assert.equal(thread.status, fields.status);
    assert.deepEqual(thread.tags, fields.tags);
    assert.equal(thread.unread, fields.unread);
  });

  test('unassigning a conversation creates no additional alert', async () => {
    const path = await importThread('Remove assignment');
    await request(path, 200, { method: 'PATCH', body: { assignee: 'sam' } });
    const { assignmentNotified, thread } = await request(path, 200, {
      method: 'PATCH',
      body: { assignee: '' },
    });
    assert.equal(thread.assignee, '');
    assert.equal(assignmentNotified, false);
    const { notifications } = await request('/api/bootstrap', 200, { authorization: sam });
    assert.equal(notifications.filter((notice) => notice.threadId === thread.id).length, 1);
  });

  test('a new inbound message reopens a resolved conversation', async () => {
    const oldest = Date.now() - 60_000;
    await request(webhook, 200, inbound('reopened', { timestamp: oldest }));
    const { threads } = await request('/api/bootstrap', 200);
    const original = threads.find((thread) => thread.messages[0].id === 'reopened-first');
    const path = '/api/threads/' + original.id;
    await request(path, 200, { method: 'PATCH', body: { status: 'resolved', unread: false } });
    await request(
      webhook,
      200,
      inbound('reopened', { messageId: 'reopened-second', timestamp: oldest + 1000 }),
    );
    const after = await request('/api/bootstrap', 200);
    const reopened = after.threads.find((thread) => thread.id === original.id);
    assert.equal(reopened.status, 'open');
    assert.equal(reopened.unread, true);
    assert.deepEqual(
      reopened.messages.map((message) => message.id),
      ['reopened-first', 'reopened-second'],
    );
  });

  test('sorts late inbound messages without changing the newest contact details', async () => {
    const latest = Date.now() - 60_000;
    await request(webhook, 200, inbound('late', { timestamp: latest }));
    await request(
      webhook,
      200,
      inbound('late', { timestamp: latest - 1000, messageId: 'older-message', name: 'Old name' }),
    );
    const { threads } = await request('/api/bootstrap', 200);
    const thread = threads.find((item) => item.messages[0].id === 'older-message');
    assert.equal(thread.name, 'Taylor Brooks');
    assert.equal(thread.updated, latest);
    assert.equal(thread.messages[1].id, 'late-first');
  });

  test('rejects invalid outbound messages before changing the thread', async () => {
    const path = await importThread('Reply validation');
    await request(path + '/messages', 400, outbound('  '));
    const invalidRequest = outbound('Hello');
    invalidRequest.body.requestId = 'not-a-uuid';
    await request(path + '/messages', 400, invalidRequest);
    const { threads } = await request('/api/bootstrap', 200);
    assert.equal(threads.find((thread) => path.endsWith(thread.id)).messages.length, 1);
  });

  test('saves a confirmed provider reply exactly once', async () => {
    const path = (await importThread('Confirmed delivery')) + '/messages';
    const reply = outbound('  Your order is ready.  ');
    const { thread } = await request(path, 201, reply);
    const message = thread.messages.at(-1);
    assert.match(message.id, /^outbound-/);
    assert.equal(message.kind, 'outbound');
    assert.equal(message.text, 'Your order is ready.');
    assert.equal(message.author, 'alex');
    assert.equal(thread.unread, false);
    assert.deepEqual((await request(path, 200, reply)).thread, thread);
  });

  test('permits retry after a confirmed provider rejection', async () => {
    const path = (await importThread('Rejected delivery')) + '/messages';
    const reply = outbound('Retry after rejection');
    assert.match((await request(path, 502, reply)).error, /HTTP 403/);
    assert.equal((await request(path, 201, reply)).thread.messages.length, 2);
  });

  test('blocks retry while the provider delivery outcome is unknown', async () => {
    const path = (await importThread('Unknown delivery')) + '/messages';
    const reply = outbound('Unknown delivery');
    assert.match((await request(path, 502, reply)).error, /Check the original channel/);
    assert.match((await request(path, 409, reply)).error, /Delivery is unconfirmed/);
  });

  test('leaves the manual sync endpoint available without Gmail credentials', async () => {
    assert.deepEqual(await request('/api/sync', 200, { method: 'POST', body: {} }), { ok: true });
  });
});

test('demo mode exposes bootstrap and disables live mutation routes', async (t) => {
  const request = inboxClient(
    await startInbox(t, await testDataFile(t), { RELAY_BRIDGES: '{}' }),
    alex,
  );
  const workspace = await request('/api/bootstrap', 200);
  assert.equal(workspace.mode, 'demo');
  assert.deepEqual(workspace.threads, []);
  await request('/api/sync', 404, { method: 'POST', body: {} });
});

test('device subscriptions are scoped to the signed-in teammate', async (t) => {
  const keys = webPush.generateVAPIDKeys();
  const request = inboxClient(
    await startInbox(t, await testDataFile(t), {
      RELAY_ORIGIN: 'https://relay.example',
      RELAY_VAPID_PUBLIC_KEY: keys.publicKey,
      RELAY_VAPID_PRIVATE_KEY: keys.privateKey,
      RELAY_VAPID_SUBJECT: 'mailto:test@example.invalid',
    }),
    sam,
  );
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/test-device',
    keys: { p256dh: keys.publicKey, auth: Buffer.alloc(16).toString('base64url') },
  };
  assert.equal((await request('/api/bootstrap', 200)).pushKey, keys.publicKey);
  await request('/api/push', 200, { method: 'POST', body: subscription });
  const status = { method: 'POST', body: { endpoint: subscription.endpoint } };
  assert.deepEqual(await request('/api/push/status', 200, status), { enabled: true });
  assert.deepEqual(await request('/api/push/status', 200, { ...status, authorization: alex }), {
    enabled: false,
  });
  await request('/api/push', 200, { ...status, method: 'DELETE', authorization: alex });
  assert.deepEqual(await request('/api/push/status', 200, status), { enabled: true });
  await request('/api/push', 200, { ...status, method: 'DELETE' });
  assert.deepEqual(await request('/api/push/status', 200, status), { enabled: false });
});

describe('Meta webhook HTTP routes', () => {
  const resources = suiteResources();
  let origin;
  let request;
  const path = '/webhooks/meta/facebook';
  const secret = 'test-meta-app-secret';
  before(async () => {
    origin = await startInbox(resources, await testDataFile(resources), {
      FACEBOOK_PAGE_ID: 'relay-test-page',
      FACEBOOK_PAGE_TOKEN: 'test-page-token',
      FACEBOOK_APP_SECRET: secret,
      FACEBOOK_VERIFY_TOKEN: 'test-verification-token',
    });
    request = inboxClient(origin, alex);
  });

  test('echoes the provider challenge after successful subscription verification', async () => {
    const query =
      '?hub.mode=subscribe&hub.verify_token=test-verification-token&hub.challenge=relay-challenge';
    const response = await fetch(origin + path + query, { signal: AbortSignal.timeout(3_000) });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/plain/);
    assert.equal(await response.text(), 'relay-challenge');
  });

  test('refuses a challenge with the wrong verification token', async () => {
    await request(
      path + '?hub.mode=subscribe&hub.verify_token=wrong-token&hub.challenge=relay-challenge',
      403,
      { authorization: '' },
    );
  });

  test('accepts a signed incoming Meta message and ignores retried delivery', async () => {
    const raw = JSON.stringify({
      object: 'page',
      entry: [
        {
          id: 'relay-test-page',
          messaging: [
            {
              sender: { id: 'meta-customer' },
              recipient: { id: 'relay-test-page' },
              message: { mid: 'meta-message', text: 'Question from Messenger' },
            },
          ],
        },
      ],
    });
    const signature = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
    const options = {
      method: 'POST',
      authorization: '',
      raw,
      headers: { 'X-Hub-Signature-256': signature },
    };
    assert.deepEqual(await request(path, 200, options), { received: 1 });
    assert.deepEqual(await request(path, 200, options), { received: 0 });
    const { threads } = await request('/api/bootstrap', 200);
    const messenger = threads.find((thread) => thread.channel === 'facebook');
    assert.equal(messenger.messages.length, 1);
    assert.equal(messenger.messages[0].text, 'Question from Messenger');
  });
});

test('saved assignments, notices and notes are available to a new server process', async (t) => {
  const file = await testDataFile(t);
  const first = inboxClient(await startInbox(t, file), alex);
  await first(webhook, 200, inbound('persistent'));
  const {
    threads: [thread],
  } = await first('/api/bootstrap', 200);
  const path = '/api/threads/' + thread.id;
  await first(path, 200, { method: 'PATCH', body: { assignee: 'sam' } });
  await first(path + '/messages', 201, {
    method: 'POST',
    body: { kind: 'note', text: 'Saved note', requestId: randomUUID() },
  });
  const reopened = inboxClient(await startInbox(t, file), sam);
  const {
    threads: [saved],
    notifications,
  } = await reopened('/api/bootstrap', 200);
  assert.equal(saved.assignee, 'sam');
  assert.equal(saved.messages.at(-1).text, 'Saved note');
  assert.equal(notifications[0].threadId, saved.id);
});
