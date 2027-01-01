import { createHash, randomUUID } from 'node:crypto';
import { logger } from '../brainer/observe.js';
import { BookingError, bookingNumber, day, minute, requireAccess } from './contracts.js';
import type {
  Appointment, BookingDependencies, MailRecord, NotificationKind, NotificationRecord, PaymentAttempt, Purchase, PushDevice,
  PushJob, PushMessage, PushResult, PushSubscription,
} from './contracts.js';
import type { BookingData, BookingStore } from './store.js';

const pageSize = 30;
const unreadLimit = 100;
const maxAttempts = 4;
const maxDevices = 10;
const leaseMs = minute;
const waiting = { $in: ['queued', 'sending'] };
const hash = (parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const deviceId = (endpoint: string) => hash(['device', endpoint]);

function shortTime({ start, zone }: Pick<Appointment, 'start' | 'zone'>) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: zone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(start);
}

/**
 * What the owner is told, in the bell and on their devices. Anyone holding the phone can read a push, so the text
 * carries the event, booking number and session time, and never a name, email, amount, reference or answer.
 */
export class Notifications<P> {
  private readonly now: () => number;
  constructor(private readonly store: BookingStore, private readonly deps: BookingDependencies<P>) {
    this.now = deps.now ?? Date.now;
  }

  async receiptToCheck(data: BookingData, purchase: Purchase, attempt: PaymentAttempt) {
    await this.recordBooking(data, purchase, 'receipt_to_check', attempt._id, 'Receipt to check', await this.firstSession(data, purchase));
  }

  async paymentReviewed(data: BookingData, purchase: Purchase, attempt: PaymentAttempt, decision: 'approve' | 'reject') {
    // The owner has just clicked the button, so this is only listed.
    await (decision === 'approve'
      ? this.recordBooking(data, purchase, 'payment_approved', attempt._id, 'Payment approved', undefined, false)
      : this.recordBooking(data, purchase, 'payment_rejected', attempt._id, 'Payment rejected', undefined, false));
  }

  async bookingConfirmed(data: BookingData, purchase: Purchase, first: Appointment) {
    await this.recordBooking(data, purchase, 'booking_confirmed', purchase._id, 'Booking confirmed', shortTime(first));
  }

  async bookingUnavailable(data: BookingData, purchase: Purchase) {
    await this.recordBooking(data, purchase, 'booking_attention', purchase._id + ':' + purchase.paidAttemptId,
      'Booking needs attention', 'The slot is not available');
  }

  /** Call where a send result is saved. Mail other than a finished reminder is ignored. */
  async reminderResult(data: BookingData, mail: MailRecord) {
    if (mail.booking?.kind !== 'reminder' || !['accepted', 'delivered', 'failed'].includes(mail.status)) return;
    const purchase = await data.get('purchases', mail.booking.purchaseId);
    const session = await data.get('sessions', mail.booking.sessionId);
    if (!purchase || !session) return;
    await (mail.status === 'failed'
      ? this.recordBooking(data, purchase, 'reminder_failed', mail._id, 'Reminder email failed')
      : this.recordBooking(data, purchase, 'reminder_sent', mail._id, 'Reminder sent', 'Session ' + shortTime(session)));
  }

  /** Submissions live outside the booking store. Repeating this for the same submission changes nothing. */
  async submission(kind: 'intake' | 'enquiry', submissionId: string, serviceName?: string) {
    await this.store.transaction(data => this.record(data, kind, submissionId, kind === 'intake'
      ? { title: 'New onboarding form', body: serviceName ?? 'Open to read it', path: '/owner/intakes/' + encodeURIComponent(submissionId) }
      : { title: 'New enquiry', body: 'Open to read it', path: '/owner/enquiries/' + encodeURIComponent(submissionId) }));
    this.deps.onWorkQueued?.();
  }

