import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { BookingError, minute, purchaseTarget, requireAccess } from './contracts.js';
import type {
  Appointment, BookingDependencies, Draft, FollowUpGuard, MailRecord, MailSource, NoticeKind, Purchase, Webhook,
} from './contracts.js';
import type { BookingData, BookingStore } from './store.js';

const draftSchema = z.object({
  to: z.email().max(320),
  subject: z.string().min(1).max(250).regex(/^[^\r\n]+$/),
  text: z.string().min(1).max(25_000),
});
const receiptSchema = z.object({
  eventId: z.string().min(1).max(256),
  mailId: z.string().regex(/^[a-f0-9]{64}$/),
  providerMessageId: z.string().min(1).max(256),
  status: z.enum(['delivered', 'failed']),
});
const hash = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const maxAttempts = 4;
const leaseMs = minute;

export function deliveryView(mail: MailRecord) {
  const { _id: id, source, status, dueAt, attempts, failure, booking } = mail;
  return { id, source, status, dueAt, attempts, failure, booking };
}

export async function visitorDelivery(data: BookingData, session: Appointment, email: string) {
  const records = await data.find('email', {
    'source.type': 'booking', 'source.id': session._id, 'booking.revision': session.revision, to: email,
  }, { sort: { createdAt: -1 } });
  const appointment = records.find(mail => ['confirmation', 'rescheduled', 'cancelled'].includes(mail.booking?.kind ?? ''));
  const joining = records.find(mail => mail.booking?.includesJoiningDetails && mail.status === 'delivered') ??
    records.find(mail => mail.booking?.includesJoiningDetails && mail.status === 'accepted') ??
    records.find(mail => mail.booking?.includesJoiningDetails);
  return { appointmentNotice: appointment?.status ?? 'not_requested', joiningInstructions: joining?.status ?? 'not_requested' };
}

export class Email<P> {
  private readonly now: () => number;
  constructor(private readonly store: BookingStore, private readonly deps: BookingDependencies<P>) {
    this.now = deps.now ?? Date.now;
  }

  async submit(principal: P, source: MailSource & { type: 'intake' | 'enquiry' | 'follow_up' }, key: string, draft: Draft, guard?: FollowUpGuard) {
    const message = draftSchema.parse(draft);
    if (source.type === 'follow_up' && (!guard || !Number.isSafeInteger(guard.revision))) {
      throw new BookingError(422, 'follow_up_booking_revision_required');
    }
    if (source.type !== 'follow_up' && guard) throw new BookingError(422, 'invalid_email_source');
    const purchase = guard && await this.bookingPurchase(guard.sessionId);
    const target = { ...(purchase && purchaseTarget(purchase, guard?.sessionId)), source };
    // This check is for the exact approved recipient and content, as well as the source record.
    if (!this.deps.access.approvedEmail ||
      !await this.deps.access.approvedEmail(principal, source, message, target)) throw new BookingError(403, 'email_recipient_or_content_forbidden');
    await requireAccess(this.deps.access, principal, 'email:submit', target);
    return this.enqueue(source, key, message, purchase && guard && { ...guard, purchaseId: purchase._id, kind: 'follow_up' });
  }

  /** Trust boundary for server-side owners that have already verified the submission and recipient. */
  async enqueueApproved(source: MailSource & { type: 'intake' | 'enquiry' }, key: string, draft: Draft) {
    return this.enqueue(source, key, draft);
  }

  private async enqueue(source: MailSource & { type: 'intake' | 'enquiry' | 'follow_up' }, key: string, draft: Draft,
    booking?: MailRecord['booking']) {
    if (!source.id || source.id.length > 128 || !key || key.length > 128 || !['intake', 'enquiry', 'follow_up'].includes(source.type)) {
      throw new BookingError(422, 'invalid_email_source');
    }
    const message = draftSchema.parse(draft);
    return this.store.transaction(async data => {
      const id = hash([source.type, source.id, key]);
      const existing = await data.get('email', id);
      if (existing) {
        if (existing.to !== message.to || existing.subject !== message.subject || existing.text !== message.text ||
          existing.booking?.sessionId !== booking?.sessionId || existing.booking?.revision !== booking?.revision) {
          throw new BookingError(409, 'email_key_reused');
        }
        return deliveryView(existing);
      }
      if (booking) {
        const session = await data.get('sessions', booking.sessionId);
        if (session?.status !== 'confirmed' || session.revision !== booking.revision) {
          throw new BookingError(409, 'appointment_changed');
        }
      }
      const mail: MailRecord = {
        ...message, _id: id, source, status: 'queued', dueAt: this.now(), createdAt: this.now(), attempts: [], booking,
      };
      await data.put('email', mail);
      return deliveryView(mail);
    });
  }

