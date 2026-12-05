import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { logger } from '../brainer/observe.js';
import { digest, sameDigest } from '../brainer/security.js';
import { actorOf } from './access.js';
import type { Access, Principal } from './access.js';
import { validateEnquiryText } from './enquiry-validation.js';
import type { EnquiryTextField } from './enquiry-validation.js';
import { email, forbidden, id, missing, text, unavailable } from './http.js';
import { recent, ttl } from './records.js';
import type { RecordBase, RecordTable, Records } from './records.js';
import type { ServiceId } from './catalogue.js';
import { serviceId } from './catalogue.js';

const questionBase = { id, label: text(1000), required: z.boolean() };
const choice = text(200);
const question = z.discriminatedUnion('type', [
  z.strictObject({ ...questionBase, type: z.literal('text'), maxLength: z.number().int().min(1).max(10_000) }),
  z.strictObject({ ...questionBase, type: z.literal('boolean') }),
  z.strictObject({ ...questionBase, type: z.literal('choice'), options: z.array(choice).min(1).max(100) })
]);
const formSchema = z.strictObject({
  serviceId,
  version: id,
  consent: text(8000),
  questions: z.array(question).min(1).max(40)
}).refine(form => new Set(form.questions.map(question => question.id)).size === form.questions.length);
export type IntakeForm = z.infer<typeof formSchema>;

const retention = z.strictObject({ days: z.number().int().min(1).max(36500), ownerDeletion: z.boolean() });
const policies = z.strictObject({
  enquiryInbox: email.optional(),
  intakeInbox: email.optional(),
  enquiryRetention: retention.optional(),
  intakeRetention: retention.optional(),
  intakeForms: z.array(formSchema).max(3).default([])
}).refine(policy => new Set(policy.intakeForms.map(form => form.serviceId)).size === policy.intakeForms.length)
  .refine(policy => !policy.intakeForms.length || !!policy.intakeRetention);
export type SubmissionPolicy = z.infer<typeof policies>;
type Retention = z.infer<typeof retention>;

export function loadSubmissionPolicy(value?: string) {
  try {
    return policies.parse(value ? JSON.parse(value) : {});
  } catch {
    throw new Error('Invalid RUHMAYA_SUBMISSION_POLICY');
  }
}

export type SubmissionKind = 'intake' | 'enquiry';
export type DeliveryState = 'pending' | 'accepted' | 'delivered' | 'failed' | 'unconfigured';

export interface SubmissionEmail {
  submit(notice: {
    notificationId: string;
    kind: SubmissionKind;
    submissionId: string;
    recipient: string;
    ownerPath: string;
  }): Promise<{ state: DeliveryState; code?: string }>;
  status(notificationId: string): Promise<{ state: DeliveryState; code?: string } | undefined>;
}

interface Submission extends RecordBase {
  kind: SubmissionKind;
  delivery: { state: DeliveryState; code?: string };
}
const enquiryText = (field: EnquiryTextField) => z.transform((input, ctx) => {
  const result = validateEnquiryText(field, input);
  if (result.value !== undefined) return result.value;
  ctx.addIssue({ code: 'custom', message: result.message });
  return z.NEVER;
});
const enquiryInput = z.strictObject({
  name: enquiryText('name'), email, areaOfInterest: enquiryText('areaOfInterest'), message: text(5000)
});
type Enquiry = Submission & z.infer<typeof enquiryInput>;
type Answer = string | boolean;
interface Intake extends Submission {
  serviceId: ServiceId;
  clientId: string;
  formVersion: string;
  consent: { acceptedAt: number; wording: string };
  answers: Record<string, Answer>;
  receiptDigest: string;
  claimableReceipt?: boolean;
}
const intakeInput = z.strictObject({
  serviceId, formVersion: id, consent: z.literal(true, { error: 'Consent is required.' }),
  answers: z.record(id, z.unknown())
});
const dayMs = 86_400_000;
const notificationId = (record: Submission) => record.kind + ':' + record._id;
const matchesReceipt = (record: Intake, token: string) =>
  /^[a-f0-9]{64}$/.test(token) && sameDigest(digest(token), record.receiptDigest);

export class Submissions {
  private readonly intakes;
  private readonly enquiries;

  constructor(
    private readonly records: Records,
    private readonly access: Access,
    private readonly policy: SubmissionPolicy,
    private readonly mail: () => SubmissionEmail | undefined
  ) {
    this.intakes = records.table<Intake>('intakes', [ttl, recent, { key: { clientId: 1, createdAt: -1, _id: -1 } }]);
    this.enquiries = records.table<Enquiry>('enquiries', [ttl, recent]);
  }

