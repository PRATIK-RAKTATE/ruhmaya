import { z } from 'zod';
import { day } from './contracts.js';
import type { Calendar, CalendarInput, CalendarResult, Interval } from './contracts.js';

const api = 'https://www.googleapis.com/calendar/v3';
const eventSchema = z.object({
  id: z.string(),
  etag: z.string().optional(),
  status: z.string().optional(),
  extendedProperties: z.object({ private: z.record(z.string(), z.string()).optional() }).optional(),
  start: z.object({ dateTime: z.string().optional(), timeZone: z.string().optional() }).optional(),
  end: z.object({ dateTime: z.string().optional(), timeZone: z.string().optional() }).optional(),
  conferenceData: z.object({
    createRequest: z.object({
      requestId: z.string().optional(),
      status: z.object({ statusCode: z.string().optional() }).optional(),
    }).optional(),
    entryPoints: z.array(z.object({ entryPointType: z.string(), uri: z.string() })).optional(),
  }).optional(),
});
type GoogleEvent = z.infer<typeof eventSchema>;

const eventTime = z.object({ date: z.iso.date().optional(), dateTime: z.string().optional(), timeZone: z.string().optional() });
const eventPage = z.object({
  accessRole: z.enum(['owner', 'writer']),
  timeZone: z.string(),
  items: z.array(z.object({
    id: z.string(), status: z.string().optional(), transparency: z.string().optional(),
    start: eventTime.optional(), end: eventTime.optional(),
  })),
  nextPageToken: z.string().optional(),
});
const offsetDateTime = z.iso.datetime({ offset: true });
const localDateTime = z.iso.datetime({ local: true });

function wallClock(zone: string) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, calendar: 'iso8601', numberingSystem: 'latn',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  return (instant: number) => {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
    return Date.parse(parts.year + '-' + parts.month + '-' + parts.day + 'T' +
      parts.hour + ':' + parts.minute + ':' + parts.second + '.000Z') + (instant % 1000 + 1000) % 1000;
  };
}

function allDayBoundary(date: string, wallTime: ReturnType<typeof wallClock>) {
  const midnight = Date.parse(date + 'T00:00:00Z');
  let first = midnight - day;
  let last = midnight + day;
  // The date can start after midnight when the clock moves forward.
  while (first < last) {
    const middle = Math.floor((first + last) / 2);
    if (wallTime(middle) < midnight) first = middle + 1;
    else last = middle;
  }
  return first;
}

function timedBoundary(value: string, zone: string | undefined, edge: 'start' | 'end') {
  if (offsetDateTime.safeParse(value).success) return Date.parse(value);
  if (!zone || !localDateTime.safeParse(value).success) throw new Error('Invalid Google Calendar event time');
  const local = Date.parse(value + 'Z');
  const wallTime = wallClock(zone);
  const matches = [local - day, local, local + day].map(time => local - (wallTime(time) - time))
    .filter(time => wallTime(time) === local);
  if (!matches.length) throw new Error('Invalid Google Calendar event time');
  // Cover both occurrences of an ambiguous wall time during a clock change.
  return edge === 'start' ? Math.min(...matches) : Math.max(...matches);
}

function busyInterval(event: z.infer<typeof eventPage>['items'][number], zone: string): Interval {
  if (event.start?.date && event.end?.date) {
    const wallTime = wallClock(zone);
    return { start: allDayBoundary(event.start.date, wallTime), end: allDayBoundary(event.end.date, wallTime) };
  }
  if (event.start?.dateTime && event.end?.dateTime) return {
    start: timedBoundary(event.start.dateTime, event.start.timeZone, 'start'),
    end: timedBoundary(event.end.dateTime, event.end.timeZone, 'end'),
  };
  throw new Error('Google Calendar returned an event without usable times');
}

export type GoogleCalendarOptions = {
  calendarId: string;
  /** Provide a refreshable OAuth access token authorised for the business calendar. */
  accessToken(signal: AbortSignal): Promise<string>;
  fetch?: typeof fetch;
};

