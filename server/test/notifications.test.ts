import assert from 'node:assert/strict';
import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { MongoClient } from 'mongodb';
import { createBooking, createMongoBookingStore, createPushSender, day, loadPushConfig, minute } from '../src/booking/index.js';
import type { BookingStore, PushMessage, PushResult, PushSubscription } from '../src/booking/index.js';
import { isPushEndpoint } from '../src/booking/push.js';
import { Access } from '../src/ruhmaya/access.js';
import { Records } from '../src/ruhmaya/records.js';
import { Submissions, loadSubmissionPolicy } from '../src/ruhmaya/submissions.js';
import { memoryStore, setup, start } from './fixtures/booking.js';
import type { Caller } from './fixtures/booking.js';
import { openBookingApp } from './fixtures/owner-review.js';

const mongoUri = process.env.RUHMAYA_BOOKING_TEST_MONGO;
const pdf = Buffer.from('%PDF-1.4');
const week = 7 * day;

async function mongoStore(t: TestContext) {
  const client = await MongoClient.connect(mongoUri!);
  const db = client.db('ruhmaya_notifications_' + randomUUID().replaceAll('-', ''));
  t.after(async () => { try { await db.dropDatabase(); } finally { await client.close(); } });
  return createMongoBookingStore(db);
}

/** Runs the same scenario in memory and, when RUHMAYA_BOOKING_TEST_MONGO is set, on a replica set. */
function onBothStores(name: string, run: (store: BookingStore) => Promise<void>) {
  test(name, () => run(memoryStore()));
  test(name + ' (MongoDB)', { skip: !mongoUri }, async t => run(await mongoStore(t)));
}