  async initialize() {
    const db = this.records.db;
    if (db && this.policy.enquiryRetention) {
      await db.collection('ruhmaya_enquiries').updateMany({ expiresAt: { $exists: false } }, [
        { $set: { expiresAt: { $toDate: { $add: ['$createdAt', this.policy.enquiryRetention.days * dayMs] } } } }
      ]);
    }
  }

  form(id: ServiceId) {
    const form = this.policy.intakeForms.find(form => form.serviceId === id);
    if (!form) throw unavailable('Intake is currently unavailable for this service.');
    return form;
  }

  async acceptIntake(body: unknown, principal?: Principal) {
    const input = intakeInput.parse(body);
    const form = this.form(input.serviceId);
    if (form.version !== input.formVersion) {
      throw new z.ZodError([{ code: 'custom', path: ['formVersion'], message: 'Load the current intake form.' }]);
    }
    const shape = Object.fromEntries(form.questions.map(question => {
      const schema = question.type === 'boolean' ? z.boolean()
        : question.type === 'choice' ? z.enum(question.options as [string, ...string[]])
          : text(question.maxLength);
      return [question.id, question.required ? schema : schema.optional()];
    }));
    const checked = z.strictObject(shape).safeParse(input.answers);
    if (!checked.success) {
      throw new z.ZodError(checked.error.issues.map(issue => ({ ...issue, path: ['answers', ...issue.path] })));
    }
    const answers = checked.data as Record<string, Answer>;
    const actor = principal && actorOf(principal);
    const clientId = await this.access.registerClient(actor?.kind === 'client' ? actor.id : undefined);
    const receiptToken = randomBytes(32).toString('hex');
    const record: Intake = {
      ...this.newRecord('intake', this.policy.intakeRetention),
      serviceId: input.serviceId, clientId, formVersion: form.version, answers,
      consent: { acceptedAt: Date.now(), wording: form.consent }, receiptDigest: digest(receiptToken),
      claimableReceipt: actor?.kind !== 'client'
    };
    await this.intakes.insert(record);
    await this.notify(this.intakes, record);
    return { intakeId: record._id, serviceId: record.serviceId, receiptToken, status: 'accepted' as const };
  }

  async resolveAccepted(input: { intakeId: string; serviceId: ServiceId; receiptToken: string; expectedClientId?: string }) {
    const record = await this.intakes.get(input.intakeId);
    if (!record || record.serviceId !== input.serviceId || !matchesReceipt(record, input.receiptToken) ||
        (input.expectedClientId && record.clientId !== input.expectedClientId)) throw forbidden();
    return { intakeId: record._id, serviceId: record.serviceId, clientId: record.clientId, acceptedAt: record.createdAt };
  }

  async acceptedForClient(input: { intakeId: string; serviceId: string; clientId: string }) {
    const record = await this.intakes.get(input.intakeId);
    return record?.serviceId === input.serviceId && record.clientId === input.clientId && record.claimableReceipt !== true;
  }

  /** Called after Booking authorises the signed-in buyer against its verified client identity. */
  async claimAcceptedForClient(input: { intakeId: string; serviceId: string; clientId: string; receiptToken: string }) {
    const record = await this.intakes.get(input.intakeId);
    if (!record || record.serviceId !== input.serviceId || !matchesReceipt(record, input.receiptToken)) return false;
    if (record.claimableReceipt !== true) return record.clientId === input.clientId;

    // Only newly accepted anonymous intakes carry this marker. A competing claim can win only once.
    const updated = await this.intakes.update(record._id, { clientId: input.clientId, claimableReceipt: false }, {
      clientId: record.clientId, receiptDigest: record.receiptDigest, claimableReceipt: true
    });
    return !!updated || this.acceptedForClient(input);
  }

  async readLinkedIntake(principal: Principal, input: { intakeId: string; clientId: string; sessionId?: string }) {
    await this.access.require(principal, 'intake:read', { clientId: input.clientId, sessionId: input.sessionId });
    const record = await this.intakes.get(input.intakeId);
    if (!record || record.clientId !== input.clientId) throw missing();
    return this.view(record);
  }

  async acceptEnquiry(body: unknown) {
    const record: Enquiry = { ...this.newRecord('enquiry', this.policy.enquiryRetention), ...enquiryInput.parse(body) };
    await this.enquiries.insert(record);
    await this.notify(this.enquiries, record);
    return { enquiryId: record._id, status: 'accepted' as const };
  }