export function createGoogleCalendar(options: GoogleCalendarOptions): Calendar {
  if (!options.calendarId.trim()) throw new Error('Google Calendar ID is required');
  const transport = options.fetch ?? fetch;
  const events = '/calendars/' + encodeURIComponent(options.calendarId) + '/events';
  const conferenceVersion = '?conferenceDataVersion=1';

  async function request(path: string, method: string, signal: AbortSignal, body?: unknown, etag?: string) {
    const token = await options.accessToken(signal);
    if (!token) throw new Error('Google Calendar token unavailable');
    return transport(api + path, {
      method, signal, redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + token,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(etag ? { 'If-Match': etag } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function lookup(input: CalendarInput, signal: AbortSignal) {
    const response = await request(events + '/' + input.eventId, 'GET', signal);
    if (response.status === 404 || response.status === 410) return;
    const event = eventSchema.parse(await json(response));
    if (event.status === 'cancelled') return;
    const properties = event.extendedProperties?.private;
    if (event.id !== input.eventId || properties?.ruhmayaSessionId !== input.sessionId || !event.etag) {
      throw new Error('Google Calendar event ownership could not be verified');
    }
    return event;
  }

  return {
    async busy(range, excludeEventId) {
      const signal = AbortSignal.timeout(12_000);
      const bounds = { timeMin: new Date(range.start).toISOString(), timeMax: new Date(range.end).toISOString() };
      if (excludeEventId) {
        // FreeBusy does not identify events. Expand recurring events and omit only this session's own event.
        const intervals: Interval[] = [];
        let pageToken: string | undefined;
        const visited = new Set<string>();
        do {
          const query = new URLSearchParams({ ...bounds, singleEvents: 'true', showDeleted: 'false', maxResults: '250' });
          if (pageToken) query.set('pageToken', pageToken);
          const response = await request(events + '?' + query.toString(), 'GET', signal);
          const page = eventPage.parse(await json(response));
          for (const event of page.items) {
            if (event.id === excludeEventId || event.status === 'cancelled' || event.transparency === 'transparent') continue;
            const interval = busyInterval(event, page.timeZone);
            if (interval.end <= interval.start) throw new Error('Google Calendar returned an invalid busy interval');
            intervals.push(interval);
          }
          pageToken = page.nextPageToken;
          if (pageToken && visited.has(pageToken)) throw new Error('Repeated Google Calendar page');
          if (pageToken) visited.add(pageToken);
        } while (pageToken);
        return intervals;
      }

      const response = await request('/freeBusy', 'POST', signal, { ...bounds, items: [{ id: options.calendarId }] });
      const calendars = z.object({
        calendars: z.record(z.string(), z.object({
          busy: z.array(z.object({ start: z.iso.datetime({ offset: true }), end: z.iso.datetime({ offset: true }) })).optional(),
          errors: z.array(z.unknown()).optional(),
        })),
      }).parse(await json(response));
      const calendar = calendars.calendars[options.calendarId];
      if (!calendar?.busy || calendar.errors?.length) throw new Error('Google Calendar availability unavailable');
      return calendar.busy.map(item => ({ start: Date.parse(item.start), end: Date.parse(item.end) }));
    },

    async sync(input) {
      const signal = AbortSignal.timeout(15_000);
      let event = await lookup(input, signal);
      const body = {
        summary: input.serviceName, visibility: 'private', transparency: 'opaque',
        start: { dateTime: new Date(input.start).toISOString(), timeZone: input.zone },
        end: { dateTime: new Date(input.end).toISOString(), timeZone: input.zone },
        extendedProperties: { private: { ruhmayaSessionId: input.sessionId, bookingRevision: String(input.revision) } },
      };
      const conferenceData = input.online ? {
        createRequest: {
          requestId: input.conferenceRequestId, conferenceSolutionKey: { type: 'hangoutsMeet' },
        },
      } : undefined;
      if (!event) {
        const response = await request(events + conferenceVersion, 'POST', signal, { ...body, id: input.eventId, conferenceData });
        if (response.status !== 409) return meeting(eventSchema.parse(await json(response)), input);
        event = await lookup(input, signal);
        if (!event) throw new Error('Google Calendar event not yet visible');
      }
      const revision = Number(event.extendedProperties?.private?.bookingRevision);
      if (!Number.isSafeInteger(revision) || revision > input.revision) throw new Error('Google Calendar revision superseded');
      const oldRequest = event.conferenceData?.createRequest?.requestId;
      const needsConference = input.online && oldRequest !== input.conferenceRequestId &&
        (oldRequest !== undefined || !conferenceLink(event));
      if (revision < input.revision || needsConference || Date.parse(event.start?.dateTime ?? '') !== input.start ||
        Date.parse(event.end?.dateTime ?? '') !== input.end || event.start?.timeZone !== input.zone) {
        const response = await request(events + '/' + input.eventId + conferenceVersion, 'PATCH', signal,
          needsConference ? { ...body, conferenceData } : body, event.etag);
        event = eventSchema.parse(await json(response));
      }
      return meeting(event, input);
    },

    async cancel(input) {
      const signal = AbortSignal.timeout(15_000);
      const event = await lookup(input, signal);
      if (!event) return;
      const response = await request(events + '/' + input.eventId, 'DELETE', signal, undefined, event.etag);
      if (!response.ok && response.status !== 404 && response.status !== 410) throw new Error('Google Calendar cancellation failed');
    },
  };
}

function conferenceLink(event: GoogleEvent) {
  return event.conferenceData?.entryPoints?.find(point => point.entryPointType === 'video')?.uri;
}

function meeting(event: GoogleEvent, input: CalendarInput): CalendarResult {
  if (event.id !== input.eventId) throw new Error('Google Calendar returned an unexpected event');
  if (!input.online) return { meet: 'not_requested' };
  const joinUrl = conferenceLink(event);
  if (joinUrl) return { meet: 'ready', joinUrl };
  return { meet: event.conferenceData?.createRequest?.status?.statusCode === 'failure' ? 'failed' : 'pending' };
}

async function json(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error('Google Calendar request failed');
  return response.json();
}
