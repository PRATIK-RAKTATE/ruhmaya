import { z } from 'zod';
import { BookingError, day, minute } from './contracts.js';
import type { Calendar, Interval, Schedule } from './contracts.js';
import type { BookingData } from './store.js';

export const scheduleSchema = z.object({
  zone: z.string().max(100).regex(/^[A-Za-z][A-Za-z0-9_+\-/]*$/).refine(zone => {
    try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; }
    catch { return false; }
  }),
  stepMinutes: z.number().int().min(5).max(120),
  noticeMinutes: z.number().int().min(0).max(180 * 1440),
  horizonDays: z.number().int().min(1).max(180),
  hours: z.array(z.object({
    weekday: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
  }).refine(hours => hours.endMinute > hours.startMinute)).max(50),
});

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const overlaps = (a: Interval, b: Interval) => a.start < b.end && a.end > b.start;

export async function getSchedule(data: BookingData) {
  const schedule = await data.get('schedule', 'business');
  if (!schedule) throw new BookingError(503, 'booking_schedule_unconfigured');
  return schedule;
}

export function slotChecker(schedule: Schedule, now: number) {
  const formatter = new Intl.DateTimeFormat('en', {
    timeZone: schedule.zone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const local = new Map<number, { weekday: number; minuteOfDay: number }>();
  function localMinute(time: number) {
    let parts = local.get(time);
    if (!parts) {
      const fields = formatter.formatToParts(time);
      const get = (key: string) => fields.find(field => field.type === key)?.value ?? '';
      parts = { weekday: weekdays.indexOf(get('weekday')), minuteOfDay: Number(get('hour')) * 60 + Number(get('minute')) };
      local.set(time, parts);
    }
    return parts;
  }
  return ({ start, end }: Interval) => {
    if (!Number.isSafeInteger(start) || start % minute || end <= start ||
      start < now + schedule.noticeMinutes * minute || end > now + schedule.horizonDays * day) return false;
    const first = localMinute(start);
    return schedule.hours.some(hours => {
      if (first.weekday !== hours.weekday || first.minuteOfDay < hours.startMinute ||
        first.minuteOfDay >= hours.endMinute || (first.minuteOfDay - hours.startMinute) % schedule.stepMinutes) return false;
      // Check wall-clock minutes across daylight-saving changes and midnight.
      for (let instant = start + minute; instant < end; instant += minute) {
        const part = localMinute(instant);
        if (part.weekday !== hours.weekday || part.minuteOfDay < hours.startMinute || part.minuteOfDay >= hours.endMinute) return false;
      }
      return true;
    });
  };
}

export async function localConflicts(data: BookingData, range: Interval, excludeSessionId?: string) {
  const sessions = await data.find('sessions', { status: 'confirmed', start: { $lt: range.end }, end: { $gt: range.start } });
  return sessions.filter(session => session._id !== excludeSessionId);
}

export async function calendarBusy(calendar: Calendar, interval: Interval, excludeEventId?: string) {
  try {
    const busy = await calendar.busy(interval, excludeEventId);
    if (!busy.every(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.start < item.end)) {
      throw new Error('Invalid busy interval');
    }
    return busy;
  } catch {
    throw new BookingError(503, 'calendar_availability_unavailable');
  }
}