function subscription(host = 'fcm.googleapis.com/fcm/send/'): PushSubscription {
  const keys = createECDH('prime256v1');
  keys.generateKeys();
  return {
    endpoint: 'https://' + host + randomUUID(),
    keys: { p256dh: keys.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') },
  };
}

async function fixture(store: BookingStore) {
  const base = await setup(store);
  let clock = start - day;
  let reply: (subscription: PushSubscription) => PushResult | Promise<PushResult> = () => ({ outcome: 'sent' });
  const credentials = new Map([['staff', 'v1'], ['second', 'v1']]);
  const pushed: { endpoint: string; message: PushMessage }[] = [];
  const dependencies = {
    ...base.dependencies,
    now: () => clock,
    paymentSettings: async () => ({ upiId: 'ruhmaya@upi', payeeName: 'RUHMAYA', qrFileId: 'qr' }),
    access: {
      ...base.dependencies.access,
      async allows(...[caller, action, target]: Parameters<typeof base.dependencies.access.allows>) {
        return caller as string === 'second' || base.dependencies.access.allows(caller, action, target);
      },
    },
    staffActorId: (caller: Caller) => caller,
    ownerCredential: (id: string) => credentials.get(id),
    push: {
      publicKey: 'public',
      async send(subscription: PushSubscription, message: PushMessage) {
        pushed.push({ endpoint: subscription.endpoint, message });
        return reply(subscription);
      },
    },
  };
  const ops = createBooking<Caller>(store, dependencies);
  async function receipt(starts = [start], serviceId = 'clarity') {
    const purchase = await base.purchase('alice', starts, serviceId);
    const { attemptId } = await ops.payments.startManual('alice', purchase.purchaseId);
    await upload(purchase.purchaseId, attemptId);
    return { purchaseId: purchase.purchaseId, attemptId };
  }
  const upload = (purchaseId: string, attemptId: string) =>
    ops.payments.submitReceipt('alice', purchaseId, attemptId, pdf, 'application/pdf', '012345678901');
  const review = (attempt: { purchaseId: string; attemptId: string }, decision: 'approve' | 'reject' = 'approve') =>
    ops.payments.reviewReceipt('staff', attempt.purchaseId, attempt.attemptId, decision, decision === 'reject' ? 'Wrong amount' : undefined);
  const kinds = async () => (await ops.notifications.list('staff')).items.map(item => item.kind).sort();
  return {
    ...base, ...ops, dependencies, credentials, pushed, receipt, upload, review, kinds,
    clock: () => clock,
    setClock(value: number) { clock = value; },
    answer(next: typeof reply) { reply = next; },
    jobs: () => store.find('pushJobs'),
  };
}

onBothStores('each booking event is recorded once, however often the work repeats', async store => {
  const f = await fixture(store);
  const first = await f.receipt();
  await f.upload(first.purchaseId, first.attemptId);
  assert.deepEqual(await f.kinds(), ['receipt_to_check']);

  await f.review(first, 'reject');
  const retry = await f.payments.startManual('alice', first.purchaseId);
  await f.upload(first.purchaseId, retry.attemptId);
  const second = { purchaseId: first.purchaseId, attemptId: retry.attemptId };
  await Promise.all([f.review(second), f.review(second)]);
  const other = createBooking<Caller>(store, f.dependencies);
  await Promise.all([f.booking.runDue(), other.booking.runDue()]);
  await f.booking.runDue();
  assert.deepEqual(await f.kinds(),
    ['booking_confirmed', 'payment_approved', 'payment_rejected', 'receipt_to_check', 'receipt_to_check']);

  const { items } = await f.notifications.list('staff');
  const confirmed = items.find(item => item.kind === 'booking_confirmed')!;
  assert.deepEqual([confirmed.title, confirmed.body, confirmed.path],
    ['Booking confirmed', 'RUH0001 · 4 Jan, 10:30 am', '/owner/bookings/RUH0001']);
});

onBothStores('a four-session package is confirmed with one notification', async store => {
  const f = await fixture(store);
  await f.review(await f.receipt([0, 1, 2, 3].map(index => start + index * week), 'discovery'));
  await f.booking.runDue();
  assert.equal((await f.kinds()).filter(kind => kind === 'booking_confirmed').length, 1);
});

onBothStores('a paid booking whose slot is gone asks for attention', async store => {
  const f = await fixture(store);
  await f.review(await f.receipt());
  f.blocked.push({ start, end: start + 45 * minute });
  await f.booking.runDue();
  await f.booking.runDue();
  const { items } = await f.notifications.list('staff');
  assert.deepEqual(items.filter(item => item.kind === 'booking_attention').map(item => item.body), ['RUH0001 · The slot is not available']);
  assert.ok(!items.some(item => item.kind === 'booking_confirmed'));
});

onBothStores('reminders are reported when sent, and as failed only after the last retry', async store => {
  const f = await fixture(store);
  await f.review(await f.receipt());
  await f.booking.runDue();
  await f.email.runDue();
  assert.ok(!(await f.kinds()).some(kind => kind.startsWith('reminder')));
  f.setClock(start - 60 * minute);
  f.breakMail(true);
  for (let attempt = 0; attempt < 10 && !(await f.kinds()).includes('reminder_failed'); attempt++) {
    const reminder = (await store.find('email')).find(mail => mail.booking?.kind === 'reminder')!;
    assert.equal(reminder.status, 'queued');
    await f.email.runDue();
    f.setClock(f.clock() + 5 * minute);
  }
  await f.email.runDue();
  assert.equal((await f.kinds()).filter(kind => kind.startsWith('reminder')).length, 1);

  const sent = await fixture(memoryStore());
  await sent.review(await sent.receipt());
  await sent.booking.runDue();
  sent.setClock(start - 60 * minute);
  await sent.email.runDue();
  await sent.email.runDue();
  const reminders = (await sent.notifications.list('staff')).items.filter(item => item.kind.startsWith('reminder'));
  assert.deepEqual(reminders.map(item => [item.title, item.body]), [['Reminder sent', 'RUH0001 · Session 4 Jan, 10:30 am']]);
});

onBothStores('a failed transaction leaves no notification or push', async store => {
  const f = await fixture(store);
  await f.notifications.registerDevice('staff', subscription());
  const purchase = await f.purchase('alice');
  const { attemptId } = await f.payments.startManual('alice', purchase.purchaseId);
  const record = f.notifications.receiptToCheck.bind(f.notifications);
  f.notifications.receiptToCheck = async (...args) => { await record(...args); throw new Error('Simulated write failure'); };
  await assert.rejects(f.upload(purchase.purchaseId, attemptId), /Simulated write failure/);
  assert.deepEqual(await f.kinds(), []);
  assert.deepEqual(await f.jobs(), []);
});

onBothStores('paging and read state are kept per owner', async store => {
  const f = await fixture(store);
  for (let index = 0; index < 105; index++) {
    // Pairs share a time, so the page boundary has to fall back to the ID.
    f.setClock(start - day + Math.floor(index / 2));
    await f.notifications.submission('enquiry', 'enquiry-' + index);
  }
  const seen: string[] = [];
  let page = await f.notifications.list('staff');
  assert.equal(page.unread, 100);
  const newest = page.items[0].id;
  seen.push(...page.items.map(item => item.id));
  while (page.nextCursor) {
    page = await f.notifications.list('staff', page.nextCursor);
    seen.push(...page.items.map(item => item.id));
  }
  assert.equal(seen.length, 105);
  assert.equal(new Set(seen).size, 105);

  f.setClock(start);
  await f.notifications.submission('intake', 'later', 'Clarity');
  await f.notifications.markRead('staff', { upTo: newest });
  assert.equal((await f.notifications.list('staff')).unread, 1);
  assert.equal((await f.notifications.list('second' as Caller)).unread, 100);
  const [latest] = (await f.notifications.list('staff')).items;
  assert.deepEqual([latest.title, latest.body, latest.read], ['New onboarding form', 'Clarity', false]);
  await f.notifications.markRead('staff', { ids: [latest.id] });
  await f.notifications.markRead('staff', { ids: [latest.id] });
  assert.equal((await f.notifications.list('staff')).unread, 0);
  assert.deepEqual((await store.get('notifications', latest.id))?.readBy, ['staff']);
});

onBothStores('a push reaches every device once, and list-only events send none', async store => {
  const f = await fixture(store);
  const devices = [subscription(), subscription('updates.push.services.mozilla.com/wpush/v2/')];
  await f.notifications.registerDevice('staff', devices[0]);
  await f.notifications.registerDevice('second' as Caller, devices[1]);
  const attempt = await f.receipt();
  const other = createBooking<Caller>(store, f.dependencies);
  await Promise.all([f.notifications.runDue(), other.notifications.runDue()]);
  await f.notifications.runDue();
  assert.deepEqual(f.pushed.map(item => item.endpoint).sort(), devices.map(device => device.endpoint).sort());
  const [{ id }] = (await f.notifications.list('staff')).items;
  assert.deepEqual(f.pushed[0].message, {
    title: 'Receipt to check', body: 'RUH0001 · 4 Jan, 10:30 am', path: '/owner/bookings/RUH0001', tag: id,
  });
  f.pushed.length = 0;
  await f.review(attempt, 'reject');
  await f.notifications.runDue();
  assert.deepEqual(f.pushed, []);
  assert.doesNotMatch(JSON.stringify([await store.find('notifications'), await f.jobs()]),
    /alice|example\.com|999|012345678901|Wrong amount|"[^"]*RUH-/);
});

