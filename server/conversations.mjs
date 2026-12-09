import { randomUUID } from 'node:crypto';
import { importGmail, readyChannels, sendReply } from '../providers.mjs';
import { hash, teamById } from './config.mjs';
import { fail, readJson, respond } from './http.mjs';

const maxAssignmentNotices = 100;
const contactColors = ['rose', 'blue', 'mint', 'amber', 'peach', 'violet'];
const threadKey = (channel, id) =>
  hash(channel + ':' + id)
    .toString('hex')
    .slice(0, 32);
export const validString = (value, max) =>
  typeof value === 'string' && value.trim() && value.length <= max;

export function publicThread({
  externalId,
  recipient,
  meta,
  contactTimestamp,
  assignmentNotice,
  ...thread
}) {
  return thread;
}

export function createConversationService({ data, persist, deliverAssignmentPush, timeZone }) {
  const timeFormat = new Intl.DateTimeFormat('en-NZ', { timeStyle: 'short', timeZone });
  const dateFormat = new Intl.DateTimeFormat('en-NZ', { dateStyle: 'medium', timeZone });

  function record(channel, event) {
    if (
      !validString(event.threadId, 300) ||
      !validString(event.messageId, 300) ||
      !validString(event.recipient, 300) ||
      !validString(event.name, 100) ||
      !validString(event.text, 18000)
    )
      return false;
    const timestamp = Number(event.timestamp || Date.now());
    if (!Number.isFinite(timestamp) || timestamp < 0 || timestamp > Date.now() + 86400000)
      return false;
    const id = threadKey(channel, event.threadId);
    const thread = data.threads[id] || {
      id,
      channel,
      externalId: event.threadId,
      recipient: event.recipient,
      name: event.name,
      handle: event.handle || event.name,
      subject: event.subject || '',
      initials: event.name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join(''),
      color: contactColors[parseInt(id[0], 16) % contactColors.length],
      unread: false,
      status: 'open',
      assignee: '',
      tags: [],
      created: dateFormat.format(timestamp),
      updated: timestamp,
      messages: [],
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
    thread.messages.push({
      id: event.messageId,
      kind,
      text: event.text,
      time: timeFormat.format(timestamp),
      timestamp,
    });
    thread.messages.sort((first, second) => first.timestamp - second.timestamp);
    thread.updated = Math.max(timestamp, thread.updated);
    data.threads[id] = thread;
    return true;
  }

  let gmailSync;
  function syncGmail() {
    if (!gmailSync) {
      let dirty = false;
      gmailSync = importGmail((...args) => {
        dirty = record(...args) || dirty;
      }).finally(async () => {
        try {
          if (dirty) await persist();
        } finally {
          gmailSync = null;
        }
      });
    }
    return gmailSync;
  }

  async function updateMetadata(request, response, thread) {
    const updates = await readJson(request);
    if ('status' in updates && !['open', 'resolved'].includes(updates.status))
      return fail(response, 400, 'Invalid status.');
    if ('unread' in updates && typeof updates.unread !== 'boolean')
      return fail(response, 400, 'Invalid read status.');
    if ('assignee' in updates && updates.assignee !== '' && !teamById.has(updates.assignee))
      return fail(response, 400, 'Invalid assignee.');
    if (
      'tags' in updates &&
      (!Array.isArray(updates.tags) ||
        updates.tags.length > 20 ||
        updates.tags.some((tag) => !validString(tag, 24)))
    )
      return fail(response, 400, 'Invalid tags.');
    const assignmentChanged =
      Object.hasOwn(updates, 'assignee') && updates.assignee !== thread.assignee;
    const previous = {};
    for (const field of ['status', 'unread', 'assignee', 'tags']) {
      if (Object.hasOwn(updates, field)) {
        previous[field] = thread[field];
        thread[field] = updates[field];
      }
    }
    const assignee = thread.assignee;
    const priorNotifications = data.notifications[assignee];
    const notice =
      assignmentChanged && assignee
        ? { id: randomUUID(), threadId: thread.id, created: Date.now(), read: false }
        : null;
    if (notice)
      data.notifications[assignee] = [notice, ...(priorNotifications ?? [])].slice(
        0,
        maxAssignmentNotices,
      );
    try {
      await persist();
    } catch (error) {
      Object.assign(thread, previous);
      if (notice) {
        if (priorNotifications) data.notifications[assignee] = priorNotifications;
        else delete data.notifications[assignee];
      }
      throw error;
    }
    if (notice)
      void deliverAssignmentPush(assignee, notice.id).catch((error) =>
        console.error('Relay push delivery:', error.code || error.name),
      );
    return respond(response, 200, {
      thread: publicThread(thread),
      assignmentNotified: Boolean(notice),
    });
  }
  async function submitMessage(request, response, thread, viewer) {
    const { kind, text, requestId } = await readJson(request);
    if (
      !['outbound', 'note'].includes(kind) ||
      !validString(text, 4000) ||
      !/^[0-9a-f-]{36}$/i.test(requestId || '')
    ) {
      return fail(response, 400, 'Invalid message.');
    }
    const attemptKey = thread.id + ':' + requestId;
    const existing = data.attempts[attemptKey];
    if (existing === 'sent') return respond(response, 200, { thread: publicThread(thread) });
    if (existing === 'pending')
      return fail(
        response,
        409,
        'Delivery is unconfirmed. Check the original channel before sending again.',
      );
    let messageId = requestId;
    if (kind === 'outbound') {
      if (!readyChannels.includes(thread.channel))
        return fail(response, 409, 'This channel requires setup.');
      data.attempts[attemptKey] = 'pending';
      await persist();
      try {
        messageId = await sendReply(thread, text.trim(), requestId);
      } catch (error) {
        if (!error.uncertain) delete data.attempts[attemptKey];
        await persist();
        return fail(
          response,
          502,
          error.message +
            (error.uncertain ? ' Check the original channel before sending again.' : ''),
        );
      }
    }
    const now = Date.now();
    if (!thread.messages.some((message) => message.id === messageId)) {
      thread.messages.push({
        id: messageId,
        kind,
        text: text.trim(),
        time: timeFormat.format(now),
        timestamp: now,
        author: viewer,
      });
    }
    thread.unread = false;
    thread.updated = now;
    data.attempts[attemptKey] = 'sent';
    await persist();
    return respond(response, 201, { thread: publicThread(thread) });
  }

  return { record, syncGmail, updateMetadata, submitMessage };
}
