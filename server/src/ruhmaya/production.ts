import type { BookingPolicy } from '../booking/contracts.js';
import type { ConfigureRuhmaya } from './deployment.js';

const week = 7 * 24 * 60 * 60 * 1000;

export const bookingPolicy: BookingPolicy = {
  flow: 'pay_before_confirmation_without_hold',
  unpaidMinutes: 30,
  maxPaymentAttempts: 3,
  reviewWindowMinutes: 1440,
  reminderBeforeMinutes: [1440, 120],
  // Self Discovery: four sessions, each exactly one week after the previous one. Staff can move a session later.
  programme: ({ operation, proposed }) => operation !== 'create' ||
    proposed.every((session, index) => session.start - proposed[0].start === index * week),
  // Who may change a booking is decided by access control. A session that has started can't be moved or cancelled.
  change: ({ session, now }) => !session || session.start > now
};

/** Production deployment module. Calendar, mail, files and the database come from the host's variables. */
export const configureRuhmaya: ConfigureRuhmaya = () => ({ booking: { policy: bookingPolicy } });
