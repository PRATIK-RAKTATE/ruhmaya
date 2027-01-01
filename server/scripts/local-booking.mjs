// Local preview only. Use the application clock and the same booking engine as production.
import { memoryStore } from '../test/fixtures/booking.ts';
import { clientAccounts } from '../src/ruhmaya/client-accounts.ts';
import { bookingPolicy, businessSchedule } from '../src/ruhmaya/production.ts';

export async function configureRuhmaya(env) {
  if (env.BRAINER_MODE !== 'memory') throw new Error('Local booking requires memory mode');
  const store = memoryStore();
  const { clientEmail, ...accounts } = clientAccounts({
    secure: false,
    // No email is sent locally: read the verification code here.
    async send(draft) { console.log(`Email to ${draft.to}: ${draft.text}`); }
  });
  return {
    ...accounts,
    booking: {
      clientEmail,
      store,
      initialSchedule: businessSchedule,
      demoManualPayment: true,
      policy: bookingPolicy,
      calendar: {
        async busy() { return []; },
        async sync() { throw new Error('Calendar sync is disabled in local preview'); },
        async cancel() { throw new Error('Calendar sync is disabled in local preview'); }
      }
    }
  };
}
