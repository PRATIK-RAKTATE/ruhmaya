import type { Express, Response } from 'express';
import type { Db } from 'mongodb';
import type { FileStore } from '../storage/bucket.js';
import { createHttp } from './http.js';
import type { BrainerClient } from './index.js';
import { inferenceMethods } from './inference.js';
import { MongoRepository } from './repository.js';
import { buildRuntime, scheduleMaintenance } from './runtime.js';

export interface BrainerManagementOptions {
  env?: NodeJS.ProcessEnv;
  assetsDirectory?: string;
  actorId?: (response: Response) => string;
  /** The brainer/ folder of the shared bucket. */
  files?: FileStore;
}

export interface BrainerManagement extends BrainerClient {
  app: Express;
  database?: Db;
  ping(): Promise<void>;
}

export async function createBrainerManagement(options: BrainerManagementOptions = {}): Promise<BrainerManagement> {
  const env = options.env ?? process.env;
  const runtime = await buildRuntime(env, true, options.files);
  try {
    const app = createHttp(runtime, options.assetsDirectory, options.actorId);
    const stopMaintenance = scheduleMaintenance(runtime);
    let closing: Promise<void> | undefined;
    return {
      app,
      database: runtime.repository instanceof MongoRepository ? runtime.repository.database : undefined,
      ping: () => runtime.repository.ping(),
      brainer: inferenceMethods(async () => runtime.inference),
      close() {
        closing ??= stopMaintenance().finally(() => runtime.repository.close());
        return closing;
      }
    };
  } catch (error) {
    await runtime.repository.close();
    throw error;
  }
}