onBothStores('push failures retry after 1, 2 and 3 minutes and stop after 4 attempts', async store => {
  const f = await fixture(store);
  await f.notifications.registerDevice('staff', subscription());
  f.answer(() => ({ outcome: 'retry', status: 503 }));
  await f.notifications.submission('enquiry', 'one');
  for (const wait of [1, 2, 3]) {
    await f.notifications.runDue();
    const [job] = await f.jobs();
    assert.deepEqual([job.status, job.dueAt - f.clock()], ['queued', wait * minute]);
    f.setClock(job.dueAt - 1);
    const sent = f.pushed.length;
    await f.notifications.runDue();
    assert.equal(f.pushed.length, sent);
    f.setClock(job.dueAt);
  }
  await f.notifications.runDue();
  const [job] = await f.jobs();
  assert.deepEqual([job.status, job.failure, job.attempts], ['failed', 'push_service_503', 4]);
  f.setClock(f.clock() + day);
  await f.notifications.runDue();
  assert.equal(f.pushed.length, 4);
});

onBothStores('a push service can ask for a longer wait, and a rejected push is not repeated', async store => {
  const f = await fixture(store);
  await f.notifications.registerDevice('staff', subscription());
  f.answer(() => ({ outcome: 'retry', status: 429, afterMs: 20 * minute }));
  await f.notifications.submission('enquiry', 'one');
  await f.notifications.runDue();
  assert.equal((await f.jobs())[0].dueAt, f.clock() + 20 * minute);
  f.setClock(f.clock() + 20 * minute);
  f.answer(() => ({ outcome: 'rejected', status: 403 }));
  await f.notifications.runDue();
  assert.deepEqual((await f.jobs()).map(job => [job.status, job.failure]), [['failed', 'push_service_403']]);
});

