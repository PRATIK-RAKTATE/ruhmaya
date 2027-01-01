import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { createRuhmayaApp } from '../src/ruhmaya/app.js';
import { configureRuhmaya } from '../src/ruhmaya/production.js';
import { memoryBucket } from '../src/storage/bucket.js';
import { memoryStore } from './fixtures/booking.js';

const mongoUri = process.env.RUHMAYA_BOOKING_TEST_MONGO;
const origin = 'https://ruhmaya.example.test';
const password = 'a long client password';

async function run(t: TestContext, uri?: string) {
  const env = {
    BRAINER_MODE: uri ? 'production' : 'memory', MONGODB_URI: uri,
    MONGODB_DATABASE: uri ? 'ruhmaya_production_' + randomUUID().replaceAll('-', '') : undefined,
    RUHMAYA_ORIGIN: origin, RUHMAYA_OWNER_EMAIL: 'owner@example.test', RUHMAYA_MAIL_FROM: 'RUHMAYA <sender@example.test>',
    RUHMAYA_CALENDAR_CLIENT_ID: 'client', RUHMAYA_CALENDAR_CLIENT_SECRET: 'secret', RUHMAYA_CALENDAR_REFRESH_TOKEN: 'refresh',
  };
  // The module's own Gmail wiring runs; only Google's servers are replaced.
  const mail: string[] = [];
  let mailDown = false;
  const network = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith('https://oauth2.googleapis.com/')) return Response.json({ access_token: 'token', expires_in: 3600, token_type: 'Bearer' });
    if (url.startsWith('https://gmail.googleapis.com/')) {
      if (mailDown) return new Response(null, { status: 500 });
      mail.push(Buffer.from(JSON.parse(String(init?.body)).raw, 'base64url').toString());
      return Response.json({ id: randomUUID() });
    }
    return network(input, init);
  });
  const options = await configureRuhmaya(env);
  const now = Date.parse('2027-01-04T01:00:00Z');
  const host = await createRuhmayaApp({
    ...options, env, files: memoryBucket(),
    booking: {
      ...options.booking!, store: uri ? undefined : memoryStore(), worker: false, now: () => now,
      calendar: { async busy() { return []; }, async sync() { return { meet: 'not_requested' }; }, async cancel() {} },
    },
  });
  const server = host.app.listen(0, '127.0.0.1');
  t.after(async () => {
    server.close();
    await host.services.db?.dropDatabase();
    await host.close();
  });
  await once(server, 'listening');
  const listen = server.address();
  assert(listen && typeof listen === 'object');
  const request = (path: string, cookie = '', body?: unknown, from = origin) => fetch(`http://127.0.0.1:${listen.port}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST', headers: { origin: from, cookie, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const register = async (email: string, secret = password) => {
    const response = await request('/public/accounts/register', '', { email, password: secret });
    assert.equal(response.status, 202);
    const { registrationId } = await response.json() as { registrationId: string };
    const encoded = mail.at(-1)!;
    const text = encoded + encoded.split(/\r?\n\r?\n/).map(part => Buffer.from(part, 'base64').toString()).join('\n');
    const code = /code is (\d{6})/.exec(text)?.[1];
    assert(code);
    return { registrationId, code };
  };
  const verify = (body: unknown) => request('/public/accounts/verify', '', body);
  const cookieOf = (response: Response) => {
    const header = response.headers.getSetCookie()[0];
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Lax/);
    assert.equal(/^__Host-.*Secure/.test(header), !!uri);
    return header.split(';', 1)[0];
  };

  // No account or session exists until the mailbox is proven.
  const first = await register('Client@Example.test');
  assert.match(mail[0], /^To: client@example\.test/m);
  const login = (secret: string) => request('/public/accounts/login', '', { email: 'client@example.test', password: secret });
  assert.equal((await login(password)).status, 401);
  const wrong = first.code === '000000' ? '000001' : '000000';
  assert.equal((await verify({ ...first, code: wrong })).status, 400);
  const verified = await verify(first);
  assert.equal(verified.status, 204);
  const cookie = cookieOf(verified);
  assert.equal((await verify(first)).status, 400, 'a code works once');
  const session = await (await request('/client/session', cookie)).json() as { kind: string; id: string };
  assert.equal(session.kind, 'client');
  assert.equal((await request('/public/accounts/login', '', { email: 'client@example.test', password }, 'https://evil.example')).status, 403);

  // Five wrong codes end a registration, even when they arrive together.
  const guessed = await register('guess@example.test');
  await Promise.all(Array.from({ length: 5 }, () => verify({ ...guessed, code: guessed.code === '111111' ? '222222' : '111111' })));
  for (let i = 0; i < 5; i++) await verify({ ...guessed, code: guessed.code === '111111' ? '222222' : '111111' });
  assert.equal((await verify(guessed)).status, 400);

  // The default business hours are ready on a new database, and a verified client can book.
  const slots = await request('/public/booking/availability/clarity?' + new URLSearchParams({
    from: '2027-01-05T06:00:00.000Z', to: '2027-01-05T12:00:00.000Z',
  }));
  assert.equal(slots.status, 200);
  assert.match(await slots.text(), /2027-01-05T06:30:00/);
  const order = { serviceId: 'clarity', starts: ['2027-01-05T06:30:00.000Z'], requestKey: randomUUID() };
  assert.equal((await request('/client/booking/purchases', '', order)).status, 401);
  const purchase = await request('/client/booking/purchases', cookie, order);
  assert(purchase.ok, `purchase returned ${purchase.status}: ${await purchase.clone().text()}`);

  const { purchaseId } = await purchase.json() as { purchaseId: string };
  const mine = await (await request('/client/booking/purchases', cookie)).json() as {
    items: { purchaseId: string; nextAction: string; sessions: { changes: object }[] }[];
  };
  assert.deepEqual(mine.items.map(item => [item.purchaseId, item.nextAction, item.sessions[0].changes]),
    [[purchaseId, 'checkout', { cancel: false, reschedule: false }]]);
  assert.equal((await request('/client/booking/purchases')).status, 401);
  const other = cookieOf(await verify(await register('other@example.test')));
  assert.deepEqual(await (await request('/client/booking/purchases', other)).json(), { items: [] });

  // Resetting keeps the account and ends sessions opened with the old password.
  const reset = await verify(await register('client@example.test', '1234'));
  assert.equal(reset.status, 204);
  const renewed = cookieOf(reset);
  assert.equal((await (await request('/client/session', renewed)).json() as { id: string }).id, session.id);
  assert.equal((await request('/client/session', cookie)).status, 401);
  assert.equal((await login(password)).status, 401);
  assert.equal((await login('1234')).status, 204);
  assert.equal((await request('/public/accounts/logout', renewed, {})).status, 204);
  assert.equal((await request('/client/session', renewed)).status, 401);

  // Four characters are enough, so guesses against one account are capped. Resetting the password lifts the cap.
  assert.equal((await request('/public/accounts/register', '', { email: 'other@example.test', password: '123' })).status, 400);
  const loginOther = (secret: string) => request('/public/accounts/login', '', { email: 'other@example.test', password: secret });
  for (let i = 0; i < 10; i++) assert.equal((await loginOther('0000')).status, 401);
  assert.equal((await loginOther(password)).status, 429);
  assert.equal((await verify(await register('other@example.test', '4321'))).status, 204);
  assert.equal((await loginOther('4321')).status, 204);

  mailDown = true;
  assert.equal((await request('/public/accounts/register', '', { email: 'down@example.test', password })).status, 503);
  mailDown = false;
  // One mailbox can't be flooded: the first address has already used two of its three codes.
  await register('client@example.test');
  assert.equal((await request('/public/accounts/register', '', { email: 'client@example.test', password })).status, 429);
}

test('production module: verified registration, booking and password reset', t => run(t));
test('production module on MongoDB', { skip: !mongoUri }, t => run(t, mongoUri));
