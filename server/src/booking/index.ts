import { Booking } from './booking.js';
import { CalendarSync } from './calendar.js';
import type { BookingDependencies } from './contracts.js';
import { Email } from './email.js';
import { Payments } from './payments.js';
import type { BookingStore } from './store.js';

export * from './contracts.js';
export { createMongoBookingStore } from './store.js';
export type { BookingStore, BookingData, BookingQuery, Collection } from './store.js';
export { createBookingRouters } from './routes.js';
export { createGoogleCalendar } from './google-calendar.js';

export function createBooking<P>(store: BookingStore, deps: BookingDependencies<P>) {
  const { policy } = deps;
  if (policy.flow !== 'pay_before_confirmation_without_hold' ||
    !Number.isSafeInteger(policy.unpaidMinutes) || policy.unpaidMinutes <= 0 || policy.unpaidMinutes > 30 * 1440 ||
    !Number.isSafeInteger(policy.maxPaymentAttempts) || policy.maxPaymentAttempts <= 0 || policy.maxPaymentAttempts > 20 ||
    (policy.reminderBeforeMinutes !== undefined &&
      (!Number.isSafeInteger(policy.reminderBeforeMinutes) || policy.reminderBeforeMinutes < 0 || policy.reminderBeforeMinutes > 180 * 1440))) {
    throw new Error('Invalid booking policy');
  }
  const email = new Email(store, deps);
  const payments = new Payments(store, deps);
  const booking = new Booking(store, deps, email);
  const calendar = new CalendarSync(store, deps, email);
  return { booking, payments, calendar, email };
}

export function startBookingWorkers<P>(feature: ReturnType<typeof createBooking<P>>, options: {
  pollMs?: number;
  onError?(worker: 'booking' | 'calendar' | 'email'): void;
} = {}) {
  let stopping = false;
  let timer: ReturnType<typeof setTimeout>;
  let active: Promise<void> | undefined;
  function schedule(delay: number) {
    timer = setTimeout(() => { active = run(); }, delay).unref();
  }
  async function run() {
    for (const worker of ['booking', 'calendar', 'email'] as const) {
      if (stopping) return;
      try { await feature[worker].runDue(); }
      catch { options.onError?.(worker); }
    }
    if (!stopping) schedule(options.pollMs ?? 5000);
  }
  schedule(0);
  return async () => {
    stopping = true;
    clearTimeout(timer);
    await active;
  };
}
