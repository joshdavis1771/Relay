import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { extraChannels, hasGmail, importGmail, parseMetaEvent, readyChannels, sendReply, verificationToken } from './providers.mjs';
import { builtInChannels, team } from './dist/data.js';

const env = process.env;
const host = env.HOST || '127.0.0.1';
const port = Number(env.PORT || 3000);
const password = env.RELAY_PASSWORD || '';
const username = env.RELAY_USER || 'relay';
const live = env.RELAY_LIVE === '1' || readyChannels.length > 0;
const publicOrigin = env.RELAY_ORIGIN ? new URL(env.RELAY_ORIGIN).origin : null;
if (!['localhost', '127.0.0.1', '::1'].includes(host) && (!password || !publicOrigin || !publicOrigin.startsWith('https://'))) {
  throw new Error('Public binding requires RELAY_PASSWORD and an HTTPS RELAY_ORIGIN behind a TLS proxy.');
}
const dataPath = env.RELAY_DATA || fileURLToPath(new URL('./relay-data.json', import.meta.url));
const data = existsSync(dataPath) ? JSON.parse(readFileSync(dataPath, 'utf8')) : { threads: {}, attempts: {} };
function persist() {
  writeFileSync(dataPath + '.tmp', JSON.stringify(data), { mode: 0o600 });
  renameSync(dataPath + '.tmp', dataPath);
}
const hash = (value) => createHash('sha256').update(String(value || '')).digest();
const equal = (value, expected) => Boolean(expected && timingSafeEqual(hash(value), hash(expected)));
const fmtTime = (timestamp) => new Intl.DateTimeFormat('en-NZ', { timeStyle: 'short', timeZone: env.RELAY_TIMEZONE || 'Pacific/Auckland' }).format(timestamp);
const fmtDate = (timestamp) => new Intl.DateTimeFormat('en-NZ', { dateStyle: 'medium', timeZone: env.RELAY_TIMEZONE || 'Pacific/Auckland' }).format(timestamp);
const threadKey = (channel, id) => hash(channel + ':' + id).toString('hex').slice(0, 32);
const validString = (value, max) => typeof value === 'string' && value.trim() && value.length <= max;

function record(channel, event) {
  if (!validString(event.threadId, 300) || !validString(event.messageId, 300) ||
      !validString(event.recipient, 300) || !validString(event.name, 100) || !validString(event.text, 18000)) return false;
  const timestamp = Number(event.timestamp || Date.now());
  if (!Number.isFinite(timestamp) || timestamp < 0 || timestamp > Date.now() + 86400000) return false;
  const id = threadKey(channel, event.threadId);
  const thread = data.threads[id] || {
    id, channel, externalId: event.threadId, recipient: event.recipient,
    name: event.name, handle: event.handle || event.name, subject: event.subject || '',
    initials: event.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join(''),
    color: ['rose', 'blue', 'mint', 'amber', 'peach', 'violet'][parseInt(id[0], 16) % 6],
    unread: false, status: 'open', assignee: '', tags: [], created: fmtDate(timestamp), updated: timestamp, messages: [],
  };
  if (thread.messages.some((message) => message.id === event.messageId)) return false;
  const kind = event.sent ? 'outbound' : 'inbound';
  if (kind === 'inbound' && timestamp >= thread.updated) {
    thread.unread = event.unread !== false;
    thread.status = 'open';
  }
  if (kind === 'inbound' && (!thread.contactTimestamp || timestamp >= thread.contactTimestamp)) {
    thread.contactTimestamp = timestamp;
    thread.recipient = event.recipient;
    thread.name = event.name;
    thread.handle = event.handle || event.name;
    thread.meta = event.meta;
  }
  thread.messages.push({ id: event.messageId, kind, text: event.text, time: fmtTime(timestamp), timestamp });
  thread.messages.sort((first, second) => first.timestamp - second.timestamp);
  thread.updated = Math.max(timestamp, thread.updated);
  data.threads[id] = thread;
  return true;
}
function publicThread({ externalId, recipient, meta, contactTimestamp, ...thread }) { return thread; }
function bootstrap() {
  return {
    mode: live ? 'live' : 'demo',
    threads: Object.values(data.threads).map(publicThread),
    ready: readyChannels,
    channels: Object.entries(extraChannels).filter(([id]) => !builtInChannels.some((item) => item.id === id))
      .map(([id, option]) => ({ id, name: option.name, icon: 'chat' })),
  };
}

