import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, open, rm, statfs, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Request } from 'express';
import { MongoClient } from 'mongodb';
import { z } from 'zod';
import { logger } from '../brainer/observe.js';
import { missing, Problem } from '../ruhmaya/http.js';
import { Records } from '../ruhmaya/records.js';
import type { RecordBase } from '../ruhmaya/records.js';
import type { ConsentScope } from '../recording-consent/store.js';
import { sweepOrphans } from '../storage/bucket.js';
import type { FileStore } from '../storage/bucket.js';
import { convertMp4, inspectWebM } from './media.js';

export interface Metadata extends RecordBase, ConsentScope {
  ownerId: string; manual: boolean; key: string; size: number; durationMs: number; mimeType: 'video/webm' | 'video/mp4';
  sourceSize?: number; sourceChecksum?: string;
  // `retryAt` is the retry time for a failed conversion and the lease expiry for a running one.
  conversionStatus?: 'pending' | 'converting' | 'failed' | 'complete'; retryAt?: number | null; lease?: string | null;
  videoCodec?: 'h264'; audioCodec?: 'aac'; width?: number; height?: number;
  checksum: string; startedAt: Date; endedAt: Date; retentionExpiry: Date | null;
  storageStatus: 'saved' | 'expiring';
}
const unlinkIfPresent = (path: string) => unlink(path).catch(e => { if (e.code !== 'ENOENT') throw e; });
const capacity = () => new Problem(507, 'STORAGE_FULL', 'Private recording storage has insufficient space.');
const tooLarge = () => new Problem(413, 'RECORDING_LIMIT', 'This recording exceeds a configured storage limit.');
const folder = 'recordings/';
const day = 86_400_000;
const leaseMs = 5 * 60_000;
export const recordingKey = (row: Pick<Metadata, 'sessionId' | '_id'>, format: 'webm' | 'mp4') =>
  folder + row.sessionId + '/' + row._id + '.' + format;

export function recordingConfig(env: NodeJS.ProcessEnv) {
  const number = (key: string, fallback: number) => z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).parse(env['RUHMAYA_RECORDING_' + key] || fallback);
  return { encoder: env.RUHMAYA_RECORDING_FFMPEG || 'ffmpeg', maxBytes: number('MAX_BYTES', 512 * 1024 ** 2), total: number('TOTAL_BYTES', 10 * 1024 ** 3),
    reserve: number('FREE_BYTES', 256 * 1024 ** 2), duration: number('MAX_SECONDS', 7200) * 1000,
    retention: env.RUHMAYA_RECORDING_RETENTION_DAYS ? number('RETENTION_DAYS', 1) * day : null,
    binary: env.RUHMAYA_RECORDING_FFPROBE || undefined };
}

/** Opens recording storage in the recordings/ folder of the shared bucket. Recordings are off without a bucket. */
export async function openRecordingStorage(env: NodeJS.ProcessEnv, files: FileStore | undefined) {
  const uri = env.RUHMAYA_RECORDING_MONGODB_URI;
  if (!uri || !files) return;
  const config = recordingConfig(env);
  const mongo = new MongoClient(uri, { serverSelectionTimeoutMS: 4000, maxPoolSize: 4 });
  let storage: RecordingStorage | undefined;
  try {
    const records = new Records(mongo.db(env.RUHMAYA_RECORDING_MONGODB_DATABASE || 'ruhmaya_recordings'));
    const store = storage = new RecordingStorage(config, records, files);
    await records.ready();
    await storage.initialize();
    const timer = setInterval(() => void store.cleanup().catch(() => logger.error({ event: 'recording_cleanup_failed' })), 60000).unref();
    return { storage, async close() { clearInterval(timer); await store.close(); await mongo.close(); } };
  } catch { await storage?.close(); await mongo.close(); throw new Error('Private recording storage could not be initialized. Check the file bucket and MongoDB configuration.'); }
}

