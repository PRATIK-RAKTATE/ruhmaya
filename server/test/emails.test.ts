import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createBooking, day, minute } from '../src/booking/index.js';
import type { Draft, Notice, PaymentAttempt, PaymentNotice, PaymentNoticeKind } from '../src/booking/index.js';
import { emailLogoPath } from '../src/booking/email-layout.js';
import { ruhmayaNotices } from '../src/booking/ruhmaya-notices.js';
import { createRuhmayaApp } from '../src/ruhmaya/app.js';
import { verificationEmail } from '../src/ruhmaya/client-accounts.js';
import { schedule, setup, signed, start } from './fixtures/booking.js';

const origin = 'https://ruhmaya.example';
const ownerEmail = 'owner@example.com';
const visitorEmail = 'alice@example.com';
const address = '12 Garden Road, Bengaluru';
const meet = 'https://meet.google.com/abc-defg-hij';
const templates = ruhmayaNotices({ origin, ownerEmail, address: async () => address });
const workingHours = 'Our working hours are Monday to Friday, 12 pm to 5 pm.';
const onboardingPrompt = 'Please fill your Client Onboarding Form before your first session:';

const bookingNotice: Notice = {
  kind: 'confirmation', serviceName: 'Clarity', programme: 'clarity', online: true, purchaseId: 'purchase-1', bookingNumber: 'RUH0001',
  sessionId: 'session-1', sessionNumber: 1, sessionCount: 1, visitorEmail,
  start: new Date(start).toISOString(), end: new Date(start + 45 * minute).toISOString(),
  zone: 'UTC', localStart: '05:00', localEnd: '05:45', joinUrl: meet,
};
const paymentDetails = {
  purchaseId: 'purchase-1', bookingNumber: 'RUH0001', serviceName: 'Clarity', online: true, visitorEmail, amountMinor: 120_000, currency: 'INR',
};
const receiptNotice: PaymentNotice = {
  ...paymentDetails, kind: 'receipt_received', reference: 'RM-ABC234',
  firstSessionStart: start, uploadedAt: Date.parse('2027-01-01T06:00:00Z'),
};
const verifyNotice: PaymentNotice = { ...paymentDetails, kind: 'receipt_to_verify', reference: 'RM-ABC234', firstSessionStart: start };
const rejectedNotice: PaymentNotice = {
  ...paymentDetails, kind: 'payment_rejected', reason: 'The amount on the receipt is different.',
  heldUntil: Date.parse('2027-01-04T06:45:00Z'),
};
const hash = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

async function emailFixture(owner: string | undefined = ownerEmail) {
  const f = await setup();
  Object.assign(f.dependencies.policy, { ...templates, ownerEmail: owner, reminderBeforeMinutes: [1440, 120] });
  return f;
}

async function confirm(f: Awaited<ReturnType<typeof emailFixture>>, ahead: number, times = [start], serviceId = 'clarity') {
  f.setClock(start - ahead * minute);
  const result = await f.purchase('alice', times, serviceId);
  const attempt = await f.checkout('alice', result.purchaseId, serviceId === 'discovery' ? 399_900 : undefined);
  await f.payments.callback(signed(f.observation(attempt)));
  await f.booking.runDue();
  return result;
}

async function reminders(f: Awaited<ReturnType<typeof emailFixture>>, sessionId: string) {
  return f.store.find('email', { 'booking.sessionId': sessionId, 'booking.kind': 'reminder' }, { sort: { dueAt: 1 } });
}