  async approvedStatus(source: MailSource & { type: 'intake' | 'enquiry' }, key: string) {
    const mail = await this.store.get('email', hash([source.type, source.id, key]));
    return mail && deliveryView(mail);
  }

  async status(principal: P, source: MailSource) {
    const target = source.type === 'booking'
      ? purchaseTarget(await this.bookingPurchase(source.id), source.id)
      : {};
    await requireAccess(this.deps.access, principal, 'email:read', { ...target, source });
    const records = await this.store.find('email', { 'source.type': source.type, 'source.id': source.id });
    return records.map(deliveryView);
  }

  async followUpStatus(principal: P, sourceId: string, key: string) {
    const source = { type: 'follow_up', id: sourceId } as const;
    const mail = await this.store.get('email', hash([source.type, source.id, key]));
    if (!mail?.booking) return;
    const purchase = await this.bookingPurchase(mail.booking.sessionId);
    await requireAccess(this.deps.access, principal, 'email:read', { ...purchaseTarget(purchase, mail.booking.sessionId), source });
    return deliveryView(mail);
  }

  private async bookingPurchase(sessionId: string) {
    const session = await this.store.get('sessions', sessionId);
    const purchase = session && await this.store.get('purchases', session.purchaseId);
    if (!purchase) throw new BookingError(404, 'session_not_found');
    return purchase;
  }

  async prepareChange(data: BookingData, session: Appointment) {
    const waiting = await data.find('email', { 'booking.sessionId': session._id, status: { $in: ['queued', 'sending'] } });
    for (const mail of waiting) {
      if (mail.lease && mail.lease.expiresAt > this.now()) throw new BookingError(409, 'email_dispatch_in_progress');
      mail.status = 'cancelled';
      if (mail.attempts.at(-1)?.status === 'sending') this.failAttempt(mail, 'send_outcome_unknown');
      delete mail.lease;
      await data.put('email', mail);
    }
  }

  async queueNotice(data: BookingData, purchase: Purchase, session: Appointment, kind: NoticeKind, refreshOnly = false, skip = new Set<string>()) {
    const updated = new Set<string>();
    if (!this.deps.policy.notices) return updated;
    const now = this.now();
    let dueAt = now;
    if (kind === 'reminder') {
      const before = this.deps.policy.reminderBeforeMinutes;
      if (before === undefined || session.start <= now) return updated;
      dueAt = Math.max(now, session.start - before * minute);
    }
    const format = new Intl.DateTimeFormat('en-IN', { timeZone: session.zone, dateStyle: 'long', timeStyle: 'short' });
    const programmeSessions = [];
    if (purchase.sessionIds.length > 1) {
      for (const [index, id] of purchase.sessionIds.entries()) {
        const item = id === session._id ? session : await data.get('sessions', id);
        if (item) programmeSessions.push({ number: index + 1, start: new Date(item.start).toISOString(), zone: item.zone, status: item.status });
      }
    }
    const notice = {
      kind, serviceName: purchase.service.name, start: new Date(session.start).toISOString(),
      end: new Date(session.end).toISOString(), localStart: format.format(session.start), localEnd: format.format(session.end),
      zone: session.zone, purchaseId: purchase._id, sessionId: session._id, sessionCount: purchase.sessionIds.length,
      sessionNumber: purchase.sessionIds.indexOf(session._id) + 1, visitorEmail: purchase.buyer.email,
      programmeSessions: programmeSessions.length ? programmeSessions : undefined,
      joinUrl: session.status === 'confirmed' && session.calendar.meet === 'ready' ? session.calendar.joinUrl : undefined,
    };
    let drafts;
    try {
      const seen = new Set<string>();
      drafts = this.deps.policy.notices(notice).map(({ recipientKey, draft }) => {
        if (!recipientKey || seen.has(recipientKey)) throw new Error('Invalid booking notice recipient key');
        seen.add(recipientKey);
        return { recipientKey, message: draftSchema.parse(draft) };
      });
    } catch {
      const id = hash(['booking_notice_failure', session._id, session.revision, kind]);
      await data.put('email', {
        _id: id, source: { type: 'booking', id: session._id }, status: 'failed',
        to: '', subject: '', text: '', dueAt, createdAt: now, attempts: [], failure: 'notice_configuration_invalid',
        booking: { purchaseId: purchase._id, sessionId: session._id, revision: session.revision, kind },
      });
      return updated;
    }
    for (const { recipientKey, message } of drafts) {
      if (skip.has(message.to)) continue;
      const id = hash(['booking', session._id, session.revision, kind, recipientKey]);
      const existing = await data.get('email', id);
      if (refreshOnly && !existing) continue;
      if (existing && ((!refreshOnly && kind !== 'reminder') || existing.status !== 'queued' || existing.attempts.length > 0)) continue;
      await data.put('email', {
        ...message, _id: id, source: { type: 'booking', id: session._id }, status: 'queued',
        dueAt: existing?.dueAt ?? dueAt, createdAt: existing?.createdAt ?? now, attempts: [],
        booking: {
          purchaseId: purchase._id, sessionId: session._id, revision: session.revision, kind,
          includesJoiningDetails: Boolean(notice.joinUrl && message.text.includes(notice.joinUrl)),
        },
      });
      updated.add(message.to);
    }
    return updated;
  }

