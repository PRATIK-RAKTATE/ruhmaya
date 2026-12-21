import assert from 'node:assert/strict';
import test from 'node:test';
import { createGmailMail, loadMailFrom } from '../src/booking/gmail.js';

function decode(raw: string) {
  const mime = Buffer.from(raw, 'base64url').toString();
  const parts = [...mime.matchAll(/Content-Type: (text\/\w+); charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n(?:--|$)/g)]
    .map(([, type, body]) => [type, Buffer.from(body!.replace(/\r\n/g, ''), 'base64').toString()]);
  return { mime, parts: Object.fromEntries(parts) as Record<string, string> };
}

test('loadMailFrom reads a bare or named address and rejects anything else', () => {
  assert.equal(loadMailFrom({}), undefined);
  assert.deepEqual(loadMailFrom({ RUHMAYA_MAIL_FROM: 'ruhmaya.life@gmail.com' }), { name: undefined, address: 'ruhmaya.life@gmail.com' });
  assert.deepEqual(loadMailFrom({ RUHMAYA_MAIL_FROM: 'RUHMAYA <ruhmaya.life@gmail.com>' }), { name: 'RUHMAYA', address: 'ruhmaya.life@gmail.com' });
  for (const bad of ['not-an-email', 'A <b>', 'x@y.z\r\nBcc: z@z.z', 'A <a@b.c> <d@e.f>']) {
    assert.throws(() => loadMailFrom({ RUHMAYA_MAIL_FROM: bad }), /RUHMAYA_MAIL_FROM/, bad);
  }
});

test('Gmail sender posts a UTF-8 multipart message and returns the Gmail id', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const mail = createGmailMail({
    from: { name: 'RUHMAYA', address: 'ruhmaya.life@gmail.com' },
    accessToken: async () => 'token-1',
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Response.json({ id: 'gmail-123' });
    }) as typeof fetch
  });
  const result = await mail.send({
    id: 'mail-1', to: 'client@example.test', subject: 'Session confirmed – ₹1,500',
    text: 'Namaste 🙏 '.repeat(20), html: '<p>Namaste</p>'
  }, AbortSignal.timeout(1000));

  assert.deepEqual(result, { providerMessageId: 'gmail-123' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  assert.equal((calls[0]!.init.headers as Record<string, string>).Authorization, 'Bearer token-1');
  const { mime, parts } = decode(JSON.parse(calls[0]!.init.body as string).raw);
  assert.match(mime, /^From: RUHMAYA <ruhmaya\.life@gmail\.com>\r\nTo: client@example\.test\r\n/);
  const subject = /Subject: =\?UTF-8\?B\?([^?]+)\?=/.exec(mime)?.[1];
  assert.equal(Buffer.from(subject!, 'base64').toString(), 'Session confirmed – ₹1,500');
  assert.match(mime, /Content-Type: multipart\/alternative; boundary="ruhmaya-/);
  assert.equal(parts['text/plain'], 'Namaste 🙏 '.repeat(20));
  assert.equal(parts['text/html'], '<p>Namaste</p>');
  assert.ok(mime.split('\r\n').every(line => line.length <= 998));
});

test('Gmail sender refreshes a rejected token once and fails on other errors', async () => {
  const tokens: (string | undefined)[] = [];
  const statuses = [401, 200];
  const mail = createGmailMail({
    from: { address: 'ruhmaya.life@gmail.com' },
    accessToken: async (_signal, rejected) => { tokens.push(rejected); return rejected ? 'fresh' : 'stale'; },
    fetch: (async () => {
      const status = statuses.shift()!;
      return status === 200 ? Response.json({ id: 'ok' }) : new Response('', { status });
    }) as typeof fetch
  });
  assert.deepEqual(await mail.send({ id: 'm', to: 'a@example.test', subject: 'Hi', text: 'Hi' }, AbortSignal.timeout(1000)),
    { providerMessageId: 'ok' });
  assert.deepEqual(tokens, [undefined, 'stale']);

  const failing = createGmailMail({
    from: { address: 'ruhmaya.life@gmail.com' }, accessToken: async () => 't',
    fetch: (async () => new Response('', { status: 403 })) as typeof fetch
  });
  await assert.rejects(failing.send({ id: 'm', to: 'a@example.test', subject: 'Hi', text: 'Hi' }, AbortSignal.timeout(1000)), /status 403/);
  await assert.rejects(failing.send({ id: 'm', to: 'a@example.test\r\nBcc: x@example.test', subject: 'Hi', text: 'Hi' },
    AbortSignal.timeout(1000)), /Invalid recipient/);
});
