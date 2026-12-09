import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';

const bridge = {
  name: 'Website',
  replyUrl: 'https://example.invalid/reply',
  secret: 'test-bridge-secret',
};
Object.assign(process.env, {
  RELAY_BRIDGES: JSON.stringify({ website: bridge }),
  FACEBOOK_PAGE_ID: 'page-1',
  FACEBOOK_PAGE_TOKEN: 'test-page-token',
  FACEBOOK_APP_SECRET: 'test-meta-secret',
  FACEBOOK_VERIFY_TOKEN: 'test-verify-token',
  INSTAGRAM_ACCOUNT_ID: 'instagram-1',
  INSTAGRAM_ACCESS_TOKEN: 'test-instagram-token',
  INSTAGRAM_APP_SECRET: 'test-instagram-secret',
  INSTAGRAM_VERIFY_TOKEN: 'test-instagram-verify-token',
  META_GRAPH_VERSION: 'v25.0',
  GMAIL_CLIENT_ID: 'test-gmail-client',
  GMAIL_CLIENT_SECRET: 'test-gmail-secret',
  GMAIL_REFRESH_TOKEN: 'test-refresh-token',
  GMAIL_ADDRESS: 'relay@example.invalid',
});

const { importGmail, parseMetaEvent, readyChannels, sendReply, verificationToken } = await import(
  '../providers.mjs'
);
const config = await import('../server/config.mjs');

const metaMessage = {
  sender: { id: 'customer' },
  recipient: { id: 'page-1' },
  timestamp: 1796500000000,
  message: { mid: 'message-1', text: 'Can you help?' },
};
function metaPayload(messages, { id = 'page-1', object = 'page' } = {}) {
  return JSON.stringify({ object, entry: [{ id, messaging: messages }] });
}
function sign(body, secret = process.env.FACEBOOK_APP_SECRET) {
  return 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
}
const browserThread = { channel: 'website', externalId: 'thread-1', recipient: 'customer-1' };
const oauthUrl = 'https://oauth2.googleapis.com/token';
const gmailUrl = 'https://gmail.googleapis.com/gmail/v1/users/me/';
const gmailThread = {
  channel: 'email',
  externalId: 'gmail-thread',
  recipient: 'customer@example.invalid',
  subject: 'Order status',
  meta: { referenceId: '<first@example.invalid>', references: '<older@example.invalid>' },
};

test('only configured providers publish verification tokens and appear in ready channels', () => {
  assert.deepEqual(readyChannels, ['website', 'facebook', 'instagram', 'email']);
  assert.equal(verificationToken('facebook'), 'test-verify-token');
  assert.equal(verificationToken('instagram'), 'test-instagram-verify-token');
  assert.equal(verificationToken('tiktok'), undefined);
});

test('converts signed Meta messages to Relay events', () => {
  const payload = metaPayload([metaMessage]);
  assert.deepEqual(parseMetaEvent('facebook', payload, sign(payload), config.secretsMatch), [
    {
      threadId: 'customer',
      messageId: 'message-1',
      recipient: 'customer',
      name: 'Messenger customer',
      handle: 'customer',
      text: 'Can you help?',
      timestamp: metaMessage.timestamp,
    },
  ]);
});

test('ignores Meta events with the wrong account or object type', () => {
  for (const fields of [{ id: 'other-page' }, { object: 'instagram' }]) {
    const payload = metaPayload([metaMessage], fields);
    assert.deepEqual(parseMetaEvent('facebook', payload, sign(payload), config.secretsMatch), []);
  }
});

test('ignores Meta echoes, outbound messages, and events without a message ID', () => {
  const payload = metaPayload([
    { ...metaMessage, message: { ...metaMessage.message, is_echo: true } },
    { ...metaMessage, sender: { id: 'page-1' } },
    { ...metaMessage, message: { text: 'missing message ID' } },
  ]);
  assert.deepEqual(parseMetaEvent('facebook', payload, sign(payload), config.secretsMatch), []);
});

test('rejects Meta messages with an invalid signature', () => {
  const payload = metaPayload([metaMessage]);
  assert.equal(
    parseMetaEvent('facebook', payload, sign(payload, 'wrong-secret'), config.secretsMatch),
    null,
  );
});

test('shows a placeholder for a Meta attachment without caption text', () => {
  const payload = metaPayload([{ ...metaMessage, message: { mid: 'photo-1', attachments: [{}] } }]);
  assert.equal(
    parseMetaEvent('facebook', payload, sign(payload), config.secretsMatch)[0].text,
    '[Attachment]',
  );
});

test('sends a bridge reply with its bearer token and stable idempotency key', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ ok: true, messageId: 'accepted' }),
  );
  assert.equal(await sendReply(browserThread, 'Hello', 'request-1'), 'accepted');
  const [url, request] = fetch.mock.calls[0].arguments;
  assert.equal(url, bridge.replyUrl);
  assert.equal(request.headers.Authorization, 'Bearer ' + bridge.secret);
  assert.equal(request.headers['Idempotency-Key'], 'request-1');
  assert.equal(request.redirect, 'error');
  assert.deepEqual(JSON.parse(request.body), {
    channel: 'website',
    threadId: 'thread-1',
    recipient: 'customer-1',
    text: 'Hello',
    requestId: 'request-1',
  });
});

