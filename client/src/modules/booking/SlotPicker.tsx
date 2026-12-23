import { useCallback, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Action, Field } from '../ruhmaya/ui.js';
import type { ApiRequest, Availability, Slot } from './contracts.js';
import { addDays, dateKey, encoded, errorMessage, useRead } from './support.js';
import { ReadFeedback } from './ui.js';

type SelectedSlot = Slot & { zone: string };
export type { SelectedSlot };

export const serviceAvailabilityPath = (serviceId: string) => `/api/public/booking/availability/${encoded(serviceId)}` as const;

function readAvailability(request: ApiRequest, path: `/api/${string}`, date: string, days: number, signal: AbortSignal) {
  // The range encloses the named wall dates in any IANA zone. The response supplies the zone for filtering.
  const from = addDays(date, -1) + 'T00:00:00.000Z';
  const to = addDays(date, days + 1) + 'T00:00:00.000Z';
  const query = new URLSearchParams({ from, to });
  return request<Availability>(`${path}?${query}`, { signal });
}

export const overlaps = (first: Slot, second: Slot) => Date.parse(first.start) < Date.parse(second.end) &&
  Date.parse(second.start) < Date.parse(first.end);

const week = 7 * 24 * 60 * 60 * 1000;
/** A programme's sessions are exactly one week apart, so each pick limits which other times can complete it. */
const fitsProgramme = (slot: Slot, selected: readonly Slot[], count: number) => selected.every(item => {
  const gap = Math.abs(Date.parse(slot.start) - Date.parse(item.start));
  return gap % week === 0 && gap < count * week;
});

export async function recheckSlots(request: ApiRequest, serviceId: string, selected: SelectedSlot[], signal: AbortSignal,
  { allowUnchecked = true } = {}) {
  const dates = [...new Set(selected.map(slot => dateKey(slot.start, slot.zone)))];
  const path = serviceAvailabilityPath(serviceId);
  const windows = await Promise.allSettled(dates.map(date => readAvailability(request, path, date, 1, signal)));
  return selected.flatMap(slot => {
    const window = windows[dates.indexOf(dateKey(slot.start, slot.zone))];
    if (window.status === 'rejected') {
      if (!allowUnchecked) throw window.reason;
      return [slot];
    }
    const match = window.value.slots.find(current => current.start === slot.start && current.end === slot.end);
    return match ? [{ ...match, zone: window.value.zone }] : [];
  });
}

