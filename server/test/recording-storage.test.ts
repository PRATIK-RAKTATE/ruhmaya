import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import express from 'express';
import { RecordingStorage, recordingConfig, recordingKey } from '../src/recordings/storage.js';
import type { Metadata } from '../src/recordings/storage.js';
import { mountRecordingRoutes } from '../src/recordings/routes.js';
import { RecordingTickets } from '../src/recordings/eligibility.js';
import { handleError } from '../src/ruhmaya/http.js';
import { Records } from '../src/ruhmaya/records.js';
import { MemoryFiles } from '../src/storage/bucket.js';

const ffmpeg = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' });
const encoders = ffmpeg.status === 0 && /libx264/.test(ffmpeg.stdout) && /libvpx/.test(ffmpeg.stdout);
const day = 86_400_000;

function fixture(env: NodeJS.ProcessEnv = {}) {
  const records = new Records();
  const table = records.table<Metadata>('recordings');
  // In-memory Records gives each call its own table. Share one so that the test sees what storage writes.
  records.table = (() => table) as typeof records.table;
  const files = new MemoryFiles(['recordings/']);
  const storage = new RecordingStorage(recordingConfig(env), records, files);
  return { records, table, files, storage, open: () => new RecordingStorage(recordingConfig(env), records, files) };
}

function row(patch: Partial<Metadata> = {}): Metadata {
  const sessionId = patch.sessionId ?? randomUUID(), _id = patch._id ?? randomUUID();
  return { _id, sessionId, createdAt: 1, ownerId: 'operator', manual: true, clientId: 'client', assignmentId: 'assignment', instructorId: 'instructor',
    key: recordingKey({ sessionId, _id }, 'webm'), size: 4, durationMs: 2000, mimeType: 'video/webm', checksum: randomUUID(),
    startedAt: new Date(0), endedAt: new Date(2000), retentionExpiry: null, storageStatus: 'saved', ...patch };
}

async function sampleWebM(t: { after(fn: () => unknown): void }) {
  const dir = await mkdtemp(join(tmpdir(), 'ruhmaya-sample-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'sample.webm');
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '2', '-c:v', 'libvpx', '-c:a', 'libopus', path]);
  assert.equal(result.status, 0);
  return readFile(path);
}

async function until(check: () => Promise<boolean>, ms = 60_000) {
  const end = Date.now() + ms;
  while (!await check()) {
    if (Date.now() > end) throw new Error('Timed out');
    await sleep(50);
  }
}

test('expiry deletes both formats from the bucket before the record, and only when retention is set', async t => {
  const f = fixture();
  const expired = row({ retentionExpiry: new Date(1) });
  const kept = row({ retentionExpiry: new Date(Date.now() + day) });
  for (const item of [expired, kept]) {
    await f.table.insert(item);
    for (const format of ['webm', 'mp4'] as const) await f.files.upload({ key: recordingKey(item, format), body: 'take' });
  }
  await f.storage.initialize();
  t.after(() => f.storage.close());
  assert.equal(f.files.objects.size, 4, 'unset retention keeps even previously dated recordings');
  await f.storage.close();

  const approved = fixture({ RUHMAYA_RECORDING_RETENTION_DAYS: '3' });
  const retained = new RecordingStorage(approved.storage.config, f.records, f.files);
  await retained.initialize();
  t.after(() => retained.close());
  assert.deepEqual([...f.files.objects.keys()].sort(), [recordingKey(kept, 'mp4'), recordingKey(kept, 'webm')].sort());
  assert.equal(await f.table.get(expired._id), null);
  assert.ok(await f.table.get(kept._id));
});

test('the daily sweep deletes day-old recording files that no record points at', async t => {
  const f = fixture();
  const stored = row({ conversionStatus: 'complete', mimeType: 'video/mp4' });
  stored.key = recordingKey(stored, 'mp4');
  await f.table.insert(stored);
  const old = new Date(Date.now() - 2 * day);
  const orphan = 'recordings/' + randomUUID() + '/' + randomUUID() + '.webm';
  const fresh = 'recordings/' + randomUUID() + '/' + randomUUID() + '.webm';
  for (const key of [stored.key, recordingKey(stored, 'webm'), orphan, fresh]) await f.files.upload({ key, body: 'take' });
  for (const key of [stored.key, recordingKey(stored, 'webm'), orphan]) f.files.objects.get(key)!.lastModified = old;
  await f.storage.initialize();
  t.after(() => f.storage.close());
  assert.deepEqual([...f.files.objects.keys()].sort(), [stored.key, fresh].sort(), 'keeps referenced and recent files');
});

