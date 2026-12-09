import { createHmac } from 'node:crypto';
const env = process.env;

export const extraChannels = JSON.parse(env.RELAY_BRIDGES || '{}');
if (!extraChannels || typeof extraChannels !== 'object' || Array.isArray(extraChannels)) {
  throw new Error('RELAY_BRIDGES must be an object.');
}
for (const [id, bridge] of Object.entries(extraChannels)) {
  if (
    !/^[a-z][a-z0-9_-]{1,34}$/.test(id) ||
    ['all', 'mine', 'resolved'].includes(id) ||
    !bridge?.name ||
    typeof bridge.name !== 'string' ||
    bridge.name.length > 35 ||
    !bridge.secret ||
    typeof bridge.secret !== 'string' ||
    bridge.secret.length < 16 ||
    !bridge.replyUrl ||
    new URL(bridge.replyUrl).protocol !== 'https:'
  ) {
    throw new Error(
      'Each bridge requires a valid ID, name, HTTPS reply URL, and secret of at least 16 characters.',
    );
  }
}

const gmail = {
  clientId: env.GMAIL_CLIENT_ID,
  clientSecret: env.GMAIL_CLIENT_SECRET,
  refreshToken: env.GMAIL_REFRESH_TOKEN,
  account: env.GMAIL_ADDRESS,
};
export const hasGmail = Object.values(gmail).every(Boolean);
const meta = {
  facebook: {
    host: 'graph.facebook.com',
    id: env.FACEBOOK_PAGE_ID,
    token: env.FACEBOOK_PAGE_TOKEN,
    secret: env.FACEBOOK_APP_SECRET,
    verify: env.FACEBOOK_VERIFY_TOKEN,
    object: 'page',
  },
  instagram: {
    host: 'graph.instagram.com',
    id: env.INSTAGRAM_ACCOUNT_ID,
    token: env.INSTAGRAM_ACCESS_TOKEN,
    secret: env.INSTAGRAM_APP_SECRET,
    verify: env.INSTAGRAM_VERIFY_TOKEN,
    object: 'instagram',
  },
};
const graphVersion = env.META_GRAPH_VERSION || 'v25.0';
if (!/^v[0-9]+\.[0-9]+$/.test(graphVersion)) throw new Error('Invalid META_GRAPH_VERSION.');

function metaConfig(channel) {
  const config = Object.hasOwn(meta, channel) ? meta[channel] : null;
  return config && Object.values(config).every(Boolean) && config;
}
export const readyChannels = [
  ...new Set([
    ...Object.keys(extraChannels),
    ...Object.keys(meta).filter(metaConfig),
    ...(hasGmail ? ['email'] : []),
  ]),
];

export function verificationToken(channel) {
  return metaConfig(channel)?.verify;
}

export function parseMetaEvent(channel, raw, signature, equal) {
  const config = metaConfig(channel);
  if (!config) return null;
  const computed = 'sha256=' + createHmac('sha256', config.secret).update(raw).digest('hex');
  if (!equal(signature, computed)) return null;
  const event = JSON.parse(raw);
  if (event.object !== config.object || !Array.isArray(event.entry)) return [];
  return event.entry
    .filter((entry) => String(entry.id) === config.id)
    .flatMap((entry) => (Array.isArray(entry.messaging) ? entry.messaging : []))
    .filter(
      (item) =>
        item.message?.mid &&
        !item.message.is_echo &&
        item.sender?.id &&
        item.sender.id !== config.id &&
        (!item.recipient?.id || item.recipient.id === config.id),
    )
    .map((item) => ({
      threadId: item.sender.id,
      messageId: item.message.mid,
      recipient: item.sender.id,
      name: (channel === 'facebook' ? 'Messenger' : 'Instagram') + ' customer',
      handle: item.sender.id,
      text: item.message.text || (item.message.attachments?.length ? '[Attachment]' : ''),
      timestamp: item.timestamp || Date.now(),
    }));
}

async function providerRequest(url, options, provider) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    const error = new Error(provider + ' did not confirm the request.');
    error.uncertain = true;
    throw error;
  }
  if (!response.ok) {
    const error = new Error(
      provider +
        ' returned HTTP ' +
        response.status +
        '. Check the channel configuration and permissions.',
    );
    error.uncertain = response.status >= 500;
    throw error;
  }
  try {
    return await response.json();
  } catch {
    const error = new Error(provider + ' returned an unexpected response.');
    error.uncertain = true;
    throw error;
  }
}
function postJSON(token, body, otherHeaders = {}) {
  return {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      ...otherHeaders,
    },
    body: JSON.stringify(body),
  };
}

let gmailToken;
let gmailTokenExpiry = 0;
let refreshingToken;
async function tokenForGmail() {
  if (gmailToken && Date.now() < gmailTokenExpiry) return gmailToken;
  if (!refreshingToken) {
    refreshingToken = providerRequest(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        body: new URLSearchParams({
          client_id: gmail.clientId,
          client_secret: gmail.clientSecret,
          refresh_token: gmail.refreshToken,
          grant_type: 'refresh_token',
        }),
      },
      'Google OAuth',
    )
      .then((response) => {
        if (!response.access_token) throw new Error('Google OAuth did not return an access token.');
        gmailToken = response.access_token;
        gmailTokenExpiry = Date.now() + Math.max(0, Number(response.expires_in) - 60) * 1000;
        return gmailToken;
      })
      .finally(() => {
        refreshingToken = null;
      });
  }
  return refreshingToken;
}
const gmailApi = 'https://gmail.googleapis.com/gmail/v1/users/me/';
const header = (message, name) =>
  message.payload?.headers?.find((item) => item.name.toLowerCase() === name)?.value || '';
