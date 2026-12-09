import { createServer } from 'node:http';
import { builtInChannels } from './shared/data.mjs';
import { extraChannels, hasGmail, readyChannels } from './providers.mjs';
import { allowedOrigin, authenticatedMember, serverConfig } from './server/config.mjs';
import { createConversationService, publicThread } from './server/conversations.mjs';
import { fail, respond, serveFrontend } from './server/http.mjs';
import { createNotificationService } from './server/notifications.mjs';
import { handleWebhook } from './server/webhooks.mjs';
import { openStorage } from './storage.mjs';

const { host, port, live, publicOrigin, dataPath } = serverConfig;
const store = await openStorage(dataPath);
const data = store.data;
const persist = () => store.persist(data);
const notifications = createNotificationService({ data, persist, publicOrigin });
const { readAssignmentNotification, updatePushSubscription } = notifications;
const { record, syncGmail, updateMetadata, submitMessage } = createConversationService({
  data,
  persist,
  deliverAssignmentPush: notifications.deliverAssignmentPush,
  timeZone: process.env.RELAY_TIMEZONE || 'Pacific/Auckland',
});

function bootstrap(viewer) {
  return {
    mode: live ? 'live' : 'demo',
    viewer,
    notifications: data.notifications[viewer] ?? [],
    pushKey: notifications.pushKey,
    threads: Object.values(data.threads).map(publicThread),
    ready: readyChannels,
    channels: Object.entries(extraChannels)
      .filter(([id]) => !builtInChannels.some((item) => item.id === id))
      .map(([id, option]) => ({ id, name: option.name, icon: 'chat' })),
  };
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    const path = url.pathname;
    if (!store.available()) return fail(response, 503, 'Relay storage is unavailable.');
    if (path.startsWith('/webhooks/'))
      return await handleWebhook(request, response, url, { record, persist });
    const viewer = authenticatedMember(request);
    if (!viewer) {
      response.setHeader('WWW-Authenticate', 'Basic realm="Relay", charset="UTF-8"');
      return fail(response, 401, 'Authentication required.');
    }
    if (serveFrontend(request, response, path)) return;
    if (path === '/api/bootstrap' && request.method === 'GET')
      return respond(response, 200, bootstrap(viewer));
    if (!path.startsWith('/api/') || !live) return fail(response, 404, 'Page not found.');
    if (!allowedOrigin(request)) return fail(response, 403, 'Cross-site request blocked.');
    if (path === '/api/notifications/read' && request.method === 'POST')
      return await readAssignmentNotification(request, response, viewer);
    if (path === '/api/push/status' && request.method === 'POST')
      return await updatePushSubscription(request, response, viewer, 'status');
    if (path === '/api/push' && ['POST', 'DELETE'].includes(request.method)) {
      return await updatePushSubscription(
        request,
        response,
        viewer,
        request.method === 'DELETE' ? 'unsubscribe' : 'subscribe',
      );
    }
    if (path === '/api/sync' && request.method === 'POST') {
      try {
        await syncGmail();
      } catch (error) {
        return fail(response, 502, error.message);
      }
      return respond(response, 200, { ok: true });
    }
    const route = /^\/api\/threads\/([a-f0-9]{32})(\/messages)?$/.exec(path);
    const thread = route && data.threads[route[1]];
    if (!thread) return fail(response, 404, 'Conversation not found.');
    if (!route[2] && request.method === 'PATCH')
      return await updateMetadata(request, response, thread);
    if (route[2] && request.method === 'POST')
      return await submitMessage(request, response, thread, viewer);
    return fail(response, 405, 'Method not allowed.');
  } catch (error) {
    if (error instanceof SyntaxError) return fail(response, 400, 'Invalid JSON.');
    if (error.status === 413) return fail(response, 413, error.message);
    console.error('Relay request failed:', error.code || error.name);
    if (!response.headersSent)
      return fail(response, 500, 'The inbox could not complete the request.');
    response.end();
  }
});

server.listen(port, host, () => {
  console.log(
    'Relay available at http://' +
      (host.includes(':') ? '[' + host + ']' : host) +
      ':' +
      server.address().port,
  );
  if (hasGmail) {
    const backgroundSync = () => {
      syncGmail().catch((error) => console.error('Gmail sync:', error.message));
    };
    backgroundSync();
    setInterval(backgroundSync, 60_000).unref();
  }
});
