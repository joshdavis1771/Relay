import { builtInChannels, sampleThreads, team } from './data.js';
import { icon } from './icons.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const stateKey = 'relay-inbox-v1';
const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
let saved;
try { saved = JSON.parse(localStorage.getItem(stateKey)); } catch { saved = null; }

const state = {
  threads: saved?.threads ?? structuredClone(sampleThreads),
  extra: saved?.extra ?? [],
  channel: 'all', tab: 'all', query: '', sort: 'newest',
  selected: 'maya', details: !matchMedia('(max-width: 1040px)').matches,
  mobileThread: false, mobileNav: false, mode: 'demo', ready: [],
  drafts: {}, composing: 'reply', pending: false,
};

const channels = () => [...builtInChannels, ...state.extra];
const channel = (id) => channels().find((item) => item.id === id) || { id, name: id, icon: 'chat' };
const activeThread = () => state.threads.find((thread) => thread.id === state.selected);
const timeLabel = () => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date());

function save() {
  if (state.mode === 'demo') {
    try { localStorage.setItem(stateKey, JSON.stringify({ threads: state.threads, extra: state.extra })); }
    catch { notify('Your browser could not save changes.'); }
  }
}

function channelIcon(id, size = 14) {
  return '<span class="channel-icon ' + safe(channel(id).id) + '">' + icon(channel(id).icon, size) + '</span>';
}
function avatar(person, size = '') {
  return '<span class="avatar ' + safe(person.color) + ' ' + size + '" aria-hidden="true">' + safe(person.initials) + '</span>';
}
function button(action, label, glyph, css = '', data = '') {
  return '<button type="button" class="icon-button ' + css + '" data-action="' + action + '" ' + data +
    ' title="' + safe(label) + '" aria-label="' + safe(label) + '">' + icon(glyph) + '</button>';
}
function navButton(id, name, glyph, count = 0) {
  const selected = id === state.channel;
  return '<button type="button" data-action="nav" data-id="' + safe(id) + '" class="nav-button' + (selected ? ' active' : '') +
    '"' + (selected ? ' aria-current="page"' : '') + '>' + (glyph ? icon(glyph) : channelIcon(id)) +
    '<span>' + safe(name) + '</span>' + (count ? '<span class="count">' + count + '</span>' : '') + '</button>';
}
function openThreads() { return state.threads.filter((thread) => thread.status === 'open'); }
function sidebar() {
  const open = openThreads();
  return '<aside class="sidebar" aria-label="Inbox navigation">' +
    '<button class="brand" data-action="nav" data-id="all"><img src="./favicon.svg" alt=""><span>relay.</span></button>' +
    '<button class="workspace" data-action="workspace"><span class="workspace-icon">S</span><span><strong>Studio North</strong><small>Workspace</small></span>' + icon('chevrons', 15) + '</button>' +
    '<div class="nav-group"><h2 class="nav-label">Inbox</h2>' +
    navButton('all', 'All conversations', 'inbox', open.filter((thread) => thread.unread).length) +
    navButton('mine', 'Assigned to me', 'user') + navButton('resolved', 'Resolved', 'circleCheck') + '</div>' +
    '<div class="nav-group"><div class="nav-label-row"><h2 class="nav-label">Channels</h2>' +
    button('channels', 'Add channel', 'plus', 'mini') + '</div>' +
    channels().map((item) => navButton(item.id, item.name)).join('') + '</div>' +
    '<div class="sidebar-bottom"><button class="nav-button" data-action="channels">' + icon('link') + '<span>Manage channels</span></button>' +
    '<button class="profile" data-action="workspace">' + avatar(team[0], 'small') +
    '<span><strong>Alex Morgan</strong><small>Support workspace</small></span>' + icon('settings', 16) + '</button></div></aside>';
}

