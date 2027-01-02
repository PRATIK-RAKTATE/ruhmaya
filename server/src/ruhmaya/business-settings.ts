import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { logger } from '../brainer/observe.js';
import { BookingError } from '../booking/contracts.js';
import { detectType } from '../booking/receipts.js';
import { isMissing, sweepOrphans } from '../storage/bucket.js';
import type { FileStore } from '../storage/bucket.js';
import type { Access, Principal } from './access.js';
import { missing, Problem, text } from './http.js';
import type { RecordBase, Records } from './records.js';

export const qrLimit = 2 * 1024 * 1024;
export const paymentQrUrl = '/api/ruhmaya/payment-settings/qr';

export type BusinessSettings = {
  upiId?: string;
  payeeName?: string;
  qrFileId?: string;
  inPersonAddress?: string;
  revision: number;
};

type QrType = 'image/png' | 'image/jpeg';
type SettingsRecord = RecordBase & BusinessSettings & { qrContentType?: QrType };
const qrFolder = 'payments/upi-qr/';
const qrKey = (fileId: string, type: QrType) => qrFolder + fileId + (type === 'image/png' ? '.png' : '.jpg');
const storageUnavailable = () => new Problem(503, 'file_storage_unavailable', 'File storage is not configured.');

const edit = z.strictObject({
  revision: z.number().int().nonnegative(),
  upiId: z.string().regex(/^[\w.\-]{2,}@[a-zA-Z]{2,}$/, 'Enter a valid UPI ID.').optional(),
  payeeName: text(100).optional(),
  inPersonAddress: text(500).optional(),
});
const key = 'business';

function view({ revision, upiId, payeeName, qrFileId, inPersonAddress }: BusinessSettings) {
  return { revision, upiId, payeeName, qrFileId, inPersonAddress };
}

export class BusinessSettingsStore {
  private readonly settings;

  /** `files` is the payments/ folder of the shared bucket. */
  constructor(records: Records, private readonly access: Access, private readonly files?: FileStore) {
    this.settings = records.table<SettingsRecord>('settings');
  }

  async initialize() {
    if (!await this.settings.get(key)) {
      await this.settings.insert({ _id: key, createdAt: Date.now(), revision: 0 });
    }
  }

  async businessSettings(): Promise<BusinessSettings> {
    const settings = await this.settings.get(key);
    if (!settings) throw missing();
    return view(settings);
  }

  async publicSettings() {
    const { upiId, payeeName, qrFileId, inPersonAddress } = await this.businessSettings();
    const inPersonAvailable = Boolean(inPersonAddress);
    const inPerson = { inPersonAvailable, ...(inPersonAddress && { inPersonAddress }) };
    if (!upiId || !payeeName || !qrFileId) return { available: false, ...inPerson };
    return { available: true, upiId, payeeName, qrUrl: paymentQrUrl, ...inPerson };
  }

  async staffSettings(principal: Principal) {
    await this.access.require(principal, 'service:edit');
    return this.staffView(await this.businessSettings());
  }

  async update(principal: Principal, input: unknown) {
    await this.access.require(principal, 'service:edit');
    const { revision, ...changes } = edit.parse(input);
    const updated = await this.settings.update(key, { ...changes, revision: revision + 1 }, { revision });
    if (!updated) throw new Problem(409, 'settings_changed', 'Settings have changed. Reload them and try again.');
    return this.staffView(updated);
  }

  async replaceQr(principal: Principal, bytes: Uint8Array) {
    await this.access.require(principal, 'service:edit');
    if (bytes.length > qrLimit) throw new Problem(413, 'qr_too_large', 'The QR image must be 2 MB or smaller.');
    const qrContentType = this.qrType(bytes);
    if (qrContentType !== 'image/png' && qrContentType !== 'image/jpeg') {
      throw new Problem(422, 'qr_type_not_allowed', 'Upload a PNG or JPEG image.');
    }
    const files = this.files;
    if (!files) throw storageUnavailable();
    const qrFileId = randomUUID();
    const objectKey = qrKey(qrFileId, qrContentType);
    // Store the file before the record so that settings never point at a missing image.
    await files.upload({ key: objectKey, body: bytes, contentType: qrContentType, ifAbsent: true, cacheControl: 'public, max-age=300' });
    let previous: SettingsRecord, updated: SettingsRecord | null;
    try {
      do {
        const current = await this.settings.get(key);
        if (!current) throw missing();
        previous = current;
        updated = await this.settings.update(key, { qrFileId, qrContentType, revision: current.revision + 1 }, { revision: current.revision });
      } while (!updated);
    } catch (error) {
      const current = await this.settings.get(key).catch(() => undefined);
      if (current !== undefined && current?.qrFileId !== qrFileId) await files.delete({ key: objectKey }).catch(() => {});
      throw error;
    }
    if (previous.qrFileId && previous.qrContentType) {
      // The daily sweep removes the old image if this delete fails.
      await files.delete({ key: qrKey(previous.qrFileId, previous.qrContentType) })
        .catch(() => logger.warn({ event: 'payment_qr_delete_failed' }));
    }
    return this.staffView(updated);
  }

  private qrType(bytes: Uint8Array) {
    try {
      return detectType(Buffer.from(bytes));
    } catch (error) {
      if (!(error instanceof BookingError) || error.code !== 'receipt_type_not_allowed') throw error;
    }
  }

  async readQr() {
    const record = await this.settings.get(key);
    if (!record?.qrFileId || !record.qrContentType || !this.files) throw missing();
    try {
      const { body, size } = await this.files.get({ key: qrKey(record.qrFileId, record.qrContentType) });
      return { body, size, contentType: record.qrContentType };
    } catch (error) {
      if (isMissing(error)) throw missing();
      throw error;
    }
  }

  /** Deletes QR images that the settings no longer reference. */
  async sweepQr() {
    if (!this.files) return 0;
    const record = await this.settings.get(key);
    const current = record?.qrFileId && record.qrContentType ? qrKey(record.qrFileId, record.qrContentType) : undefined;
    return sweepOrphans(this.files, qrFolder, async objectKey => objectKey === current);
  }

  private staffView(settings: BusinessSettings) {
    return { ...view(settings), qrUrl: settings.qrFileId ? paymentQrUrl : undefined };
  }
}
