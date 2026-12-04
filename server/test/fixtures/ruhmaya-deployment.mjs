// Deterministic adapters for the startup smoke test.
export async function configureRuhmaya(env) {
  const disabledOwner = {
    async outcome() { return undefined; },
    async dispatch() { return { status: 'rejected', code: 'fixture_disabled' }; }
  };
  return {
    booking: {
      now: () => Date.parse('2027-01-04T01:00:00Z'),
      online: () => true,
      calendar: {
        async busy() { return []; },
        async sync() { return { meet: 'not_requested' }; },
        async cancel() {}
      },
      policy: {
        flow: 'pay_before_confirmation_without_hold',
        unpaidMinutes: 60,
        maxPaymentAttempts: 3,
        change: () => false
      }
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
