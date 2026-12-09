import { extraChannels, parseMetaEvent, verificationToken } from '../providers.mjs';
import { secretsMatch } from './config.mjs';
import { validString } from './conversations.mjs';
import { fail, readBody, readJson, respond } from './http.mjs';

export async function handleWebhook(request, response, url, { record, persist }) {
  const [, , type, channel] = url.pathname.split('/');
  if (!/^\/(webhooks)\/(meta|bridge)\/[a-z][a-z0-9_-]{1,34}$/.test(url.pathname))
    return fail(response, 404, 'Unknown webhook.');
  if (type === 'meta') {
    if (
      request.method === 'GET' &&
      url.searchParams.get('hub.mode') === 'subscribe' &&
      secretsMatch(url.searchParams.get('hub.verify_token'), verificationToken(channel))
    ) {
      return respond(response, 200, url.searchParams.get('hub.challenge') || '', 'text/plain');
    }
    if (request.method !== 'POST' || !verificationToken(channel))
      return fail(response, 403, 'Webhook verification failed.');
    const events = parseMetaEvent(
      channel,
      await readBody(request),
      request.headers['x-hub-signature-256'],
      secretsMatch,
    );
    if (!events) return fail(response, 403, 'Webhook verification failed.');
    let count = 0;
    for (const event of events) if (record(channel, event)) count++;
    if (count) await persist();
    return respond(response, 200, { received: count });
  }
  const bridge = Object.hasOwn(extraChannels, channel) ? extraChannels[channel] : null;
  if (
    request.method !== 'POST' ||
    !bridge ||
    !secretsMatch(request.headers.authorization, 'Bearer ' + bridge.secret)
  ) {
    return fail(response, 403, 'Webhook verification failed.');
  }
  const event = await readJson(request);
  if (
    !validString(event.threadId, 300) ||
    !validString(event.messageId, 300) ||
    !validString(event.recipient, 300) ||
    !validString(event.name, 100) ||
    !validString(event.text, 18000) ||
    (event.handle && !validString(event.handle, 120)) ||
    (event.subject && !validString(event.subject, 250)) ||
    (event.timestamp != null &&
      (!Number.isFinite(event.timestamp) ||
        event.timestamp < 0 ||
        event.timestamp > Date.now() + 86400000))
  ) {
    return fail(response, 400, 'Invalid inbound message.');
  }
  const received = record(channel, {
    threadId: event.threadId,
    messageId: event.messageId,
    recipient: event.recipient,
    name: event.name,
    text: event.text,
    handle: event.handle,
    subject: event.subject,
    timestamp: event.timestamp,
  });
  if (received) await persist();
  return respond(response, 200, { received });
}
