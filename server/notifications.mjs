import { pushAssignment, pushEndpoint, pushKey, validPushSubscription } from '../push.mjs';
import { hash } from './config.mjs';
import { fail, readJson, respond } from './http.mjs';

const maxDevicesPerMember = 10;

export function createNotificationService({ data, persist, publicOrigin }) {
  const enabledPushKey = publicOrigin?.startsWith('https://') ? pushKey : null;

  async function deliverAssignmentPush(assignee, notificationId) {
    if (!enabledPushKey) return;
    const devices = Object.entries(data.pushSubscriptions).filter(
      ([, device]) => device.member === assignee,
    );
    await Promise.all(
      devices.map(async ([key, device]) => {
        try {
          await pushAssignment(device.subscription, notificationId);
        } catch (error) {
          if ([404, 410].includes(error.statusCode) && data.pushSubscriptions[key] === device) {
            delete data.pushSubscriptions[key];
            await persist();
          } else {
            console.error('Relay push delivery:', error.statusCode || error.code || error.name);
          }
        }
      }),
    );
  }

  async function updatePushSubscription(request, response, viewer, action) {
    if (!enabledPushKey) return fail(response, 409, 'Phone notifications are unavailable.');
    const body = await readJson(request);
    const subscription = action === 'subscribe' ? validPushSubscription(body) : null;
    const endpoint = action === 'subscribe' ? subscription?.endpoint : pushEndpoint(body?.endpoint);
    if (!endpoint) return fail(response, 400, 'Invalid push subscription.');
    const key = hash(endpoint).toString('hex');
    const previous = data.pushSubscriptions[key];
    if (action === 'status')
      return respond(response, 200, { enabled: previous?.member === viewer });
    if (action === 'unsubscribe') {
      if (previous?.member !== viewer) return respond(response, 200, { ok: true });
      delete data.pushSubscriptions[key];
    } else {
      const owned = Object.values(data.pushSubscriptions).filter(
        (device) => device.member === viewer,
      );
      if (previous?.member !== viewer && owned.length >= maxDevicesPerMember)
        return fail(response, 409, 'Remove a registered device before adding another.');
      data.pushSubscriptions[key] = { member: viewer, subscription };
    }
    try {
      await persist();
    } catch (error) {
      if (previous) data.pushSubscriptions[key] = previous;
      else delete data.pushSubscriptions[key];
      throw error;
    }
    return respond(response, 200, { ok: true });
  }

  async function readAssignmentNotification(request, response, viewer) {
    const { id } = await readJson(request);
    const notification = data.notifications[viewer]?.find((item) => item.id === id);
    if (!notification) return fail(response, 404, 'Notification not found.');
    if (!notification.read) {
      notification.read = true;
      try {
        await persist();
      } catch (error) {
        notification.read = false;
        throw error;
      }
    }
    return respond(response, 200, { notifications: data.notifications[viewer] });
  }

  return {
    pushKey: enabledPushKey,
    deliverAssignmentPush,
    updatePushSubscription,
    readAssignmentNotification,
  };
}
