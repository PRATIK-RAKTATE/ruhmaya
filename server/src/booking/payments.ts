import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { BookingError, purchaseTarget, requireAccess } from './contracts.js';
import type {
  Amount, BookingDependencies, Checkout, PaymentAttempt, PaymentObservation, Purchase, Webhook,
} from './contracts.js';
import type { BookingData, BookingStore } from './store.js';

const priorities = { pending: 0, failed: 1, cancelled: 2, successful: 3 };
const observationSchema = z.object({
  eventId: z.string().min(1).max(256),
  attemptId: z.string().min(1).max(128),
  providerAttemptId: z.string().min(1).max(256),
  purchaseId: z.string().min(1).max(128),
  serviceId: z.string().min(1).max(128),
  amountMinor: z.number().int().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  status: z.enum(['pending', 'successful', 'failed', 'cancelled']),
  refundedMinor: z.number().int().nonnegative().optional(),
});

export function sameAmount(first: Amount, second: Amount) {
  return first.amountMinor === second.amountMinor && first.currency === second.currency;
}

export function quoteFor(attempt: PaymentAttempt): Checkout {
  const { attemptId, purchaseId, serviceId, amountMinor, currency } = attempt;
  return { attemptId, purchaseId, serviceId, amountMinor, currency };
}

export function flag(purchase: Purchase, attention: Purchase['attention'][number]) {
  if (!purchase.attention.includes(attention)) purchase.attention.push(attention);
}

export async function getPurchase(data: BookingData, id: string) {
  const purchase = await data.get('purchases', id);
  if (!purchase) throw new BookingError(404, 'purchase_not_found');
  return purchase;
}

export class Payments<P> {
  private readonly now: () => number;
  constructor(private readonly store: BookingStore, private readonly deps: BookingDependencies<P>) {
    this.now = deps.now ?? Date.now;
  }

  async checkout(principal: P, purchaseId: string, accepted: Amount) {
    const gateway = this.gateway();
    const purchase = await getPurchase(this.store, purchaseId);
    await requireAccess(this.deps.access, principal, 'checkout', purchaseTarget(purchase));
    const current = await this.deps.catalogue(purchase.service.id);
    if (!current || current.id !== purchase.service.id || !Number.isSafeInteger(current.amountMinor) ||
      current.amountMinor <= 0 || !/^[A-Z]{3}$/.test(current.currency)) throw new BookingError(409, 'service_unavailable');
    const { amountMinor, currency } = current;
    if (!sameAmount(accepted, current)) throw new BookingError(409, 'quote_changed', { amountMinor, currency });
    if (current.durationMinutes !== purchase.service.durationMinutes || current.sessionCount !== purchase.service.sessionCount ||
      current.requiresIntake !== purchase.service.requiresIntake || current.online !== purchase.service.online) {
      throw new BookingError(409, 'service_terms_changed');
    }
    const attempt = await this.store.transaction(async data => {
      const fresh = await getPurchase(data, purchaseId);
      const lastId = fresh.attemptIds.at(-1);
      const last = lastId ? await data.get('payments', lastId) : undefined;
      if (fresh.paidAttemptId || fresh.unpaidClosedAt !== undefined || fresh.expiresAt <= this.now()) {
        throw new BookingError(409, 'checkout_closed');
      }
      if (last?.status === 'pending') {
        // A pending provider attempt cannot be repriced or replaced without a verified terminal outcome.
        if (!sameAmount(last, accepted)) throw new BookingError(409, 'payment_already_pending');
        return last;
      }
      if (fresh.attemptIds.length >= this.deps.policy.maxPaymentAttempts) throw new BookingError(409, 'payment_retries_exhausted');
      const id = randomUUID();
      const payment: PaymentAttempt = {
        _id: id, attemptId: id, purchaseId, serviceId: current.id, amountMinor, currency,
        status: 'pending', refundedMinor: 0, createdAt: this.now(), updatedAt: this.now(),
      };
      fresh.attemptIds.push(id);
      await data.put('payments', payment);
      await data.put('purchases', fresh);
      return payment;
    });

    if (attempt.checkoutUrl) return this.checkoutView(attempt);
    let created: Awaited<ReturnType<typeof gateway.createCheckout>>;
    try {
      created = await gateway.createCheckout(quoteFor(attempt));
      if (!created.providerAttemptId || created.providerAttemptId.length > 256 || !safeCheckoutUrl(created.url)) throw new Error('Invalid checkout');
    } catch {
      // Reuse the saved attempt ID even if the provider accepted the request before timing out.
      throw new BookingError(503, 'checkout_provider_unavailable');
    }
    const saved = await this.store.transaction(async data => {
      const fresh = await data.get('payments', attempt._id);
      if (!fresh) throw new BookingError(409, 'checkout_closed');
      const sameProvider = await data.find('payments', { providerAttemptId: created.providerAttemptId }, { limit: 2 });
      if ((fresh.providerAttemptId && fresh.providerAttemptId !== created.providerAttemptId) ||
        sameProvider.some(payment => payment._id !== fresh._id)) {
        const owner = await getPurchase(data, purchaseId);
        flag(owner, 'provider_mismatch');
        fresh.verificationIssue = 'provider_mismatch';
        await data.put('payments', fresh);
        await data.put('purchases', owner);
        return;
      }
      fresh.providerAttemptId = created.providerAttemptId;
      fresh.checkoutUrl = created.url;
      await data.put('payments', fresh);
      return fresh;
    });
    if (!saved) throw new BookingError(409, 'payment_attempt_mismatch');
    const owner = await getPurchase(this.store, purchaseId);
    if (saved.status !== 'pending' || owner.paidAttemptId || owner.unpaidClosedAt !== undefined || owner.expiresAt <= this.now()) {
      throw new BookingError(409, 'checkout_closed');
    }
    return this.checkoutView(saved);
  }

