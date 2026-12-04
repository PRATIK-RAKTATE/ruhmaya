import { randomUUID } from 'node:crypto';
import { BookingError, minute, purchaseTarget, requireAccess } from './contracts.js';
import type { BookingDependencies, CalendarInput, CalendarResult } from './contracts.js';
import type { BookingStore } from './store.js';
import { Email } from './email.js';
import { getPurchase } from './payments.js';

const leaseMs = 2 * minute;

export class CalendarSync<P> {
  private readonly now: () => number;
  constructor(private readonly store: BookingStore, private readonly deps: BookingDependencies<P>, private readonly email: Email<P>) {
    this.now = deps.now ?? Date.now;
  }

  async retry(principal: P, sessionId: string) {
    const session = await this.store.get('sessions', sessionId);
    if (!session) throw new BookingError(404, 'session_not_found');
    const purchase = await getPurchase(this.store, session.purchaseId);
    await requireAccess(this.deps.access, principal, 'staff:calendar', purchaseTarget(purchase, sessionId));
    await this.store.transaction(async data => {
      const current = await data.get('sessions', sessionId);
      if (!current || !['confirmed', 'cancelled'].includes(current.status) || current.calendar.event === 'not_requested') {
        throw new BookingError(409, 'calendar_retry_unavailable');
      }
      const calendar = current.calendar;
      if (calendar.lease && calendar.lease.expiresAt > this.now()) throw new BookingError(409, 'calendar_sync_in_progress');
      if (current.status === 'confirmed' && calendar.failure === 'conference_failed') {
        // Google ignores a reused request ID after a terminal conference failure.
        calendar.conferenceRequestId = randomUUID();
        calendar.meet = 'pending';
      }
      calendar.dueAt = this.now();
      await data.put('sessions', current);
    });
  }

  async runDue() {
    const due = await this.store.find('sessions', { 'calendar.dueAt': { $lte: this.now() } }, {
      sort: { 'calendar.dueAt': 1 }, limit: 50,
    });
    for (const session of due) await this.sync(session._id);
  }

  private async sync(sessionId: string) {
    const id = randomUUID();
    const claimed = await this.store.transaction(async data => {
      const session = await data.get('sessions', sessionId);
      if (!session || session.calendar.dueAt === undefined || session.calendar.dueAt > this.now() ||
        (session.calendar.lease && session.calendar.lease.expiresAt > this.now())) return;
      const purchase = await getPurchase(data, session.purchaseId);
      session.calendar.dueAt = this.now() + leaseMs;
      session.calendar.lease = { id, expiresAt: session.calendar.dueAt };
      await data.put('sessions', session);
      return { session, purchase };
    });
    if (!claimed) return;
    const { session, purchase } = claimed;
    const { calendar } = session;
    let result: CalendarResult | undefined;
    let failure = false;
    const input: CalendarInput = {
      sessionId, eventId: calendar.eventId, conferenceRequestId: calendar.conferenceRequestId,
      start: session.start, end: session.end, zone: session.zone,
      serviceName: purchase.service.name, online: purchase.service.online, revision: session.revision,
    };
    try {
      if (session.status === 'cancelled') await this.deps.calendar.cancel(input);
      else {
        result = await this.deps.calendar.sync(input);
        if (result.meet === 'ready' && !safeJoinUrl(result.joinUrl)) throw new Error('Invalid joining URL');
      }
    } catch { failure = true; }
    await this.store.transaction(async data => {
      const current = await data.get('sessions', sessionId);
      if (!current || current.calendar.lease?.id !== id) return;
      const state = current.calendar;
      delete state.lease;
      if (current.revision !== session.revision || state.conferenceRequestId !== calendar.conferenceRequestId) {
        state.dueAt = this.now();
      } else if (failure) {
        state.event = 'failed';
        state.failure = 'calendar_sync_failed';
        state.dueAt = this.now() + minute;
      } else if (session.status === 'cancelled') {
        state.event = 'cancelled';
        state.meet = 'cancelled';
        state.appliedRevision = current.revision;
        delete state.joinUrl;
        delete state.failure;
        delete state.dueAt;
      } else if (result) {
        const oldUrl = state.joinUrl;
        state.event = 'ready';
        state.appliedRevision = current.revision;
        state.meet = result.meet;
        state.joinUrl = result.meet === 'ready' ? result.joinUrl : undefined;
        state.failure = result.meet === 'failed' ? 'conference_failed' : undefined;
        state.dueAt = result.meet === 'pending' ? this.now() + minute : undefined;
        if (state.joinUrl && state.joinUrl !== oldUrl) {
          const refreshed = new Set([
            ...await this.email.queueNotice(data, purchase, current, 'confirmation', true),
            ...await this.email.queueNotice(data, purchase, current, 'rescheduled', true),
          ]);
          await this.email.queueNotice(data, purchase, current, 'meet_ready', false, refreshed);
          await this.email.queueNotice(data, purchase, current, 'reminder');
        }
      }
      await data.put('sessions', current);
    });
  }
}

function safeJoinUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'meet.google.com' && !url.username && !url.password;
  } catch { return false; }
}
