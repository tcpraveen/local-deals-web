'use client';

import { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';

const VAPID_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
  process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY ||
  'BMmrbL6sJbly68Xt3Dm2xw2ylc1fwuH5nG3yarFMIrYUtlDr6D68pHGVy8CD7hkmDoNHtoG0jjeVWnsahUas6ck';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const cleanValue = base64String.trim();
  if (!cleanValue || !/^[A-Za-z0-9_-]+={0,2}$/.test(cleanValue)) {
    throw new Error('Invalid VAPID public key encoding.');
  }
  const unpaddedValue = cleanValue.replace(/=+$/, '');
  const paddingLength = (4 - (unpaddedValue.length % 4)) % 4;
  if (
    unpaddedValue.length % 4 === 1 ||
    (cleanValue.endsWith('=') &&
      (cleanValue.length % 4 !== 0 || cleanValue.length - unpaddedValue.length !== paddingLength))
  ) {
    throw new Error('Invalid VAPID public key encoding.');
  }
  const padding = '='.repeat(paddingLength);
  const base64 = (unpaddedValue + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  if (rawData.length !== 65 || rawData.charCodeAt(0) !== 4) {
    throw new Error('Invalid VAPID public key.');
  }
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let index = 0; index < rawData.length; index += 1) {
    outputArray[index] = rawData.charCodeAt(index);
  }
  return outputArray;
}

async function subscribeUser(
  registration: ServiceWorkerRegistration
): Promise<PushSubscription | null> {
  if (!VAPID_PUBLIC_KEY) {
    console.warn('VAPID public key is missing.');
    return null;
  }

  const convertedKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: convertedKey,
  });
}

async function getDeviceId(): Promise<string> {
  const key = 'ldh_push_device_id';
  const existing = localStorage.getItem(key);
  if (existing) return existing;

  const id = crypto.randomUUID();
  localStorage.setItem(key, id);
  return id;
}

async function saveSubscription(subscription: PushSubscription): Promise<void> {
  const subscriptionJson = subscription.toJSON();
  const response = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      device_id: await getDeviceId(),
      subscription: subscriptionJson,
    }),
  });
  if (!response.ok) {
    const result: unknown = await response.json().catch(() => null);
    const message =
      typeof result === 'object' &&
      result !== null &&
      'error' in result &&
      typeof result.error === 'string'
        ? result.error
        : 'Unable to save your notification subscription.';
    throw new Error(message);
  }
}

export default function PushNotificationManager() {
  const [dismissed, setDismissed] = useState(false);
  const [checking, setChecking] = useState(true);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');

  useEffect(() => {
    let active = true;
    const inspectSubscription = async () => {
      if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
        await Promise.resolve();
        if (active) {
          setPermission('unsupported');
          setChecking(false);
        }
        return;
      }

      try {
        const registration = await navigator.serviceWorker.register('/sw.js');
        const subscription = await registration.pushManager.getSubscription();
        if (active) {
          setPermission(Notification.permission);
          setSubscribed(Boolean(subscription));
        }
      } catch (subscriptionError: unknown) {
        console.error('Unable to inspect push notification subscription:', subscriptionError);
        if (active) setError('Unable to check notification settings on this device.');
      } finally {
        if (active) setChecking(false);
      }
    };
    void inspectSubscription();

    return () => {
      active = false;
    };
  }, []);

  if (checking || dismissed || permission === 'unsupported') {
    return null;
  }

  const notificationsBlocked = permission === 'denied';

  const enableNotifications = async () => {
    if (notificationsBlocked) return;
    setBusy(true);
    setError('');
    try {
      const registration = await navigator.serviceWorker.register('/sw.js');
      const nextPermission = permission === 'granted'
        ? permission
        : await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== 'granted') {
        if (nextPermission === 'denied') {
          setError('Notifications are blocked in your browser settings.');
        } else {
          setError('Allow notifications in the browser prompt to enable deal alerts.');
        }
        return;
      }

      const subscription = await registration.pushManager.getSubscription() ||
        await subscribeUser(registration);
      if (!subscription) {
        setError('Notifications could not be enabled on this device.');
        return;
      }
      await saveSubscription(subscription);
      setSubscribed(true);
    } catch (subscriptionError: unknown) {
      console.error('Unable to enable push notifications:', subscriptionError);
      setError('Notifications could not be enabled on this device.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Deal notifications"
      className="mx-auto mt-3 flex min-w-0 max-w-5xl flex-col gap-3 overflow-visible rounded-2xl border border-blue-500/30 bg-blue-950/40 p-3 sm:mt-4 sm:flex-row sm:items-center sm:justify-between sm:p-4"
    >
      <div className="flex min-w-0 items-start gap-3">
        <Bell className="mt-0.5 h-4 w-4 shrink-0 text-blue-300 sm:h-5 sm:w-5" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-bold leading-5 text-white sm:text-sm">
            {notificationsBlocked
              ? 'Notifications are blocked'
              : subscribed
                ? 'Deal alerts are enabled'
                : 'Get local flash-deal alerts'}
          </h2>
          <p className="mt-0.5 break-words text-[11px] leading-5 text-slate-300 sm:mt-1 sm:text-xs">
            {notificationsBlocked
              ? 'Allow notifications in your browser settings to receive local offers.'
              : 'Be notified when nearby merchants share a limited-time offer.'}
          </p>
          {error && <p role="alert" className="mt-2 break-words text-xs leading-5 text-rose-300">{error}</p>}
        </div>
      </div>
      <div className="flex w-full min-w-0 shrink-0 items-center gap-2 pl-7 sm:w-auto sm:pl-0">
        <button
          type="button"
          onClick={() => void enableNotifications()}
          disabled={busy || notificationsBlocked}
          className="min-h-11 min-w-0 flex-1 whitespace-normal rounded-xl bg-blue-600 px-3 py-2.5 text-xs font-bold leading-4 text-white transition hover:bg-blue-500 disabled:opacity-60 sm:flex-none sm:px-4"
        >
          {busy ? 'Enabling...' : notificationsBlocked ? 'Blocked in browser settings' : subscribed ? 'Sync this device' : 'Enable alerts'}
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss deal alert prompt"
          className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
