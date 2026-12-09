import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const defaults = () => ({ threads: {}, attempts: {}, notifications: {}, pushSubscriptions: {} });

export async function openStorage(file) {
  const readLocal = () =>
    existsSync(file) ? { ...defaults(), ...JSON.parse(readFileSync(file, 'utf8')) } : defaults();
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RELAY_IMPORT_FILE } = process.env;
  if (Boolean(SUPABASE_URL) !== Boolean(SUPABASE_SERVICE_ROLE_KEY)) {
    throw new Error('Set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }
  if (!SUPABASE_URL) {
    return {
      data: readLocal(),
      available: () => true,
      async persist(data) {
        writeFileSync(file + '.tmp', JSON.stringify(data), { mode: 0o600 });
        renameSync(file + '.tmp', file);
      },
    };
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(10000) }),
    },
  });
  const initial = await supabase.rpc('relay_load');
  if (initial.error || !initial.data?.data) {
    throw new Error(
      'Could not load the Relay workspace from Supabase. Apply the SQL migration and check server credentials.',
    );
  }

  let revision = initial.data.revision;
  let stopped = false;
  let writes = Promise.resolve();
  const store = {
    data: { ...defaults(), ...initial.data.data },
    available: () => !stopped,
    persist(data) {
      // Capture this write before the caller changes the in-memory workspace again.
      const snapshot = JSON.parse(JSON.stringify(data));
      const write = writes.then(async () => {
        if (stopped) throw new Error('Relay storage is unavailable.');
        const result = await supabase.rpc('relay_save', { expected_revision: revision, snapshot });
        if (result.error || !Number.isSafeInteger(result.data)) {
          // The database may have committed the write. Restart to load its confirmed revision.
          stopped = true;
          throw new Error(
            'Relay could not confirm a database write. Restart the server after checking Supabase.',
          );
        }
        revision = result.data;
      });
      writes = write.catch(() => {});
      return write;
    },
  };

  if (RELAY_IMPORT_FILE === '1' && revision === 0 && existsSync(file)) {
    store.data = readLocal();
    await store.persist(store.data);
  }
  return store;
}
