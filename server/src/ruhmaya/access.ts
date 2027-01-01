import { randomUUID } from 'node:crypto';
import { forbidden, missing, Problem, unauthenticated, uuid } from './http.js';
import type { RecordBase, Records } from './records.js';

export type Staff = { kind: 'staff'; id: string; role: 'owner' | 'instructor' };
export type Client = { kind: 'client'; id: string };
export type DirectPrincipal = Staff | Client;
export type Action =
  | 'management' | 'service:edit' | 'submission:read' | 'submission:delete' | 'assignment:edit'
  | 'history:read' | 'intake:read' | 'preference:write' | 'observation:read' | 'observation:write'
  | 'chat:read' | 'chat:send' | 'booking:read' | 'booking:change' | 'summary:read' | 'summary:write' | 'recording:read' | 'followup:read' | 'followup:write';
export type Target = { clientId?: string; sessionId?: string };
export type Grant = Target & { action: Action };
export type Principal = DirectPrincipal | { kind: 'delegated'; actor: DirectPrincipal; workflowId: string; grants: readonly Grant[] };

interface ClientRecord extends RecordBase {
  assignmentId: string | null;
  instructorId: string | null;
  /** Shown to staff as RUHCL0001. Missing only on a client added by an older build since the last start. */
  number?: number;
}

export const clientNumber = (record: Pick<ClientRecord, 'number'>) =>
  record.number === undefined ? undefined : 'RUHCL' + String(record.number).padStart(4, '0');

export function actorOf(principal: Principal): DirectPrincipal {
  return principal.kind === 'delegated' ? principal.actor : principal;
}

export class Access {
  private readonly clients;

  constructor(private readonly records: Records, private readonly clientActions: readonly Action[] = []) {
    this.clients = records.table<ClientRecord>('clients', [
      // Partial, so an older build can still add clients without a number.
      { key: { number: 1 }, unique: true, partialFilterExpression: { number: { $exists: true } } }
    ]);
  }

  /** Numbers the clients that have none, oldest first. Run before this process accepts requests. */
  async initialize() {
    const { db } = this.records;
    if (!db) return;
    const clients = db.collection<ClientRecord>('ruhmaya_clients');
    const unnumbered = { number: { $exists: false } };
    if (!await clients.findOne(unnumbered)) return;
    // Processes that start together all write the same records, so one commits and the others retry and find none left.
    await db.client.withSession(session => session.withTransaction(async () => {
      const rows = await clients.find(unnumbered, { session, projection: { _id: 1 } }).sort({ createdAt: 1, _id: 1 }).toArray();
      if (!rows.length) return;
      const first = await this.records.reserve('clients', rows.length, session);
      await clients.bulkWrite(rows.map(({ _id }, index) => ({
        updateOne: { filter: { _id }, update: { $set: { number: first + index } } }
      })), { session });
    }));
  }

  async registerClient(clientId: string = randomUUID()) {
    uuid.parse(clientId);
    if (!await this.clients.get(clientId)) {
      const number = await this.records.reserve('clients');
      await this.clients.insert({ _id: clientId, createdAt: Date.now(), instructorId: null, assignmentId: null, number });
    }
    return clientId;
  }

  /** Accepts RUHCL0001 in place of a client ID. An unused number becomes an unused ID, so both get the same answer. */
  async resolveClient(value: string) {
    const number = /^RUHCL(\d{4,9})$/i.exec(value)?.[1];
    if (!number) return uuid.parse(value);
    return (await this.clients.list({ number: Number(number) }, undefined, 1))[0]?._id ?? randomUUID();
  }

  async clientNumber(clientId: string) {
    const record = await this.clients.get(clientId);
    return record ? clientNumber(record) : undefined;
  }

  async assignedInstructor(clientId: string) {
    return (await this.clients.get(clientId))?.instructorId ?? undefined;
  }

  async assign(principal: Principal, clientId: string, instructorId: string | null) {
    await this.require(principal, 'assignment:edit', { clientId });
    for (;;) {
      const current = await this.clients.get(clientId);
      if (!current) throw missing();
      if (current.instructorId === instructorId) return current;
      const updated = await this.clients.update(clientId, {
        instructorId, assignmentId: instructorId ? randomUUID() : null
      }, { assignmentId: current.assignmentId });
      if (updated) return updated;
    }
  }

  async can(principal: Principal, action: Action, target: Target = {}) {
    try {
      await this.require(principal, action, target);
      return true;
    } catch (error) {
      if (error instanceof Problem && [401, 403].includes(error.status)) return false;
      throw error;
    }
  }

  async require(principal: Principal | undefined, action: Action, target: Target = {}) {
    if (!principal) throw unauthenticated();
    if (principal.kind === 'delegated') {
      if (!principal.grants.some(grant => grant.action === action && grant.clientId === target.clientId && grant.sessionId === target.sessionId)) {
        throw forbidden();
      }
    }
    const actor = actorOf(principal);
    const record = target.clientId ? await this.clients.get(target.clientId) : null;
    const assigned = !!record && actor.kind === 'staff' && actor.role === 'instructor' && actor.id === record.instructorId;
    const owns = this.clientActions.includes(action) && !!record && actor.kind === 'client' && actor.id === target.clientId;
    const owner = actor.kind === 'staff' && actor.role === 'owner';
    const allowed = (() => {
      switch (action) {
        case 'management': case 'service:edit': case 'submission:read': case 'submission:delete': case 'assignment:edit':
          return owner;
        case 'intake:read': case 'observation:read': case 'observation:write': case 'followup:write': case 'summary:write':
          return owner || assigned;
        case 'history:read': case 'followup:read': case 'booking:read': case 'booking:change': case 'summary:read': case 'recording:read': case 'preference:write':
          return owner || assigned || owns;
        case 'chat:read': case 'chat:send':
          return !!record?.assignmentId && (assigned || owns);
      }
    })();
    if (!allowed) throw forbidden();
    return { actor, record };
  }
}
