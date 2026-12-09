import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readyChannels } from '../providers.mjs';
import { team } from '../shared/data.mjs';

const env = process.env;
const host = env.HOST || '127.0.0.1';
const port = Number(env.PORT || 3000);
const password = env.RELAY_PASSWORD || '';
const username = env.RELAY_USER || 'relay';
const live = env.RELAY_LIVE === '1' || readyChannels.length > 0;
const publicOrigin = env.RELAY_ORIGIN ? new URL(env.RELAY_ORIGIN).origin : null;
const teamById = new Map(team.map((member) => [member.id, member]));
const teamPasswords = JSON.parse(env.RELAY_TEAM_PASSWORDS || '{}');
if (
  !teamPasswords ||
  typeof teamPasswords !== 'object' ||
  Array.isArray(teamPasswords) ||
  Object.entries(teamPasswords).some(
    ([id, secret]) => !teamById.has(id) || typeof secret !== 'string' || !secret.trim(),
  ) ||
  (password && username !== team[0].id && Object.hasOwn(teamPasswords, username))
) {
  throw new Error(
    'RELAY_TEAM_PASSWORDS must map team member IDs to passwords. Use a distinct username for the workspace login.',
  );
}
const hasLogin = Boolean(password || Object.keys(teamPasswords).length);
if (
  !['localhost', '127.0.0.1', '::1'].includes(host) &&
  (!hasLogin || !publicOrigin?.startsWith('https://'))
) {
  throw new Error(
    'Public binding requires a Relay login and an HTTPS RELAY_ORIGIN behind a TLS proxy.',
  );
}
if (live && publicOrigin && !hasLogin)
  throw new Error('Configure a Relay login before publishing the live workspace.');
const dataPath = env.RELAY_DATA || fileURLToPath(new URL('../relay-data.json', import.meta.url));

const hash = (value) =>
  createHash('sha256')
    .update(String(value || ''))
    .digest();
const equal = (value, expected) =>
  Boolean(expected && timingSafeEqual(hash(value), hash(expected)));

const teamLogins = Object.entries(teamPasswords).map(([id, secret]) => [
  id,
  'Basic ' + Buffer.from(id + ':' + secret).toString('base64'),
]);
if (password)
  teamLogins.push([
    team[0].id,
    'Basic ' + Buffer.from(username + ':' + password).toString('base64'),
  ]);

function authenticatedMember(request) {
  if (!teamLogins.length) return team[0].id;
  return teamLogins.find(([, credentials]) =>
    equal(request.headers.authorization, credentials),
  )?.[0];
}
function allowedOrigin(request) {
  const origin = publicOrigin || 'http://' + request.headers.host;
  return (
    request.headers['sec-fetch-site'] !== 'cross-site' &&
    (!request.headers.origin || request.headers.origin === origin)
  );
}

export const serverConfig = { host, port, live, publicOrigin, dataPath };
export { allowedOrigin, authenticatedMember, equal as secretsMatch, hash, teamById };
