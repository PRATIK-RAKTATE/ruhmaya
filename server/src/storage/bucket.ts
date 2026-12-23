import { Readable } from 'node:stream';
import { createStorageModule, StorageError } from '#r2store';
import type { StorageHandle } from '#r2store';

/** The operations each feature uses on its own folder of the shared bucket. Keys are bucket-relative. */
export type FileStore = Pick<StorageHandle, 'upload' | 'get' | 'exists' | 'delete' | 'list'>;
export type Bucket = { brainer: FileStore; payments: FileStore; recordings: FileStore; ping(): Promise<void> };

const day = 86_400_000;
const folders = { brainer: 'brainer/', payments: 'payments/', recordings: 'recordings/' } as const;
const settings = ['R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'] as const;
// Small files get short deadlines. Recording uploads, conversions and playback streams can run for up to two hours.
const timeouts = { brainer: 4_000, payments: 120_000, recordings: undefined };

/**
 * Opens the one private bucket that holds every application file. Memory mode gets an in-memory bucket.
 * Returns undefined when no R2_* settings are present.
 */
export function openBucket(env: NodeJS.ProcessEnv): Bucket | undefined {
  if (env.BRAINER_MODE === 'memory') return memoryBucket();
  const present = [env.R2_ACCOUNT_ID || env.R2_ENDPOINT, ...settings.map(name => env[name])];
  if (!present.some(Boolean)) return undefined;
  if (!present.every(Boolean)) throw new Error('Set R2_ACCOUNT_ID or R2_ENDPOINT with R2_BUCKET and R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY');
  const handles = createStorageModule({
    env: {
      ...env,
      R2_ENABLED_DOMAINS: 'files',
      R2_OPERATION_TIMEOUT_MS: env.R2_OPERATION_TIMEOUT_MS || String(2 * 3_600_000 + 600_000),
      R2_MAX_OBJECT_BYTES: env.R2_MAX_OBJECT_BYTES || String(5 * 1024 ** 3),
    },
    grants: {
      brainer: { files: { operations: ['upload', 'get', 'exists', 'list'], objectPrefixes: [folders.brainer] } },
      payments: { files: { operations: ['upload', 'get', 'exists', 'delete', 'list'], objectPrefixes: [folders.payments] } },
      recordings: { files: { operations: ['upload', 'get', 'exists', 'delete', 'list'], objectPrefixes: [folders.recordings] } },
    },
  });
  const bucket = {
    brainer: limited(handles.brainer.files, timeouts.brainer),
    payments: limited(handles.payments.files, timeouts.payments),
    recordings: handles.recordings.files,
  };
  return { ...bucket, async ping() { await bucket.payments.list({ prefix: folders.payments, limit: 1 }); } };
}