export function SlotPicker({ request, availabilityPath, initialDay, selected, select, count, weekly = false, refresh, disabled }: {
  request: ApiRequest; availabilityPath: `/api/${string}`; initialDay?: string;
  selected: SelectedSlot[]; select: (slots: SelectedSlot[]) => void; count: number; weekly?: boolean;
  refresh: number; disabled?: boolean;
}) {
  const initialDate = dateKey(Date.now(), 'UTC');
  const [range, setRange] = useState(initialDay);
  const [activeDate, setActiveDate] = useState<string>();
  const [dateInput, setDateInput] = useState<string>();
  const load = useCallback((signal: AbortSignal) => {
    return readAvailability(request, availabilityPath, range ?? initialDate, 7, signal);
  // A conflict triggers a fresh server read even if the range stayed the same.
  }, [request, availabilityPath, range, initialDate, refresh]);
  const read = useRead(load);
  const zone = read.data?.zone;
  const today = zone ? dateKey(Date.now(), zone) : initialDate;
  const first = range ?? today;
  const last = addDays(first, 6);
  const open = (read.loading ? [] : read.data?.slots ?? []).map(slot => ({ slot, day: dateKey(slot.start, read.data!.zone) }))
    .filter(({ slot, day }) => day >= first && day <= last && (!weekly || fitsProgramme(slot, selected, count)));
  const dates = [...new Set(open.map(item => item.day))].sort();
  const date = activeDate && dates.includes(activeDate) ? activeDate : dates[0];
  const slots = open.filter(item => item.day === date).map(item => item.slot);
  const dateDisplay = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' });
  const weekday = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short' });
  const time = zone && new Intl.DateTimeFormat('en-IN', {
    timeZone: zone, hour: 'numeric', minute: '2-digit',
  });
  const showDay = (day: string) => dateDisplay.format(new Date(day));
  const canGoForward = addDays(first, 7) <= addDays(today, 180);
  function goTo(next: string, day?: string) {
    setRange(next);
    setActiveDate(day);
    setDateInput(undefined);
  }

  return <div className="booking-stack">
    <div className="booking-date-controls">
      <Field label="Jump to a date">
        {props => <input {...props} type="date" value={dateInput ?? activeDate ?? date ?? first} min={today} max={addDays(today, 180)} disabled={disabled}
          onChange={event => {
            const input = event.target;
            setDateInput(input.value);
            if (input.value && input.validity.valid) goTo(input.value, input.value);
          }}/>}
      </Field>
      <div className="booking-actions">
        <Action tone="secondary" type="button" data-square="" aria-label="Previous week" disabled={disabled || first <= today}
          onClick={() => goTo(addDays(first, -7) < today ? today : addDays(first, -7))}><ChevronLeft size={18}/></Action>
        <Action tone="secondary" type="button" data-square="" aria-label="Next week" disabled={disabled || !canGoForward}
          onClick={() => goTo(addDays(first, 7))}><ChevronRight size={18}/></Action>
      </div>
    </div>
    <p className="booking-muted">Open days, {showDay(first)} – {showDay(last)}</p>
    {dates.length > 0 && <div className="booking-days" role="group" aria-label="Appointment dates">
      {dates.map(day => <Action tone="secondary" key={day} type="button" disabled={disabled}
        aria-pressed={day === date} onClick={() => { setActiveDate(day); setDateInput(undefined); }}>
        <span>{weekday.format(new Date(day))}</span>
        <strong>{showDay(day)}</strong>
      </Action>)}
    </div>}
    <div className="booking-times">
      <h3>Available times {zone && <small>({zone})</small>}</h3>
      <ReadFeedback loading={read.loading} error={read.error ? errorMessage(read.error) : undefined} retry={read.refresh} label="available times"/>
      {!read.loading && !read.error && activeDate && date && activeDate !== date &&
        <p role="status">No open times on {showDay(activeDate)}. Showing the next open day.</p>}
      {!read.loading && !read.error && (slots.length && time ? <div className="booking-slot-grid" role="group" aria-label={`Available times on ${date}`}>
        {slots.map(slot => {
          const chosen = selected.some(item => item.start === slot.start);
          const blocked = count > 1 && !chosen && (selected.length >= count || selected.some(item => overlaps(item, slot)));
          return <Action tone="secondary" type="button" aria-pressed={chosen} disabled={disabled || blocked} key={slot.start}
            onClick={() => {
              if (chosen) select(selected.filter(item => item.start !== slot.start));
              else if (time && zone) {
                const next = count === 1 ? [{ ...slot, zone }] : [...selected, { ...slot, zone }]
                  .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
                select(next);
                if (weekly && next.length < count) {
                  // Move to the first week that still needs a session.
                  const starts = next.map(item => Date.parse(item.start));
                  const missing = Array.from({ length: count }, (_, i) => starts[0] + i * week).find(start => !starts.includes(start))!;
                  goTo(dateKey(missing, zone));
                }
              }
            }}>{time.format(new Date(slot.start))}</Action>;
        })}
      </div> : <div className="booking-stack booking-compact">
        <p role="status">{weekly && selected.length > 0 ?
          'The matching time isn’t open in these days. Try another week, or remove your selected times and start with a different one.' :
          'No open times in these days.'}</p>
        {canGoForward && <Action tone="secondary" type="button" disabled={disabled} onClick={() => goTo(addDays(first, 7))}>Show the next week</Action>}
      </div>)}
    </div>
  </div>;
}