test('two reminders are queued at 24 hours and 2 hours before each session', async () => {
  const f = await emailFixture();
  const result = await confirm(f, 2 * 1440);
  const { sessionId } = result.sessions[0];
  const { revision } = (await f.store.get('sessions', sessionId))!;
  await f.calendar.runDue();
  const queued = await reminders(f, sessionId);
  assert.deepEqual(queued.map(mail => [mail.booking?.reminderBeforeMinutes, mail.dueAt, mail.status]), [
    [1440, start - day, 'queued'], [120, start - 120 * minute, 'queued'],
  ]);
  for (const mail of queued) {
    assert.equal(mail._id, hash(['booking', sessionId, revision, 'reminder', 'visitor', mail.booking?.reminderBeforeMinutes]));
    assert.match(mail.text, /https:\/\/meet\.google\.com\//);
  }
});

test('a session confirmed 3 hours ahead gets only the 2 hour reminder; 30 minutes ahead gets none', async () => {
  for (const [ahead, offsets] of [[180, [120]], [60, []], [30, []]] as const) {
    const f = await emailFixture();
    const result = await confirm(f, ahead);
    assert.deepEqual((await reminders(f, result.sessions[0].sessionId)).map(mail => mail.booking?.reminderBeforeMinutes), offsets);
  }
});

test('a reminder queued before the ID change stays a single delivery when Calendar refreshes it', async () => {
  const f = await emailFixture();
  const { sessions: [{ sessionId }] } = await confirm(f, 2 * 1440);
  const queued = await reminders(f, sessionId);
  const previous = queued[1];
  const booking = previous.booking!;
  const oldId = hash(['booking', sessionId, booking.revision, 'reminder', 'visitor']);
  await f.store.transaction(async data => {
    for (const mail of queued) await data.remove!('email', mail._id);
    delete booking.reminderBeforeMinutes;
    await data.put('email', { ...previous, _id: oldId, booking });
  });
  await f.calendar.runDue();
  const [refreshed, ...extras] = await reminders(f, sessionId);
  assert.deepEqual(extras, []);
  assert.equal(refreshed._id, oldId);
  assert.equal(refreshed.dueAt, previous.dueAt);
  assert.match(refreshed.text, /https:\/\/meet\.google\.com\//);
});

test('self discovery queues both reminders for each of the 4 sessions', async () => {
  const f = await emailFixture();
  const times = Array.from({ length: 4 }, (_, index) => start + index * 7 * day);
  const result = await confirm(f, 2 * 1440, times, 'discovery');
  assert.equal(result.sessions.length, 4);
  for (const [{ sessionId }, time] of result.sessions.map((session, index) => [session, times[index]] as const)) {
    assert.deepEqual((await reminders(f, sessionId)).map(mail => mail.dueAt), [time - day, time - 120 * minute]);
  }
});

test('reschedule cancels old reminders and queues new ones; cancel removes queued reminders', async () => {
  const f = await emailFixture();
  const { sessions: [{ sessionId }] } = await confirm(f, 2 * 1440);
  const original = await reminders(f, sessionId);
  const moved = start + 90 * minute;
  await f.booking.reschedule('staff', sessionId, moved);
  const after = await reminders(f, sessionId);
  assert.deepEqual(after.filter(mail => mail.status === 'cancelled').map(mail => mail._id), original.map(mail => mail._id));
  assert.deepEqual(after.filter(mail => mail.status === 'queued').map(mail => mail.dueAt), [moved - day, moved - 120 * minute]);
  for (const kind of ['rescheduled', 'cancelled']) {
    if (kind === 'cancelled') await f.booking.cancel('staff', sessionId);
    const copies = await f.store.find('email', { 'booking.sessionId': sessionId, 'booking.kind': kind, status: 'queued' });
    assert.deepEqual(copies.map(mail => mail.to).sort(), [visitorEmail, ownerEmail].sort());
  }
  assert.ok((await reminders(f, sessionId)).every(mail => mail.status === 'cancelled'));
});

test('reminder policy rejects 0, duplicates, more than 3 values and non-integers', async () => {
  const f = await setup();
  for (const invalid of [[], [0], [-1], [60, 60], [1, 2, 3, 4], [1.5], [NaN], [180 * 1440 + 1], Array(1), 60]) {
    const policy = { ...f.dependencies.policy, reminderBeforeMinutes: invalid as number[] };
    assert.throws(() => createBooking(f.store, { ...f.dependencies, policy }), /Invalid booking policy/);
  }
  assert.doesNotThrow(() => createBooking(f.store, {
    ...f.dependencies, policy: { ...f.dependencies.policy, reminderBeforeMinutes: [1, 60, 180 * 1440] },
  }));
});

test('online confirmation has the Meet link and no address; in-person has the address and no Meet text', async () => {
  const [{ draft: online }] = await templates.notices(bookingNotice);
  const [{ draft: inPerson }] = await templates.notices({ ...bookingNotice, online: false });
  assert.ok(online.text.includes(meet));
  assert.ok(!online.text.includes(address));
  assert.ok(inPerson.text.includes(address));
  assert.doesNotMatch(inPerson.text + inPerson.html, /Google Meet/);
  for (const draft of [online, inPerson]) assert.match(draft.text, /10:30 am IST/);
  assert.ok(online.html?.includes(`<a href="${meet}"`));
});

test('every in-person email to attend a session has the address on its own lines; online and cancelled emails have none', async () => {
  const lines = ['RUHMAYA Studio', '2nd Floor, 12 Garden Road', 'Bengaluru 560001'];
  const multiline = ruhmayaNotices({ origin, ownerEmail, address: async () => lines.join('\n') });
  const client = async (notice: Notice) => (await multiline.notices(notice))[0].draft;
  const drafts = (online: boolean) => Promise.all([
    client({ ...bookingNotice, online }),
    client({ ...bookingNotice, online, kind: 'rescheduled' }),
    ...[1440, 120, 60].map(reminderBeforeMinutes => client({ ...bookingNotice, online, kind: 'reminder', reminderBeforeMinutes })),
    multiline.paymentNotice({ ...receiptNotice, online }),
    multiline.paymentNotice({ ...rejectedNotice, online }),
  ]);
  for (const { subject, text, html } of await drafts(false)) {
    assert.ok(text.includes('Address: ' + lines.join('\n')), subject);
    assert.ok(html.includes(lines.join('<br>')), subject);
    assert.doesNotMatch(text + html, /Google Meet|meet\.google/, subject);
  }
  for (const draft of [...await drafts(true), await client({ ...bookingNotice, online: false, kind: 'cancelled' })]) {
    assert.doesNotMatch(draft.text + draft.html, /Address|Garden Road/, draft.subject);
  }
  const [{ draft }] = await ruhmayaNotices({ origin, ownerEmail }).notices({ ...bookingNotice, online: false });
  assert.doesNotMatch(draft.text + draft.html, /Address/);
});

test('a waiting in-person reminder is sent with the address the owner has now', async () => {
  const f = await emailFixture();
  let current = 'Old studio, Pune';
  Object.assign(f.dependencies.policy, ruhmayaNotices({ origin, ownerEmail, address: async () => current }));
  const catalogue = f.dependencies.catalogue;
  f.dependencies.catalogue = async id => {
    const service = await catalogue(id);
    return service && { ...service, online: false };
  };
  const { sessions: [{ sessionId }] } = await confirm(f, 2 * 1440);
  assert.ok((await reminders(f, sessionId)).every(mail => mail.text.includes(current)));
  await f.email.runDue();
  const previous = current;
  current = 'New studio, Mumbai';
  for (const before of [1440, 120]) {
    f.setClock(start - before * minute);
    await f.email.runDue();
    const mail = (await reminders(f, sessionId)).find(item => item.booking?.reminderBeforeMinutes === before)!;
    assert.equal(mail.status, 'accepted');
    const sent = f.sent.get(mail._id)!;
    assert.ok(sent.text.includes(current) && sent.html?.includes(current));
    assert.ok(!(sent.text + sent.html).includes(previous));
    assert.match(sent.subject, before === 1440 ? /tomorrow/ : /in 2 hours/);
  }
});

test('a reminder queued with earlier wording is sent with the current wording', async () => {
  const f = await emailFixture();
  const { sessions: [{ sessionId }] } = await confirm(f, 2 * 1440);
  const queued = (await reminders(f, sessionId)).find(mail => mail.booking?.reminderBeforeMinutes === 120)!;
  await f.store.transaction(data => data.put('email', { ...queued, text: 'Earlier wording', html: '<p>Earlier wording</p>' }));
  f.setClock(start - 120 * minute);
  await f.email.runDue();
  await f.email.runDue();
  const sent = f.sent.get(queued._id)!;
  assert.deepEqual([sent.subject, sent.text, sent.html], [queued.subject, queued.text, queued.html]);
});

test('confirmation goes to the client and a copy to the owner; reminders go to the client only', async () => {
  const f = await emailFixture();
  const { sessions: [{ sessionId }] } = await confirm(f, 2 * 1440);
  await f.email.runDue();
  assert.deepEqual([...f.sent.values()].map(mail => mail.to).sort(), [visitorEmail, ownerEmail].sort());
  assert.ok([...f.sent.values()].every(mail => mail.html?.includes('Team RUHMAYA')));
  assert.ok((await reminders(f, sessionId)).every(mail => mail.to === visitorEmail));
  await f.calendar.runDue();
  await f.email.runDue();
  const meetReady = [...f.sent.values()].filter(mail => mail.subject === 'Your Google Meet link for RUHMAYA');
  assert.deepEqual(meetReady.map(mail => mail.to).sort(), [visitorEmail, ownerEmail].sort());
  assert.ok(meetReady.every(mail => mail.text.includes('https://meet.google.com/')));
});

test('missing owner email skips the owner copy even when the renderer supplies one', async () => {
  const f = await emailFixture('');
  await confirm(f, 2 * 1440);
  await f.email.runDue();
  assert.deepEqual([...f.sent.values()].map(mail => mail.to), [visitorEmail]);
});

test('RUHMAYA deployment defaults use the configured origin, owner email, and reminder times', async t => {
  const f = await setup();
  const client = { kind: 'client', id: randomUUID() } as const;
  const app = await createRuhmayaApp({
    env: { BRAINER_MODE: 'memory', RUHMAYA_ORIGIN: origin, RUHMAYA_OWNER_EMAIL: ` ${ownerEmail} `,
      RUHMAYA_SUBMISSION_POLICY: JSON.stringify({ intakeRetention: { days: 30, ownerDeletion: true } }) },
    clients: { actions: ['booking:read', 'booking:change'], authenticate: async () => client },
    booking: {
      store: f.store, calendar: f.dependencies.calendar, gateway: f.dependencies.gateway, now: f.dependencies.now,
      policy: { ...f.dependencies.policy, notices: undefined, reminderBeforeMinutes: undefined },
      online: () => true, clientEmail: async () => visitorEmail, worker: false,
    },
  });
  t.after(() => app.close());
  const { booking, payments } = app.booking!;
  const owner = { kind: 'staff', id: 'owner', role: 'owner' } as const;
  await booking.setSchedule(owner, schedule);
  f.setClock(start - 2 * day);
  const result = await booking.create(client, { requestKey: 'default-email', serviceId: 'clarity', starts: [start] });
  const attempt = await payments.checkout(client, result.purchaseId, (await f.store.get('purchases', result.purchaseId))!.service);
  await payments.callback(signed(f.observation(attempt)));
  await booking.runDue();
  const copies = await f.store.find('email', { 'booking.kind': 'confirmation' });
  assert.deepEqual(copies.map(mail => mail.to).sort(), [visitorEmail, ownerEmail].sort());
  assert.ok(copies[0].text.includes(`${origin}/onboarding/clarity?purchase=RUH0001`));
  assert.deepEqual((await reminders(f, result.sessions[0].sessionId)).map(mail => mail.dueAt), [start - day, start - 120 * minute]);
});

test('pending onboarding form adds the form link to confirmation and reminders', async () => {
  const f = await emailFixture();
  f.dependencies.access.hasAcceptedIntake = async () => false;
  f.setClock(start - 2 * day);
  const result = await f.booking.create('alice', { requestKey: 'pending-form', serviceId: 'clarity', starts: [start] });
  const attempt = await f.checkout('alice', result.purchaseId);
  await f.payments.callback(signed(f.observation(attempt)));
  await f.booking.runDue();
  const link = `${origin}/onboarding/clarity?purchase=RUH0001`;
  const messages = await f.store.find('email', { to: visitorEmail });
  assert.equal(messages.length, 3);
  assert.ok(messages.every(mail => mail.text.includes(`${onboardingPrompt}\n\n${link}`)));
  const [{ draft }] = await templates.notices(bookingNotice);
  assert.ok(!draft.text.includes(onboardingPrompt));
});

test('receipt received email shows the working hours line only outside Mon–Fri 12–5 pm IST', async () => {
  for (const [uploadedAt, outside] of [
    ['2027-01-01T06:29:59Z', true], ['2027-01-01T06:30:00Z', false], ['2027-01-01T11:29:59Z', false],
    ['2027-01-01T11:30:00Z', true], ['2027-01-02T07:00:00Z', true], ['2027-01-04T07:00:00Z', false],
  ] as const) {
    const draft = await templates.paymentNotice({ ...receiptNotice, uploadedAt: Date.parse(uploadedAt) });
    assert.equal(draft.text.includes(workingHours), outside, uploadedAt);
    assert.match(draft.text, /Your payment is under review\. Your session will be confirmed in the next 1–2 hours\./);
  }
});

async function paymentFixture() {
  const f = await emailFixture();
  const result = await f.purchase('alice');
  const checkout = await f.checkout('alice', result.purchaseId);
  const purchase = (await f.store.get('purchases', result.purchaseId))!;
  const attempt: PaymentAttempt = {
    ...(await f.store.get('payments', checkout.attemptId))!, method: 'manual_upi', reference: 'RM-ABC234',
    receipt: { fileId: 'private-receipt', uploadedAt: receiptNotice.uploadedAt, contentType: 'image/png', size: 5, sha256: 'fixture', utr: '123456789012' },
    review: { decision: 'reject', by: 'owner', at: start, reason: 'Please check <this>: 123456789012.' },
  };
  await f.store.put('payments', attempt);
  return { f, purchase, attempt };
}

test('payment emails are queued once even when called twice', async () => {
  const { f, purchase, attempt } = await paymentFixture();
  const kinds: PaymentNoticeKind[] = ['receipt_received', 'receipt_to_verify', 'payment_rejected'];
  const enqueue = () => f.store.transaction(async data => {
    for (const kind of kinds) await f.email.queuePaymentNotice(data, purchase, attempt, kind);
  });
  await Promise.all([enqueue(), enqueue()]);
  const messages = await f.store.find('email', { 'source.type': 'payment' });
  assert.deepEqual(messages.map(mail => mail._id), kinds.map(kind =>
    hash(['payment', attempt._id, kind, kind === 'receipt_to_verify' ? 'owner' : 'visitor'])));
  assert.deepEqual(messages.map(mail => mail.to), [visitorEmail, ownerEmail, visitorEmail]);
  assert.ok(messages[1].text.includes(`${origin}/owner/bookings/RUH0001`));
  assert.ok(messages[2].text.includes(`${origin}/booking/pay/RUH0001`));
  assert.ok(messages[2].html?.includes('&lt;this&gt;'));
  assert.ok(messages.every(mail => !JSON.stringify(mail).match(/123456789012|private-receipt/)));
  await f.email.runDue();
  const source = { type: 'payment', id: attempt._id } as const;
  assert.equal((await f.email.status('staff', source)).filter(mail => mail.status === 'accepted').length, 3);
  await assert.rejects(f.email.status('alice', source), { code: 'forbidden' });
});

test('receipt upload and owner rejection queue tracked mail through the payment entry points', async () => {
  const f = await emailFixture();
  f.dependencies.paymentSettings = async () => ({ upiId: 'ruhmaya@upi', payeeName: 'RUHMAYA', qrFileId: 'qr-fixture' });
  f.dependencies.staffActorId = caller => caller === 'staff' ? 'owner' : undefined;
  const { purchaseId } = await f.purchase('alice');
  const { attemptId } = await f.payments.startManual('alice', purchaseId);
  const upload = () => f.payments.submitReceipt('alice', purchaseId, attemptId, Buffer.from('%PDF-fixture'), 'application/pdf');
  await upload();
  await upload();
  const reject = () => f.payments.reviewReceipt('staff', purchaseId, attemptId, 'reject', 'Please check the amount.');
  await reject();
  await reject();
  const source = { type: 'payment', id: attemptId } as const;
  const queued = await f.email.status('staff', source);
  assert.deepEqual(queued.map(item => item.status), ['queued', 'queued', 'queued']);
  f.breakMail(true);
  await f.email.runDue();
  assert.ok((await f.email.status('staff', source)).every(item => item.attempts[0].status === 'failed'));
  assert.equal((await f.store.get('payments', attemptId))?.status, 'failed');
  const booking = await f.booking.result('alice', purchaseId);
  assert.equal(Date.parse(booking.expiresAt), f.dependencies.now!() + 1440 * minute);
  assert.equal(booking.sessions[0].status, 'awaiting_payment');
});

test('old payment records and email rendering failures can be saved without rolling back payment or booking changes', async () => {
  const { f, purchase, attempt } = await paymentFixture();
  f.dependencies.policy.notices = async () => { throw new Error('address unavailable'); };
  await confirm(f, 2 * 1440, [start + 90 * minute]);
  assert.equal((await f.store.find('sessions', { status: 'confirmed' })).length, 1);
  assert.ok((await f.store.find('email')).every(mail => mail.status === 'failed'));
  const { receipt, reference, review, method, ...legacy } = attempt;
  await f.store.transaction(async data => {
    await data.put('payments', { ...legacy, status: 'failed' });
    await f.email.queuePaymentNotice(data, purchase, legacy, 'receipt_received');
  });
  assert.equal((await f.store.get('payments', legacy._id))?.status, 'failed');
  const [failed] = await f.email.status('staff', { type: 'payment', id: legacy._id });
  assert.equal(failed.failure, 'notice_configuration_invalid');
});

test('the verification email keeps its plain text and shows the code on its own', () => {
  const draft = verificationEmail(origin, '048213');
  assert.equal(draft.subject, 'Your RUHMAYA verification code');
  assert.equal(draft.text, 'Your RUHMAYA verification code is 048213.\n\nEnter it on the RUHMAYA website within 15 minutes to set your password and sign in.\n\nIf you did not ask for this, ignore this email. Do not share the code with anyone.');
  assert.match(draft.html, />048213<\/td>/);
});

test('every HTML email uses the shared layout, small enough for Gmail, with web links only', async () => {
  const drafts = [...await reviewDrafts(), ['Verification code', verificationEmail(origin, '048213')] as const];
  for (const [label, { html = '' }] of drafts) {
    assert.match(html, /^<!DOCTYPE html>\n<html lang="en">/, label);
    assert.ok(html.includes(`<img src="${origin}${emailLogoPath}" width="240" alt="RUHMAYA"`), label);
    assert.ok(Buffer.byteLength(html) < 40_000, label);
    assert.doesNotMatch(html, /<script|<form|<link|@import|\son\w+=/i, label);
    for (const [, href] of html.matchAll(/href="([^"]*)"/g)) assert.match(href, /^https:\/\//, label);
  }
  // Emails already sent keep loading this file, so it must stay in the build, unchanged, under this name.
  const logo = await readFile(new URL('../../client/public' + emailLogoPath.replace('/_ruhmaya', ''), import.meta.url));
  assert.equal(createHash('sha256').update(logo).digest('hex'), 'b54b2a0e9865e29c94ae67651bf4c32c08508b69dccc075e34152818bc67f861');
});

test('visitor and owner input cannot add markup or links to an email', async () => {
  const hostile = `"><img src=x onerror=alert(1)><a href='https://evil.example'>&`;
  const unsafe = ruhmayaNotices({ origin, ownerEmail, address: async () => hostile });
  const drafts = [
    ...(await unsafe.notices({ ...bookingNotice, serviceName: hostile, programme: hostile, bookingNumber: hostile, visitorEmail: hostile,
      online: false, onboardingFormPending: true })).map(({ draft }) => draft),
    ...(await unsafe.notices({ ...bookingNotice, joinUrl: 'https://meet.google.com/"><script>alert(1)</script>' })).map(({ draft }) => draft),
    await unsafe.paymentNotice({ ...verifyNotice, serviceName: hostile, visitorEmail: hostile, bookingNumber: hostile }),
    await unsafe.paymentNotice({ ...receiptNotice, online: false }),
    await unsafe.paymentNotice({ ...paymentDetails, online: false, kind: 'payment_rejected', reason: hostile, heldUntil: start, bookingNumber: hostile }),
  ];
  for (const { html = '' } of drafts) {
    assert.equal(html.match(/<img/g)?.length, 1);
    assert.doesNotMatch(html, /<script|<a href='/);
    for (const [, href] of html.matchAll(/<a href="([^"]*)"/g)) assert.match(href, /^https:\/\/(?:ruhmaya\.example|meet\.google\.com)\//);
  }
  const [{ draft }] = await templates.notices({ ...bookingNotice, joinUrl: 'javascript:alert(1)' });
  assert.doesNotMatch(draft.text + draft.html, /javascript:/);
});

async function reviewDrafts() {
  const bookingTemplates = [
    ['Online confirmation with Meet', bookingNotice],
    ['Online confirmation before Meet is ready', { ...bookingNotice, joinUrl: undefined }],
    ['In-person confirmation', { ...bookingNotice, online: false }],
    ['Rescheduled session', { ...bookingNotice, kind: 'rescheduled' }],
    ['Cancelled session', { ...bookingNotice, kind: 'cancelled', joinUrl: undefined }],
    ['24-hour reminder with onboarding', { ...bookingNotice, kind: 'reminder', reminderBeforeMinutes: 1440, onboardingFormPending: true }],
    ['1-hour reminder in person', { ...bookingNotice, kind: 'reminder', reminderBeforeMinutes: 60, online: false }],
    ['2-hour reminder', { ...bookingNotice, kind: 'reminder', reminderBeforeMinutes: 120 }],
    ['2-hour reminder in person', { ...bookingNotice, kind: 'reminder', reminderBeforeMinutes: 120, online: false, joinUrl: undefined }],
    ['Meet link now available', { ...bookingNotice, kind: 'meet_ready' }],
  ] satisfies readonly [string, Notice][];
  const drafts: [string, Pick<Draft, 'subject' | 'text' | 'html'>][] = [];
  for (const [label, notice] of bookingTemplates) {
    for (const { recipientKey, draft } of await templates.notices(notice)) {
      drafts.push([`${label} · ${recipientKey === 'owner' ? 'Owner' : 'Client'}`, draft]);
    }
  }
  drafts.push(
    ['Receipt received · Client', await templates.paymentNotice(receiptNotice)],
    ['Receipt received in person · Client', await templates.paymentNotice({ ...receiptNotice, online: false })],
    ['New booking to verify · Owner', await templates.paymentNotice(verifyNotice)],
    ['Payment rejected · Client', await templates.paymentNotice(rejectedNotice)],
    ['Payment rejected in person · Client', await templates.paymentNotice({ ...rejectedNotice, online: false })],
  );
  return drafts;
}

test('no email text contains refund or cancellation policy words', async () => {
  for (const [, draft] of await reviewDrafts()) {
    assert.match(draft.text, /Team RUHMAYA$/);
    assert.match(draft.html!, />Team RUHMAYA<\/p>/);
    assert.doesNotMatch(`${draft.subject}\n${draft.text}\n${draft.html}`, /refund|cancel|\bpolicy\b/i);
  }
});

test('snapshot of every template subject and plain text', async () => {
  const sections = (await reviewDrafts()).map(([label, draft]) => `## ${label}\n\n**Subject** ${draft.subject}\n\n${draft.text}`);
  const actual = ['# New text for client approval', ...sections].join('\n\n') + '\n';
  const expected = await readFile(new URL('../../docs/stage1-agent2-email-copy.md', import.meta.url), 'utf8');
  assert.equal(actual, expected);
});
