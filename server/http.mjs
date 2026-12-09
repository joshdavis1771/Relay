import { readFileSync } from 'node:fs';

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/relay-logo.png', ['relay-logo.png', 'image/png']],
  ['/relay-logo-dark.png', ['relay-logo-dark.png', 'image/png']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
  ['/relay-icon-192.png', ['relay-icon-192.png', 'image/png']],
  ['/relay-icon-512.png', ['relay-icon-512.png', 'image/png']],
  ['/push-worker.js', ['push-worker.js', 'text/javascript']],
]);
export function respond(response, status, body, type = 'application/json') {
  response.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  });
  response.end(type === 'application/json' ? JSON.stringify(body) : body);
}
export const fail = (response, status, error) => respond(response, status, { error });

export async function readBody(request, max = 1048576) {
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
export async function readJson(request) {
  const parsed = JSON.parse(await readBody(request));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new SyntaxError('Invalid body.');
  return parsed;
}

export function serveFrontend(request, response, path) {
  const bundle = /^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.exec(path);
  const file =
    files.get(path) ||
    (bundle && [path.slice(1), bundle[1] === 'css' ? 'text/css' : 'text/javascript']);
  if (file && request.method === 'GET') {
    const [name, type] = file;
    respond(
      response,
      200,
      readFileSync(new URL('../dist/' + name, import.meta.url)),
      type === 'image/png' ? type : type + '; charset=utf-8',
    );
    return true;
  }
  return false;
}
