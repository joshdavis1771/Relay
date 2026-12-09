import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migration = readFileSync(
  new URL('../supabase/migrations/20261206000000_relay_workspace.sql', import.meta.url),
  'utf8',
);

test('the workspace migration preserves assignments, rejects stale writes and restricts client access', async () => {
  const db = new PGlite();
  try {
    await db.exec(
      'create role anon; create role authenticated; create role service_role bypassrls;',
    );
    await db.exec(migration);
    const load = async () =>
      (await db.query('select public.relay_load() as workspace')).rows[0].workspace;
    const save = (revision, snapshot) =>
      db.query('select public.relay_save($1, $2::jsonb)', [revision, JSON.stringify(snapshot)]);
    const initial = await load();
    assert.deepEqual(initial, {
      revision: 0,
      data: { threads: {}, attempts: {}, notifications: {}, pushSubscriptions: {} },
    });
    const snapshot = {
      threads: { conversation: { id: 'conversation', assignee: 'sam' } },
      attempts: { delivery: 'pending' },
      notifications: {
        sam: [
          {
            id: 'f1cb600d-09e9-4f6a-9d27-6f3f76b4ce20',
            threadId: 'conversation',
            created: 42,
            read: false,
          },
        ],
      },
      pushSubscriptions: { device: { member: 'sam', subscription: { endpoint: 'example' } } },
    };
    await save(0, snapshot);
    assert.deepEqual(await load(), { revision: 1, data: snapshot });
    await assert.rejects(save(0, initial.data), /workspace changed/);

    snapshot.notifications.sam[0].read = true;
    snapshot.attempts.delivery = 'sent';
    delete snapshot.pushSubscriptions.device;
    await save(1, snapshot);
    assert.deepEqual(await load(), { revision: 2, data: snapshot });

    await db.exec('set role anon');
    await assert.rejects(load(), /permission denied/);
    await assert.rejects(db.query('select * from public.relay_push_devices'), /permission denied/);
    await db.exec('reset role; set role service_role');
    assert.equal((await load()).revision, 2);
  } finally {
    await db.close();
  }
});

describe('database snapshot transactions', () => {
  let db;

  before(async () => {
    db = await PGlite.create();
    await db.exec(
      'create role anon; create role authenticated; create role service_role bypassrls;',
    );
    await db.exec(migration);
  });
  after(() => db?.close());

  const load = async () =>
    (await db.query('select public.relay_load() as workspace')).rows[0].workspace;
  const save = (revision, snapshot) =>
    db.query('select public.relay_save($1, $2::jsonb)', [revision, JSON.stringify(snapshot)]);

  test('stores an empty workspace at revision zero after applying the migration', async () => {
    assert.deepEqual(await load(), { revision: 0, data: emptyWorkspace() });
  });

  test('rolls back the revision and conversation changes when a later table rejects a write', async () => {
    const original = await load();
    const snapshot = {
      ...emptyWorkspace(),
      threads: { conversation: { id: 'conversation', assignee: 'sam' } },
      attempts: { reply: 'invalid-status' },
    };
    await assert.rejects(save(original.revision, snapshot), { code: '23514' });
    assert.deepEqual(await load(), original);
  });

  test('restores notifications in descending creation time for each teammate', async () => {
    const initial = await load();
    const older = {
      id: 'f1cb600d-09e9-4f6a-9d27-6f3f76b4ce20',
      threadId: 'a',
      created: 100,
      read: false,
    };
    const newer = {
      id: 'f1cb600d-09e9-4f6a-9d27-6f3f76b4ce21',
      threadId: 'b',
      created: 200,
      read: true,
    };
    const jordan = {
      id: 'f1cb600d-09e9-4f6a-9d27-6f3f76b4ce22',
      threadId: 'c',
      created: 150,
      read: false,
    };
    await save(initial.revision, {
      ...emptyWorkspace(),
      notifications: { sam: [older, newer], jordan: [jordan] },
    });
    assert.deepEqual((await load()).data.notifications, { sam: [newer, older], jordan: [jordan] });
  });

  test('removes records missing from the next workspace snapshot', async () => {
    const initial = await load();
    const snapshot = {
      threads: { conversation: { id: 'conversation' } },
      attempts: { delivery: 'pending' },
      notifications: {
        sam: [
          {
            id: 'f1cb600d-09e9-4f6a-9d27-6f3f76b4ce20',
            threadId: 'conversation',
            created: 100,
            read: false,
          },
        ],
      },
      pushSubscriptions: { device: { member: 'sam', subscription: { endpoint: 'example' } } },
    };
    await save(initial.revision, snapshot);
    await save(initial.revision + 1, emptyWorkspace());
    assert.deepEqual(await load(), { revision: initial.revision + 2, data: emptyWorkspace() });
  });

  test('prevents authenticated clients from reading tables or writing snapshots', async () => {
    await db.exec('set role authenticated');
    try {
      await assert.rejects(db.query('select * from public.relay_assignment_notices'), {
        code: '42501',
      });
      await assert.rejects(save(0, emptyWorkspace()), { code: '42501' });
    } finally {
      await db.exec('reset role');
    }
  });
});

function emptyWorkspace() {
  return { threads: {}, attempts: {}, notifications: {}, pushSubscriptions: {} };
}
