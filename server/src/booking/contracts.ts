import type { IncomingHttpHeaders } from 'node:http';

export class BookingError extends Error {
  constructor(readonly status: number, readonly code: string, readonly details?: unknown) {
    super(code);
  }
}

export const minute = 60_000;
export const day = 1440 * minute;
export type Interval = { start: number; end: number };
export type Schedule = {
  zone: string;
  stepMinutes: number;
  noticeMinutes: number;
  horizonDays: number;
  hours: { weekday: number; startMinute: number; endMinute: number }[];
};

export type Service = {
  id: string;
  name: string;
  amountMinor: number;
  currency: string;
  durationMinutes: number;
  sessionCount: 1 | 4;
  requiresIntake: boolean;
  online: boolean;
};

export type Buyer = { ownerId: string; clientId?: string; email: string };
export type Target = {
  purchaseId?: string;
  sessionId?: string;
  ownerId?: string;
  clientId?: string;
  serviceId?: string;
  source?: MailSource;
};
export type Action =
  | 'availability' | 'purchase:create' | 'purchase:read' | 'checkout'
  | 'client:bookings' | 'session:read' | 'session:reschedule' | 'session:cancel' | 'meet:read'
  | 'staff:list' | 'staff:read' | 'staff:schedule' | 'staff:resolve'
  | 'staff:payment' | 'staff:calendar' | 'email:submit' | 'email:read';

export type Access<P> = {
  buyer(principal: P): Promise<Buyer | undefined>;
  allows(principal: P, action: Action, target: Target): Promise<boolean>;
  acceptedIntake(input: { reference: string; buyer: Buyer; serviceId: string; receiptToken?: string }): Promise<boolean>;
  approvedEmail?(principal: P, source: MailSource, draft: Draft, target: Target): Promise<boolean>;
  staffLinks?(principal: P, target: Target & { intakeId?: string }): Promise<unknown>;
};

export type AppointmentStatus = 'awaiting_payment' | 'confirmation_pending' | 'unavailable' | 'confirmed' | 'cancelled' | 'expired';
export type Purchase = {
  _id: string;
  requestKey: string;
  requestHash: string;
  buyer: Buyer;
  service: Service;
  intakeId?: string;
  sessionIds: string[];
  createdAt: number;
  expiresAt: number;
  unpaidClosedAt?: number;
  attemptIds: string[];
  paidAttemptId?: string;
  confirmAt?: number;
  attention: ('slot_unavailable' | 'paid_after_expiry_or_cancellation' | 'multiple_payments' | 'provider_mismatch' | 'refund' | 'calendar_unavailable')[];
};

export type CalendarState = {
  eventId: string;
  conferenceRequestId: string;
  event: 'not_requested' | 'pending' | 'ready' | 'failed' | 'cancelled';
  meet: 'not_requested' | 'pending' | 'ready' | 'failed' | 'cancelled';
  appliedRevision?: number;
  joinUrl?: string;
  failure?: 'calendar_sync_failed' | 'conference_failed';
  dueAt?: number;
  lease?: { id: string; expiresAt: number };
};

export type Appointment = Interval & {
  _id: string;
  purchaseId: string;
  clientId?: string;
  zone: string;
  status: AppointmentStatus;
  revision: number;
  calendar: CalendarState;
};

export type AppointmentView = {
  sessionId: string;
  start: string;
  end: string;
  zone: string;
  status: AppointmentStatus;
  eventStatus: CalendarState['event'];
  meetStatus: CalendarState['meet'];
};

export type Amount = { amountMinor: number; currency: string };
export type Checkout = Amount & {
  attemptId: string;
  purchaseId: string;
  serviceId: string;
};
export type PaymentStatus = 'pending' | 'successful' | 'failed' | 'cancelled';
export type PaymentObservation = Checkout & {
  eventId: string;
  providerAttemptId: string;
  status: PaymentStatus;
  refundedMinor?: number;
};
export type PaymentAttempt = Checkout & {
  _id: string;
  status: PaymentStatus;
  refundedMinor: number;
  createdAt: number;
  updatedAt: number;
  providerAttemptId?: string;
  checkoutUrl?: string;
  verificationIssue?: 'provider_mismatch';
};

export type Webhook = { headers: IncomingHttpHeaders; body: Buffer };
export interface Gateway {
  /** Must reuse the same provider attempt on replay of attemptId, including after a timeout. */
  createCheckout(quote: Checkout): Promise<{ providerAttemptId: string; url: string }>;
  /** Authenticate the raw message and verify any required server-to-server payment data. */
  verify(message: Webhook): Promise<PaymentObservation | undefined>;
  /** Authenticated provider read for staff reconciliation. */
  inspect(attempt: Checkout & { providerAttemptId: string }): Promise<PaymentObservation | undefined>;
}