  async listForStaff(principal: Principal, kind: SubmissionKind, before?: string) {
    await this.access.require(principal, 'submission:read');
    const rows = kind === 'intake' ? await this.intakes.list({}, before, 51) : await this.enquiries.list({}, before, 51);
    return {
      items: await Promise.all(rows.slice(0, 50).map(row => this.view(row))),
      nextCursor: rows.length > 50 ? rows[49]._id : null
    };
  }

  async readForStaff(principal: Principal, kind: SubmissionKind, submissionId: string) {
    await this.access.require(principal, 'submission:read');
    const record = await this.get(kind, submissionId);
    if (!record) throw missing();
    const policy = kind === 'intake' ? this.policy.intakeRetention : this.policy.enquiryRetention;
    return { ...await this.view(record), canDelete: policy?.ownerDeletion === true };
  }

  async intakeForHistory(principal: Principal, clientId: string) {
    await this.access.require(principal, 'history:read', { clientId });
    const includeAnswers = await this.access.can(principal, 'intake:read', { clientId });
    const rows = await this.intakes.list({ clientId });
    return rows.map(row => ({
      intakeId: row._id, serviceId: row.serviceId, acceptedAt: row.createdAt,
      ...(includeAnswers ? { formVersion: row.formVersion, answers: row.answers } : {})
    }));
  }

  async remove(principal: Principal, kind: SubmissionKind, submissionId: string) {
    await this.access.require(principal, 'submission:delete');
    const policy = kind === 'intake' ? this.policy.intakeRetention : this.policy.enquiryRetention;
    if (!policy?.ownerDeletion) throw forbidden();
    const removed = await (kind === 'intake' ? this.intakes : this.enquiries).remove(submissionId);
    if (!removed) throw missing();
  }

  async retry(principal: Principal, kind: SubmissionKind, submissionId: string) {
    await this.access.require(principal, 'submission:read');
    if (kind === 'intake') return this.retryRecord(this.intakes, submissionId);
    return this.retryRecord(this.enquiries, submissionId);
  }

  private async retryRecord<T extends Submission>(table: RecordTable<T>, submissionId: string) {
    const record = await table.get(submissionId);
    if (!record) throw missing();
    const delivery = await this.delivery(record);
    if (delivery.state !== 'delivered' && delivery.state !== 'accepted') await this.notify(table, record);
    const updated = await table.get(submissionId);
    if (!updated) throw missing();
    return this.view(updated);
  }

  private get(kind: SubmissionKind, submissionId: string) {
    return kind === 'intake' ? this.intakes.get(submissionId) : this.enquiries.get(submissionId);
  }

  private newRecord(kind: SubmissionKind, retention?: Retention): Submission {
    const createdAt = Date.now();
    return {
      _id: randomUUID(), createdAt, kind, delivery: { state: 'pending' },
      ...(retention && { expiresAt: new Date(createdAt + retention.days * dayMs) })
    };
  }

  private async delivery(record: Submission) {
    try {
      return await this.mail()?.status(notificationId(record)) ?? record.delivery;
    } catch {
      return record.delivery;
    }
  }

  private async view(record: Enquiry | Intake | Submission) {
    const { receiptDigest: _credential, claimableReceipt: _claimable, ...safeRecord } =
      record as typeof record & Partial<Pick<Intake, 'receiptDigest' | 'claimableReceipt'>>;
    return { ...safeRecord, delivery: await this.delivery(record) };
  }

  private async notify<T extends Submission>(table: RecordTable<T>, record: T) {
    const recipient = record.kind === 'intake' ? this.policy.intakeInbox : this.policy.enquiryInbox;
    let delivery: Submission['delivery'] = { state: 'unconfigured', code: 'EMAIL_UNCONFIGURED' };
    const mail = this.mail();
    if (recipient && mail) {
      try {
        delivery = await mail.submit({
          notificationId: notificationId(record), kind: record.kind, submissionId: record._id, recipient,
          ownerPath: '/api/owner/' + (record.kind === 'intake' ? 'intakes' : 'enquiries') + '/' + record._id
        });
      } catch {
        delivery = { state: 'failed', code: 'EMAIL_SUBMISSION_FAILED' };
      }
    }
    try {
      await table.update(record._id, { delivery } as Partial<Omit<T, keyof RecordBase>>);
    } catch {
      logger.warn({ event: 'ruhmaya_submission_delivery_state_write_failed', kind: record.kind });
    }
  }
}