onBothStores('a refused device is removed with its waiting pushes', async store => {
  const f = await fixture(store);
  const [gone, kept] = [subscription(), subscription()];
  await f.notifications.registerDevice('staff', gone);
  await f.notifications.registerDevice('staff', kept);
  await f.notifications.submission('enquiry', 'one');
  await f.notifications.testDevice('staff', gone.endpoint);
  f.answer(({ endpoint }) => endpoint === gone.endpoint ? { outcome: 'gone' } : { outcome: 'sent' });
  await f.notifications.runDue();
  assert.deepEqual((await store.find('pushDevices')).map(device => device.endpoint), [kept.endpoint]);
  assert.deepEqual((await f.jobs()).map(job => job.status), ['sent']);
});

onBothStores('a lost lease cannot overwrite the later result', async store => {
  const f = await fixture(store);
  await f.notifications.registerDevice('staff', subscription());
  await f.notifications.submission('enquiry', 'one');
  let release!: (result: PushResult) => void;
  let started!: () => void;
  const sending = new Promise<void>(resolve => { started = resolve; });
  f.answer(() => { started(); return new Promise(resolve => { release = resolve; }); });
  const slow = f.notifications.runDue();
  await sending;
  f.setClock(f.clock() + minute);
  f.answer(() => ({ outcome: 'sent' }));
  await f.notifications.runDue();
  release({ outcome: 'retry' });
  await slow;
  assert.deepEqual((await f.jobs()).map(job => [job.status, job.attempts]), [['sent', 2]]);
});

onBothStores('a changed password or removed account turns its devices off until they register again', async store => {
  const f = await fixture(store);
  const [mine, theirs] = [subscription(), subscription()];
  await f.notifications.registerDevice('staff', mine);
  await f.notifications.registerDevice('second' as Caller, theirs);
  f.credentials.set('staff', 'v2');
  f.credentials.delete('second');
  await f.notifications.submission('enquiry', 'one');
  await f.notifications.runDue();
  assert.deepEqual([f.pushed, await store.find('pushDevices'), await f.jobs()], [[], [], []]);
  await f.notifications.registerDevice('staff', mine);
  await f.notifications.testDevice('staff', mine.endpoint);
  await f.notifications.testDevice('staff', mine.endpoint);
  await f.notifications.runDue();
  assert.deepEqual(f.pushed.map(item => item.message.tag), ['test']);
});

onBothStores('an owner keeps 10 devices and cannot touch another owner’s', async store => {
  const f = await fixture(store);
  const devices = Array.from({ length: 11 }, () => subscription());
  for (const device of devices) {
    f.setClock(f.clock() + 1);
    await f.notifications.registerDevice('staff', device);
  }
  const kept = (await store.find('pushDevices')).map(device => device.endpoint);
  assert.equal(kept.length, 10);
  assert.ok(!kept.includes(devices[0].endpoint));
  await f.notifications.forgetDevice('second' as Caller, devices[5].endpoint);
  await assert.rejects(f.notifications.testDevice('second' as Caller, devices[5].endpoint), { code: 'push_device_not_found' });
  assert.equal((await store.find('pushDevices')).length, 10);
  await f.notifications.forgetDevice('staff', devices[5].endpoint);
  assert.equal((await store.find('pushDevices')).length, 9);
});