  async runDue() {
    if (!this.deps.mail) return;
    const due = await this.store.find('email', {
      status: { $in: ['queued', 'sending'] }, dueAt: { $lte: this.now() },
    }, { sort: { dueAt: 1 }, limit: 50 });
    for (const record of due) await this.dispatch(record._id);
  }

  async callback(webhook: Webhook) {
    const verified = await this.deps.mail?.verify?.(webhook);
    if (!verified) throw new BookingError(401, 'unverified_mail_receipt');
    const receipt = receiptSchema.parse(verified);
    await this.store.transaction(async data => {
      const previous = await data.get('emailEvents', receipt.eventId);
      if (previous) {
        if (Object.entries(receipt).some(([key, value]) => previous.receipt[key as keyof typeof receipt] !== value)) {
          throw new BookingError(409, 'mail_receipt_mismatch');
        }
        return;
      }
      const mail = await data.get('email', receipt.mailId);
      if (!mail || !mail.attempts.length || (mail.providerMessageId && mail.providerMessageId !== receipt.providerMessageId)) {
        throw new BookingError(409, 'mail_receipt_mismatch');
      }
      await data.put('emailEvents', { _id: receipt.eventId, receipt });
      mail.providerMessageId = receipt.providerMessageId;
      // A signed receipt is also evidence that the provider accepted the send.
      const attempt = mail.attempts.at(-1);
      if (attempt?.status === 'sending') {
        attempt.status = 'accepted';
        attempt.endedAt = this.now();
      }
      if (mail.status !== 'delivered') {
        mail.status = receipt.status;
        mail.failure = receipt.status === 'failed' ? 'provider_delivery_failed' : undefined;
      }
      delete mail.lease;
      await data.put('email', mail);
    });
  }

  private async dispatch(id: string) {
    const leaseId = randomUUID();
    const mail = await this.store.transaction(async data => {
      const item = await data.get('email', id);
      if (!item || !['queued', 'sending'].includes(item.status) || item.dueAt > this.now()) return;
      if (item.booking) {
        const { sessionId, revision, kind } = item.booking;
        const session = await data.get('sessions', sessionId);
        const expected = kind === 'cancelled' ? 'cancelled' : 'confirmed';
        if (!session || session.revision !== revision || session.status !== expected ||
          (kind === 'reminder' && session.start <= this.now())) {
          item.status = 'cancelled';
          if (item.attempts.at(-1)?.status === 'sending') this.failAttempt(item, 'send_outcome_unknown');
          delete item.lease;
          await data.put('email', item);
          return;
        }
      }
      if (item.status === 'sending') this.failAttempt(item, 'send_outcome_unknown');
      if (item.attempts.length >= maxAttempts) {
        item.status = 'failed';
        delete item.lease;
        await data.put('email', item);
        return;
      }
      item.status = 'sending';
      item.dueAt = this.now() + leaseMs;
      item.lease = { id: leaseId, expiresAt: item.dueAt };
      item.attempts.push({ status: 'sending', startedAt: this.now() });
      await data.put('email', item);
      return item;
    });
    if (!mail || !this.deps.mail) return;
    let providerMessageId: string | undefined;
    try {
      const result = await this.deps.mail.send({ id, to: mail.to, subject: mail.subject, text: mail.text },
        AbortSignal.timeout(30_000));
      if (result.providerMessageId && result.providerMessageId.length <= 256) providerMessageId = result.providerMessageId;
    } catch { /* Unacknowledged sends reuse the same provider key. */ }
    await this.store.transaction(async data => {
      const item = await data.get('email', id);
      if (!item || item.lease?.id !== leaseId) return;
      delete item.lease;
      if (providerMessageId) {
        const attempt = item.attempts.at(-1)!;
        attempt.status = 'accepted';
        attempt.endedAt = this.now();
        item.status = 'accepted';
        item.providerMessageId = providerMessageId;
        delete item.failure;
      } else {
        this.failAttempt(item, 'provider_send_unacknowledged');
        item.status = item.attempts.length < maxAttempts ? 'queued' : 'failed';
        item.dueAt = this.now() + item.attempts.length * minute;
      }
      await data.put('email', item);
    });
  }

  private failAttempt(item: MailRecord, failure: string) {
    const attempt = item.attempts.at(-1)!;
    attempt.status = 'failed';
    attempt.endedAt = this.now();
    attempt.failure = failure;
    item.failure = failure;
  }
}