test('server rejects expired, unknown, guest, withdrawn and changed-conference tickets independently of the browser', () => {
  const decision = { status: 'granted', withdrawnAt: null };
  const yes = { conferenceId: 'first', canRecord: true, bothConnected: true, hasUnexpectedParticipant: false, client: decision, instructor: decision };
  let now = 100000;
  const tickets = new RecordingTickets(60000, () => now);
  for (const view of [{ ...yes, hasUnexpectedParticipant: true }, { ...yes, bothConnected: null }, { ...yes, conferenceId: 'second' },
    { ...yes, client: { ...decision, withdrawnAt: now } }]) {
    const id = tickets.observe('new', 'actor', yes, now)!;
    assert.throws(() => tickets.seal(id, 'actor', view, now));
    assert.throws(() => tickets.get(id, 'actor'));
  }
  const stale = tickets.observe('new', 'actor', yes, now)!;
  now += 8000;
  assert.throws(() => tickets.seal(stale, 'actor', yes, now));
});

test('a conversion stopped by a restart is retried from the WebM in the bucket', { skip: !encoders && 'needs ffmpeg with libvpx and libx264' }, async t => {
  const f = fixture();
  const webm = await sampleWebM(t);
  // The previous server stored the WebM, took the conversion lease and then stopped.
  const stopped = row({ size: webm.length, conversionStatus: 'converting', lease: randomUUID(), retryAt: Date.now() - 1 });
  await f.table.insert(stopped);
  await f.files.upload({ key: stopped.key, body: webm, contentType: 'video/webm' });
  await f.storage.initialize();
  t.after(() => f.storage.close());
  await until(async () => (await f.table.get(stopped._id))?.conversionStatus === 'complete');
  const converted = (await f.table.get(stopped._id))!;
  assert.equal(converted.key, recordingKey(stopped, 'mp4'));
  assert.equal(converted.mimeType, 'video/mp4');
  assert.deepEqual([...f.files.objects.keys()], [converted.key], 'the WebM is deleted after the switch');
  assert.equal(f.files.objects.get(converted.key)!.bytes.length, converted.size);
});

test('upload stores the WebM in the bucket, converts it, and playback supports byte ranges', { skip: !encoders && 'needs ffmpeg with libvpx and libx264' }, async t => {
  const f = fixture();
  await f.storage.initialize();
  t.after(() => f.storage.close());
  const webm = await sampleWebM(t);
  const decision = { status: 'granted', withdrawnAt: null };
  const view = { conferenceId: 'conference', canRecord: true, bothConnected: true, hasUnexpectedParticipant: false, client: decision, instructor: decision };
  const scope = { sessionId: randomUUID(), clientId: 'client', assignmentId: 'assignment', instructorId: 'instructor' };
  const app = express();
  const router = express.Router();
  mountRecordingRoutes(router, '/recorder', f.storage, async () => ({ actor: 'operator', scope }), async () => view, true);
  app.use(router, handleError);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/recorder';

  const { storage: { ticket } } = await (await fetch(base, { headers: { 'X-Recording-Ticket': 'new' } })).json();
  await sleep(1500);
  assert.equal((await fetch(base + '/recordings/' + ticket + '/seal', { method: 'POST' })).status, 204);
  const saved = await fetch(base + '/recordings/' + ticket, { method: 'PUT', body: webm,
    headers: { 'Content-Type': 'video/webm', 'X-Recording-Duration-Ms': '2000' } });
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.equal((await saved.json()).storageStatus, 'saved');
  assert.ok(f.files.objects.has(recordingKey({ sessionId: scope.sessionId, _id: ticket }, 'webm')));

  await until(async () => (await f.table.get(ticket))?.conversionStatus === 'complete');
  const mp4 = f.files.objects.get(recordingKey({ sessionId: scope.sessionId, _id: ticket }, 'mp4'))!.bytes;
  const whole = await fetch(base + '/recordings/' + ticket);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('content-type'), 'video/mp4');
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.deepEqual(Buffer.from(await whole.arrayBuffer()), mp4);

  const part = await fetch(base + '/recordings/' + ticket, { headers: { Range: 'bytes=4-11' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 4-11/' + mp4.length);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), mp4.subarray(4, 12));
  const outside = await fetch(base + '/recordings/' + ticket, { headers: { Range: 'bytes=' + mp4.length + '-' } });
  assert.equal(outside.status, 416);
});