function baseThreads() {
  return state.threads.filter((thread) => {
    if (state.channel === 'resolved') return thread.status === 'resolved';
    if (thread.status !== 'open') return false;
    if (state.channel === 'all') return true;
    if (state.channel === 'mine') return thread.assignee === 'alex';
    return thread.channel === state.channel;
  });
}
function matchingThreads() {
  const query = state.query.trim().toLowerCase();
  return baseThreads().filter((thread) => {
    if (state.tab === 'unread' && !thread.unread) return false;
    if (state.tab === 'unassigned' && thread.assignee) return false;
    return !query || [thread.name, thread.handle, thread.subject, ...thread.messages.map((message) => message.text)]
      .some((value) => String(value || '').toLowerCase().includes(query));
  }).sort((first, second) => state.sort === 'oldest' ? first.updated - second.updated : second.updated - first.updated);
}
function threadRow(thread) {
  const last = thread.messages.at(-1);
  return '<button class="conversation' + (state.selected === thread.id ? ' selected' : '') +
    '" data-action="open" data-id="' + safe(thread.id) + '"' + (state.selected === thread.id ? ' aria-current="true"' : '') + '>' +
    avatar(thread) + '<span class="conversation-body"><span class="conversation-top"><strong>' + safe(thread.name) +
    '</strong><time>' + safe(last?.time) + '</time></span><span class="conversation-meta">' + channelIcon(thread.channel, 12) +
    '<span class="snippet">' + safe(last?.text) + '</span>' + (thread.unread ? '<span class="unread" aria-label="Unread"></span>' : '') + '</span></span></button>';
}
function rows() {
  const matches = matchingThreads();
  return matches.length ? matches.map(threadRow).join('') :
    '<div class="empty">' + icon('inbox', 25) + '<strong>No conversations found</strong><span>Try a different search or filter.</span></div>';
}
function listPane() {
  const headings = { all: 'Inbox', mine: 'Assigned to me', resolved: 'Resolved' };
  return '<section class="list" aria-label="Conversations"><div class="list-head"><div class="list-title">' +
    button('mobileNav', 'Open navigation', 'menu', 'mobile-only') + '<h1>' + safe(headings[state.channel] || channel(state.channel).name) +
    '</h1><span class="count">' + baseThreads().length + '</span>' + (state.mode === 'live' ? button('refresh', 'Sync channels', 'refresh') : '') + '</div>' +
    '<div class="search-row"><label class="search">' + icon('search', 16) + '<input id="search" type="search" autocomplete="off" placeholder="Search conversations" aria-label="Search conversations" value="' +
    safe(state.query) + '"></label>' + button('filters', 'Sort conversations', 'sliders') + '</div><div class="tabs" aria-label="Conversation filters">' +
    [['all', 'All'], ['unread', 'Unread'], ['unassigned', 'Unassigned']].map(([id, label]) =>
      '<button class="tab' + (id === state.tab ? ' active' : '') + '" data-action="tab" data-id="' + id +
      '" aria-pressed="' + (id === state.tab) + '">' + label + '</button>').join('') +
    '</div></div><div class="list-items">' + rows() + '</div></section>';
}
function messageRow(message, thread) {
  const incoming = message.kind === 'inbound';
  const note = message.kind === 'note';
  const person = incoming ? thread : (team.find((member) => member.id === message.author) || team[0]);
  const label = incoming ? (thread.name.includes(' ') ? thread.name.split(' ')[0] : thread.name) : (note ? 'Internal note' : person.name.split(' ')[0]);
  return '<div class="message ' + safe(message.kind) + '">' + avatar(person, 'small') + '<div class="message-body"><p>' +
    safe(message.text) + '</p><small>' + safe(label) + ' · ' + safe(message.time) + '</small></div></div>';
}