  async list(principal: P, before?: string) {
    const staffId = await this.owner(principal);
    const newest = { sort: { createdAt: -1, _id: -1 }, limit: pageSize + 1 } as const;
    let rows: NotificationRecord[];
    if (before) {
      const cursor = await this.store.get('notifications', before);
      if (!cursor) throw new BookingError(404, 'notification_not_found');
      const sameTime = await this.store.find('notifications', { createdAt: cursor.createdAt, _id: { $lt: cursor._id } }, newest);
      const earlier = await this.store.find('notifications', { createdAt: { $lt: cursor.createdAt } }, newest);
      rows = [...sameTime, ...earlier].slice(0, pageSize + 1);
    } else {
      rows = await this.store.find('notifications', {}, newest);
    }
    const unread = await this.store.find('notifications', { readBy: { $ne: staffId } }, { limit: unreadLimit });
    return {
      items: rows.slice(0, pageSize).map(({ _id, kind, title, body, path, createdAt, readBy }) => ({
        id: _id, kind, title, body, path, createdAt: new Date(createdAt).toISOString(), read: readBy.includes(staffId),
      })),
      /** Stops at 100, which is shown as 99+. */
      unread: unread.length,
      nextCursor: rows.length > pageSize ? rows[pageSize - 1]._id : null,
    };
  }

  async markRead(principal: P, input: { ids: string[] } | { upTo: string }) {
    const staffId = await this.owner(principal);
    const mark = async (data: BookingData, rows: (NotificationRecord | undefined)[]) => {
      for (const row of rows) {
        if (row && !row.readBy.includes(staffId)) await data.put('notifications', { ...row, readBy: [...row.readBy, staffId] });
      }
      return rows.length;
    };
    if ('ids' in input) {
      await this.store.transaction(async data => {
        for (const id of input.ids) await mark(data, [await data.get('notifications', id)]);
      });
      return;
    }
    const last = await this.store.get('notifications', input.upTo);
    if (!last) throw new BookingError(404, 'notification_not_found');
    const unread = { createdAt: { $lte: last.createdAt }, readBy: { $ne: staffId } };
    // In batches, so that a long list doesn't hold up bookings, which share the same transaction lock.
    while (await this.store.transaction(async data => mark(data, await data.find('notifications', unread, { limit: 100 }))) === 100);
  }

  async pushKey(principal: P) {
    await this.owner(principal);
    return { publicKey: this.deps.push?.publicKey ?? null };
  }

  /** Also called on every owner page load, which keeps the device registered after a password change. */
  async registerDevice(principal: P, subscription: PushSubscription) {
    const accountId = await this.owner(principal);
    const credentialVersion = this.deps.ownerCredential?.(accountId);
    if (!this.deps.push || !credentialVersion) throw new BookingError(409, 'push_unconfigured');
    await this.store.transaction(async data => {
      const _id = deviceId(subscription.endpoint);
      const now = this.now();
      const previous = await data.get('pushDevices', _id);
      await data.put('pushDevices', {
        _id, accountId, credentialVersion, ...subscription,
        createdAt: previous?.createdAt ?? now, seenAt: now, expiresAt: new Date(now + 90 * day),
      });
      const devices = await data.find('pushDevices', { accountId }, { sort: { seenAt: -1 } });
      for (const device of devices.filter(item => item._id !== _id).slice(maxDevices - 1)) await this.removeDevice(data, device._id);
    });
  }

  async forgetDevice(principal: P, endpoint: string) {
    const accountId = await this.owner(principal);
    await this.store.transaction(async data => {
      const device = await data.get('pushDevices', deviceId(endpoint));
      if (device?.accountId === accountId) await this.removeDevice(data, device._id);
    });
  }

  async testDevice(principal: P, endpoint: string) {
    const accountId = await this.owner(principal);
    if (!this.deps.push) throw new BookingError(409, 'push_unconfigured');
    await this.store.transaction(async data => {
      const device = await data.get('pushDevices', deviceId(endpoint));
      if (device?.accountId !== accountId) throw new BookingError(404, 'push_device_not_found');
      // One waiting test per device, however often the button is pressed.
      const previous = await data.get('pushJobs', hash(['test', device._id]));
      if (previous && waiting.$in.includes(previous.status)) return;
      await this.queue(data, device, hash(['test', device._id]), {
        title: 'Test notification', body: 'Notifications are working on this device.', path: '/owner/bookings', tag: 'test',
      });
    });
    this.deps.onWorkQueued?.();
  }

  async runDue() {
    const { push } = this.deps;
    if (!push) return;
    const due = await this.store.find('pushJobs', { status: waiting, dueAt: { $lte: this.now() } }, { sort: { dueAt: 1 }, limit: 50 });
    if (!due.length) return;
    const lease = randomUUID();
    const claimed = await this.store.transaction(async data => {
      const jobs: { job: PushJob; device: PushDevice }[] = [];
      for (const { _id } of due) {
        const claim = await this.claim(data, _id, lease);
        if (claim) jobs.push(claim);
      }
      return jobs;
    });
    // Sent together, so one slow push service can't hold up the rest of the worker for longer than its own timeout.
    const results = await Promise.all(claimed.map(async ({ job, device }) => ({
      id: job._id, result: await push.send({ endpoint: device.endpoint, keys: device.keys }, job.message),
    })));
    if (!results.length) return;
    await this.store.transaction(async data => {
      for (const { id, result } of results) await this.saveResult(data, id, lease, result);
    });
    for (const { result } of results) {
      if (result.outcome === 'rejected') logger.warn({ event: 'ruhmaya_push_rejected', status: result.status });
    }
  }

