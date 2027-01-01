import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, TouchEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { api, ApiError } from '../ruhmaya/api.js';
import { Link } from '../ruhmaya/navigation.js';
import { Action, ActionLink, Notice, Page } from '../ruhmaya/ui.js';
import { inLanes, weekStart } from './agenda.js';
import type { Agenda, AgendaItem } from './contracts.js';
import { addDays, bookingPaths, dateKey, errorMessage, staffApi, stateLabel, useBookingRefresh, useRead } from './support.js';
import { minuteOn } from './timezone.js';
import { ReadFeedback } from './ui.js';
import './staff-calendar.css';

type View = 'day' | 'week';
const tones = { confirmed: 'Confirmed', pending: 'Pending', attention: 'Needs attention' };

function toneOf(status: AgendaItem['status']): keyof typeof tones {
  if (status === 'confirmed') return 'confirmed';
  return status === 'needs_resolution' || status === 'unavailable' ? 'attention' : 'pending';
}

function formatDate(date: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...options }).format(new Date(date + 'T00:00:00Z'));
}

function hourLabel(hour: number) {
  return `${hour % 12 || 12} ${hour % 24 < 12 ? 'am' : 'pm'}`;
}

function requested(): { view: View; date?: string } {
  const query = new URLSearchParams(window.location.search);
  const date = query.get('date') ?? '';
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date + 'T00:00:00Z'));
  return { view: query.get('view') === 'week' ? 'week' : 'day', date: valid ? date : undefined };
}

