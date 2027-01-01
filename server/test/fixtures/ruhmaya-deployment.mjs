// Deterministic adapters for the startup smoke test, and the approved booking configuration example.

import { bookingPolicy, businessSchedule } from '../../src/ruhmaya/production.ts';
import { memoryBucket } from '../../src/storage/bucket.ts';

export { bookingPolicy, businessSchedule };

export async function configureRuhmaya(env) {
  const disabledOwner = {
    async outcome() { return undefined; },
    async dispatch() { return { status: 'rejected', code: 'fixture_disabled' }; }
  };
  return {
    // Production booking needs a file bucket. The smoke test keeps its files in memory instead of R2.
    files: memoryBucket(),
    booking: {
      now: () => Date.parse('2027-01-04T01:00:00Z'),
      calendar: {
        async busy() { return []; },
        async sync() { return { meet: 'not_requested' }; },
        async cancel() {}
      },
      mail: {
        async send(draft) { return { providerMessageId: draft.id }; }
      },
      policy: { ...bookingPolicy, notices: () => [] }
    },
    aladin: {
      inferencePolicy: () => undefined,
      publicContent: {
        enquiryPath: '/contact',
        answers: [{ questions: ['How should I get in touch?'], answer: env.RUHMAYA_DEPLOYMENT_TEST_ANSWER }],
        offeringQuestions: [],
        async catalogue() { return []; }
      },
      sources: { async resolve() { return undefined; } },
      followUpDependencies: {
        rules: () => [],
        eligible: async () => false,
        draftContext: async () => { throw new Error('Fixture has no enabled workflow'); },
        owners: { booking: disabledOwner, email: disabledOwner, 'user-context': disabledOwner }
      }
    }
  };
}
