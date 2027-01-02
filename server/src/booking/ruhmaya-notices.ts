import { renderEmail } from './email-layout.js';
import type { Block, EmailContent } from './email-layout.js';
import type { Notice, PaymentNotice } from './contracts.js';

const timeZone = 'Asia/Kolkata';
const dateTime = new Intl.DateTimeFormat('en-IN', { timeZone, dateStyle: 'long', timeStyle: 'short' });
const workingTime = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
const meetToFollow = 'Your Google Meet link will follow in a separate email.';

const appointmentClock = new Intl.DateTimeFormat('en-IN', { timeZone, timeStyle: 'short' });

function preparationReminder(time: string) {
  return `Hello,

Reminder for our appointment at ${time} IST tomorrow :

1. A pen and a paper will be good to keep by your side.
2. Please ensure no one disturbs or distracts you for those 45 mins.
3. Please use hands free or earphones and sit comfortably.
4. Please refresh your WiFi router by switching it off for a minute before the session to ensure there is no WiFi glitch from your end.`;
}

function sessionTime(start: number) {
  return `${dateTime.format(start)} IST`;
}

function inWorkingHours(uploadedAt: number) {
  const parts = workingTime.formatToParts(uploadedAt);
  const weekday = parts.find(part => part.type === 'weekday')?.value;
  const hour = Number(parts.find(part => part.type === 'hour')?.value);
  return weekday !== 'Sat' && weekday !== 'Sun' && hour >= 12 && hour < 17;
}

function sessionFacts(serviceName: string, online: boolean) {
  const format = online ? 'Online' : 'In-Person';
  return [{ label: 'Session', value: serviceName, text: serviceName }, { label: 'Format', value: format, text: format }];
}