test('treats missing bridge confirmation as an uncertain delivery', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true }));
  await assert.rejects(sendReply(browserThread, 'Hello', 'missing-id'), { uncertain: true });
});

test('treats a provider connection failure as uncertain', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('connection dropped');
  });
  await assert.rejects(sendReply(browserThread, 'Hello', 'network-error'), {
    message: /did not confirm the request/,
    uncertain: true,
  });
});

test('treats an unreadable provider response as uncertain', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('not JSON'));
  await assert.rejects(sendReply(browserThread, 'Hello', 'invalid-json'), {
    message: /unexpected response/,
    uncertain: true,
  });
});

for (const [channel, host, account, fields] of [
  ['facebook', 'graph.facebook.com', 'page-1', { messaging_type: 'RESPONSE' }],
  ['instagram', 'graph.instagram.com', 'instagram-1', {}],
]) {
  test('sends a reply using the ' + channel + ' messaging API contract', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ message_id: 'meta-reply' }),
    );
    const id = await sendReply({ channel, recipient: 'customer' }, 'Hello', 'send-meta');
    assert.equal(id, 'meta-reply');
    const [url, request] = fetch.mock.calls[0].arguments;
    assert.equal(url, 'https://' + host + '/v25.0/' + account + '/messages');
    assert.deepEqual(JSON.parse(request.body), {
      recipient: { id: 'customer' },
      message: { text: 'Hello' },
      ...fields,
    });
  });
}

test('imports Gmail messages with Reply-To, unread status, and plain-text body', async (t) => {
  const oauth = Response.json({ access_token: 'test-oauth', expires_in: 3600 });
  const list = Response.json({ threads: [{ id: 'gmail-thread' }] });
  const thread = Response.json({
    id: 'gmail-thread',
    messages: [
      {
        id: 'gmail-message',
        internalDate: '1796500000000',
        labelIds: ['INBOX', 'UNREAD'],
        snippet: 'Fallback',
        payload: {
          headers: [
            { name: 'From', value: '"Taylor Brooks" <customer@example.invalid>' },
            { name: 'Reply-To', value: 'orders@example.invalid' },
            { name: 'Subject', value: 'Order status' },
            { name: 'Message-ID', value: '<first@example.invalid>' },
          ],
          parts: [
            {
              mimeType: 'text/plain',
              filename: 'attached.txt',
              body: { data: Buffer.from('File').toString('base64url') },
            },
            {
              mimeType: 'text/plain',
              body: { data: Buffer.from('Message body').toString('base64url') },
            },
          ],
        },
      },
      {
        id: 'sent-message',
        internalDate: '1796500000100',
        labelIds: ['SENT'],
        snippet: 'Sent from the provider',
      },
    ],
  });
  const responses = new Map([
    [oauthUrl, oauth],
    [gmailUrl + 'threads?labelIds=INBOX&maxResults=35', list],
    [gmailUrl + 'threads/gmail-thread?format=full', thread],
  ]);
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.ok(responses.has(url), 'Unexpected fetch ' + url);
    return responses.get(url);
  });
  const record = t.mock.fn();
  await importGmail(record);
  assert.equal(fetch.mock.callCount(), 3);
  const [channel, message] = record.mock.calls[0].arguments;
  assert.equal(channel, 'email');
  assert.equal(message.name, 'Taylor Brooks');
  assert.equal(message.recipient, 'orders@example.invalid');
  assert.equal(message.text, 'Message body');
  assert.equal(message.unread, true);
  assert.equal(message.meta.referenceId, '<first@example.invalid>');
  const [, sent] = record.mock.calls[1].arguments;
  assert.equal(sent.sent, true);
  assert.equal(sent.recipient, 'orders@example.invalid');
  assert.equal(sent.text, 'Sent from the provider');
});

test('keeps Gmail replies in the original thread and encodes the message body', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === oauthUrl) return Response.json({ access_token: 'test-oauth', expires_in: 3600 });
    assert.equal(url, gmailUrl + 'messages/send');
    return Response.json({ id: 'gmail-reply' });
  });
  assert.equal(
    await sendReply(gmailThread, 'Your order is ready.', 'gmail-request'),
    'gmail-reply',
  );
  const [, request] = fetch.mock.calls.at(-1).arguments;
  const { raw, threadId } = JSON.parse(request.body);
  assert.equal(threadId, gmailThread.externalId);
  const [headers, body] = Buffer.from(raw, 'base64url').toString().split('\r\n\r\n');
  assert.match(headers, /To: customer@example\.invalid/);
  assert.match(headers, /In-Reply-To: <first@example\.invalid>/);
  assert.match(headers, /References: <older@example\.invalid> <first@example\.invalid>/);
  assert.equal(Buffer.from(body, 'base64').toString(), 'Your order is ready.');
});

test('rejects a Gmail reply without a valid recipient before contacting the provider', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await assert.rejects(
    sendReply({ ...gmailThread, recipient: 'invalid-address' }, 'Hello', 'bad-email'),
    /valid email recipient/,
  );
  assert.equal(fetch.mock.callCount(), 0);
});
