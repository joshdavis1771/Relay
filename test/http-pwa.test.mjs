import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { readBody, readJson, respond } from '../server/http.mjs';

const publicDir = new URL('../public/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', publicDir), 'utf8'));

test('HTTP request bodies are assembled across chunks', async () => {
  const body = Readable.from([Buffer.from('{"ok":'), Buffer.from('true}')]);
  assert.deepEqual(await readJson(body), { ok: true });
});

test('HTTP body size limits return the request-too-large status', async () => {
  const request = Readable.from([Buffer.from('aaaa'), Buffer.from('bbbb')]);
  await assert.rejects(readBody(request, 6), { status: 413, message: 'Request is too large.' });
});

test('JSON responses include the expected cache and content protections', (t) => {
  const writeHead = t.mock.fn();
  const end = t.mock.fn();
  respond({ writeHead, end }, 200, { ok: true });
  const [status, headers] = writeHead.mock.calls[0].arguments;
  assert.equal(status, 200);
  assert.equal(headers['Content-Type'], 'application/json');
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(end.mock.calls[0].arguments[0], '{"ok":true}');
});

test('the mobile manifest opens in standalone mode and stays inside the app scope', () => {
  const manifestUrl = 'https://relay.example/app/manifest.webmanifest';
  const scope = new URL(manifest.scope, manifestUrl);
  const start = new URL(manifest.start_url, manifestUrl);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.short_name, 'Relay');
  assert.equal(scope.href, 'https://relay.example/app/');
  assert.ok(start.href.startsWith(scope.href));
});

for (const size of [192, 512]) {
  test('the mobile manifest declares a valid ' + size + 'px PNG icon', async () => {
    const icon = manifest.icons.find(({ sizes }) => sizes === size + 'x' + size);
    assert.equal(icon.type, 'image/png');
    const file = await readFile(new URL(icon.src, publicDir));
    assert.equal(file.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(file.subarray(12, 16).toString(), 'IHDR');
    assert.equal(file.readUInt32BE(16), size);
    assert.equal(file.readUInt32BE(20), size);
  });
}
