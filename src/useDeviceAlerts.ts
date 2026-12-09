import { useEffect, useState } from 'react';
import { api, errorText } from './lib/api';

export function useDeviceAlerts(
  key: string | null,
  viewer: string,
  notify: (value: string) => void,
) {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let canceled = false;
    setRegistration(undefined);
    setEnabled(false);
    setStatus('');
    if (!key) return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setStatus(
        'Device alerts need a supported browser. On iPhone, open Relay from your Home Screen.',
      );
      return;
    }
    void (async () => {
      try {
        await navigator.serviceWorker.register('./push-worker.js');
        const worker = await navigator.serviceWorker.ready;
        const subscription = await worker.pushManager.getSubscription();
        const result =
          subscription &&
          (await api<{ enabled: boolean }>('push/status', 'POST', {
            endpoint: subscription.endpoint,
          }));
        if (!canceled) {
          setRegistration(worker);
          setEnabled(Boolean(result && result.enabled));
        }
      } catch {
        if (!canceled) setStatus('Device alerts could not be prepared in this browser.');
      }
    })();
    return () => {
      canceled = true;
    };
  }, [key, viewer]);

  async function toggle() {
    if (!registration || !key || pending) return;
    setPending(true);
    setStatus('');
    try {
      if (enabled) {
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          await api('push', 'DELETE', { endpoint: subscription.endpoint });
          setEnabled(false);
          await subscription.unsubscribe();
        }
        setEnabled(false);
        notify('Device alerts turned off.');
      } else {
        const bytes = Uint8Array.from(
          atob(key.replace(/-/g, '+').replace(/_/g, '/')),
          (character) => character.charCodeAt(0),
        );
        const subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: bytes,
        });
        await api('push', 'POST', subscription.toJSON());
        setEnabled(true);
        notify('Device alerts enabled.');
      }
    } catch (error) {
      setStatus(
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Allow notifications in your device settings, then try again.'
          : errorText(error),
      );
    } finally {
      setPending(false);
    }
  }
  return { registration, enabled, status, pending, toggle };
}
