import { useCallback, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ApiError, api as defaultRequest } from '../ruhmaya/api.js';
import { Action, Field } from '../ruhmaya/ui.js';
import type { BookingIntegration, Schedule } from './contracts.js';
import { errorMessage, invalidateBookingReads, staffApi, useCommand, useRead } from './support.js';
import { Banner, PageHeading, ReadFeedback } from './ui.js';

const schedulePath = `${staffApi}/schedule`;
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const numericFields = [
  { name: 'stepMinutes', label: 'Time between slot starts (minutes)', min: 5, max: 120 },
  { name: 'noticeMinutes', label: 'Minimum notice (minutes)', min: 0, max: 259200 },
  { name: 'horizonDays', label: 'Booking window (days)', min: 1, max: 180 },
] as const;

function wallTime(minute: number) {
  return String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
}

function wallMinute(time: string) {
  if (time === '24:00') return 1440;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

export function SchedulePage({ integration = {} }: { integration?: BookingIntegration }) {
  const request = integration.request ?? defaultRequest;
  const load = useCallback((signal: AbortSignal) => request<Schedule>(schedulePath, { signal }), [request]);
  const read = useRead(load);
  const canEdit = integration.staff?.role === 'owner';
  const unconfigured = read.error instanceof ApiError && read.error.code === 'booking_schedule_unconfigured';
  return <>
    <PageHeading title="Working hours">Set when appointments are offered in the business time zone.</PageHeading>
    {!canEdit ? <Banner error="Only an owner can edit working hours."/> : <>
      <ReadFeedback loading={read.loading && !read.data} error={read.error && !unconfigured ? errorMessage(read.error) : undefined} retry={read.refresh} label="working hours"/>
      {(read.data || unconfigured) && <ScheduleForm schedule={read.data} request={request} onAccessChanged={read.refresh}/>}
    </>}
  </>;
}

function ScheduleForm({ schedule, request, onAccessChanged }: {
  schedule?: Schedule; request: NonNullable<BookingIntegration['request']>; onAccessChanged: () => void;
}) {
  const [configured, setConfigured] = useState(!!schedule);
  const [zone, setZone] = useState(schedule?.zone ?? '');
  const [numbers, setNumbers] = useState({
    stepMinutes: String(schedule?.stepMinutes ?? ''), noticeMinutes: String(schedule?.noticeMinutes ?? ''), horizonDays: String(schedule?.horizonDays ?? ''),
  });
  const sequence = useRef(schedule?.hours.length ?? 0);
  const [hours, setHours] = useState(() => schedule?.hours.map((row, key) => ({
    key, weekday: row.weekday, start: wallTime(row.startMinute), end: wallTime(row.endMinute),
  })) ?? []);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const command = useCommand();

  function submit() {
    setNotice('');
    setError('');
    const timeZone = zone.trim();
    try {
      if (!/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(timeZone)) throw new Error();
      new Intl.DateTimeFormat('en', { timeZone });
    } catch {
      setError('Enter a valid IANA time zone, such as Asia/Kolkata.');
      return;
    }
    const rows = hours.map(row => ({ weekday: row.weekday, startMinute: wallMinute(row.start), endMinute: wallMinute(row.end) }));
    const invalid = rows.findIndex(row => !Number.isFinite(row.startMinute) || !Number.isFinite(row.endMinute) || row.endMinute <= row.startMinute);
    if (invalid !== -1) {
      setError(`Working hours row ${invalid + 1} needs a valid start and a later end on the same day.`);
      return;
    }
    for (const field of numericFields) {
      const value = Number(numbers[field.name]);
      if (!numbers[field.name] || !Number.isInteger(value) || value < field.min || value > field.max) {
        setError(`${field.label} must be a whole number from ${field.min} to ${field.max}.`);
        return;
      }
    }
    const body: Schedule = {
      zone: timeZone, stepMinutes: Number(numbers.stepMinutes), noticeMinutes: Number(numbers.noticeMinutes),
      horizonDays: Number(numbers.horizonDays), hours: rows,
    };
    void command.run(async signal => {
      const updated = await request<Schedule>(schedulePath, { method: 'PUT', body, signal });
      if (signal.aborted) return;
      setConfigured(true);
      setZone(updated.zone);
      setNumbers({
        stepMinutes: String(updated.stepMinutes), noticeMinutes: String(updated.noticeMinutes), horizonDays: String(updated.horizonDays),
      });
      setHours(updated.hours.map((row, key) => ({ key, weekday: row.weekday, start: wallTime(row.startMinute), end: wallTime(row.endMinute) })));
      sequence.current = updated.hours.length;
      setNotice('Working hours saved.');
      invalidateBookingReads();
    }, failure => {
      const issue = failure instanceof ApiError && failure.issues?.[0];
      setError(issue ? `${issue.path} · ${issue.message}` : errorMessage(failure));
      if (failure instanceof ApiError && failure.status === 401) onAccessChanged();
    });
  }

  return <form className="booking-panel booking-stack" onSubmit={event => { event.preventDefault(); submit(); }}>
    {!configured && <p>Working hours are unconfigured. Add the schedule to open appointment availability.</p>}
    <fieldset disabled={command.busy} className="booking-stack">
      <legend>Schedule settings</legend>
      <div className="booking-form-grid">
        <Field label="Business time zone" hint="IANA time zone, for example Asia/Kolkata.">
          {props => <input {...props} required value={zone} maxLength={100} onChange={event => setZone(event.target.value)}/>}
        </Field>
        {numericFields.map(field => <Field label={field.label} key={field.name}>
          {props => <input {...props} type="number" required step={1} min={field.min} max={field.max} value={numbers[field.name]}
            onChange={event => setNumbers({ ...numbers, [field.name]: event.target.value })}/>}
        </Field>)}
      </div>
    </fieldset>
    <fieldset disabled={command.busy} className="booking-stack">
      <legend>Weekly availability</legend>
      <p className="booking-muted">Enter local wall times in 24-hour format. Use 24:00 for an interval that ends at midnight.</p>
      {!hours.length && <p>There are no working hours. Clients will see no available appointments.</p>}
      {hours.map((row, index) => {
        function change(update: Partial<typeof row>) { setHours(hours.map(item => item.key === row.key ? { ...item, ...update } : item)); }
        return <div className="booking-hours-row" key={row.key} role="group" aria-label={'Working hours row ' + (index + 1)}>
          <Field label="Day">{props => <select {...props} value={row.weekday} onChange={event => change({ weekday: Number(event.target.value) })}>
            {weekdays.map((day, number) => <option key={day} value={number}>{day}</option>)}
          </select>}</Field>
          <Field label="Start">{props => <input {...props} required placeholder="09:00" value={row.start} maxLength={5} onChange={event => change({ start: event.target.value })}/>}</Field>
          <Field label="End">{props => <input {...props} required placeholder="17:00" value={row.end} maxLength={5} onChange={event => change({ end: event.target.value })}/>}</Field>
          <Action tone="secondary" type="button" data-square="" aria-label={'Remove hours row ' + (index + 1)} onClick={() => setHours(hours.filter(item => item.key !== row.key))}><Trash2 size={17}/></Action>
        </div>;
      })}
      <div><Action tone="secondary" type="button" disabled={hours.length >= 50} onClick={() => {
        const key = sequence.current++;
        setHours([...hours, { key, weekday: 0, start: '09:00', end: '17:00' }]);
      }}><Plus size={17} aria-hidden="true"/> Add working hours</Action></div>
    </fieldset>
    <Banner error={error || undefined} notice={notice || undefined}/>
    <div><Action type="submit" disabled={command.busy}>{command.busy ? 'Saving schedule…' : 'Save schedule'}</Action></div>
  </form>;
}