  async callback(webhook: Webhook) {
    const observation = await this.gateway().verify(webhook);
    if (!observation) throw new BookingError(401, 'unverified_payment');
    await this.apply(observation);
  }

  async reconcile(principal: P, purchaseId: string, attemptId: string) {
    const purchase = await getPurchase(this.store, purchaseId);
    await requireAccess(this.deps.access, principal, 'staff:payment', purchaseTarget(purchase));
    const attempt = await this.store.get('payments', attemptId);
    if (!attempt || attempt.purchaseId !== purchaseId || !attempt.providerAttemptId) {
      throw new BookingError(404, 'provider_attempt_not_found');
    }
    const observation = await this.gateway().inspect({ ...quoteFor(attempt), providerAttemptId: attempt.providerAttemptId });
    if (!observation || observation.attemptId !== attemptId || observation.purchaseId !== purchaseId) {
      throw new BookingError(502, 'payment_reconciliation_unavailable');
    }
    await this.apply(observation, true);
  }

  private gateway() {
    if (!this.deps.gateway) throw new BookingError(503, 'gateway_unconfigured');
    return this.deps.gateway;
  }

  private checkoutView(attempt: PaymentAttempt) {
    return { ...quoteFor(attempt), status: attempt.status, url: attempt.checkoutUrl };
  }

  private async apply(input: PaymentObservation, reconciled = false) {
    const parsed = observationSchema.safeParse(input);
    if (!parsed.success) throw new BookingError(422, 'invalid_payment_observation');
    const observation = parsed.data;
    let queuedConfirmation = false;
    const accepted = await this.store.transaction(async data => {
      const event = await data.get('paymentEvents', observation.eventId);
      if (event) {
        const identical = Object.entries(observation).every(([key, value]) => event.observation[key as keyof PaymentObservation] === value) &&
          Object.keys(event.observation).length === Object.keys(observation).length;
        if (!identical || !reconciled) return identical;
      }
      const attempt = await data.get('payments', observation.attemptId);
      if (!attempt) return false;
      const purchase = await getPurchase(data, attempt.purchaseId);
      if (attempt.purchaseId !== observation.purchaseId || attempt.serviceId !== observation.serviceId ||
        !sameAmount(attempt, observation) ||
        (attempt.providerAttemptId !== undefined && attempt.providerAttemptId !== observation.providerAttemptId) ||
        (observation.refundedMinor ?? 0) > attempt.amountMinor ||
        ((observation.refundedMinor ?? 0) > 0 && observation.status !== 'successful')) {
        flag(purchase, 'provider_mismatch');
        attempt.verificationIssue = 'provider_mismatch';
        await data.put('payments', attempt);
        await data.put('purchases', purchase);
        return false;
      }
      const matching = await data.find('payments', { providerAttemptId: observation.providerAttemptId }, { limit: 2 });
      if (matching.some(payment => payment._id !== attempt._id)) {
        flag(purchase, 'provider_mismatch');
        attempt.verificationIssue = 'provider_mismatch';
        await data.put('payments', attempt);
        await data.put('purchases', purchase);
        return false;
      }

      if (!event) await data.put('paymentEvents', { _id: observation.eventId, observation });
      attempt.providerAttemptId = observation.providerAttemptId;
      const refund = Math.max(attempt.refundedMinor, observation.refundedMinor ?? 0);
      if (priorities[observation.status] > priorities[attempt.status] || refund !== attempt.refundedMinor) {
        attempt.status = observation.status;
        attempt.updatedAt = this.now();
        attempt.refundedMinor = refund;
      }
      if (refund) flag(purchase, 'refund');
      if (attempt.status === 'successful' && !purchase.paidAttemptId) {
        purchase.paidAttemptId = attempt._id;
        if (purchase.expiresAt <= this.now() || purchase.unpaidClosedAt !== undefined) {
          flag(purchase, 'paid_after_expiry_or_cancellation');
          for (const id of purchase.sessionIds) {
            const session = await data.get('sessions', id);
            if (session?.status === 'awaiting_payment') {
              session.status = 'expired';
              await data.put('sessions', session);
            }
          }
        } else {
          if (refund === 0) {
            purchase.confirmAt = this.now();
            queuedConfirmation = true;
          }
          for (const id of purchase.sessionIds) {
            const session = await data.get('sessions', id);
            if (session?.status === 'awaiting_payment') {
              session.status = refund === 0 ? 'confirmation_pending' : 'unavailable';
              await data.put('sessions', session);
            }
          }
        }
      } else if (attempt.status === 'successful' && purchase.paidAttemptId !== attempt._id) {
        flag(purchase, 'multiple_payments');
      }
      if (refund && purchase.paidAttemptId === attempt._id && purchase.confirmAt !== undefined) {
        delete purchase.confirmAt;
        for (const id of purchase.sessionIds) {
          const session = await data.get('sessions', id);
          if (session?.status === 'confirmation_pending') {
            session.status = 'unavailable';
            await data.put('sessions', session);
          }
        }
      }
      if (reconciled) delete attempt.verificationIssue;
      await data.put('payments', attempt);
      if (reconciled) {
        const issues = await data.find('payments', { purchaseId: purchase._id, verificationIssue: 'provider_mismatch' }, { limit: 1 });
        if (!issues.length) purchase.attention = purchase.attention.filter(issue => issue !== 'provider_mismatch');
      }
      await data.put('purchases', purchase);
      return true;
    });
    if (!accepted) throw new BookingError(409, 'payment_observation_mismatch');
    if (queuedConfirmation) this.deps.onWorkQueued?.();
  }
}

function safeCheckoutUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}
