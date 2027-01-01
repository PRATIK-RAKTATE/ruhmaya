import './notifications.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import chime from './assets/chime.wav';
import { useNavigation } from './navigation.js';
import {
  bannerHidden, readPushState, readSetting, refreshDevice, sendTest, snoozeBanner, turnOffPush, turnOnPush, writeSetting,
} from './push.js';
import type { PushState } from './push.js';
import { Action, Notice, RequestError, dateTime, useFormAction } from './ui.js';

type Item = { id: string; kind: string; title: string; body: string; path: string; createdAt: string; read: boolean };
type Page = { items: Item[]; unread: number; nextCursor: string | null };

const root = '/api/owner/booking/notifications';
const chimeKey = 'ruhmaya:chime';
const pollMs = 30_000;

/** The owner's notifications and this device's push state. Runs only while `enabled`. */
export function useNotifications(enabled: boolean) {
  const [page, setPage] = useState<Page>();
  const [older, setOlder] = useState<{ items: Item[]; nextCursor: string | null }>();
  const [error, setError] = useState<unknown>();
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [push, setPush] = useState<PushState>('checking');
  const pushNow = useRef(push);
  const newest = useRef<string | undefined>(undefined);
  const request = useRef<AbortController>(undefined);
  pushNow.current = push;

  const refresh = useCallback(async () => {
    request.current?.abort();
    const active = new AbortController();
    request.current = active;
    try {
      // An expired session is left for the owner's next action, so that a background check never interrupts a form.
      const next = await api<Page>(root, { signal: active.signal, handleExpiry: false });
      if (active.signal.aborted) return;
      const latest = next.items[0]?.createdAt ?? '';
      // A device with push already makes its own sound.
      if (newest.current !== undefined && latest > newest.current && pushNow.current !== 'on' && readSetting(chimeKey) !== 'off') {
        void new Audio(chime).play().catch(() => {});
      }
      newest.current = latest;
      setPage(next);
      setError(undefined);
    } catch (error) {
      if (!active.signal.aborted) setError(error);
    }
  }, []);

  const checkPush = useCallback(async (key: string | null) => setPush(await readPushState(key).catch(() => 'hidden' as const)), []);

  useEffect(() => {
    if (!enabled) return;
    const setup = new AbortController();
    let key: string | null = null;
    void api<{ publicKey: string | null }>(root + '/push', { signal: setup.signal, handleExpiry: false }).then(async result => {
      key = result.publicKey;
      setPublicKey(key);
      await checkPush(key);
      if (key) await refreshDevice(setup.signal);
    }).catch(() => {});

    const check = () => { if (document.visibilityState === 'visible') void refresh(); };
    const resume = () => { check(); if (key) void checkPush(key); };
    const notified = (event: MessageEvent) => { if (event.data?.type === 'ruhmaya:notified') check(); };
    void refresh();
    const timer = window.setInterval(check, pollMs);
    document.addEventListener('visibilitychange', resume);
    navigator.serviceWorker?.addEventListener('message', notified);

    // Only owner pages offer the staff app, so a client who saves the site doesn't get it.
    const manifest = document.createElement('link');
    manifest.rel = 'manifest';
    manifest.href = '/owner.webmanifest';
    document.head.append(manifest);
    return () => {
      setup.abort();
      request.current?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
      navigator.serviceWorker?.removeEventListener('message', notified);
      manifest.remove();
      newest.current = undefined;
      setPage(undefined);
      setOlder(undefined);
      setError(undefined);
      setPush('checking');
    };
  }, [enabled, refresh, checkPush]);

  const shown = new Set(page?.items.map(item => item.id));
  return {
    enabled, error, push, unread: page?.unread ?? 0,
    items: page && [...page.items, ...(older?.items.filter(item => !shown.has(item.id)) ?? [])],
    nextCursor: older ? older.nextCursor : page?.nextCursor ?? null,
    checkPush: () => checkPush(publicKey),
    async more(cursor: string, signal: AbortSignal) {
      const next = await api<Page>(root + '?before=' + cursor, { signal });
      setOlder(previous => ({ items: [...(previous?.items ?? []), ...next.items], nextCursor: next.nextCursor }));
    },
    async markRead(target: { ids: string[] } | { upTo: string }, signal?: AbortSignal) {
      await api(root + '/read', { method: 'POST', body: target, signal });
      setOlder(previous => previous && { ...previous, items: previous.items.map(item =>
        'upTo' in target || target.ids.includes(item.id) ? { ...item, read: true } : item) });
      await refresh();
    },
    async turnOn(signal: AbortSignal) {
      if (!publicKey) return;
      try { await turnOnPush(publicKey, signal); } finally { await checkPush(publicKey); }
    },
    async turnOff(signal: AbortSignal) {
      try { await turnOffPush(signal); } finally { await checkPush(publicKey); }
    },
  };
}
type Notifications = ReturnType<typeof useNotifications>;

const iosHelp = 'To get notifications on this device, tap Share, then Add to Home Screen. Open RUHMAYA from the new icon and sign in there.';
const turnOnFailed = 'Notifications could not be turned on. Check your connection and try again.';

