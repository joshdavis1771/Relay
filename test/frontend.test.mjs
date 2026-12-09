import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createElement } from 'react';

const dom = new JSDOM('<!doctype html><meta name="theme-color" content=""><body></body>', {
  url: 'https://relay.example/',
  pretendToBeVisual: true,
});
const { window } = dom;
for (const key of [
  'window',
  'document',
  'location',
  'navigator',
  'localStorage',
  'getComputedStyle',
  'requestAnimationFrame',
  'FormData',
]) {
  Object.defineProperty(globalThis, key, { value: window[key], configurable: true });
}
globalThis.matchMedia = (media) => ({
  media,
  matches: false,
  addEventListener() {},
  removeEventListener() {},
});
window.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
window.HTMLDialogElement.prototype.close = function () {
  this.open = false;
};

const { act, cleanup, fireEvent, render, screen, within } = await import('@testing-library/react');
const { App } = await import('../src/App.tsx');
const originalFetch = globalThis.fetch;

function stubBootstrap(workspace = { mode: 'demo' }) {
  globalThis.fetch = async (path) => {
    assert.equal(path, './api/bootstrap');
    return Response.json(workspace);
  };
}
function openInbox() {
  return render(createElement(App));
}
function click(name, container = screen) {
  fireEvent.click(container.getByRole('button', { name }));
}
function change(field, value) {
  fireEvent.change(field, { target: { value } });
}
function conversationNames() {
  return within(screen.getByRole('region', { name: 'Conversations' }))
    .queryAllByRole('button')
    .filter((button) => button.classList.contains('conversation'))
    .map((button) => button.querySelector('strong').textContent);
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  stubBootstrap();
});
afterEach(cleanup);
after(() => {
  globalThis.fetch = originalFetch;
  window.close();
});

test('demo inbox shows all seven open conversations and identifies their channels', () => {
  openInbox();
  assert.equal(conversationNames().length, 7);
  const { queryAllByRole } = within(screen.getByRole('region', { name: 'Conversations' }));
  for (const channel of ['Instagram', 'Email', 'Messenger', 'TikTok', 'WhatsApp']) {
    assert.ok(queryAllByRole('button', { name: new RegExp(channel) }).length > 0);
  }
});

test('channel navigation filters the inbox and marks the selected channel', () => {
  openInbox();
  click('Instagram');
  assert.deepEqual(conversationNames(), ['Maya Chen', 'Ava Thompson']);
  assert.equal(
    screen.getByRole('button', { name: 'Instagram' }).getAttribute('aria-current'),
    'page',
  );
});

test('search matches words inside conversation messages and handles an empty result', () => {
  openInbox();
  const search = screen.getByRole('searchbox', { name: 'Search conversations' });
  change(search, '  PACKAGING  ');
  assert.deepEqual(conversationNames(), ['Ava Thompson']);
  change(search, 'no matching message');
  assert.ok(screen.getByText('No conversations found'));
});

test('the Unread filter updates after opening a conversation', () => {
  openInbox();
  click('Unread');
  assert.deepEqual(conversationNames(), ['Maya Chen', 'James Wilson', 'Sophie Martin']);
  click(/James Wilson.*Order|James Wilson.*shipping/is);
  assert.deepEqual(conversationNames(), ['Maya Chen', 'Sophie Martin']);
});

test('the Unassigned filter shows only unassigned open conversations', () => {
  openInbox();
  click('Unassigned');
  assert.deepEqual(conversationNames(), ['James Wilson', 'Daniel Kim']);
});

test('Assigned to me shows conversations assigned to the current teammate', () => {
  openInbox();
  click('Assigned to me');
  assert.deepEqual(conversationNames(), ['Maya Chen', 'Noah Patel']);
});

test('sorting changes the order from newest to oldest', () => {
  openInbox();
  click('Sort conversations');
  click('Oldest activity first');
  assert.deepEqual(conversationNames().slice(0, 2), ['Ava Thompson', 'Noah Patel']);
});

test('resolving and reopening a conversation moves it between inbox views', () => {
  openInbox();
  click('Resolve');
  assert.ok(!conversationNames().includes('Maya Chen'));
  click('Resolved');
  assert.ok(conversationNames().includes('Maya Chen'));
  click('Reopen');
  assert.ok(!conversationNames().includes('Maya Chen'));
  click(/^All conversations/);
  assert.ok(conversationNames().includes('Maya Chen'));
});

test('a conversation deep link selects the requested conversation', () => {
  window.history.replaceState({}, '', '/?conversation=sophie');
  openInbox();
  assert.ok(screen.getByRole('heading', { name: 'Sophie Martin', level: 2 }));
});

test('Send stays disabled until a non-blank reply is entered', () => {
  openInbox();
  const box = screen.getByRole('textbox', { name: 'Reply' });
  const send = screen.getByRole('button', { name: 'Send' });
  assert.equal(send.disabled, true);
  change(box, '   ');
  assert.equal(send.disabled, true);
  change(box, 'Happy to help.');
  assert.equal(send.disabled, false);
});

