import { api } from './api.js';

const devices = '/api/owner/booking/notifications/devices';
/** Until when the banner stays hidden here: a time, or "off" after the owner turned this device off. */
const bannerKey = 'ruhmaya:push-banner';
const week = 7 * 24 * 60 * 60 * 1000;

/** `off` can be turned on. `hidden` means push can't work here and there is nothing useful to say about it. */
export type PushState = 'checking' | 'hidden' | 'ios-tab' | 'blocked' | 'off' | 'on';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function isIosTab() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && !window.matchMedia('(display-mode: standalone)').matches;
}

async function currentSubscription() {
  if (!supported()) return null;
  return await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription() ?? null;
}

function usesKey(subscription: PushSubscription, publicKey: string) {
  const key = subscription.options.applicationServerKey;
  return !!key && btoa(String.fromCharCode(...new Uint8Array(key))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') === publicKey;
}

function register(subscription: PushSubscription, signal?: AbortSignal) {
  const { endpoint, keys } = subscription.toJSON();
  return api(devices, { method: 'PUT', body: { endpoint, keys }, signal });
}

export async function readPushState(publicKey: string | null): Promise<PushState> {
  if (!publicKey) return 'hidden';
  if (!supported()) return isIosTab() ? 'ios-tab' : 'hidden';
  if (Notification.permission === 'denied') return 'blocked';
  const subscription = Notification.permission === 'granted' ? await currentSubscription() : null;
  return subscription && usesKey(subscription, publicKey) ? 'on' : 'off';
}

/** Tells the server that this device is still in use, and registers it again after a password change. */
export async function refreshDevice(signal?: AbortSignal) {
  const subscription = await currentSubscription();
  if (subscription) await register(subscription, signal);
}

/** Call directly from a click: Firefox and Safari refuse to ask otherwise. */
export async function turnOnPush(publicKey: string, signal: AbortSignal) {
  if (await Notification.requestPermission() !== 'granted') return;
  await navigator.serviceWorker.register('/owner-sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  // A subscription made with an earlier key can't be reused.
  await (await pushManager.getSubscription())?.unsubscribe();
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  try {
    await register(subscription, signal);
  } catch (error) {
    await subscription.unsubscribe().catch(() => false);
    throw error;
  }
  writeSetting(bannerKey, null);
}

/** Unsubscribes the browser even if the server can't be told. The server drops the device when its next push is refused. */
export async function removeDevice(signal?: AbortSignal) {
  const subscription = await currentSubscription();
  if (!subscription) return;
  const limit = AbortSignal.timeout(5000);
  await api(devices, {
    method: 'DELETE', body: { endpoint: subscription.endpoint }, signal: signal ? AbortSignal.any([signal, limit]) : limit, handleExpiry: false,
  }).catch(() => {});
  await subscription.unsubscribe();
}

export async function turnOffPush(signal: AbortSignal) {
  await removeDevice(signal);
  writeSetting(bannerKey, 'off');
}

export async function sendTest(signal: AbortSignal) {
  const subscription = await currentSubscription();
  if (subscription) await api('/api/owner/booking/notifications/test', { method: 'POST', body: { endpoint: subscription.endpoint }, signal });
}

export function bannerHidden() {
  const value = readSetting(bannerKey);
  return value === 'off' || Number(value) > Date.now();
}
export const snoozeBanner = () => writeSetting(bannerKey, String(Date.now() + week));

/** Settings for this device. Storage can be blocked, and then they last until the page closes. */
const unsaved = new Map<string, string | null>();
export function readSetting(key: string) {
  if (unsaved.has(key)) return unsaved.get(key) ?? null;
  try { return localStorage.getItem(key); } catch { return null; }
}
export function writeSetting(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { unsaved.set(key, value); }
}