function draftKey() { return state.selected + '-' + state.composing; }
function composer(thread) {
  const note = state.composing === 'note';
  const unavailable = !note && state.mode === 'live' && !state.ready.includes(thread.channel);
  const draft = state.drafts[draftKey()] || '';
  return '<div class="composer-wrap"><form class="composer' + (note ? ' note' : '') + '" id="composer">' +
    '<div class="composer-tabs"><button type="button" class="' + (note ? '' : 'active') + '" data-action="compose" data-id="reply" aria-pressed="' + !note + '">' + icon('chat', 15) + ' Reply</button>' +
    '<button type="button" class="note' + (note ? ' active' : '') + '" data-action="compose" data-id="note" aria-pressed="' + note + '">' + icon('note', 15) + ' Internal note</button></div>' +
    '<textarea id="draft" maxlength="4000" aria-label="' + (note ? 'Internal note' : 'Reply') + '" placeholder="' +
    (unavailable ? 'Connect this channel to send replies' : note ? 'Write a note for your team…' : 'Write a reply…') + '"' +
    (unavailable || state.pending ? ' disabled' : '') + '>' + safe(draft) + '</textarea><div class="composer-bottom">' +
    button('quick', 'Saved replies', 'bolt', 'mini', unavailable || state.pending ? 'disabled' : '') +
    button('emoji', 'Insert emoji', 'smile', 'mini', unavailable || state.pending ? 'disabled' : '') +
    '<button class="button primary" id="submit" type="submit"' + (!draft.trim() || unavailable || state.pending ? ' disabled' : '') + '>' +
    icon(note ? 'note' : 'send', 15) + ' ' + (state.pending ? 'Saving…' : note ? 'Add note' : 'Send reply') + '</button></div></form>' +
    '<div class="composer-hint"><span>' + (note ? 'Visible to your team only' : state.mode === 'demo' ? 'Demo mode · Replies stay in this browser' : 'Reply via ' + safe(channel(thread.channel).name)) +
    '</span><span>Ctrl / ⌘ + Enter</span></div></div>';
}
function threadPane(thread) {
  if (!thread) return '<main class="thread"><div class="empty">' + icon('chat', 31) + '<strong>Select a conversation</strong><span>Replies and notes appear here.</span></div></main>';
  const resolved = thread.status === 'resolved';
  return '<main class="thread" aria-label="Conversation"><header class="thread-head"><div class="thread-title">' +
    button('back', 'Back to conversations', 'back', 'mobile-only') + avatar(thread) + '<div><h2>' + safe(thread.name) + '</h2>' +
    '<p>' + channelIcon(thread.channel, 12) + '<span>' + safe(channel(thread.channel).name) + ' · ' + safe(thread.handle) + '</span></p></div></div>' +
    '<div class="thread-actions"><button class="button" data-action="status">' + icon(resolved ? 'refresh' : 'check', 16) +
    '<span>' + (resolved ? 'Reopen' : 'Resolve') + '</span></button>' +
    button('more', 'Conversation actions', 'more') + button('details', state.details ? 'Hide details' : 'Show details', 'panel', '', 'aria-pressed="' + state.details + '"') +
    '</div></header><div class="thread-content"><div class="day"><span>' + safe(thread.created) + '</span></div>' +
    thread.messages.map((message) => messageRow(message, thread)).join('') + '</div>' + composer(thread) + '</main>';
}
function field(name, id, values, selected, prefix) {
  return '<label class="field"><span>' + name + '</span><span class="select-shell with-icon"><span class="select-icon">' + prefix +
    '</span><select id="' + id + '">' + values.map(([key, label]) => '<option value="' + key +
    '"' + (key === selected ? ' selected' : '') + '>' + label + '</option>').join('') + '</select>' + icon('down', 14) + '</span></label>';
}
function detailsPane(thread) {
  if (!state.details || !thread) return '';
  const person = team.find((member) => member.id === thread.assignee);
  return '<aside class="details" aria-label="Conversation details"><div class="details-title"><h2>Contact details</h2>' +
    button('details', 'Close details', 'x', 'mini') + '</div><div class="contact">' + avatar(thread, 'large') + '<h3>' +
    safe(thread.name) + '</h3><p>' + channelIcon(thread.channel, 13) + '<span>' + safe(thread.handle) + '</span></p></div>' +
    '<div class="section"><h3>Conversation</h3>' +
    field('Status', 'status', [['open', 'Open'], ['resolved', 'Resolved']], thread.status, '<i class="state-dot ' + thread.status + '"></i>') +
    field('Assigned to', 'assignee', [['', 'Unassigned'], ...team.map((member) => [member.id, member.name])],
      thread.assignee, person ? '<span class="tag assignee-badge">' + person.initials + '</span>' : icon('user', 16)) +
    '</div><div class="section"><h3>Tags</h3><div class="tags">' + thread.tags.map((tag) => '<button class="tag" data-action="removeTag" data-id="' + safe(tag) +
    '" aria-label="Remove tag ' + safe(tag) + '">' + safe(tag) + icon('x', 11) + '</button>').join('') +
    button('tag', 'Add tag', 'plus', 'mini tag-add') + '</div></div><div class="footnote">' +
    icon('clock', 15) + ' Started ' + safe(thread.created) + '</div></aside>';
}
function render({ bottom = false, focus = false } = {}) {
  const previous = app.querySelector('.thread-content');
  const scroll = previous?.scrollTop ?? 0;
  const listScroll = app.querySelector('.list-items')?.scrollTop ?? 0;
  const oldFocus = document.activeElement;
  const selection = oldFocus?.id === 'draft' ? [oldFocus.selectionStart, oldFocus.selectionEnd] : null;
  const thread = activeThread();
  app.innerHTML = '<div class="shell' + (state.details && thread ? '' : ' no-details') + (state.mobileThread ? ' mobile-thread' : '') +
    (state.mobileNav ? ' mobile-nav' : '') + '">' + sidebar() + listPane() + threadPane(thread) + detailsPane(thread) + '</div>';
  const current = app.querySelector('.thread-content');
  if (current) current.scrollTop = bottom ? current.scrollHeight : scroll;
  app.querySelector('.list-items').scrollTop = listScroll;
  if (selection || focus) {
    const draft = document.querySelector('#draft');
    draft?.focus();
    if (selection) draft?.setSelectionRange(...selection);
  }
}
let toastTimer;
function notify(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ''; }, 3800);
}

