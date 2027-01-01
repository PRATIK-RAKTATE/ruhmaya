import type { ClientSession, Db, Filter } from 'mongodb';
import type {
  Appointment, AppointmentView, BookingConfirmation, CalendarSyncState, ExternalCalendarEvent,
  InstructorSchedule, MailRecord, MailReceipt, NotificationRecord, PaymentAttempt, PaymentObservation, Purchase, PushDevice, PushJob,
  ReceiptContentType, Schedule,
} from './contracts.js';

type Collections = {
  purchases: Purchase;
  sessions: Appointment;
  payments: PaymentAttempt;
  receipts: {
    _id: string; purchaseId: string; attemptId: string; contentType: ReceiptContentType;
    size: number; sha256: string; key: string; createdAt: number; deleteAfter?: number; deletedAt?: number;
  };
  receiptUploads: { _id: string; purchaseId: string; createdAt: number; expiresAt: Date };
  paymentEvents: { _id: string; observation: PaymentObservation };
  changes: { _id: string; start?: number; result: AppointmentView };
  confirmations: BookingConfirmation;
  email: MailRecord;
  emailEvents: { _id: string; receipt: MailReceipt };
  schedule: Schedule & { _id: string; revision: number };
  instructorSchedules: InstructorSchedule;
  calendarEvents: ExternalCalendarEvent;
  calendarSync: CalendarSyncState;
  notifications: NotificationRecord;
  pushDevices: PushDevice;
  pushJobs: PushJob;
};

export type Collection = keyof Collections;
export type BookingQuery = Record<string, string | number | boolean | {
  $gt?: string | number; $gte?: string | number; $lt?: string | number; $lte?: number; $ne?: string; $in?: string[]; $exists?: boolean;
}>;
type FindOptions = { sort?: Record<string, 1 | -1>; limit?: number; projection?: Record<string, 0> };

export interface BookingData {
  get<K extends Collection>(name: K, id: string): Promise<Collections[K] | undefined>;
  find<K extends Collection>(name: K, query?: BookingQuery, options?: FindOptions): Promise<Collections[K][]>;
  put<K extends Collection>(name: K, record: Collections[K]): Promise<void>;
  remove<K extends Collection>(name: K, id: string): Promise<void>;
}

export interface BookingStore extends BookingData {
  transaction<T>(run: (data: BookingData) => Promise<T>): Promise<T>;
  snapshot<T>(run: (data: BookingData) => Promise<T>): Promise<T>;
}

const collectionName = (name: Collection) => 'ruhmaya_booking_' + name;

class MongoData implements BookingData {
  constructor(private readonly db: Db, private readonly session?: ClientSession) {}

  async get<K extends Collection>(name: K, id: string) {
    return await this.db.collection<Collections[K]>(collectionName(name))
      .findOne({ _id: id } as Filter<Collections[K]>, { session: this.session }) as Collections[K] | null ?? undefined;
  }

  async find<K extends Collection>(name: K, query: BookingQuery = {}, options: FindOptions = {}) {
    const cursor = this.db.collection<Collections[K]>(collectionName(name))
      .find(query as Filter<Collections[K]>, { session: this.session, projection: options.projection });
    if (options.sort) cursor.sort(options.sort);
    if (options.limit) cursor.limit(options.limit);
    return await cursor.toArray() as Collections[K][];
  }

  async put<K extends Collection>(name: K, record: Collections[K]) {
    await this.db.collection<Collections[K]>(collectionName(name)).replaceOne(
      { _id: record._id } as Filter<Collections[K]>, record,
      { upsert: true, session: this.session, ignoreUndefined: true },
    );
  }

  async remove<K extends Collection>(name: K, id: string) {
    await this.db.collection<Collections[K]>(collectionName(name)).deleteOne(
      { _id: id } as Filter<Collections[K]>,
      { session: this.session },
    );
  }
}

/** Call inside a transaction: transactions run one at a time, so two purchases cannot read the same last number. */
export async function nextPurchaseNumber(data: BookingData) {
  const [last] = await data.find('purchases', { number: { $gt: 0 } }, { sort: { number: -1 }, limit: 1 });
  return (last?.number ?? 0) + 1;
}