test('a submission left unfinished by a stopped server is recorded once, and older ones never', async () => {
  const records = new Records();
  const access = new Access(records);
  const policy = loadSubmissionPolicy(undefined);
  const enquiry = { name: 'Asha', email: 'asha@example.com', areaOfInterest: 'Clarity', message: 'Hello' };
  const recorded: string[] = [];
  let down = true;
  let notices: { record(kind: string, id: string): Promise<void> } | undefined;
  const submissions = new Submissions(records, access, policy, () => undefined, () => notices);
  await submissions.acceptEnquiry(enquiry);
  notices = { async record(_kind, id) { if (down) throw new Error('Stopped'); recorded.push(id); } };
  const { enquiryId } = await submissions.acceptEnquiry(enquiry);
  assert.deepEqual(recorded, []);
  down = false;
  await submissions.sweepNotices();
  await submissions.sweepNotices();
  assert.deepEqual(recorded, [enquiryId]);
  const owner = { kind: 'staff', id: 'owner', role: 'owner' } as const;
  const { items } = await submissions.listForStaff(owner, 'enquiry');
  assert.equal(items.length, 2);
  assert.ok(items.every(item => !('noticePending' in item)));
});

test('push keys must be set together and match', () => {
  const pair = createECDH('prime256v1');
  const publicKey = pair.generateKeys('base64url');
  const privateKey = pair.getPrivateKey('base64url');
  assert.equal(loadPushConfig({}), undefined);
  assert.deepEqual(loadPushConfig({ RUHMAYA_PUSH_PUBLIC_KEY: publicKey, RUHMAYA_PUSH_PRIVATE_KEY: privateKey }), { publicKey, privateKey });
  assert.throws(() => loadPushConfig({ RUHMAYA_PUSH_PUBLIC_KEY: publicKey }), /together/);
  const other = createECDH('prime256v1').generateKeys('base64url');
  assert.throws(() => loadPushConfig({ RUHMAYA_PUSH_PUBLIC_KEY: other, RUHMAYA_PUSH_PRIVATE_KEY: privateKey }),
    (error: Error) => /not a key pair/.test(error.message) && !error.message.includes(privateKey));
});

test('only browser push services are accepted as endpoints', () => {
  for (const host of ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'wns2-pn1p.notify.windows.com', 'web.push.apple.com']) {
    assert.ok(isPushEndpoint('https://' + host + '/send/abc'), host);
  }
  for (const value of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://user@fcm.googleapis.com/x',
    'https://localhost/x', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com.example.com/x', 'https://evilnotify.windows.com/x',
    'https://push.apple.com.example.com/x', 'not a url']) assert.ok(!isPushEndpoint(value), value);
});

test('the sender signs and encrypts the message and maps each answer', async () => {
  const pair = createECDH('prime256v1');
  const config = { publicKey: pair.generateKeys('base64url'), privateKey: pair.getPrivateKey('base64url') };
  const message = { title: 'Booking confirmed', body: 'RUH0001', path: '/owner/bookings/RUH0001', tag: 'tag' };
  const target = subscription();
  let request: { url: string; init: RequestInit } | undefined;
  const answer = (respond: () => Response) => createPushSender(config, 'https://ruhmaya.example', async (url, init) => {
    request = { url: String(url), init: init! };
    return respond();
  }).send(target, message);
  assert.deepEqual(await answer(() => new Response(null, { status: 201 })), { outcome: 'sent' });
  assert.equal(request!.url, target.endpoint);
  const headers = new Headers(request!.init.headers);
  assert.deepEqual([headers.get('TTL'), headers.get('Urgency'), headers.get('Content-Encoding')], ['43200', 'high', 'aes128gcm']);
  const claims = JSON.parse(Buffer.from(/t=[^.]+\.([^.]+)\./.exec(headers.get('Authorization')!)![1], 'base64url').toString());
  assert.deepEqual([claims.aud, claims.sub], ['https://fcm.googleapis.com', 'https://ruhmaya.example']);
  assert.ok(!Buffer.from(request!.init.body as Uint8Array).includes('RUH0001'));
  for (const status of [404, 410]) assert.deepEqual(await answer(() => new Response(null, { status })), { outcome: 'gone' });
  assert.deepEqual(await answer(() => new Response(null, { status: 403 })), { outcome: 'rejected', status: 403 });
  assert.deepEqual(await answer(() => new Response(null, { status: 429, headers: { 'Retry-After': '120' } })),
    { outcome: 'retry', status: 429, afterMs: 120_000 });
  assert.deepEqual(await answer(() => new Response(null, { status: 500 })), { outcome: 'retry', status: 500, afterMs: undefined });
  assert.deepEqual(await answer(() => { throw new Error('Offline'); }), { outcome: 'retry' });
});