export function NotificationBanner({ notifications }: { notifications: Notifications }) {
  const [hidden, setHidden] = useState(bannerHidden);
  const action = useFormAction();
  const { enabled, push } = notifications;
  if (!enabled || hidden || (push !== 'off' && push !== 'ios-tab')) return null;
  return <section className="rm-push-banner" aria-label="Turn on notifications">
    <div>
      <p>{push === 'ios-tab' ? iosHelp : 'Get a notification when a client books or pays.'}</p>
      <div className="rm-actions">
        {push === 'off' && <Action disabled={action.pending} onClick={() => void action.perform(notifications.turnOn)}>Turn on notifications</Action>}
        <Action tone="secondary" onClick={() => { snoozeBanner(); setHidden(true); }}>Not now</Action>
      </div>
      {action.error ? <Notice tone="error">{turnOnFailed}</Notice> : null}
    </div>
  </section>;
}

export function NotificationBell({ notifications }: { notifications: Notifications }) {
  const navigation = useNavigation();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const list = useFormAction();
  const { items, unread } = notifications;
  const count = unread > 99 ? '99+' : String(unread);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    // On the document, because focus leaves the panel when the button that had it is disabled or removed.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);

  return <div className="rm-bell" ref={box}>
    <Action ref={button} tone="secondary" className="rm-bell-button" aria-expanded={open} aria-controls="rm-notifications"
      aria-label={unread ? `Notifications, ${count} unread` : 'Notifications'} onClick={() => setOpen(value => !value)}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9ZM10 20a2.2 2.2 0 0 0 4 0"/></svg>
      {unread > 0 && <span className="rm-bell-count" aria-hidden="true">{count}</span>}
    </Action>
    <span className="rm-visually-hidden" role="status">{unread ? `${count} unread notification${unread === 1 ? '' : 's'}` : ''}</span>
    <section className="rm-bell-panel" ref={panel} tabIndex={-1} id="rm-notifications" aria-label="Notifications" hidden={!open}>
      <div className="rm-bell-head">
        <h2>Notifications</h2>
        {!!unread && !!items?.length && <button type="button" className="rm-bell-link" disabled={list.pending}
          onClick={() => void list.perform(async signal => {
            await notifications.markRead({ upTo: items[0].id }, signal);
            panel.current?.focus();
          })}>Mark all as read</button>}
      </div>
      {items ? items.length ? <ul className="rm-bell-list" role="list">{items.map(item => <li key={item.id}>
        <a href={item.path} data-unread={!item.read} onClick={event => {
          if (!item.read) void notifications.markRead({ ids: [item.id] }).catch(() => {});
          if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          setOpen(false);
          navigation.navigate(item.path);
        }}>
          <strong>{item.title}{!item.read && <span className="rm-visually-hidden"> (unread)</span>}</strong>
          <span>{item.body}</span>
          <time dateTime={item.createdAt}>{dateTime(item.createdAt)}</time>
        </a>
      </li>)}</ul> : <p className="rm-muted">Nothing yet. New bookings, receipts and forms will appear here.</p>
        : notifications.error ? <RequestError error={notifications.error}/> : <p className="rm-muted">Loading…</p>}
      {notifications.nextCursor && <button type="button" className="rm-bell-link" disabled={list.pending}
        onClick={() => void list.perform(signal => notifications.more(notifications.nextCursor!, signal))}>Show older</button>}
      <RequestError error={list.error}/>
      {open && <DeviceSettings notifications={notifications}/>}
    </section>
  </div>;
}

function DeviceSettings({ notifications }: { notifications: Notifications }) {
  const [sound, setSound] = useState(() => readSetting(chimeKey) !== 'off');
  const [tested, setTested] = useState(false);
  const turnOn = useFormAction();
  const device = useFormAction();
  const { push } = notifications;
  return <div className="rm-bell-settings">
    {push === 'on' ? <>
      <p>Notifications are on for this device.</p>
      <div className="rm-actions">
        <Action tone="secondary" disabled={device.pending} onClick={() => void device.perform(async signal => {
          setTested(false);
          await sendTest(signal);
          setTested(true);
        })}>Send a test</Action>
        <Action tone="secondary" disabled={device.pending} onClick={() => void device.perform(notifications.turnOff)}>Turn off</Action>
      </div>
      {tested && <Notice tone="success">Test sent. It should arrive within a minute.</Notice>}
    </> : push === 'off' ? <>
      <Action disabled={turnOn.pending} onClick={() => void turnOn.perform(notifications.turnOn)}>Turn on notifications</Action>
      {turnOn.error ? <Notice tone="error">{turnOnFailed}</Notice> : null}
    </> : push === 'blocked' ? <p>Notifications are blocked for this site. Allow them in your browser’s site settings, then reload.</p>
      : push === 'ios-tab' ? <p>{iosHelp}</p> : null}
    <RequestError error={device.error}/>
    {push !== 'on' && <label className="rm-bell-sound"><input type="checkbox" checked={sound} onChange={event => {
      setSound(event.target.checked);
      writeSetting(chimeKey, event.target.checked ? null : 'off');
    }}/> Play a chime while this page is open</label>}
  </div>;
}