test('sending a demo reply saves it across remounts and clears the composer', async () => {
  const inbox = openInbox();
  const box = screen.getByRole('textbox', { name: 'Reply' });
  change(box, 'Happy to help with that tote.');
  await act(async () => {
    click('Send');
  });
  assert.equal(box.value, '');
  inbox.unmount();
  openInbox();
  const messages = within(screen.getByRole('main', { name: 'Conversation' }));
  assert.ok(messages.getByText('Happy to help with that tote.'));
});

test('internal notes and replies keep separate drafts', () => {
  openInbox();
  change(screen.getByRole('textbox', { name: 'Reply' }), 'Customer reply draft');
  click('Internal note');
  change(screen.getByRole('textbox', { name: 'Internal note' }), 'Private note draft');
  click('Reply');
  assert.equal(screen.getByRole('textbox', { name: 'Reply' }).value, 'Customer reply draft');
  click('Internal note');
  assert.equal(screen.getByRole('textbox', { name: 'Internal note' }).value, 'Private note draft');
});

test('saved replies insert text into the composer', () => {
  openInbox();
  click('Saved replies');
  click('Could you share your order number so I can look into this?');
  assert.match(screen.getByRole('textbox', { name: 'Reply' }).value, /order number/);
});

test('editing a profile persists its display name and initials', () => {
  const inbox = openInbox();
  click('Profile settings');
  change(screen.getByRole('textbox', { name: 'Display name' }), '  Avery   Morgan ');
  change(screen.getByRole('textbox', { name: /initials/i }), 'av');
  click(/save profile|save changes/i);
  assert.ok(!screen.queryByRole('dialog'), 'the settings dialog closes');
  inbox.unmount();
  openInbox();
  assert.match(
    screen.getByRole('button', { name: 'Profile settings' }).textContent,
    /AVAvery Morgan/,
  );
});

test('dark appearance is applied and remembered', () => {
  const inbox = openInbox();
  click('Profile settings');
  fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
  assert.equal(document.documentElement.dataset.theme, 'dark');
  inbox.unmount();
  openInbox();
  assert.equal(document.documentElement.dataset.theme, 'dark');
});

test('assigning a teammate creates an unread notification that opens the conversation', async () => {
  openInbox();
  change(screen.getByRole('combobox', { name: /assign/i }), 'sam');
  click('Notifications');
  change(screen.getByRole('combobox', { name: 'Preview as teammate' }), 'sam');
  const dialog = within(screen.getByRole('dialog', { name: 'Notifications' }));
  await act(async () => {
    click(/Maya Chen/, dialog);
  });
  assert.ok(!screen.queryByRole('dialog'), 'the notifications dialog closes');
  assert.ok(screen.getByRole('heading', { name: 'Maya Chen', level: 2 }));
  click('Notifications');
  const notice = within(screen.getByRole('dialog')).getByRole('button', { name: /Maya Chen/ });
  assert.ok(!notice.querySelector('[aria-label="Unread"]'));
});

test('adding a demo channel creates a sample conversation', () => {
  openInbox();
  click('Manage channels');
  click('Add a custom channel');
  change(screen.getByRole('textbox', { name: 'Channel name' }), 'Online store');
  click('Add channel', within(screen.getByRole('dialog')));
  assert.deepEqual(conversationNames(), ['Taylor Brooks']);
  assert.equal(
    screen.getByRole('button', { name: 'Online store' }).getAttribute('aria-current'),
    'page',
  );
});

test('live mode replaces sample data and shows manual sync', async () => {
  stubBootstrap({
    mode: 'live',
    viewer: 'sam',
    channels: [],
    threads: [],
    ready: [],
    notifications: [],
    pushKey: null,
  });
  await act(async () => {
    openInbox();
  });
  assert.ok(screen.getByRole('button', { name: 'Sync channels' }));
  assert.deepEqual(conversationNames(), []);
  assert.match(screen.getByRole('button', { name: 'Profile settings' }).textContent, /Sam Rivera/);
});

test('adding and removing a conversation tag updates the details panel', () => {
  openInbox();
  click('Add tag');
  change(screen.getByRole('textbox', { name: 'Tag name' }), 'Urgent');
  click('Add tag', within(screen.getByRole('dialog')));
  click('Remove tag Urgent');
  assert.ok(!screen.queryByRole('button', { name: 'Remove tag Urgent' }));
});

test('adding a duplicate channel shows an error without changing the inbox', () => {
  openInbox();
  click('Manage channels');
  click('Add a custom channel');
  change(screen.getByRole('textbox', { name: 'Channel name' }), 'instagram');
  click('Add channel', within(screen.getByRole('dialog')));
  assert.ok(screen.getByText('This channel already exists.'));
  assert.deepEqual(conversationNames().slice(0, 2), ['Maya Chen', 'James Wilson']);
});

test('opening a conversation and navigating back changes the mobile view', () => {
  const { container } = openInbox();
  const shell = container.querySelector('.shell');
  assert.equal(shell.classList.contains('mobile-thread'), false);
  click(/James Wilson.*shipping/is);
  assert.equal(shell.classList.contains('mobile-thread'), true);
  click('Back to conversations');
  assert.equal(shell.classList.contains('mobile-thread'), false);
});