function show(title, body) {
  dialog.innerHTML = '<div class="dialog-head"><h2 id="dialog-title">' + safe(title) + '</h2>' + button('close', 'Close dialog', 'x') +
    '</div><div class="dialog-body">' + body + '</div>';
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  if (!dialog.open) dialog.showModal();
}
function choice(label, action, id = '', glyph) {
  return '<button type="button" class="menu-choice" data-action="' + action + '" data-id="' + safe(id) + '">' +
    (glyph ? icon(glyph, 16) : '') + safe(label) + '</button>';
}
function manageChannels() {
  show('Messaging channels', '<p>' + (state.mode === 'demo' ?
    'Explore your channels with sample conversations. Live channels are configured on the Relay server.' :
    'A channel is ready after its server credentials or webhook bridge are configured.') + '</p>' +
    channels().map((item) => '<div class="channel-row">' + channelIcon(item.id) + '<strong>' + safe(item.name) +
    '</strong><small>' + (state.ready.includes(item.id) ? 'Configured' : state.mode === 'demo' && builtInChannels.includes(item) ? 'Demo' : 'Setup required') +
    '</small><button class="button" data-action="channelHelp" data-id="' + safe(item.id) + '">Setup</button></div>').join('') +
    (state.mode === 'demo' ? '<div class="action-row"><button type="button" class="button primary" data-action="custom">' +
      icon('plus', 15) + ' Add a custom channel</button></div>' : ''));
}

