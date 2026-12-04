import { z } from 'zod';
import type { Access, Principal } from './access.js';
import { missing, text } from './http.js';
import type { RecordBase, Records } from './records.js';

export const serviceId = z.enum(['clarity', 'self-discovery', 'progress']);
export type ServiceId = z.infer<typeof serviceId>;
export type Service = {
  id: ServiceId;
  name: string;
  description: string | null;
  amountMinor: number;
  currency: 'INR';
  priceBasis: 'session' | 'programme' | null;
  durationMinutes: number | null;
  sessionCount: number | null;
  programmeWeeks: number | null;
  intakeRequired: boolean | null;
  schedulingEligible: boolean;
  pendingTerms: readonly string[];
};

const services: readonly Service[] = [
  {
    id: 'clarity', name: 'Clarity', description: 'A 45-minute one-to-one session.',
    amountMinor: 99_900, currency: 'INR', priceBasis: 'session', durationMinutes: 45, sessionCount: 1,
    programmeWeeks: null, intakeRequired: true, schedulingEligible: true, pendingTerms: []
  },
  {
    id: 'self-discovery', name: 'Self Discovery', description: 'Four sessions over four weeks.',
    amountMinor: 399_900, currency: 'INR', priceBasis: 'programme', durationMinutes: null, sessionCount: 4,
    programmeWeeks: 4, intakeRequired: true, schedulingEligible: false, pendingTerms: ['sessionDuration']
  },
  {
    id: 'progress', name: 'Progress', description: null, amountMinor: 119_900,
    currency: 'INR', priceBasis: null, durationMinutes: null, sessionCount: null, programmeWeeks: null,
    intakeRequired: null, schedulingEligible: false,
    pendingTerms: ['description', 'sessionDuration', 'sessionCount', 'eligibility', 'intakeRequirement', 'priceBasis']
  }
];

const edits = z.strictObject({
  description: text(4000).nullable().optional(),
  amountMinor: z.number().int().positive().max(999_999_999).optional()
}).refine(data => data.description !== undefined || data.amountMinor !== undefined, { message: 'Supply a description or price.' });

interface ServiceSettings extends RecordBase {
  description: string | null;
  amountMinor: number;
  updatedAt?: number;
  updatedBy?: string;
}

export class Catalogue {
  private readonly settings;

  constructor(records: Records, private readonly access: Access) {
    this.settings = records.table<ServiceSettings>('services');
  }

  async initialize() {
    await Promise.all(services.map(({ id, amountMinor, description }) =>
      this.settings.insert({ _id: id, createdAt: Date.now(), description, amountMinor })));
  }

  async list() {
    return Promise.all(services.map(({ id }) => this.get(id)));
  }

  async get(id: ServiceId): Promise<Service> {
    const service = services.find(service => service.id === id);
    const settings = await this.settings.get(id);
    if (!service || !settings) throw missing();
    const { description, amountMinor } = settings;
    return { ...service, description, amountMinor };
  }

  async quote(id: ServiceId) {
    const { amountMinor, currency, priceBasis, durationMinutes, sessionCount, programmeWeeks, intakeRequired, schedulingEligible } = await this.get(id);
    return { serviceId: id, amountMinor, currency, priceBasis, durationMinutes, sessionCount, programmeWeeks, intakeRequired, schedulingEligible };
  }

  async edit(principal: Principal, id: ServiceId, input: unknown) {
    const { actor } = await this.access.require(principal, 'service:edit');
    const changes = edits.parse(input);
    const settings = await this.settings.update(id, { ...changes, updatedAt: Date.now(), updatedBy: actor.id });
    if (!settings) throw missing();
    return this.get(id);
  }
}
