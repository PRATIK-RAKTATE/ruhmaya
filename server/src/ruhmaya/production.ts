import { randomUUID } from 'node:crypto';
import { createCalendarTokenProvider, loadCalendarConfig } from '../booking/calendar-config.js';
import type { BookingPolicy, Schedule } from '../booking/contracts.js';
import { createGmailMail, loadMailFrom } from '../booking/gmail.js';
import { loadRuhmayaServerConfig } from './app.js';
import { clientAccounts } from './client-accounts.js';
import type { ConfigureRuhmaya } from './deployment.js';

const week = 7 * 24 * 60 * 60 * 1000;

/** Session hours (stage plan §6.9): Monday to Friday, sessions start 12:00, 13:00, 14:00, 15:00 and 16:00 IST. */
export const businessSchedule: Schedule = {
  zone: 'Asia/Kolkata', stepMinutes: 60, noticeMinutes: 30, horizonDays: 45,
  hours: [1, 2, 3, 4, 5].map(weekday => ({ weekday, startMinute: 720, endMinute: 1020 }))
};

export const bookingPolicy: BookingPolicy = {
  flow: 'pay_before_confirmation_without_hold',
  unpaidMinutes: 30,
  maxPaymentAttempts: 3,
  // Self Discovery: four sessions, each exactly one week after the previous one.
  programme: ({ operation, proposed }) => operation !== 'create' ||
    proposed.every((session, index) => session.start - proposed[0].start === index * week),
  // The owner can move a paid booking whose time was lost, and cancel a confirmed session before it starts.
  // Rescheduling and client cancellation wait for the cancellation policy (D10).
  change: ({ operation, session, now, byOwner }) => operation === 'resolve' ||
    (operation === 'cancel' && byOwner && session?.status === 'confirmed' && session.start > now)
};

/** `RUHMAYA_DEPLOYMENT_MODULE` for production: client accounts and booking, on the Calendar account's Gmail. */
export const configureRuhmaya: ConfigureRuhmaya = env => {
  const calendar = loadCalendarConfig(env);
  const from = loadMailFrom(env);
  // Without these, createRuhmayaApp stops startup and names the missing setting.
  const mail = calendar && from
    ? createGmailMail({ from, accessToken: createCalendarTokenProvider(calendar.credentials) }) : undefined;
  const { secure, origin } = loadRuhmayaServerConfig(env);
  const { clientEmail, ...accounts } = clientAccounts({
    secure, origin,
    async send(draft) {
      if (!mail) throw new Error('No mail provider');
      await mail.send({ ...draft, id: randomUUID() }, AbortSignal.timeout(15_000));
    }
  });
  return { ...accounts, booking: { clientEmail, mail, policy: bookingPolicy, initialSchedule: businessSchedule } };
};
