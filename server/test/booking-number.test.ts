import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import express from 'express';
import { MongoClient } from 'mongodb';
import type { Document } from 'mongodb';
import { createBookingRouters, createMongoBookingStore, minute } from '../src/booking/index.js';
import type { BookingStore } from '../src/booking/index.js';
import { handleError } from '../src/ruhmaya/http.js';
import { iso, setup, start } from './fixtures/booking.js';
import type { Caller } from './fixtures/booking.js';

const mongoUri = process.env.RUHMAYA_BOOKING_TEST_MONGO;
const json = (response: Response) => response.json() as Promise<any>;

async function database(t: TestContext) {
  const client = await MongoClient.connect(mongoUri!);
  const db = client.db('ruhmaya_booking_number_' + randomUUID().replaceAll('-', ''));
  t.after(async () => { try { await db.dropDatabase(); } finally { await client.close(); } });
  return db;
}

async function sequence(store?: BookingStore) {
  const f = await setup(store);
  const create = (caller: Caller, requestKey: string, hour: number) =>
    f.booking.create(caller, { requestKey, serviceId: 'clarity', starts: [start + hour * 60 * minute] });
  assert.equal((await create('alice', 'first', 0)).bookingNumber, 'RUH0001');
  const retries = await Promise.all([1, 2, 3].map(() => create('bob', 'retried', 1)));
  assert.deepEqual(retries.map(item => item.bookingNumber), ['RUH0002', 'RUH0002', 'RUH0002']);
  const together = await Promise.all([0, 1, 2, 3].map(hour => create(hour % 2 ? 'alice' : 'bob', 'together-' + hour, hour)));
  assert.deepEqual(together.map(item => item.bookingNumber).sort(), ['RUH0003', 'RUH0004', 'RUH0005', 'RUH0006']);
  const purchase = (await f.store.get('purchases', retries[0].purchaseId))!;
  await f.store.put('purchases', { ...purchase, number: 9999 });
  assert.equal((await create('alice', 'past-four-digits', 0)).bookingNumber, 'RUH10000');
}

test('bookings are numbered in sequence and a retry keeps its number', () => sequence());
test('MongoDB numbers simultaneous bookings without repeats', { skip: !mongoUri }, async t =>
  sequence(await createMongoBookingStore(await database(t))));

test('a booking number opens the page only for its own client, and reveals nothing to others', async t => {
  const f = await setup();
  const routers = createBookingRouters(f, req => (req.get('x-fixture-user') as Caller) ?? 'anonymous');
  const app = express().use('/visitor', routers.visitor).use('/staff', routers.staff).use(handleError);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const api = (path: string, caller: Caller, body?: unknown) => fetch(`http://127.0.0.1:${address.port}${path}`, {
    method: body === undefined ? 'GET' : 'POST', headers: { 'x-fixture-user': caller, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const { purchaseId, bookingNumber } = await json(await api('/visitor/purchases', 'alice',
    { requestKey: 'owned', serviceId: 'clarity', starts: [iso(start)] }));
  assert.equal(bookingNumber, 'RUH0001');

  for (const [router, caller] of [['/visitor', 'alice'], ['/staff', 'staff']] as const) {
    const byId = await api(`${router}/purchases/${purchaseId}`, caller);
    assert.equal(byId.status, 200, 'links with the old ID keep working');
    const expected = await json(byId);
    assert.equal(expected.purchaseId, purchaseId);
    for (const number of ['RUH0001', 'ruh0001']) {
      assert.deepEqual(await json(await api(`${router}/purchases/${number}`, caller)), expected);
    }
  }
  assert.equal((await api('/visitor/purchases/RUH0001/checkout', 'alice', { amountMinor: 99_900, currency: 'INR' })).status, 200);

  // Somebody else's number and a number that was never used must look the same on every route, valid body or not.
  const attempt = '/attempts/' + randomUUID();
  const routes: [string, unknown?][] = [['/visitor', undefined], ['/visitor/checkout', { amountMinor: 99_900, currency: 'INR' }],
    ['/visitor/checkout', {}], ['/visitor/manual-payment', {}], ['/visitor/manual-payment', { unexpected: true }],
    ['/visitor/intake', {}], [`/visitor${attempt}/receipt`, {}], ['/staff', undefined], ['/staff/resolve', {}],
    [`/staff${attempt}/receipt`, undefined], [`/staff${attempt}/review`, {}]];
  for (const caller of ['bob', 'anonymous'] as const) {
    for (const [route, body] of routes) {
      const [, router, rest] = /^(\/\w+)(.*)$/.exec(route)!;
      const answers = await Promise.all(['RUH0001', 'RUH0002'].map(async number => {
        const response = await api(`${router}/purchases/${number}${rest}`, caller, body);
        return [response.status, await response.text()];
      }));
      assert.equal(answers[0][0], 403, route);
      assert.deepEqual(answers[0], answers[1], route);
    }
  }
});

test('MongoDB numbers existing bookings once, oldest first, and leaves the rest of each record alone', { skip: !mongoUri }, async t => {
  const db = await database(t);
  const purchases = db.collection<Document & { _id: string }>('ruhmaya_booking_purchases');
  const old = (id: string, createdAt: number) =>
    ({ _id: id, requestKey: id, buyer: { ownerId: 'alice', clientId: 'alice', email: 'alice@example.com' }, createdAt, extra: { kept: null } });
  const before = [old('c', 300), old('b', 200), old('a', 200), old('d', 100)];
  await purchases.insertMany(structuredClone(before));
  const numbers = async () => Object.fromEntries((await purchases.find().toArray()).map(item => [item._id, item.number]));

  const [store] = await Promise.all([1, 2, 3].map(() => createMongoBookingStore(db)));
  assert.deepEqual(await numbers(), { d: 1, a: 2, b: 3, c: 4 });
  for (const record of before) {
    const { number: _, ...rest } = (await purchases.findOne({ _id: record._id }))!;
    assert.deepEqual(rest, record);
  }
  const f = await setup(store);
  const created = await f.purchase('alice', [start]);
  assert.equal(created.bookingNumber, 'RUH0005');

  // An older build, running after a rollback, inserts without numbers. The next start continues the sequence.
  await purchases.insertMany([old('f', 600), old('e', 500)]);
  await createMongoBookingStore(db);
  assert.deepEqual(await numbers(), { d: 1, a: 2, b: 3, c: 4, [created.purchaseId]: 5, e: 6, f: 7 });
  await assert.rejects(purchases.updateOne({ _id: 'f' }, { $set: { number: 1 } }), { code: 11000 });
});