let gmailSync;
function syncGmail() {
  if (!gmailSync) {
    let dirty = false;
    gmailSync = importGmail((...args) => { dirty = record(...args) || dirty; })
      .finally(() => { gmailSync = null; if (dirty) persist(); });
  }
  return gmailSync;
}

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/data.js', ['data.js', 'text/javascript']],
  ['/icons.js', ['icons.js', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
]);
function respond(response, status, body, type = 'application/json') {
  response.writeHead(status, {
    'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  });
  response.end(type === 'application/json' ? JSON.stringify(body) : body);
}
const fail = (response, status, error) => respond(response, status, { error });

async function readBody(request, max = 1048576) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > max) {
      const error = new Error('Request is too large.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function bodyJSON(request) {
  const parsed = JSON.parse(await readBody(request));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new SyntaxError('Invalid body.');
  return parsed;
}
function authorized(request) {
  return !password || equal(request.headers.authorization, 'Basic ' + Buffer.from(username + ':' + password).toString('base64'));
}
function allowedOrigin(request) {
  const origin = publicOrigin || 'http://' + request.headers.host;
  return request.headers['sec-fetch-site'] !== 'cross-site' && (!request.headers.origin || request.headers.origin === origin);
}
async function webhooks(request, response, path, url) {
  const [, , type, channel] = path.split('/');
  if (!/^\/(webhooks)\/(meta|bridge)\/[a-z][a-z0-9_-]{1,34}$/.test(path)) return fail(response, 404, 'Unknown webhook.');
  if (type === 'meta') {
    if (request.method === 'GET' && url.searchParams.get('hub.mode') === 'subscribe' &&
        equal(url.searchParams.get('hub.verify_token'), verificationToken(channel))) {
      return respond(response, 200, url.searchParams.get('hub.challenge') || '', 'text/plain');
    }
    if (request.method !== 'POST' || !verificationToken(channel)) return fail(response, 403, 'Webhook verification failed.');
    const events = parseMetaEvent(channel, await readBody(request), request.headers['x-hub-signature-256'], equal);
    if (!events) return fail(response, 403, 'Webhook verification failed.');
    let count = 0;
    for (const event of events) if (record(channel, event)) count++;
    if (count) persist();
    return respond(response, 200, { received: count });
  }
  const bridge = Object.hasOwn(extraChannels, channel) ? extraChannels[channel] : null;
  if (request.method !== 'POST' || !bridge || !equal(request.headers.authorization, 'Bearer ' + bridge.secret)) {
    return fail(response, 403, 'Webhook verification failed.');
  }
  const event = await bodyJSON(request);
  if (!validString(event.threadId, 300) || !validString(event.messageId, 300) || !validString(event.recipient, 300) ||
      !validString(event.name, 100) || !validString(event.text, 18000) || (event.handle && !validString(event.handle, 120)) ||
      (event.subject && !validString(event.subject, 250)) || (event.timestamp != null &&
      (!Number.isFinite(event.timestamp) || event.timestamp < 0 || event.timestamp > Date.now() + 86400000))) {
    return fail(response, 400, 'Invalid inbound message.');
  }
  const received = record(channel, { threadId: event.threadId, messageId: event.messageId, recipient: event.recipient,
    name: event.name, text: event.text, handle: event.handle, subject: event.subject, timestamp: event.timestamp });
  if (received) persist();
  return respond(response, 200, { received });
}
async function updateMetadata(request, response, thread) {
  const updates = await bodyJSON(request);
  if ('status' in updates && !['open', 'resolved'].includes(updates.status)) return fail(response, 400, 'Invalid status.');
  if ('unread' in updates && typeof updates.unread !== 'boolean') return fail(response, 400, 'Invalid read status.');
  if ('assignee' in updates && !['', ...team.map(({ id }) => id)].includes(updates.assignee)) return fail(response, 400, 'Invalid assignee.');
  if ('tags' in updates && (!Array.isArray(updates.tags) || updates.tags.length > 20 ||
    updates.tags.some((tag) => !validString(tag, 24)))) return fail(response, 400, 'Invalid tags.');
  for (const field of ['status', 'unread', 'assignee', 'tags']) {
    if (Object.hasOwn(updates, field)) thread[field] = updates[field];
  }
  persist();
  return respond(response, 200, { thread: publicThread(thread) });
}
async function submitMessage(request, response, thread) {
  const { kind, text, requestId } = await bodyJSON(request);
  if (!['outbound', 'note'].includes(kind) || !validString(text, 4000) || !/^[0-9a-f-]{36}$/i.test(requestId || '')) {
    return fail(response, 400, 'Invalid message.');
  }
  const attemptKey = thread.id + ':' + requestId;
  const existing = data.attempts[attemptKey];
  if (existing === 'sent') return respond(response, 200, { thread: publicThread(thread) });
  if (existing === 'pending') return fail(response, 409, 'Delivery is unconfirmed. Check the original channel before sending again.');
  let messageId = requestId;
  if (kind === 'outbound') {
    if (!readyChannels.includes(thread.channel)) return fail(response, 409, 'This channel requires setup.');
    data.attempts[attemptKey] = 'pending';
    persist();
    try { messageId = await sendReply(thread, text.trim(), requestId); }
    catch (error) {
      if (!error.uncertain) delete data.attempts[attemptKey];
      persist();
      return fail(response, 502, error.message + (error.uncertain ? ' Check the original channel before sending again.' : ''));
    }
  }
  const now = Date.now();
  if (!thread.messages.some((message) => message.id === messageId)) {
    thread.messages.push({ id: messageId, kind, text: text.trim(), time: fmtTime(now), timestamp: now, author: 'alex' });
  }
  thread.unread = false;
  thread.updated = now;
  data.attempts[attemptKey] = 'sent';
  persist();
  return respond(response, 201, { thread: publicThread(thread) });
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    const path = url.pathname;
    if (path.startsWith('/webhooks/')) return await webhooks(request, response, path, url);
    if (!authorized(request)) {
      response.setHeader('WWW-Authenticate', 'Basic realm="Relay", charset="UTF-8"');
      return fail(response, 401, 'Authentication required.');
    }
    const file = files.get(path);
    if (file && request.method === 'GET') {
      return respond(response, 200, readFileSync(new URL('./dist/' + file[0], import.meta.url)), file[1] + '; charset=utf-8');
    }
    if (path === '/api/bootstrap' && request.method === 'GET') return respond(response, 200, bootstrap());
    if (!path.startsWith('/api/') || !live) return fail(response, 404, 'Page not found.');
    if (!allowedOrigin(request)) return fail(response, 403, 'Cross-site request blocked.');
    if (path === '/api/sync' && request.method === 'POST') {
      try { await syncGmail(); }
      catch (error) { return fail(response, 502, error.message); }
      return respond(response, 200, { ok: true });
    }
    const route = /^\/api\/threads\/([a-f0-9]{32})(\/messages)?$/.exec(path);
    const thread = route && data.threads[route[1]];
    if (!thread) return fail(response, 404, 'Conversation not found.');
    if (!route[2] && request.method === 'PATCH') return await updateMetadata(request, response, thread);
    if (route[2] && request.method === 'POST') return await submitMessage(request, response, thread);
    return fail(response, 405, 'Method not allowed.');
  } catch (error) {
    if (error instanceof SyntaxError) return fail(response, 400, 'Invalid JSON.');
    if (error.status === 413) return fail(response, 413, error.message);
    console.error('Relay request failed:', error.code || error.name);
    if (!response.headersSent) return fail(response, 500, 'The inbox could not complete the request.');
    response.end();
  }
});
server.listen(port, host, () => {
  console.log('Relay available at http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + server.address().port);
  if (hasGmail) {
    const backgroundSync = () => { syncGmail().catch((error) => console.error('Gmail sync:', error.message)); };
    backgroundSync();
    setInterval(backgroundSync, 60_000).unref();
  }
});
