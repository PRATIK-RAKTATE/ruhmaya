# RUHMAYA backend operations

## Local setup

Use Node.js 22.12 or newer and run these commands from the repository root. The root lockfile installs the React/Vite frontend, the Express backend, and the R2 Store workspace.

```bash
npm ci
test -e .env || cp .env.example .env
npm run build
npm start
```

Open `http://127.0.0.1:3000/`. Readiness is at `/healthz`. The example sets `BRAINER_MODE=memory`, which uses simulated models and resets application data at restart. For frontend development, run `npm run dev` and `npm run dev:client` in separate terminals and open the URL Vite prints.

To test persistence, set `BRAINER_MODE=production`, `MONGODB_URI`, and, if the database is unnamed in the URI, `MONGODB_DATABASE`. Use a disposable MongoDB replica set for local verification. Production uses HTTPS and a MongoDB replica set or sharded cluster. Set `RUHMAYA_ORIGIN` to the external origin when the application runs behind a proxy.

## Staff sign-in and service settings

For local staff and Brainer access, provision an owner account in the root `.env` and sign in at `/staff/sign-in`.

Provision each staff member with a stable ID, unique username, and role in the deployment secret `RUHMAYA_STAFF_ACCOUNTS`. Store a generated `scrypt:<salt>:<hash>` password hash in each account's `passwordHash` field. To generate a hash without entering a password in shell history, run the following from the repository root and type the password at the prompt.

```zsh
(
  read -rs 'ruhmaya_password?Staff password: '
  printf '%s' "$ruhmaya_password" | node --import ./server/register-tsx.mjs --input-type=module -e '
    import { hashStaffPassword } from "./server/src/ruhmaya/staff.ts";
    let password = "";
    for await (const part of process.stdin.setEncoding("utf8")) password += part;
    console.log(await hashStaffPassword(password));
  '
)
```

The account secret takes a JSON array such as `[{"id":"staff-01","username":"owner@example.test","role":"owner","passwordHash":"<generated hash>"}]`. Use the same account secret and MongoDB database across server replicas. Apply account removals and password changes across replicas to revoke the affected sessions. Sign in with `POST /api/staff/session` using a JSON body with `username` and `password`. Send the issued eight-hour HTTP-only session cookie on subsequent requests. Use `GET /api/staff/session` to check it and `DELETE /api/staff/session` to sign out. The staff frontend owns sign-in presentation.

Owners can reach Brainer at `/brainer/` and list services at `GET /api/owner/services`. Update a service using `PATCH /api/owner/services/{serviceId}` with `description`, `amountMinor`, or both. Use paise for INR amounts. Check the public response at `GET /api/public/services/{serviceId}`. Booking reads the current offer, and verified payments retain the amount they were charged.

Owners assign or remove an instructor with `PUT /api/owner/clients/{clientId}/assignment` and a configured instructor ID or `null` in `instructorId`. Assigned instructors can read that client's history at `GET /api/owner/clients/{clientId}/history`. When private chat is enabled, reassignment opens a new thread for the new pairing.

## Intake, enquiries, and delivery

`POST /api/public/enquiries` accepts `name`, `email`, `areaOfInterest`, and `message`. Owners can list `/api/owner/enquiries` and `/api/owner/intakes` and open records by appending the submission ID. Use the returned `nextCursor` as `before` to continue browsing. An accepted submission has a receipt even when sending its notice fails.

Set `RUHMAYA_SUBMISSION_POLICY` to the approved configuration. It accepts `enquiryInbox`, `intakeInbox`, `enquiryRetention`, `intakeRetention`, and `intakeForms`. A retention policy includes `days` and `ownerDeletion`. The host enforces expiry on reads and MongoDB removes expired records by its TTL index. A form defines `serviceId`, `version`, `consent`, and an array of `questions` with `id`, `label`, `required`, and `type`. Text questions include `maxLength`, and choice questions include `options`. Boolean questions accept either true or false. Set the intake retention policy when enabling forms. When an enquiry retention policy is first configured, startup assigns expiry dates to earlier enquiries using their submission time.

Frontends can fetch the active form at `GET /api/public/intake/{serviceId}` and submit `serviceId`, `formVersion`, `consent: true`, and `answers` keyed by the approved question IDs to `POST /api/public/intake`. Keep the receipt token private. After sign-in, send the returned `intakeId` and `receiptToken` as `intakeId` and `intakeReceiptToken` in the JSON body of `POST /api/client/booking/purchases` for an intake submitted before sign-in. Booking attaches the accepted intake to the authenticated account once and keeps its original answers and reference. For an intake submitted while signed in, send only the `intakeId`. Earlier records without an anonymous receipt marker retain their recorded ownership.