/**
 * Recordings live in R2 at every stage. Uploads and conversions use a scratch folder that need not survive a restart.
 * A conversion holds a lease on its record, so only one server copy converts a recording and a stopped one is retried.
 */
export class RecordingStorage {
  private table;
  private scratch?: string;
  private worker?: Promise<void>;
  private readonly shutdown = new AbortController();
  private outputBudget = 0;
  private uploadEpoch = 0;
  private nextSweep = 0;
  // Serialize uploads and maintenance in this process. One encoder can run alongside an upload.
  private busy = false;
  constructor(readonly config: ReturnType<typeof recordingConfig>, records: Records, readonly files: FileStore) {
    this.table = records.table<Metadata>('recordings', [
      { key: { sessionId: 1, checksum: 1 }, unique: true },
      { key: { sessionId: 1, sourceChecksum: 1 }, unique: true, partialFilterExpression: { sourceChecksum: { $type: 'string' } } }
    ]);
  }
  async initialize() {
    this.scratch = await mkdtemp(join(tmpdir(), 'ruhmaya-recordings-'));
    await this.cleanup();
  }
  async close() {
    this.shutdown.abort();
    await this.worker;
    if (this.scratch) await rm(this.scratch, { recursive: true, force: true });
    this.scratch = undefined;
  }
  async read(id: string, owner: string) {
    const row = await this.table.get(id);
    if (row?.ownerId !== owner || row.storageStatus !== 'saved' || this.expired(row)) throw missing();
    return row;
  }
  /** Streams a stored recording, or a byte range of it, from the bucket. */
  open(row: Metadata, range?: { start: number; end: number }, signal?: AbortSignal) {
    return this.files.get({ key: row.key, range, signal });
  }
  private expired(row: Metadata) {
    return !!(this.config.retention && row.retentionExpiry && row.retentionExpiry.getTime() <= Date.now());
  }
  private scratchPath(name: string) {
    if (!this.scratch) throw new Problem(503, 'STORAGE_UNAVAILABLE', 'Private recording storage is closed.');
    return join(this.scratch, name);
  }
  private async space() {
    const disk = await statfs(this.scratchPath(''));
    const used = (await this.table.list(undefined, undefined, 100_000)).reduce((sum, row) => sum + row.size, 0);
    return Math.min(this.config.total - used, disk.bavail * disk.bsize - this.config.reserve);
  }

  private startConversions() {
    if (this.worker || this.busy || this.shutdown.signal.aborted) return;
    this.worker = this.convertPending().catch(() => logger.error({ event: 'recording_conversion_worker_failed' }))
      .finally(() => { this.worker = undefined; });
  }