function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** The staff landing page: appointments drawn in their time slots, one day or one week at a time. */
export function StaffCalendar({ owner, children }: { owner: boolean; children?: ReactNode }) {
  const now = useNow();
  const [{ view, date: chosen }, setShown] = useState(requested);
  const [agenda, setAgenda] = useState<Agenda>();
  // The first request goes out before the business time zone is known, so it starts from the browser's date.
  const zone = agenda?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = dateKey(now, zone);
  const date = chosen ?? today;
  const monday = weekStart(date);

  const load = useCallback((signal: AbortSignal) => {
    // One extra day on each side covers every time zone. Days are then matched in the business time zone.
    const range = new URLSearchParams({
      from: addDays(monday, -1) + 'T00:00:00Z', to: addDays(monday, 8) + 'T00:00:00Z',
    });
    return api<Agenda>(`${staffApi}/agenda?${range}`, { signal, audience: 'staff' });
  }, [monday]);
  const read = useRead(load);
  useBookingRefresh(read.refresh);
  useEffect(() => { if (read.data) setAgenda(read.data); }, [read.data]);

  function show(nextView: View, nextDate: string) {
    const next = { view: nextView, date: nextDate === today ? undefined : nextDate };
    const url = new URL(window.location.href);
    if (next.view === 'week') url.searchParams.set('view', 'week'); else url.searchParams.delete('view');
    if (next.date) url.searchParams.set('date', next.date); else url.searchParams.delete('date');
    window.history.replaceState(window.history.state, '', url);
    setShown(next);
  }
  const move = (direction: 1 | -1) => show(view, addDays(date, direction * (view === 'week' ? 7 : 1)));

  const touch = useRef<{ x: number; y: number }>(null);
  function swipeEnd(event: TouchEvent) {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const x = event.changedTouches[0].clientX - start.x;
    const y = event.changedTouches[0].clientY - start.y;
    if (Math.abs(x) > 60 && Math.abs(x) > Math.abs(y) * 2) move(x < 0 ? 1 : -1);
  }

  const dates = view === 'week' ? Array.from({ length: 7 }, (_, index) => addDays(monday, index)) : [date];
  const hours = agenda?.hours ?? [];
  const days = dates.map(day => ({
    date: day,
    open: hours.filter(window => window.weekday === new Date(day + 'T00:00:00Z').getUTCDay()),
    items: inLanes((read.data?.items ?? [])
      .map(item => ({ ...item, from: minuteOn(day, Date.parse(item.start), zone), to: minuteOn(day, Date.parse(item.end), zone) }))
      .filter(item => item.to > item.from)),
  }));
  const shown = days.flatMap(day => day.items);
  const starts = [...hours.map(window => window.startMinute), ...shown.map(item => item.from)];
  const ends = [...hours.map(window => window.endMinute), ...shown.map(item => item.to)];
  const first = starts.length ? Math.floor(Math.min(...starts) / 60) : 9;
  const last = ends.length ? Math.ceil(Math.max(...ends) / 60) : 17;
  const place = (from: number, to: number) => ({ '--at': (from - first * 60) / 60, '--for': (to - from) / 60 }) as CSSProperties;

  const minuteNow = minuteOn(today, now, zone);

  const count = (tone: keyof typeof tones) => shown.filter(item => toneOf(item.status) === tone).length;
  const summary = !shown.length ? 'No sessions booked.' : [
    `${shown.length} ${shown.length === 1 ? 'session' : 'sessions'}`,
    ...(Object.keys(tones) as (keyof typeof tones)[]).filter(count).map(tone => `${count(tone)} ${tones[tone].toLowerCase()}`),
  ].join(' · ');
  const time = new Intl.DateTimeFormat('en-IN', { timeZone: zone, hour: 'numeric', minute: '2-digit' });
  const relative = date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : date === addDays(today, -1) ? 'Yesterday' : '';
  const heading = view === 'week'
    ? `${formatDate(monday, { day: 'numeric', month: 'short' })} – ${formatDate(addDays(monday, 6), { day: 'numeric', month: 'short', year: 'numeric' })}`
    : (relative && relative + ', ') + formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' });
  const unit = view === 'week' ? 'week' : 'day';
  const unconfigured = read.error instanceof ApiError && read.error.code === 'booking_schedule_unconfigured';

  return <Page title={view === 'week' ? 'Your week' : 'Your day'}>
    <div className="rm-stack">
      <section className="rm-cal" aria-label="Appointment calendar">
        <div className="rm-cal-bar">
          <div aria-live="polite">
            <h2>{heading}</h2>
            <p>{read.data ? summary : read.error ? '' : 'Loading sessions…'}</p>
          </div>
          <div className="rm-cal-controls">
            <div className="rm-cal-switch" role="group" aria-label="Calendar view">
              {(['day', 'week'] as const).map(value => <button type="button" key={value} aria-pressed={view === value}
                onClick={() => show(value, date)}>{value === 'day' ? 'Day' : 'Week'}</button>)}
            </div>
            <div className="rm-cal-move">
              <Action tone="secondary" aria-label={`Previous ${unit}`} onClick={() => move(-1)}><ChevronLeft size={18} aria-hidden="true"/></Action>
              <Action tone="secondary" disabled={view === 'week' ? monday === weekStart(today) : date === today}
                onClick={() => show(view, today)}>{view === 'week' ? 'This week' : 'Today'}</Action>
              <Action tone="secondary" onClick={() => move(1)}>Next {unit} <ChevronRight size={18} aria-hidden="true"/></Action>
            </div>
          </div>
        </div>

        {unconfigured ? <div className="rm-cal-message">
          <Notice>Working hours are not set yet, so clients cannot book.</Notice>
          {owner && <ActionLink href={bookingPaths.schedule}>Set working hours</ActionLink>}
        </div> : read.error ? <div className="rm-cal-message">
          <ReadFeedback loading={false} error={errorMessage(read.error)} retry={read.refresh} label="sessions"/>
        </div> : <>
          <div className="rm-cal-grid" data-view={view} aria-busy={read.loading}
            style={{ '--hours': last - first, '--days': days.length } as CSSProperties}
            onTouchStart={view === 'day' ? event => {
              touch.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
            } : undefined} onTouchEnd={view === 'day' ? swipeEnd : undefined}>
            <div className="rm-cal-times" aria-hidden="true">
              {Array.from({ length: last - first }, (_, index) => <span key={index} style={place((first + index) * 60, (first + index + 1) * 60)}>
                {hourLabel(first + index)}</span>)}
            </div>
            {days.map(day => <section className="rm-cal-day" key={day.date} data-today={day.date === today}
              aria-label={formatDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}>
              {view === 'week' && <button type="button" className="rm-cal-date" onClick={() => show('day', day.date)}
                aria-label={'Open ' + formatDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}>
                <span>{formatDate(day.date, { weekday: 'short' })}</span><strong>{formatDate(day.date, { day: 'numeric' })}</strong>
              </button>}
              <div className="rm-cal-slots">
                {day.open.map(window => <div className="rm-cal-open" key={window.startMinute} style={place(window.startMinute, window.endMinute)}/>)}
                {read.data && !day.items.length && <p className="rm-cal-none">No sessions</p>}
                {day.items.map(item => <Link key={item.sessionId} className="rm-cal-item" data-tone={toneOf(item.status)}
                  href={bookingPaths.staff(item.bookingNumber, item.sessionId)} title={`${item.bookingNumber} · ${item.service} · ${stateLabel(item.status)}`}
                  style={{ ...place(item.from, item.to), '--lane': item.lane, '--lanes': item.lanes } as CSSProperties}>
                  <span className="rm-cal-when">{time.formatRange(new Date(item.start), new Date(item.end))}</span>
                  <strong>{item.service}</strong>
                  <span className="rm-cal-state">{stateLabel(item.status)}</span>
                  <span className="rm-cal-ref">{item.format === 'online' ? 'Online' : 'In person'} · {item.bookingNumber}</span>
                </Link>)}
                {day.date === today && minuteNow >= first * 60 && minuteNow <= last * 60 &&
                  <div className="rm-cal-now" style={place(minuteNow, minuteNow)} aria-hidden="true"/>}
              </div>
            </section>)}
          </div>
          <ul className="rm-cal-key" aria-label="Colour key">
            {(Object.keys(tones) as (keyof typeof tones)[]).map(tone => <li key={tone}><i data-tone={tone}/>{tones[tone]}</li>)}
            <li><i data-tone="closed"/>Outside working hours</li>
            <li className="rm-cal-zone">Times in {zone}</li>
          </ul>
        </>}
      </section>
      {children}
    </div>
  </Page>;
}