test('only owners reach the notification routes', async t => {
  const f = await openBookingApp(t);
  const root = '/api/booking/staff/notifications';
  const device = subscription();
  const routes = [
    ['', 'GET'], ['/read', 'POST', { ids: ['a'.repeat(64)] }], ['/push', 'GET'], ['/devices', 'PUT', device],
    ['/devices', 'DELETE', { endpoint: device.endpoint }], ['/test', 'POST', { endpoint: device.endpoint }],
  ] as const;
  const instructor = await f.signIn('instructor');
  for (const [path, method, body] of routes) {
    for (const [headers, status] of [[instructor, 403], [f.client, 403], [{}, 401]] as const) {
      const response = await f.request(root + path, method, headers, body);
      assert.equal(response.status, status, method + ' ' + path);
    }
  }
  const sent = await f.request('/api/public/enquiries', 'POST', {}, {
    name: 'Asha', email: 'asha@example.com', areaOfInterest: 'Clarity', message: 'Hello there',
  });
  assert.equal(sent.status, 201, await sent.clone().text());
  const { enquiryId } = await sent.json() as { enquiryId: string };
  const list = await (await f.request(root, 'GET', f.owner)).json() as any;
  assert.deepEqual([list.unread, list.items[0].title, list.items[0].path], [1, 'New enquiry', '/owner/enquiries/' + enquiryId]);
  assert.equal((await f.request(root + '/read', 'POST', f.owner, { upTo: list.items[0].id })).status, 204);
  assert.equal((await (await f.request(root, 'GET', f.owner)).json() as any).unread, 0);
  assert.deepEqual(await (await f.request(root + '/push', 'GET', f.owner)).json(), { publicKey: null });
  const unconfigured = await f.request(root + '/devices', 'PUT', f.owner, device);
  assert.equal(unconfigured.status, 409);
  const internal = await f.request(root + '/devices', 'PUT', f.owner, { ...device, endpoint: 'https://127.0.0.1/x' });
  assert.equal(internal.status, 400);
});

test('the service worker and manifest are served from the site root without a long cache', async t => {
  const { createRuhmayaApp } = await import('../src/ruhmaya/app.js');
  const applicationDirectory = await mkdtemp(join(tmpdir(), 'ruhmaya-sw-'));
  await writeFile(join(applicationDirectory, 'owner-sw.js'), '// worker');
  const host = await createRuhmayaApp({ env: { BRAINER_MODE: 'memory' }, applicationDirectory });
  const server = host.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { server.close(); await host.close(); await rm(applicationDirectory, { recursive: true }); });
  const { port } = server.address() as { port: number };
  const worker = await fetch(`http://127.0.0.1:${port}/owner-sw.js`);
  assert.deepEqual([worker.status, worker.headers.get('Cache-Control')], [200, 'no-cache']);
  assert.match(worker.headers.get('Content-Type')!, /javascript/);
  assert.equal((await fetch(`http://127.0.0.1:${port}/owner.webmanifest`)).status, 404);
});
