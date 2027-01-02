import type { ComponentType } from 'react';
import type { api } from '../ruhmaya/api.js';

export type ApiRequest = typeof api;

export interface Amount { amountMinor: number; currency: string }
export interface Service extends Amount {
  programme?: string;
  format?: 'online' | 'in_person';
  id: string;
  name: string;
  description: string | null;
  durationMinutes: number | null;
  sessionCount: number | null;
  programmeWeeks: number | null;
  priceBasis: 'programme' | 'session' | null;
  intakeRequired: boolean | null;
  schedulingEligible: boolean;
  pendingTerms: readonly string[];
}

export interface Slot { start: string; end: string }
export interface Availability { zone: string; slots: Slot[] }
export type AppointmentStatus = 'awaiting_payment' | 'confirmation_pending' | 'confirmed' | 'unavailable' | 'cancelled' | 'expired';
type CalendarStatus = 'not_requested' | 'pending' | 'ready' | 'failed' | 'cancelled';
type DeliveryStatus = 'not_requested' | 'queued' | 'sending' | 'accepted' | 'delivered' | 'failed' | 'cancelled';
type PaymentStatus = 'not_started' | 'pending' | 'successful' | 'failed' | 'cancelled';

export interface Appointment extends Slot {
  sessionId: string;
  zone: string;
  status: AppointmentStatus;
  eventStatus: CalendarStatus;
  meetStatus: CalendarStatus;
  instructorId?: string;
  changes: { cancel: boolean; reschedule: boolean };
  joinUrl?: string;
  email?: { appointmentNotice: DeliveryStatus; joiningInstructions: DeliveryStatus };
}

export type NextAction = 'upload_receipt' | 'awaiting_verification' | 'checkout' | 'resume_checkout' | 'retry_payment' | 'wait_for_payment' |
  'fill_onboarding_form' | 'wait_for_confirmation' | 'view_appointment' | 'contact_staff';

export interface PurchaseResult {
  purchaseId: string;
  bookingNumber: string;
  service: { id: string; name: string; sessionCount: number };
  format: 'online' | 'in_person';
  /** Set for in-person bookings that still have a session to attend. */
  inPersonAddress?: string;
  payment: Amount & { status: PaymentStatus; refundedMinor: number; rejectionReason?: string };
  sessions: Appointment[];
  expiresAt: string;
  nextAction: NextAction;
}
export const staffListStatuses = ['to_verify', 'awaiting_payment', 'confirmed', 'needs_resolution', 'closed', 'all'] as const;
export type StaffListStatus = typeof staffListStatuses[number];
export interface BookingPage {
  items: (PurchaseResult & {
    attention: string[]; status?: StaffListStatus; reference?: string; receiptUploadedAt?: string;
  })[];
  next?: string;
}
interface EmailDelivery {
  id: string;
  status: DeliveryStatus;
  dueAt: number;
  failure?: string;
  booking?: { kind: string; revision: number };
  attempts: { startedAt: number; endedAt?: number; status: string; failure?: string }[];
}
interface StaffAppointment extends Omit<Appointment, 'email'> {
  revision: number;
  calendar: { joinUrl?: string; eventId?: string; conferenceRequestId?: string; failure?: string; nextCheck?: number };
  links?: { intake?: { _id: string }; extra?: unknown };
  email?: EmailDelivery[];
}
export interface StaffPurchase {
  purchaseId: string;
  bookingNumber: string;
  service: { id: string; name: string; sessionCount: number };
  format: 'online' | 'in_person';
  inPersonAddress?: string;
  clientId?: string;
  clientNumber?: string;
  instructorId?: string;
  expiresAt: string;
  paidAttemptId?: string;
  attention: string[];
  payment: (Amount & {
    attemptId: string;
    status: PaymentStatus;
    refundedMinor: number;
    createdAt: number;
    updatedAt: number;
    method?: 'manual_upi' | 'gateway';
    receipt?: { duplicateOf?: string[] };
    reference?: string;
    providerAttemptId?: string;
    verificationIssue?: string;
  })[];
  sessions: StaffAppointment[];
}

export interface SyncedCalendarEvent {
  eventId: string;
  start: string;
  end: string;
  timeZone: string;
  status: 'confirmed' | 'tentative' | 'cancelled';
  transparency: 'opaque' | 'transparent';
  allDay: boolean;
  summary?: string;
  meetUrl?: string;
  isBooking: boolean;
  sessionId?: string;
  syncedAt: string;
}

export interface CalendarSyncView {
  connected: boolean;
  calendarId: string;
  sync: {
    calendarId: string;
    timeZone?: string;
    status: 'idle' | 'ok' | 'failed';
    lastAttemptAt?: number;
    lastSyncedAt?: number;
    lastError?: string;
    eventCount: number;
  };
  events: SyncedCalendarEvent[];
}

export interface InstructorScheduleView {
  instructorId: string;
  configured: boolean;
  active: boolean;
  zone?: string;
  hours?: { weekday: number; startMinute: number; endMinute: number }[];
  blocked: { start: number; end: number; reason?: string }[];
}

export interface Schedule {
  zone: string;
  stepMinutes: number;
  noticeMinutes: number;
  horizonDays: number;
  hours: { weekday: number; startMinute: number; endMinute: number }[];
}

export interface AgendaItem extends Slot {
  sessionId: string;
  purchaseId: string;
  bookingNumber: string;
  status: AppointmentStatus | 'to_verify' | 'needs_resolution';
  service: string;
  reference: string;
  format: 'online' | 'in_person';
}
export interface Agenda { zone: string; hours: Schedule['hours']; items: AgendaItem[] }

export type StaffIdentity = { kind: 'staff'; id: string; role: 'owner' | 'instructor' };
export interface AcceptedIntake { serviceId: string; intakeId: string; receiptToken?: string }
export interface IntakeProps {
  serviceId: string;
  onAccepted: (receipt: AcceptedIntake) => void;
}
export interface BookingIntegration {
  request?: ApiRequest;
  client?: { state: 'loading' | 'anonymous' | 'unconfigured' | 'error' } | { state: 'authenticated'; id: string };
  clientSignIn?: (returnTo: string) => string | undefined;
  retryIdentity?: () => void;
  navigate?: (href: string) => void;
  clearIntake?: (serviceId: string) => void;
  staff?: StaffIdentity;
  Intake?: ComponentType<IntakeProps>;
  acceptedIntake?: AcceptedIntake;
  intakePath?: (intakeId: string) => string;
  historyPath?: (clientId: string) => string;
  sessionToolsPath?: (sessionId: string) => string;
  enquiryPath?: string;
}