const decode = (value) => Buffer.from(value || '', 'base64url').toString('utf8');
function plainBody(part) {
  if (!part || part.filename) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) return decode(part.body.data);
  return (part.parts || []).map(plainBody).find(Boolean) || '';
}
function contact(value) {
  const match = value.match(/^(.*?)\s*<([^>]+)>$/);
  const address = (match?.[2] || value).trim();
  const name = match?.[1]?.trim().replace(/^"|"$/g, '') || address;
  return { name: name.slice(0, 100), address };
}
function emailAddress(value) {
  return /^[^\s<>@,;]+@[^\s<>@,;]+$/.test(value);
}

export async function importGmail(record) {
  if (!hasGmail) return;
  const token = await tokenForGmail();
  const options = { headers: { Authorization: 'Bearer ' + token } };
  const list = await providerRequest(
    gmailApi + 'threads?labelIds=INBOX&maxResults=35',
    options,
    'Gmail',
  );
  const threads = list.threads || [];
  for (let start = 0; start < threads.length; start += 5) {
    const batch = await Promise.all(
      threads
        .slice(start, start + 5)
        .map(({ id }) =>
          providerRequest(
            gmailApi + 'threads/' + encodeURIComponent(id) + '?format=full',
            options,
            'Gmail',
          ),
        ),
    );
    for (const thread of batch) {
      const inbound = (thread.messages || []).filter(
        (message) => !message.labelIds?.includes('SENT'),
      );
      if (!inbound.length) continue;
      for (const message of thread.messages) {
        const sent = message.labelIds?.includes('SENT');
        const reference = sent
          ? inbound
              .filter((item) => Number(item.internalDate) <= Number(message.internalDate))
              .at(-1)
          : message;
        const from = contact(header(reference || inbound[0], 'from'));
        const replyTo = contact(header(reference || inbound[0], 'reply-to')).address;
        if (!emailAddress(from.address)) continue;
        const references = header(reference || inbound[0], 'references');
        const referenceId = header(reference || inbound[0], 'message-id');
        record('email', {
          threadId: thread.id,
          messageId: message.id,
          recipient: emailAddress(replyTo) ? replyTo : from.address,
          name: from.name,
          handle: from.address,
          subject: header(message, 'subject').slice(0, 250),
          text: (
            plainBody(message.payload) ||
            message.snippet ||
            '[Email without a plain-text body]'
          ).slice(0, 18000),
          timestamp: Number(message.internalDate),
          sent,
          unread: message.labelIds?.includes('UNREAD'),
          meta: { referenceId, references },
        });
      }
    }
  }
}

async function sendGmail(thread, text) {
  if (!emailAddress(thread.recipient) || !emailAddress(gmail.account))
    throw new Error('The conversation does not have a valid email recipient.');
  const clean = (value) => String(value || '').replace(/[\r\n]/g, '');
  let subject = clean(thread.subject);
  if (!/^re:/i.test(subject)) subject = 'Re: ' + subject;
  const headers = [
    'From: ' + gmail.account,
    'To: ' + thread.recipient,
    'Subject: =?UTF-8?B?' + Buffer.from(subject).toString('base64') + '?=',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ];
  if (thread.meta?.referenceId) {
    headers.push(
      'In-Reply-To: ' + clean(thread.meta.referenceId),
      'References: ' +
        [clean(thread.meta.references), clean(thread.meta.referenceId)].filter(Boolean).join(' '),
    );
  }
  let token;
  try {
    token = await tokenForGmail();
  } catch (error) {
    error.uncertain = false;
    throw error;
  }
  const raw = Buffer.from(
    headers.join('\r\n') +
      '\r\n\r\n' +
      (
        Buffer.from(text)
          .toString('base64')
          .match(/.{1,76}/g) || []
      ).join('\r\n'),
  ).toString('base64url');
  return providerRequest(
    gmailApi + 'messages/send',
    postJSON(token, { raw, threadId: thread.externalId }),
    'Gmail',
  );
}

export async function sendReply(thread, text, requestId) {
  const bridge = Object.hasOwn(extraChannels, thread.channel)
    ? extraChannels[thread.channel]
    : null;
  if (bridge) {
    const response = await providerRequest(
      bridge.replyUrl,
      postJSON(
        bridge.secret,
        {
          channel: thread.channel,
          threadId: thread.externalId,
          recipient: thread.recipient,
          text,
          requestId,
        },
        { 'Idempotency-Key': requestId },
      ),
      bridge.name,
    );
    if (response.ok === true && typeof response.messageId === 'string' && response.messageId)
      return response.messageId;
    const error = new Error(bridge.name + ' did not confirm delivery.');
    error.uncertain = true;
    throw error;
  }
  if (thread.channel === 'email' && hasGmail) {
    const response = await sendGmail(thread, text);
    if (response.id) return response.id;
  }
  const config = metaConfig(thread.channel);
  if (config) {
    const body = { recipient: { id: thread.recipient }, message: { text } };
    if (thread.channel === 'facebook') body.messaging_type = 'RESPONSE';
    const response = await providerRequest(
      'https://' +
        config.host +
        '/' +
        graphVersion +
        '/' +
        encodeURIComponent(config.id) +
        '/messages',
      postJSON(config.token, body),
      thread.channel,
    );
    if (response.message_id) return response.message_id;
  }
  const error = new Error('No delivery confirmation was received from this channel.');
  error.uncertain = true;
  throw error;
}