export function ruhmayaNotices(config: { origin: string; ownerEmail: string; address?: () => Promise<string | undefined> }) {
  const render = (content: Omit<EmailContent, 'signOff'>) => renderEmail(config.origin, { ...content, signOff: 'Team RUHMAYA' });

  const sessionAddress = async (online: boolean) => online ? undefined : await config.address?.();

  async function notices(notice: Notice) {
    const { kind, online } = notice;
    const when = sessionTime(Date.parse(notice.start));
    const join = online && notice.joinUrl ? URL.parse(notice.joinUrl) : null;
    const meet = join?.protocol === 'https:' ? join : undefined;
    if (kind === 'meet_ready' && !meet) return [];

    const subjects = {
      confirmation: 'Your RUHMAYA session is confirmed',
      rescheduled: 'Your RUHMAYA session has moved',
      cancelled: 'Your RUHMAYA session will not take place',
      reminder: notice.reminderBeforeMinutes === 1440 ? 'Reminder: your RUHMAYA session is tomorrow' :
        notice.reminderBeforeMinutes === 120 ? 'Reminder: your RUHMAYA session starts in 2 hours' :
        notice.reminderBeforeMinutes === 60 ? 'Reminder: your RUHMAYA session starts in 1 hour' : 'Reminder: your upcoming RUHMAYA session',
      meet_ready: 'Your Google Meet link for RUHMAYA',
    };
    const accents = {
      confirmation: 'confirmed', rescheduled: 'moved', cancelled: 'will not take place', meet_ready: 'RUHMAYA',
      reminder: notice.reminderBeforeMinutes === 1440 ? 'tomorrow' :
        notice.reminderBeforeMinutes === 120 ? 'in 2 hours' : notice.reminderBeforeMinutes === 60 ? 'in 1 hour' : undefined,
    };
    const serviceName = notice.sessionCount > 1
      ? `${notice.serviceName} (session ${notice.sessionNumber} of ${notice.sessionCount})` : notice.serviceName;
    const content: Block[] = [...sessionFacts(serviceName, online), { label: 'Date and time', value: when, text: when }];
    if (kind === 'cancelled') {
      content.push('This session will not take place.');
    } else {
      if (kind === 'reminder' && notice.reminderBeforeMinutes === 120) content.push('Please be ready with a pen and paper.');
      if (online) {
        if (meet) content.push({ lead: 'Join on Google Meet:', button: 'Join on Google Meet', url: meet, showUrl: true });
        else content.push(meetToFollow);
      } else {
        const address = await sessionAddress(online);
        if (address) content.push({ label: 'Address', value: address });
      }
      if (notice.onboardingFormPending && kind !== 'meet_ready') {
        const link = new URL(`/onboarding/${encodeURIComponent(notice.programme)}`, config.origin);
        link.searchParams.set('purchase', notice.bookingNumber);
        content.push({
          lead: 'Please fill your Client Onboarding Form before your first session:', button: 'Open Client Onboarding Form', url: link,
        });
      }
    }

    const preparation = kind === 'reminder' && notice.reminderBeforeMinutes === 1440
      ? [{ copy: preparationReminder(appointmentClock.format(Date.parse(notice.start))) }] : [];
    const email = { subject: subjects[kind], heading: subjects[kind], accent: accents[kind], preview: `${serviceName}, ${when}` };
    const recipients = [{ recipientKey: 'visitor', draft: { to: notice.visitorEmail, ...render({
      ...email, blocks: [...preparation, ...content],
    }) } }];
    if (config.ownerEmail && kind !== 'reminder') {
      recipients.push({ recipientKey: 'owner', draft: { to: config.ownerEmail, ...render({
        ...email,
        ...(kind === 'confirmation' && { subject: `Session confirmed – ${notice.visitorEmail}, ${when}`, heading: 'Session confirmed' }),
        blocks: [{ label: 'Client', value: notice.visitorEmail }, ...content],
      }) } });
    }
    return recipients;
  }

  async function paymentNotice(notice: PaymentNotice) {
    const amount = new Intl.NumberFormat('en-IN', { style: 'currency', currency: notice.currency }).format(notice.amountMinor / 100);
    const details = sessionFacts(notice.serviceName, notice.online);
    const address = await sessionAddress(notice.online);
    switch (notice.kind) {
      case 'receipt_received': {
        const review = 'Your payment is under review. Your session will be confirmed in the next 1–2 hours.';
        return render({
          subject: "We've received your payment receipt", heading: "We've received your payment receipt", accent: 'payment receipt',
          preview: review,
          blocks: [
            ...details, { label: 'First session', value: sessionTime(notice.firstSessionStart) }, ...(address ? [{ label: 'Address', value: address }] : []),
            { label: 'Amount', value: amount }, { label: 'Reference', value: notice.reference }, review,
            ...(inWorkingHours(notice.uploadedAt) ? [] : ['Our working hours are Monday to Friday, 12 pm to 5 pm.']),
          ],
        });
      }
      case 'receipt_to_verify': {
        const when = sessionTime(notice.firstSessionStart);
        return render({
          subject: `New session booking – ${when}`, heading: 'New session booking', accent: 'booking',
          preview: `${notice.visitorEmail}, ${notice.serviceName}, ${when}`,
          blocks: [
            'You have a new session booking. Please verify the payment to confirm it.',
            { label: 'Client', value: notice.visitorEmail }, ...details, { label: 'First session', value: when },
            { label: 'Amount', value: amount }, { label: 'Reference', value: notice.reference },
            { lead: 'View this booking in the Owner Area:', button: 'View this booking in the Owner Area',
              url: new URL(`/owner/bookings/${encodeURIComponent(notice.bookingNumber)}`, config.origin) },
          ],
        });
      }
      case 'payment_rejected':
        return render({
          subject: 'Action needed for your RUHMAYA booking', heading: 'Action needed for your RUHMAYA booking', accent: 'booking',
          preview: `Reason: ${notice.reason}`,
          blocks: [
            { label: 'Reason', value: notice.reason },
            { lead: 'Please upload your receipt again:', button: 'Upload your receipt again',
              url: new URL(`/booking/pay/${encodeURIComponent(notice.bookingNumber)}`, config.origin) },
            `Your slot is held until ${sessionTime(notice.heldUntil)}.`,
            // A paragraph, not a fact: next to the reason in the details card, it would read as the problem.
            ...(address ? [`Address: ${address}`] : []),
          ],
        });
    }
  }

  return { notices, paymentNotice };
}