/** Use the shared application database and its client. The caller owns connection shutdown. */
export async function createMongoBookingStore(db: Db): Promise<BookingStore> {
  const mutex = db.collection<{ _id: string; version: number }>('ruhmaya_booking_mutex');
  const indexes: { name: Collection; keys: Record<string, 1 | -1>; unique?: boolean; partial?: Record<string, { $exists: true }>; expireAfterSeconds?: number }[] = [
    { name: 'purchases', keys: { 'buyer.ownerId': 1, requestKey: 1 }, unique: true },
    { name: 'purchases', keys: { 'buyer.clientId': 1, _id: 1 } },
    // Partial, so an older build can still insert purchases without a number.
    { name: 'purchases', keys: { number: 1 }, unique: true, partial: { number: { $exists: true } } },
    { name: 'purchases', keys: { confirmAt: 1 } },
    { name: 'purchases', keys: { expiresAt: 1 } },
    { name: 'sessions', keys: { status: 1, start: 1, end: 1 } },
    { name: 'sessions', keys: { instructorId: 1, status: 1, start: 1, end: 1 } },
    { name: 'sessions', keys: { clientId: 1 } },
    { name: 'sessions', keys: { 'calendar.dueAt': 1 } },
    { name: 'confirmations', keys: { published: 1, occurredAt: 1 } },
    { name: 'payments', keys: { providerAttemptId: 1 } },
    { name: 'payments', keys: { purchaseId: 1 } },
    { name: 'payments', keys: { method: 1, status: 1, 'receipt.uploadedAt': 1, _id: 1 } },
    { name: 'payments', keys: { 'receipt.sha256': 1 } },
    { name: 'receipts', keys: { purchaseId: 1 } },
    { name: 'receipts', keys: { sha256: 1 } },
    { name: 'receipts', keys: { deletedAt: 1, deleteAfter: 1 } },
    { name: 'receiptUploads', keys: { purchaseId: 1, createdAt: 1 } },
    { name: 'receiptUploads', keys: { expiresAt: 1 }, expireAfterSeconds: 0 },
    { name: 'email', keys: { status: 1, dueAt: 1 } },
    { name: 'email', keys: { 'source.type': 1, 'source.id': 1 } },
    { name: 'email', keys: { 'booking.sessionId': 1, status: 1 } },
    { name: 'calendarEvents', keys: { calendarId: 1, start: 1, end: 1 } },
    { name: 'calendarEvents', keys: { status: 1, transparency: 1, start: 1, end: 1 } },
    { name: 'calendarEvents', keys: { sessionId: 1 } },
    { name: 'calendarEvents', keys: { instructorId: 1, status: 1, start: 1, end: 1 } },
    { name: 'notifications', keys: { createdAt: -1, _id: -1 } },
    { name: 'notifications', keys: { expiresAt: 1 }, expireAfterSeconds: 0 },
    { name: 'pushDevices', keys: { accountId: 1, seenAt: -1 } },
    { name: 'pushDevices', keys: { expiresAt: 1 }, expireAfterSeconds: 0 },
    { name: 'pushJobs', keys: { status: 1, dueAt: 1 } },
    { name: 'pushJobs', keys: { deviceId: 1, status: 1 } },
    { name: 'pushJobs', keys: { expiresAt: 1 }, expireAfterSeconds: 0 },
  ];
  await Promise.all(indexes.map(({ name, keys, unique, partial, expireAfterSeconds }) =>
    db.collection(collectionName(name)).createIndex(keys, {
      unique: unique ?? false, ...(partial && { partialFilterExpression: partial }),
      ...(expireAfterSeconds === undefined ? {} : { expireAfterSeconds }),
    })));
  await Promise.all((['schedule', 'instructorSchedules', 'calendarSync', 'changes', 'paymentEvents', 'emailEvents'] as const).map(async name => {
    try { await db.createCollection(collectionName(name)); }
    catch (error) { if (!(error && typeof error === 'object' && 'code' in error && error.code === 48)) throw error; }
  }));
  await mutex.updateOne({ _id: 'business-calendar' }, { $setOnInsert: { version: 0 } }, { upsert: true });

  // Write first to serialize interval reads and writes, including different but overlapping starts.
  const serialized = <T>(run: (session: ClientSession) => Promise<T>) =>
    db.client.withSession(session => session.withTransaction(async () => {
      await mutex.updateOne({ _id: 'business-calendar' }, { $inc: { version: 1 } }, { session });
      return run(session);
    }, {
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
    }));

  // Purchases made by a build without numbers get theirs here, oldest first, before this process takes bookings.
  await serialized(async session => {
    const purchases = db.collection<Purchase>(collectionName('purchases'));
    const unnumbered = await purchases.find({ number: { $exists: false } }, { session, projection: { _id: 1 } })
      .sort({ createdAt: 1, _id: 1 }).toArray();
    if (!unnumbered.length) return;
    const first = await nextPurchaseNumber(new MongoData(db, session));
    await purchases.bulkWrite(unnumbered.map(({ _id }, index) => ({
      updateOne: { filter: { _id }, update: { $set: { number: first + index } } },
    })), { session });
  });

  const data = new MongoData(db);
  return Object.assign(data, {
    snapshot<T>(run: (data: BookingData) => Promise<T>) {
      return db.client.withSession(session => session.withTransaction(() => run(new MongoData(db, session)), {
        readConcern: { level: 'snapshot' },
      }));
    },
    transaction<T>(run: (data: BookingData) => Promise<T>) {
      return serialized(session => run(new MongoData(db, session)));
    },
  });
}