  private async convertPending() {
    while (!this.busy && !this.shutdown.signal.aborted) {
      const [pending] = await this.table.list({ storageStatus: 'saved', conversionStatus: 'pending' }, undefined, 1);
      if (!pending || this.busy || this.shutdown.signal.aborted) return;
      if (this.expired(pending)) return;
      const source = recordingKey(pending, 'webm'), target = recordingKey(pending, 'mp4');
      if (pending.key !== source) throw missing();
      const epoch = this.uploadEpoch;
      // Cover the encoder's peak video/audio rates, VBV buffer and container overhead.
      const outputLimit = Math.ceil(pending.durationMs * 550 + 2 * 1024 ** 2);
      const budget = Math.min(outputLimit, this.config.maxBytes, await this.space());
      // If an upload started during the capacity check, recalculate after it finishes.
      if (this.busy || this.shutdown.signal.aborted) return;
      if (epoch !== this.uploadEpoch) continue;
      const lease = randomUUID();
      const row = await this.table.update(pending._id, { conversionStatus: 'converting', lease, retryAt: Date.now() + leaseMs },
        { key: source, conversionStatus: 'pending', storageStatus: 'saved' });
      if (!row) continue;
      const held = { key: source, lease };
      const heartbeat = setInterval(() => void this.table.update(row._id, { retryAt: Date.now() + leaseMs }, held).catch(() => {}), leaseMs / 5).unref();
      const input = this.scratchPath(row._id + '.webm'), output = this.scratchPath(row._id + '.mp4');
      this.outputBudget = budget;
      let uploaded = false;
      try {
        if (budget <= 0) throw capacity();
        const { body } = await this.files.get({ key: source, signal: this.shutdown.signal });
        await pipeline(body, createWriteStream(input, { flags: 'wx', mode: 0o600 }));
        await (await open(output, 'wx', 0o600)).close();
        const media = await convertMp4(input, output, this.config.encoder, budget, this.shutdown.signal, this.config.binary);
        const checksum = createHash('sha256');
        let size = 0;
        for await (const chunk of createReadStream(output)) { size += chunk.length; checksum.update(chunk); }
        if (!size || size > budget) throw capacity();
        uploaded = true;
        await this.files.upload({ key: target, body: createReadStream(output), contentLength: size, contentType: 'video/mp4', signal: this.shutdown.signal });
        // Only the lease holder may switch the record, and only from the WebM it converted.
        const saved = await this.table.update(row._id, {
          key: target, mimeType: 'video/mp4', size, checksum: checksum.digest('hex'), durationMs: media.durationMs,
          conversionStatus: 'complete', retryAt: null, lease: null, videoCodec: 'h264', audioCodec: 'aac', width: media.width, height: media.height
        }, held);
        if (saved) await this.files.delete({ key: source }).catch(() => logger.warn({ event: 'recording_webm_delete_failed' }));
        else if ((await this.table.get(row._id))?.key !== target) await this.files.delete({ key: target }).catch(() => {});
      } catch {
        if (this.shutdown.signal.aborted) return;
        // A write acknowledgement can be lost. Never roll a committed MP4 back to WebM.
        await this.table.update(row._id, { conversionStatus: 'failed', retryAt: Date.now() + 600000, lease: null }, held);
        if (uploaded && (await this.table.get(row._id))?.key !== target) await this.files.delete({ key: target }).catch(() => {});
        logger.warn({ event: 'recording_mp4_conversion_failed' });
      } finally {
        clearInterval(heartbeat);
        try { await Promise.all([unlinkIfPresent(input), unlinkIfPresent(output)]); }
        finally { this.outputBudget = 0; }
      }
    }
  }

