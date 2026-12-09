import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openStorage } from '../storage.mjs';

const settings = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'RELAY_IMPORT_FILE'];

function environment(t, values = {}) {
  const original = Object.fromEntries(settings.map((key) => [key, process.env[key]]));
  for (const key of settings) delete process.env[key];
  Object.assign(process.env, values);
  t.after(() => {
    for (const key of settings) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });
}

async function workspaceFile(t) {
  const directory = await mkdtemp(join(tmpdir(), 'relay-storage-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return join(directory, 'workspace.json');
}

function mockDatabase(
  t,
  {
    revision = 0,
    data = {},
    save = ({ expected_revision }) => Response.json(expected_revision + 1),
    options = {},
  } = {},
) {
  environment(t, {
    SUPABASE_URL: 'https://relay-test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
    ...options,
  });
  return t.mock.method(globalThis, 'fetch', async (url, request) => {
    const path = new URL(url).pathname;
    if (path === '/rest/v1/rpc/relay_load') return Response.json({ revision, data });
    if (path === '/rest/v1/rpc/relay_save') return save(JSON.parse(request.body));
    throw new Error('Unexpected storage request');
  });
}

test('uses an empty local workspace when no file exists', async (t) => {
  environment(t);
  const storage = await openStorage(await workspaceFile(t));
  assert.equal(storage.available(), true);
  assert.deepEqual(storage.data, {
    threads: {},
    attempts: {},
    notifications: {},
    pushSubscriptions: {},
  });
});

test('reopens a persisted local workspace with the same conversations and notices', async (t) => {
  environment(t);
  const path = await workspaceFile(t);
  const storage = await openStorage(path);
  storage.data.threads.example = { assignee: 'sam' };
  storage.data.notifications.sam = [{ id: 'notice', read: false }];
  await storage.persist(storage.data);
  assert.deepEqual((await openStorage(path)).data, storage.data);
  await assert.rejects(readFile(path + '.tmp'), { code: 'ENOENT' });
});

test('fills in missing fields when reading a legacy local workspace', async (t) => {
  environment(t);
  const path = await workspaceFile(t);
  await writeFile(path, JSON.stringify({ threads: { legacy: { id: 'legacy' } } }));
  assert.deepEqual((await openStorage(path)).data, {
    threads: { legacy: { id: 'legacy' } },
    attempts: {},
    notifications: {},
    pushSubscriptions: {},
  });
});

test('reports incomplete Supabase credentials', async (t) => {
  environment(t, { SUPABASE_URL: 'https://relay-test.supabase.co' });
  await assert.rejects(
    openStorage(await workspaceFile(t)),
    /Set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY/,
  );
});

test('queues database saves with the revision and snapshot from each write', async (t) => {
  const snapshots = [];
  mockDatabase(t, {
    revision: 4,
    data: { threads: { example: { assignee: '' } } },
    save: (payload) => {
      snapshots.push(payload);
      return Response.json(payload.expected_revision + 1);
    },
  });
  const store = await openStorage(await workspaceFile(t));
  store.data.threads.example.assignee = 'sam';
  const first = store.persist(store.data);
  store.data.threads.example.assignee = 'jordan';
  const second = store.persist(store.data);
  await Promise.all([first, second]);
  assert.deepEqual(
    snapshots.map(({ expected_revision }) => expected_revision),
    [4, 5],
  );
  assert.deepEqual(
    snapshots.map(({ snapshot }) => snapshot.threads.example.assignee),
    ['sam', 'jordan'],
  );
  assert.equal(store.available(), true);
});

test('stops database writes after an unconfirmed save', async (t) => {
  const fetch = mockDatabase(t, {
    save: () => Response.json({ code: '40001', message: 'stale revision' }, { status: 409 }),
  });
  const store = await openStorage(await workspaceFile(t));
  await assert.rejects(store.persist(store.data), /could not confirm a database write/);
  assert.equal(store.available(), false);
  await assert.rejects(store.persist(store.data), /storage is unavailable/);
  assert.equal(fetch.mock.callCount(), 2);
});

test('imports a legacy file into an empty Supabase workspace without changing the file', async (t) => {
  const fetch = mockDatabase(t, { options: { RELAY_IMPORT_FILE: '1' } });
  const path = await workspaceFile(t);
  const legacy = JSON.stringify({ threads: { legacy: { id: 'legacy' } } });
  await writeFile(path, legacy);
  const store = await openStorage(path);
  assert.equal(store.data.threads.legacy.id, 'legacy');
  const [, request] = fetch.mock.calls[1].arguments;
  const { snapshot } = JSON.parse(request.body);
  assert.equal(snapshot.threads.legacy.id, 'legacy');
  assert.equal(await readFile(path, 'utf8'), legacy);
});

test('keeps existing database data when the legacy import flag is enabled', async (t) => {
  const fetch = mockDatabase(t, {
    revision: 3,
    data: { threads: { cloud: { id: 'cloud' } } },
    options: { RELAY_IMPORT_FILE: '1' },
  });
  const path = await workspaceFile(t);
  await writeFile(path, JSON.stringify({ threads: { legacy: {} } }));
  const store = await openStorage(path);
  assert.deepEqual(store.data.threads, { cloud: { id: 'cloud' } });
  assert.equal(fetch.mock.callCount(), 1);
});