function limited(handle: StorageHandle, ms: number): FileStore {
  const signal = (caller?: AbortSignal) => caller ? AbortSignal.any([caller, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
  return {
    upload: params => handle.upload({ ...params, signal: signal(params.signal) }),
    get: params => handle.get({ ...params, signal: signal(params.signal) }),
    exists: params => handle.exists({ ...params, signal: signal(params.signal) }),
    delete: params => handle.delete({ ...params, signal: signal(params.signal) }),
    list: params => handle.list({ ...params, signal: signal(params.signal) }),
  };
}

export function memoryBucket(): Bucket {
  const objects = new Map<string, MemoryObject>();
  return {
    brainer: new MemoryFiles([folders.brainer], objects),
    payments: new MemoryFiles([folders.payments], objects),
    recordings: new MemoryFiles([folders.recordings], objects),
    async ping() {},
  };
}

type MemoryObject = { bytes: Buffer; contentType?: string; lastModified: Date };

/** In-memory store with the same interface, folder limits and errors as an R2 handle. */
export class MemoryFiles implements FileStore {
  constructor(private readonly prefixes: readonly string[] = [''], readonly objects = new Map<string, MemoryObject>()) {}

  private check(key: string) {
    if (typeof key !== 'string' || !key || !this.prefixes.some(prefix => key.startsWith(prefix))) {
      throw new StorageError('ACCESS_DENIED');
    }
  }

  async upload(params: Parameters<FileStore['upload']>[0]) {
    const { key, body, contentType, contentLength, ifAbsent } = params;
    this.check(key);
    if (ifAbsent && !(body instanceof Uint8Array || typeof body === 'string')) {
      throw new StorageError('INVALID_INPUT', { message: 'Conditional uploads require a buffered body.' });
    }
    if (ifAbsent && this.objects.has(key)) throw new StorageError('CONFLICT', { context: { status: 412 } });
    const chunks: Buffer[] = [];
    if (body instanceof Readable) for await (const chunk of body) chunks.push(Buffer.from(chunk));
    else chunks.push(Buffer.from(body));
    const bytes = Buffer.concat(chunks);
    if (contentLength !== undefined && bytes.length !== contentLength) throw new StorageError('INVALID_INPUT');
    this.objects.set(key, { bytes, contentType, lastModified: new Date() });
    return { status: 'uploaded' as const, key, size: bytes.length, contentType };
  }

  async get(params: Parameters<FileStore['get']>[0]) {
    this.check(params.key);
    const object = this.objects.get(params.key);
    if (!object) throw new StorageError('NOT_FOUND', { context: { status: 404 } });
    const total = object.bytes.length;
    let start = 0, end = total - 1;
    if (params.range) {
      if ('suffix' in params.range) start = Math.max(0, total - params.range.suffix);
      else { start = params.range.start; end = Math.min(params.range.end ?? end, end); }
      if (start > end) throw new StorageError('INVALID_INPUT', { context: { status: 416 } });
    }
    const bytes = object.bytes.subarray(start, end + 1);
    return {
      status: 'found' as const, key: params.key, body: Readable.from([bytes]), size: bytes.length,
      contentType: object.contentType, lastModified: object.lastModified, metadata: {},
      contentRange: params.range ? `bytes ${start}-${end}/${total}` : undefined,
    };
  }

  async exists(params: Parameters<FileStore['exists']>[0]) {
    this.check(params.key);
    return this.objects.has(params.key);
  }

  async delete(params: Parameters<FileStore['delete']>[0]) {
    this.check(params.key);
    this.objects.delete(params.key);
    return { status: 'deleted' as const, key: params.key };
  }

  async list(params: Parameters<FileStore['list']>[0]) {
    const prefix = params.prefix ?? '';
    if (!this.prefixes.some(allowed => prefix.startsWith(allowed))) throw new StorageError('ACCESS_DENIED');
    const limit = params.limit ?? 100;
    const keys = [...this.objects.keys()].filter(key => key.startsWith(prefix) && (!params.cursor || key > params.cursor)).sort();
    const page = keys.slice(0, limit);
    return {
      status: 'listed' as const,
      objects: page.map(key => ({ key, size: this.objects.get(key)!.bytes.length, lastModified: this.objects.get(key)!.lastModified })),
      cursor: keys.length > limit ? page.at(-1) : undefined,
    };
  }
}

/** True when the store reports that the object is not there. */
export const isMissing = (error: unknown) => error instanceof StorageError && error.code === 'NOT_FOUND';

/**
 * Deletes objects in a folder that are older than a day and that no record references.
 * This covers a crash between uploading a file and saving the record that points at it.
 */
export async function sweepOrphans(files: FileStore, prefix: string, referenced: (key: string) => Promise<boolean>) {
  const cutoff = Date.now() - day;
  let cursor: string | undefined;
  let deleted = 0;
  do {
    const page = await files.list({ prefix, cursor, limit: 1000 });
    for (const object of page.objects) {
      if (!object.lastModified || object.lastModified.getTime() > cutoff) continue;
      if (await referenced(object.key)) continue;
      await files.delete({ key: object.key });
      deleted++;
    }
    cursor = page.cursor;
  } while (cursor);
  return deleted;
}