export type CalendarInput = Interval & {
  sessionId: string;
  eventId: string;
  conferenceRequestId: string;
  zone: string;
  serviceName: string;
  online: boolean;
  revision: number;
};
export type CalendarResult =
  | { meet: 'not_requested' | 'pending' | 'failed' }
  | { meet: 'ready'; joinUrl: string };
export interface Calendar {
  busy(interval: Interval, excludeEventId?: string): Promise<Interval[]>;
  sync(input: CalendarInput): Promise<CalendarResult>;
  cancel(input: CalendarInput): Promise<void>;
}

export type MailSource = { type: 'intake' | 'enquiry' | 'follow_up' | 'booking'; id: string };
export type FollowUpGuard = { sessionId: string; revision: number };
export type Draft = { to: string; subject: string; text: string };
export type NoticeKind = 'confirmation' | 'rescheduled' | 'cancelled' | 'reminder' | 'meet_ready';
export type Notice = {
  kind: NoticeKind;
  serviceName: string;
  start: string;
  end: string;
  zone: string;
  purchaseId: string;
  sessionId: string;
  sessionNumber: number;
  sessionCount: number;
  programmeSessions?: readonly { number: number; start: string; zone: string; status: AppointmentStatus }[];
  visitorEmail: string;
  localStart: string;
  localEnd: string;
  joinUrl?: string;
};
export type MailDelivery = 'queued' | 'sending' | 'accepted' | 'delivered' | 'failed' | 'cancelled';
export type MailReceipt = { eventId: string; mailId: string; providerMessageId: string; status: 'delivered' | 'failed' };
export interface MailProvider {
  /** Honour the deadline and deduplicate on id across retries, including ambiguous timeouts. */
  send(input: Draft & { id: string }, signal: AbortSignal): Promise<{ providerMessageId: string }>;
  verify?(message: Webhook): Promise<MailReceipt | undefined>;
}
export type MailRecord = Draft & {
  _id: string;
  source: MailSource;
  status: MailDelivery;
  dueAt: number;
  createdAt: number;
  providerMessageId?: string;
  booking?: { purchaseId: string; sessionId: string; revision: number; kind: NoticeKind | 'follow_up'; includesJoiningDetails?: boolean };
  attempts: { startedAt: number; endedAt?: number; status: 'sending' | 'accepted' | 'failed'; failure?: string }[];
  lease?: { id: string; expiresAt: number };
  failure?: string;
};

export type BookingPolicy = {
  flow: 'pay_before_confirmation_without_hold';
  unpaidMinutes: number;
  maxPaymentAttempts: number;
  /** Omit reminders until their timing has been approved. */
  reminderBeforeMinutes?: number;
  eligible?(buyer: Buyer, service: Service): Promise<boolean>;
  /** Required for programmes. Use the business zone and the full proposed schedule. */
  programme?(input: {
    operation: 'create' | 'resolve' | 'reschedule' | 'cancel';
    service: Service;
    previous: readonly Appointment[];
    proposed: readonly Appointment[];
  }): boolean;
  change(input: {
    operation: 'reschedule' | 'cancel' | 'resolve';
    purchase: Purchase;
    session?: Appointment;
    starts: readonly number[];
    now: number;
  }): boolean;
  /** The configured sender is owned by MailProvider. Return approved recipients and copy. */
  notices?(notice: Notice): readonly { recipientKey: string; draft: Draft }[];
};

export type BookingDependencies<P> = {
  access: Access<P>;
  catalogue(serviceId: string): Promise<Service | undefined>;
  policy: BookingPolicy;
  calendar: Calendar;
  gateway?: Gateway;
  mail?: MailProvider;
  publishConfirmations?: boolean;
  now?: () => number;
};

export interface BookingConfirmation {
  _id: string;
  sessionId: string;
  clientId: string;
  revision: number;
  occurredAt: number;
  published: boolean;
}

export const purchaseTarget = (purchase: Purchase, sessionId?: string): Target => ({
  purchaseId: purchase._id,
  sessionId,
  ownerId: purchase.buyer.ownerId,
  clientId: purchase.buyer.clientId,
  serviceId: purchase.service.id,
});

export async function requireAccess<P>(access: Access<P>, principal: P, action: Action, target: Target = {}) {
  if (!await access.allows(principal, action, target)) throw new BookingError(403, 'forbidden');
}
