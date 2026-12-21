import { StorageError } from '#r2store';
import { MemoryFiles } from '../storage/bucket.js';
import type { FileStore } from '../storage/bucket.js';
import { payloadPrefix } from './payload.js';

export interface ObjectStore {
  write(key: string, body: Uint8Array): Promise<void>;
  read(key: string, maxBytes: number): Promise<Uint8Array>;
  exists(key: string): Promise<boolean>;
  ping(): Promise<void>;
}

/** Brainer's encrypted copies, kept in the brainer/ folder of the shared bucket. */
export class BucketObjects implements ObjectStore {
  constructor(private readonly files: FileStore) {}

  async write(key: string, body: Uint8Array) {
    try {
      await this.files.upload({ key, body, ifAbsent: true, contentType: 'application/octet-stream', cacheControl: 'no-store' });
    } catch (error) {
      // An earlier attempt may have committed the same immutable object.
      if (!(error instanceof StorageError) || error.context?.status !== 412 || !await this.files.exists({ key })) throw error;
    }
  }

  async read(key: string, maxBytes: number) {
    const { body } = await this.files.get({ key });
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of body) {
      size += chunk.length;
      if (size > maxBytes) {
        body.destroy();
        throw new Error('Encrypted object size limit exceeded');
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  exists(key: string) { return this.files.exists({ key }); }

  async ping() { await this.files.list({ prefix: payloadPrefix, limit: 1 }); }
}

export class MemoryObjects extends BucketObjects {
  constructor() { super(new MemoryFiles()); }
}