  async cleanup() {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = Date.now();
      for (const row of await this.table.list({ conversionStatus: 'failed' }, undefined, 1000)) {
        if ((row.retryAt ?? 0) <= now) await this.table.update(row._id, { conversionStatus: 'pending', retryAt: null }, { conversionStatus: 'failed', retryAt: row.retryAt });
      }
      // A server that stopped mid-conversion stops renewing its lease. Its WebM is still in the bucket.
      for (const row of await this.table.list({ conversionStatus: 'converting' }, undefined, 1000)) {
        if ((row.retryAt ?? 0) <= now) await this.table.update(row._id, { conversionStatus: 'pending', retryAt: null, lease: null }, { conversionStatus: 'converting', lease: row.lease });
      }
      if (this.config.retention) {
        for (const row of await this.table.list({ storageStatus: 'saved' }, undefined, 100_000)) {
          if (this.expired(row)) await this.table.update(row._id, { storageStatus: 'expiring' }, { storageStatus: 'saved' });
        }
        // Delete the files first, then the record, so that a failed delete is retried.
        for (const row of await this.table.list({ storageStatus: 'expiring' }, undefined, 1000)) {
          await this.files.delete({ key: recordingKey(row, 'webm') });
          await this.files.delete({ key: recordingKey(row, 'mp4') });
          await this.table.remove(row._id);
        }
      }
      if (now >= this.nextSweep) {
        this.nextSweep = now + day;
        await sweepOrphans(this.files, folder, async key => {
          const row = await this.table.get(key.slice(key.lastIndexOf('/') + 1, key.lastIndexOf('.')));
          return !!row && (row.key === key || row.conversionStatus === 'converting');
        });
      }
    } finally { this.busy = false; this.startConversions(); }
  }
  async save(req: Request, id: string, scope: ConsentScope, owner: string, start: number, end: number, manual: boolean, verify: () => Promise<void>) {
    const size = Number(req.get('content-length'));
    const durationMs = Number(req.get('x-recording-duration-ms'));
    if (!req.is('video/webm') || !Number.isSafeInteger(size) || size <= 0) throw new Problem(400, 'UPLOAD', 'A WebM file with a known length is required.');
    if (size > this.config.maxBytes || !(durationMs > 0 && Number.isSafeInteger(durationMs)) ||
        durationMs > this.config.duration + 1000 || durationMs > end - start + 1000) throw tooLarge();
    if (this.busy) throw new Problem(503, 'STORAGE_BUSY', 'Storage is busy. Retry the upload.');
    this.busy = true;
    this.uploadEpoch++;
    const part = this.scratchPath(id + '.part');
    const timeout = setTimeout(() => req.destroy(), 300000).unref();
    try {
      const prior = await this.table.get(id);
      if (prior) {
        if (prior.ownerId === owner && prior.storageStatus === 'saved' && (prior.sourceSize ?? prior.size) === size) {
          const hash = createHash('sha256');
          for await (const chunk of req) hash.update(chunk);
          if (hash.digest('hex') === (prior.sourceChecksum ?? prior.checksum)) return prior;
        }
        throw new Problem(409, 'DUPLICATE', 'This recording has already been submitted.');
      }
      if (size + Math.max(0, this.outputBudget) > await this.space()) throw capacity();
      const file = await open(part, 'wx', 0o600);
      const hash = createHash('sha256');
      let count = 0;
      try {
        for await (const chunk of req) {
          count += chunk.length;
          if (count > size) throw tooLarge();
          await file.writeFile(chunk);
          hash.update(chunk);
        }
        if (count !== size) throw new Problem(400, 'INCOMPLETE', 'The upload was interrupted.');
      } finally { await file.close(); }
      const media = await inspectWebM(part, this.config.binary);
      if (media.durationMs > this.config.duration + 150 || media.durationMs > end - start + 1000 ||
          Math.abs(media.durationMs - durationMs) > Math.max(2000, durationMs * 0.02)) throw tooLarge();
      await verify();
      const sourceChecksum = hash.digest('hex');
      const key = recordingKey({ sessionId: scope.sessionId, _id: id }, 'webm');
      const row: Metadata = { ...scope, manual, _id: id, createdAt: Date.now(), ownerId: owner, key,
        startedAt: new Date(end - media.durationMs), endedAt: new Date(end), durationMs: media.durationMs, size, mimeType: 'video/webm',
        checksum: sourceChecksum, sourceChecksum, sourceSize: size, conversionStatus: 'pending', storageStatus: 'saved', retentionExpiry: this.config.retention ? new Date(end + this.config.retention) : null };
      // Store the file before the record so that a record never points at a missing file.
      await this.files.upload({ key, body: createReadStream(part), contentLength: size, contentType: 'video/webm' });
      let inserted;
      try { inserted = await this.table.insert(row); }
      catch (error) {
        // An ambiguous write can have committed. Keep the file if its record exists.
        if (!await this.table.get(id).catch(() => true)) await this.files.delete({ key }).catch(() => {});
        throw error;
      }
      if (!inserted) {
        // Another record holds this ID or checksum. The orphan sweep removes the file if nothing refers to it.
        if ((await this.table.get(id))?.key !== key) await this.files.delete({ key }).catch(() => {});
        throw new Problem(409, 'DUPLICATE', 'This recording has already been submitted.');
      }
      return row;
    } catch (e) {
      if (['ENOSPC','EDQUOT'].includes((e as NodeJS.ErrnoException).code || '')) throw capacity();
      throw e;
    } finally {
      clearTimeout(timeout);
      try { await unlinkIfPresent(part); }
      finally { this.busy = false; this.startConversions(); }
    }
  }
}
