import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RecordingStorage, recordingConfig } from '../src/recordings/storage.js';
import type { RecordBase } from '../src/ruhmaya/records.js';
import { Records } from '../src/ruhmaya/records.js';
import { RecordingTickets } from '../src/recordings/eligibility.js';

test('restart removes abandoned partials, recovers validated publications and expires only approved recordings', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ruhmaya-recording-recovery-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const records = new Records();
  const table = records.table<RecordBase & Record<string, unknown>>('recordings');
  t.mock.method(records, 'table', () => table);
  const storage = new RecordingStorage(recordingConfig({ RUHMAYA_RECORDING_DIR: dir }), records);
  const session = randomUUID();
  const names = [];
  for (const kind of ['expired', 'unlimited', 'publishing', 'future']) {
    const id = randomUUID(), name = session + '_' + id + '.webm';
    if (kind !== 'expired') names.push(name);
    await table.insert({ _id: id, createdAt: 1, relativePath: name, ownerId: 'staff', manual: true,
      assignmentId: 'assignment', sessionId: session, clientId: 'client', instructorId: 'instructor',
      size: 8, mimeType: 'video/webm', durationMs: 2, checksum: kind, startedAt: new Date(0), endedAt: new Date(2),
      storageStatus: kind === 'publishing' ? 'publishing' : 'saved',
      retentionExpiry: kind === 'expired' ? new Date(1) : kind === 'future' ? new Date(Date.now() + 86400000) : null });
    await writeFile(join(dir, kind === 'publishing' ? id + '.part' : name), 'testdata', { mode: 0o600 });
  }
  await writeFile(join(dir, randomUUID() + '.part'), 'abandoned');
  await storage.initialize();
  t.after(() => storage.close());
  const competing = new RecordingStorage(storage.config, new Records());
  await assert.rejects(competing.initialize(), /already in use/);
  assert.equal((await readdir(dir)).length, 4, 'unset retention preserves even previously dated files');
  await storage.close();
  const approved = new RecordingStorage(recordingConfig({ RUHMAYA_RECORDING_DIR: dir, RUHMAYA_RECORDING_RETENTION_DAYS: '3' }), records);
  await approved.initialize();
  t.after(() => approved.close());
  assert.deepEqual((await readdir(dir)).sort(), names.sort());
  assert.equal((await table.list({ storageStatus: 'saved' })).length, 3);
  await approved.cleanup();
  assert.deepEqual((await readdir(dir)).sort(), names);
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