async function api(path, options = {}) {
  const response = await fetch('./api/' + path, {
    method: options.method || 'GET', credentials: 'same-origin', cache: 'no-store',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Inbox server unavailable.');
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request could not be completed.');
  return result;
}
function updateThread(thread) {
  const index = state.threads.findIndex((item) => item.id === thread.id);
  if (index === -1) state.threads.unshift(thread);
  else state.threads[index] = thread;
  save();
}
async function patchThread(changes, thread = activeThread()) {
  if (!thread) return;
  try {
    if (state.mode === 'live') {
      const result = await api('threads/' + encodeURIComponent(thread.id), { method: 'PATCH', body: changes });
      updateThread(result.thread);
    } else updateThread({ ...thread, ...changes });
    render();
  } catch (error) { notify(error.message); }
}
async function sync(showNotice = false) {
  try {
    if (showNotice) await api('sync', { method: 'POST', body: {} });
    const result = await api('bootstrap');
    if (result.mode !== 'live') return;
    const first = state.mode !== 'live';
    if (!first && JSON.stringify([state.threads, state.extra, state.ready]) === JSON.stringify([result.threads, result.channels, result.ready])) {
      if (showNotice) notify('Inbox is up to date.');
      return;
    }
    state.mode = 'live';
    state.threads = result.threads;
    state.extra = result.channels;
    state.ready = result.ready;
    if (first || !activeThread()) state.selected = matchingThreads()[0]?.id;
    render({ bottom: first });
    if (showNotice) notify('Inbox updated.');
  } catch (error) { if (showNotice) notify(error.message); }
}
async function submitReply() {
  const thread = activeThread();
  const key = draftKey();
  const message = state.drafts[key]?.trim();
  if (!thread || !message || state.pending) return;
  const kind = state.composing === 'note' ? 'note' : 'outbound';
  const pendingKey = key + ':id';
  const requestId = state.drafts[pendingKey] || crypto.randomUUID();
  state.drafts[pendingKey] = requestId;
  state.pending = true;
  render();
  try {
    if (state.mode === 'live') {
      const result = await api('threads/' + encodeURIComponent(thread.id) + '/messages', {
        method: 'POST', body: { kind, text: message, requestId },
      });
      updateThread(result.thread);
    } else {
      updateThread({ ...thread, unread: false, updated: Date.now(), messages: [...thread.messages,
        { id: requestId, kind, text: message, time: timeLabel(), author: 'alex' }] });
    }
    delete state.drafts[key];
    delete state.drafts[pendingKey];
    notify(kind === 'note' ? 'Internal note added.' : state.mode === 'demo' ? 'Demo reply added.' : 'Reply sent.');
  } catch (error) { notify(error.message); }
  finally {
    state.pending = false;
    render({ bottom: true, focus: state.selected === thread.id });
  }
}
function insertDraft(value) {
  dialog.close();
  const input = document.querySelector('#draft');
  if (!input) return;
  const before = input.value.slice(0, input.selectionStart);
  const after = input.value.slice(input.selectionEnd);
  input.value = (before + value + after).slice(0, 4000);
  input.focus();
  input.setSelectionRange(before.length + value.length, before.length + value.length);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
function navigate(id) {
  state.channel = id;
  state.tab = 'all';
  state.query = '';
  state.selected = matchingThreads()[0]?.id;
  state.mobileThread = false;
  state.mobileNav = false;
  state.composing = 'reply';
  render({ bottom: true });
  app.querySelector('.list-items').scrollTop = 0;
}
const actions = {
  nav: navigate,
  mobileNav() { state.mobileNav = !state.mobileNav; render(); },
  back() { state.mobileThread = false; render(); },
  async open(id) {
    state.selected = id;
    state.mobileThread = true;
    state.mobileNav = false;
    state.composing = 'reply';
    const thread = activeThread();
    render({ bottom: true });
    if (thread?.unread) await patchThread({ unread: false }, thread);
  },
  tab(id) { state.tab = id; render(); },
  details() { state.details = !state.details; render(); },
  status() { const thread = activeThread(); if (thread) return patchThread({ status: thread.status === 'resolved' ? 'open' : 'resolved' }); },
  compose(id) { state.composing = id; render({ focus: true }); },
  close() { dialog.close(); },
  channels: manageChannels,
  refresh() { return sync(true); },
  workspace() {
    show('Studio North', '<p>' + (state.mode === 'demo' ? 'You’re trying Relay with sample data and the Alex Morgan profile.' :
      'This Relay server hosts one shared workspace. Messages and notes are shared across connected browsers.') + '</p>' +
      team.map((member) => '<div class="channel-row">' + avatar(member, 'small') + '<strong>' + safe(member.name) + '</strong></div>').join(''));
  },
  filters() {
    show('Sort conversations', choice((state.sort === 'newest' ? '✓ ' : '') + 'Newest activity first', 'sort', 'newest') +
      choice((state.sort === 'oldest' ? '✓ ' : '') + 'Oldest activity first', 'sort', 'oldest'));
  },
  sort(id) { state.sort = id; dialog.close(); render(); },
  more() {
    show('Conversation actions', choice(activeThread()?.unread ? 'Mark as read' : 'Mark as unread', 'toggleUnread', '', 'mail') +
      choice('Manage channels', 'channels', '', 'link'));
  },
  toggleUnread() { dialog.close(); return patchThread({ unread: !activeThread()?.unread }); },
  tag() {
    show('Add a tag', '<form id="tag-form"><label class="field"><span>Tag name</span><input name="tag" maxlength="24" required></label>' +
      '<div class="action-row"><button class="button primary" type="submit">Add tag</button></div></form>');
  },
  removeTag(tag) { return patchThread({ tags: activeThread().tags.filter((name) => name !== tag) }); },
  quick() {
    show('Saved replies', [
      'Thanks for reaching out! I’m happy to help.',
      'Could you share your order number so I can look into this?',
      'Thanks for your patience. I’ll follow up with an update shortly.',
    ].map((text) => choice(text, 'insert', text)).join(''));
  },
  emoji() { show('Insert emoji', ['😊', '👋', '👍', '🙌', '✨', '💜'].map((emoji) => choice(emoji, 'insert', emoji)).join('')); },
  insert: insertDraft,
  custom() {
    show('Add a custom channel', '<p>Create a demo channel with a sample conversation to try the reply workflow.</p><form id="custom-form">' +
      '<label class="field"><span>Channel name</span><input name="name" maxlength="35" placeholder="Website chat, SMS…" required></label>' +
      '<div class="action-row"><button class="button primary" type="submit">Add channel</button></div></form>');
  },
  channelHelp(id) {
    const item = channel(id);
    show('Set up ' + item.name, '<p>' + safe(item.setup || 'Connect a provider that supports incoming webhooks and a reply API using the Relay webhook bridge.') + '</p>' +
      '<p>' + (state.ready.includes(id) ? 'The server has the required settings for this channel.' :
      'Server configuration is required before this channel can send or receive live messages.') + '</p><div class="action-row">' +
      '<button class="button" data-action="channels">All channels</button>' +
      (item.guide ? '<a class="button primary" href="' + safe(item.guide) + '" target="_blank" rel="noopener noreferrer">Provider documentation</a>' : '') + '</div>');
  },
};
document.addEventListener('click', (event) => {
  const pressed = event.target.closest('button[data-action]');
  if (pressed) actions[pressed.dataset.action]?.(pressed.dataset.id);
  else if (event.target === dialog) dialog.close();
});
document.addEventListener('input', (event) => {
  if (event.target.id === 'search') {
    state.query = event.target.value;
    app.querySelector('.list-items').innerHTML = rows();
  }
  if (event.target.id === 'draft') {
    state.drafts[draftKey()] = event.target.value;
    delete state.drafts[draftKey() + ':id'];
    document.querySelector('#submit').disabled = !event.target.value.trim();
  }
});
document.addEventListener('change', (event) => {
  if (event.target.id === 'status' || event.target.id === 'assignee') {
    void patchThread({ [event.target.id]: event.target.value });
  }
});
document.addEventListener('keydown', (event) => {
  if (event.target.id === 'draft' && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    document.querySelector('#composer')?.requestSubmit();
  }
  if (event.key === 'Escape' && state.mobileNav && !dialog.open) {
    state.mobileNav = false;
    render();
  }
});
document.addEventListener('submit', (event) => {
  event.preventDefault();
  if (event.target.id === 'composer') void submitReply();
  if (event.target.id === 'tag-form') {
    const tag = new FormData(event.target).get('tag').trim();
    const thread = activeThread();
    if (!tag || !thread) return;
    dialog.close();
    if (!thread.tags.includes(tag)) void patchThread({ tags: [...thread.tags, tag] });
  }
  if (event.target.id === 'custom-form') {
    const name = new FormData(event.target).get('name').trim();
    if (!name) return;
    if (channels().some((item) => item.name.toLowerCase() === name.toLowerCase())) return notify('This channel already exists.');
    const id = 'custom-' + crypto.randomUUID();
    state.extra.push({ id, name, icon: 'chat' });
    const now = new Date();
    updateThread({
      id, channel: id, name: 'Taylor Brooks', initials: 'TB', color: 'violet', handle: 'Taylor Brooks',
      subject: 'Sample message', unread: true, assignee: '', tags: [], status: 'open', updated: +now,
      created: now.toLocaleDateString(undefined, { dateStyle: 'medium' }),
      messages: [{ id: id + '-sample', kind: 'inbound', text: 'Hi! I have a question about my order. Can you help?', time: timeLabel() }],
    });
    dialog.close();
    navigate(id);
    notify(name + ' added as a demo channel.');
  }
});
render({ bottom: true });
void sync();
setInterval(() => { if (state.mode === 'live' && !state.pending && !document.hidden) void sync(); }, 4000);