Owner views display `pending`, `accepted`, `delivered`, `failed`, or `unconfigured`. Match a failure or a long-running pending state to the Email service's attempt history for the submission ID. Check the approved inbox, configured submission copy, and provider status. `POST .../{submissionId}/retry-delivery` resubmits the same logical notification if it has yet to reach the queue. The Email service owns provider retries and delivery receipts for queued notices. A terminal provider failure needs review under the approved communication policy. If owner deletion is enabled, use `DELETE .../{submissionId}` to remove an intake or enquiry.

## Booking and Aladin integrations

On an approved deployment, set `RUHMAYA_DEPLOYMENT_MODULE` to a local JavaScript module, such as `/etc/ruhmaya/deployment.mjs`. Relative paths resolve from the server's working directory. The module exports `configureRuhmaya(env)`, which can be asynchronous and returns the approved host options. Use the `booking`, `aladin`, and `clients` properties to supply adapters and policies for those features. The server fails startup if the specified module fails to load or configure.

Leave the variable unset to start the foundation routes. Within a configured module, omit each feature until its policies and adapters are approved. The host uses the same MongoDB connection as Brainer and shuts down feature workers before releasing it. [Module contract](../server/src/ruhmaya/deployment.ts)

Booking owns session and purchase IDs, payment attempts, Calendar and Meet, and Email. It reads the catalogue from `Catalogue.quote` or `Catalogue.get`. The Booking adapter mounts availability at `/api/public/booking`, authenticated purchases at `/api/client/booking`, staff operations at `/api/owner/booking`, and verified raw callbacks at `/api/callbacks/booking`. Use the owner Booking routes to read or edit `/schedule`, read `/purchases/{purchaseId}`, or send `POST /sessions/{sessionId}/reschedule` or `/cancel`. Dates sent to Booking include an offset. Review the payment and appointment states independently before resolving a paid appointment that lost its slot.

If a paid appointment's meeting link is missing, open the staff purchase response and inspect the Calendar event status, Meet status, and Email history. For an approved retry, use `POST /api/owner/booking/sessions/{sessionId}/calendar/retry`. Recheck the same session after the worker runs. A generated link and a delivered notice have separate states.

Aladin reads permission-filtered `UserContext.read` and resolves the live staff assignment before acting on a session. Each feature supplies its source projection by `clientId` and `sessionId` through `RuhmayaFeature.history`. Payment, booking and summary changes appear from their owners on the next history read. Keep staff-only fields inside the source and explicitly approve client-visible summaries or follow-ups. For delegated operations, construct a trusted `Principal` from the verified actor with exact action and target grants. Public requests supply no principals or grants. Reflection Room entries have no submission endpoint and are excluded from the catalogue, intake, history, and assistant contracts.

## Google Meet participant presence

Set `RUHMAYA_MEET_CLIENT_ID`, `RUHMAYA_MEET_CLIENT_SECRET`, and `RUHMAYA_MEET_REFRESH_TOKEN` in the server's local `.env` or deployment secrets. Use a refresh token issued to that OAuth client by the meeting organizer with the `https://www.googleapis.com/auth/meetings.space.readonly` scope. RUHMAYA obtains and caches the access token in memory, refreshes it before expiry, and retries one rejected access token. An OAuth error can mean the organizer needs to authorize again.

For a local test, set `BRAINER_MODE=memory`, provision an owner account as described above, and set these three variables to your manual test values:

- `RUHMAYA_MEET_TEST_LINK` takes the manually created `https://meet.google.com/...` join link.
- `RUHMAYA_MEET_TEST_CLIENT_GOOGLE_USER_ID` takes the test client's verified `signedinUser.user` from the Meet API, in `users/...` format.
- `RUHMAYA_MEET_TEST_INSTRUCTOR_GOOGLE_USER_ID` takes the assigned test instructor's distinct verified Google user ID in the same format.

Run `npm run dev` from the repository root. With an owner session cookie from `POST /api/staff/session`, request `GET /api/owner/meet/test/presence`. The route is available independently of Booking. Repeat the request as the client and instructor join, as either leaves, and after they rejoin. The `bothConnected` value should go from `false` to `true` to `false` to `true`. The reconnecting role's `reconnections` should increment. Leaving from one device while connected on another keeps the role present.

For booked appointments, configure `RUHMAYA_MEET_GOOGLE_USER_IDS` as a JSON object with `clients` keyed by RUHMAYA client UUID and `instructors` keyed by RUHMAYA staff ID. The values are the verified Google `users/...` IDs. An owner or the client's currently assigned instructor can call `GET /api/owner/meet/sessions/{sessionId}/presence` when the appointment has a ready Meet link. RUHMAYA resolves the link and both identities on the server. A missing mapping or a meeting that is still being provisioned returns 409.

Both routes read the active conference on request. Each role returns `not_joined`, `present`, or `left` with the timestamps of its latest continuous connection and the number of reconnects in that conference. When there is no active conference, both roles are null and `bothConnected` is false. If Google returns an error, the API returns an error response instead of an attendance result. Call the endpoint again to refresh the snapshot.

## Session recording consent