  private async claim(data: BookingData, id: string, lease: string) {
    const job = await data.get('pushJobs', id);
    if (!job || !waiting.$in.includes(job.status) || job.dueAt > this.now()) return;
    const device = await data.get('pushDevices', job.deviceId);
    if (!device) {
      await data.remove('pushJobs', id);
      return;
    }
    // The account was removed, is no longer an owner, or changed its password since the device was registered.
    if (this.deps.ownerCredential?.(device.accountId) !== device.credentialVersion) {
      await this.removeDevice(data, device._id);
      return;
    }
    if (job.attempts >= maxAttempts) {
      await data.put('pushJobs', { ...job, status: 'failed', lease: undefined, failure: 'send_outcome_unknown' });
      return;
    }
    const next: PushJob = { ...job, status: 'sending', attempts: job.attempts + 1, dueAt: this.now() + leaseMs, lease };
    await data.put('pushJobs', next);
    return { job: next, device };
  }

  private async saveResult(data: BookingData, id: string, lease: string, result: PushResult) {
    const job = await data.get('pushJobs', id);
    if (job?.lease !== lease) return;
    const { lease: _lease, failure: _failure, ...rest } = job;
    if (result.outcome === 'sent') return data.put('pushJobs', { ...rest, status: 'sent' });
    if (result.outcome === 'gone') return this.removeDevice(data, job.deviceId);
    const failure = result.status ? 'push_service_' + result.status : 'push_service_unreachable';
    if (result.outcome === 'rejected' || job.attempts >= maxAttempts) {
      return data.put('pushJobs', { ...rest, status: 'failed', failure });
    }
    // The push service may ask for a longer wait than ours.
    const delay = Math.min(Math.max(job.attempts * minute, result.afterMs ?? 0), day / 2);
    await data.put('pushJobs', { ...rest, status: 'queued', dueAt: this.now() + delay, failure });
  }

  private async removeDevice(data: BookingData, id: string) {
    await data.remove('pushDevices', id);
    for (const job of await data.find('pushJobs', { deviceId: id, status: waiting })) await data.remove('pushJobs', job._id);
  }

  private async firstSession(data: BookingData, purchase: Purchase) {
    const session = await data.get('sessions', purchase.sessionIds[0]);
    return session && shortTime(session);
  }

  private async recordBooking(data: BookingData, purchase: Purchase, kind: NotificationKind, identity: string, title: string,
    detail?: string, push = true) {
    const number = bookingNumber(purchase);
    await this.record(data, kind, identity, {
      title, body: detail ? number + ' · ' + detail : number, path: '/owner/bookings/' + encodeURIComponent(number),
    }, push);
  }

  /** The identity is the record's key, so a repeated request, retry or second worker adds nothing. */
  private async record(data: BookingData, kind: NotificationKind, identity: string, text: Omit<PushMessage, 'tag'>, push = true) {
    const _id = hash([kind, identity]);
    if (await data.get('notifications', _id)) return;
    const createdAt = this.now();
    await data.put('notifications', { _id, kind, ...text, createdAt, readBy: [], expiresAt: new Date(createdAt + 90 * day) });
    if (!push || !this.deps.push) return;
    for (const device of await data.find('pushDevices')) {
      await this.queue(data, device, hash([_id, device._id]), { ...text, tag: _id });
    }
  }

  private async queue(data: BookingData, device: PushDevice, _id: string, message: PushMessage) {
    const now = this.now();
    await data.put('pushJobs', {
      _id, deviceId: device._id, message, status: 'queued', attempts: 0, dueAt: now, expiresAt: new Date(now + 7 * day),
    });
  }

  private async owner(principal: P) {
    await requireAccess(this.deps.access, principal, 'staff:notifications', {});
    const staffId = this.deps.staffActorId?.(principal);
    if (!staffId) throw new BookingError(403, 'staff_identity_required');
    return staffId;
  }
}