For booked sessions, the client uses `GET /api/client/recording-consent/sessions/{sessionId}` and assigned staff use `GET /api/owner/recording-consent/sessions/{sessionId}`. The owner can also read the status. Use `PUT` on the same path with `{"consent":true}` to grant consent for a confirmed appointment or `{"consent":false}` to withdraw. Only the client and assigned instructor can write, each for their own role.

MongoDB stores the latest decision for each role with `grantedAt` and `withdrawnAt` as Unix milliseconds. A decision applies to one booking session and its current instructor assignment. Both participants need to consent again after reassignment. Repeating the same decision preserves its timestamp.

`canRecord` is true only when both current decisions are granted and the active Meet roster contains both verified Google accounts and nobody else. `hasUnexpectedParticipant` is true when a guest, anonymous user, or dial-in participant is connected. Multiple connections from either authorized Google account are allowed. Results are recalculated on each request, so eligibility can return after the guest leaves. `bothConnected` and `hasUnexpectedParticipant` are null when the roster is unavailable or the consent check skips it. Withdrawal is saved independently of Google availability.

### Test consent with a manual Meet link

Use the six Meet OAuth and manual test variables from the participant presence section and a configured RUHMAYA owner account. Start an isolated backend from the repository root. These command-line overrides leave the existing deployment settings in `.env` intact.

```bash
NODE_ENV=development BRAINER_MODE=memory RUHMAYA_DEPLOYMENT_MODULE= \
  BRAINER_HOST=127.0.0.1 BRAINER_PORT=3001 RUHMAYA_ORIGIN=http://127.0.0.1:5174 npm run dev
```

In another terminal, start Vite on a matching port.

```bash
BRAINER_DEV_API_PORT=3001 npm run dev -w client -- --host 127.0.0.1 --port 5174 --strictPort
```

1. Open `http://127.0.0.1:5174/staff/sign-in` and sign in as owner. Run the following in the browser console on that origin.

   ```js
   async function meetConsent(role, consent) {
     const base = '/api/owner/recording-consent/test';
     const res = await fetch(role ? base + '/' + role : base, role ? {
       method: 'PUT',
       headers: { 'Content-Type': 'application/json' },
       body: JSON.stringify({ consent })
     } : {});
     console.log(res.status, await res.json());
   }
   ```

2. Run `await meetConsent()` to see two pending decisions. Run `await meetConsent('client', true)` and `await meetConsent('instructor', true)` to simulate separate grants. The endpoint uses a generated test session ID.
3. Join the manual link with the two configured Google accounts and run `await meetConsent()`. Expect `bothConnected: true`, `hasUnexpectedParticipant: false`, and `canRecord: true`. Have either account leave, check for `canRecord: false`, and have them rejoin and check for `true`.
4. Admit a third account or anonymous guest. Both expected people can still be connected, but `hasUnexpectedParticipant` becomes true and `canRecord` becomes false. After the guest leaves, check again for `canRecord: true`.
5. Run `await meetConsent('client', false)` or `await meetConsent('instructor', false)`. The selected role becomes withdrawn and `canRecord` becomes false. Grant again to repeat the checks.

The test endpoints are mounted only with `NODE_ENV=development`, `BRAINER_MODE=memory`, and a configured manual Meet. Decisions are shared by the owners of that local test instance and reset when it restarts.

## Verification and release

Run `npm run check -w server` and `npm test -w server`. Set `RUHMAYA_TEST_MONGODB_URI` and `BRAINER_TEST_MONGODB_URI` to a disposable replica set to include MongoDB-backed tests. Set `RUHMAYA_BOOKING_TEST_MONGO` to run Booking’s replica-set tests for slot contention and competing intake receipt claims.

The mounted API verification used a local MongoDB replica set. The test exercised staff protection, rejected intake, persisted submissions after a failed delivery, verified payment failure and retry, a replayed success callback, overlapping paid purchases, meeting and reminder reconciliation, a reschedule, and payment and summary corrections. Gateway, Calendar, Meet, Email, client identity, and AI policies used fixtures. The server startup and compiled-entry-point smoke tests loaded the fixture deployment module and checked Booking availability, an Aladin response, staff API sign-in, readiness, and graceful shutdown. Production providers and the live address require separate checks.

| Pending approval | Owner |
| --- | --- |
| Intake questions, mandatory fields, consent text, recipient, retention, and deletion rules | RUHMAYA product owner and data owner |
| Client authentication, ownership rules, chat permissions, response hours, and notifications | RUHMAYA product owner and identity owner |
| Self Discovery duration and final Progress terms, plus booking, reschedule, cancellation, and refund rules | RUHMAYA product owner with Booking |
| Gateway, Google Calendar and Meet, email sender and recipients, reminder timing, and provider credentials | Booking and RUHMAYA account owners |
| Approved AI sources, recording consent and retention, client-visible summaries, and automation/capture rules | Aladin and RUHMAYA product owner |
| Live address, milestone, and owner access handover channel | RUHMAYA release owner |
