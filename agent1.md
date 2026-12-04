# Agent 1 — Identity, service data and client records

RUHMAYA staff manage services, intake and enquiries. Clients and assigned instructors need different views of the same underlying records. You own the Express host integration, access checks, catalogue, submissions, User Context, private chat and backend release verification. Work in the existing server workspace. The product decisions and data ownership rules are in [the project scope](docs/project_features.md).

## Start here

1. The server entry point in `server/src/index.ts` starts the shared Express host and owns shutdown. The host mounts the Booking and Aladin routers when their deployment adapters are supplied.
2. Agree on the authenticated principal, permission checks, stable service, client and session IDs, and how feature modules obtain the application MongoDB database. Use the existing environment and connection lifecycle. Each feature owner defines their own records and indexes.
3. Give Agent 2 the catalogue lookup, accepted intake reference and access-check contracts early. Obtain their booking, payment, programme and email delivery contracts. Give Agent 3 the permission-filtered history contract and agree how its summary, recording and follow-up sources will be linked. Use fixtures until each provider lands.

Check a box when its server behavior has been verified. Add the test name or commit beside it. For a pending approval, record the specific missing decision beside the open box. Completion here tracks the backend portion of each issue.

## Staff identity and access · [#1](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/1)

Every private feature, including a request made by Aladin on someone's behalf, needs a verified caller and an allowed action on the target record.

- [x] Implement staff sign-in and session validation. Protect private Owner operations and the existing Brainer management mount, including its direct management API paths. Verify that public RUHMAYA routes remain reachable. **Evidence and status.** Verified by `public catalogue and health stay open while staff sessions protect both Brainer mounts` and the MongoDB restart test.
- [x] Provide reusable checks for staff role, instructor assignment, record ownership and delegated actions. Enforce these at the feature entry points so direct requests receive the same decision. **Evidence and status.** Verified through the mounted history, chat, and Booking/Aladin tests.
- [ ] Verify anonymous, authorised staff and wrong-instructor requests against real routes. Gate client sign-in and client permissions on the approved model, then verify cross-client denial. **Evidence and status.** Staff verified on mounted HTTP routes. Cross-client denial verified with the fixture identity adapter. Pending RUHMAYA approval of client sign-in and permissions.

## Service settings and public offerings · [#3](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/3) and [#8](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/8)

The staff settings, public catalogue and booking quote must agree on which service is being purchased and its current price.

- [x] Under #3, persist service descriptions and prices in MongoDB. Validate edits and require staff permission. Verify the result after a new read and reject unauthorised writes. **Evidence and status.** Verified by `authorised catalogue edit changes the next public read and quote` and the MongoDB restart test.
- [x] Under #8, expose the approved public fields and stable IDs. Initialise Clarity at ₹999 for 45 minutes, Self Discovery at ₹3,999 for four sessions over four weeks, and Progress at ₹1,199. Keep the unapproved Self Discovery duration and outstanding Progress terms explicit. **Evidence and status.** Verified by the catalogue edit test. Self Discovery duration and final Progress terms are tracked as pending.
- [x] Give Agent 2 a server lookup for pricing and scheduling eligibility. Verify one authorised change is reflected in the public read and a new quote. Keep previously purchased amounts traceable with Agent 2. **Evidence and status.** Booking uses the shared catalogue adapter. The mounted Booking test verifies the earlier paid amount remains traceable after an edit.

## M1 issues with limited server scope

| Issue | Backend disposition |
|---|---|
| [#2 Home and navigation](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/2) | Static content and navigation. No backend deliverable. |
| [#4 Philosophy and About Me](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/4) | Approved copy and images. No backend deliverable. |
| [#5 Our Story and Approach](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/5) | Static editorial content. No backend deliverable. |
| [#6 Reflection Room](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/6) | Answers and writing live only in temporary browser memory. Server responsibility is the privacy boundary below. |
| [#7 FAQ and Contact](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/7) | The public FAQ and contact details are static. The enquiry submission belongs to #10 below. |

- [x] For #6, verify the server defines no reflection submission or upload path and does not collect entries through intake, analytics, client history or AI capture. Coordinate the AI check with Agent 3. Record the paths reviewed. **Evidence and status.** Verified public intake/enquiry schemas, private history, and the absence of a Reflection Room route. Reviewed `ruhmaya/app.ts`, `ruhmaya/submissions.ts`, `ruhmaya/history.ts` and `aladin/http.ts` for accepted fields and routes.

## Client intake · [#9](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/9)

Booking needs to know whether the required intake was accepted. Staff need access to the submission even when the notification fails. Depends on #1 and #3.

- [ ] Validate the approved questions, required fields and consent for Clarity and Self Discovery. Enable Progress intake only if approved. Return field-level errors on invalid requests. **Evidence and status.** Versioned form, question and consent validation verified with a fixture. Pending approved Clarity and Self Discovery questions, required fields and consent wording, plus the Progress intake decision.
- [x] Persist the accepted submission and its service and client references before requesting delivery through Agent 2's Email service. Return an acknowledgement and a reference usable by Booking. **Evidence and status.** Verified by the failed-email test and the mounted Booking test using the accepted intake ID.
- [ ] Provide an authorised staff read, apply approved retention and deletion rules, and verify that delivery failure leaves a retrievable submission and a visible delivery status. **Evidence and status.** Staff retrieval, fixture deletion and failure visibility verified. Pending production retention, deletion and intake recipient approval.

## Public enquiries · [#10](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/10)

This endpoint supplies the server work for Contact (#7). Staff retrieval uses #1.

- [x] Validate name, email address, area of interest and message. Return field errors for invalid submissions and a receipt for an accepted one. **Evidence and status.** Verified by `intake and enquiries are saved before failed email and reflection fields are rejected`.
- [ ] Save the enquiry, request delivery to the approved business inbox through Email, and expose the delivery state to authorised staff. Share the staff read contract with Agent 2 for #17. **Evidence and status.** Durable receipt, staff read and Booking Email adapter verified with fixtures. Pending business inbox, approved notice copy and email sender/provider setup.
- [x] Simulate an email failure and verify the receipt, stored record and staff failure status. Verify public callers cannot list or read submissions. **Evidence and status.** Verified by `intake and enquiries are saved before failed email and reflection fields are rejected`.

## User Context and instructor history · [#18](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/18)

Start the contract early. Verify the integrated history once intake (#9) and the four-session programme (#14) are available.

- [x] Link source records by stable clientId and, where applicable, sessionId. Resolve intake, bookings, payments, messages, recordings, summaries and follow-ups through their owners as those features land. **Evidence and status.** Booking, Payments and Aladin source projections mounted with MongoDB. Recordings use the approved-provider contract and fixture while sign-off is pending.
- [x] Return the four programme appointments with date, status, available summary and pending next steps. Include relevant intake, previous summaries and outstanding actions for the assigned instructor. **Evidence and status.** Verified by `history shows four appointments and source corrections under current permissions` with programme fixtures and assigned-instructor access.
- [x] Preserve source and update time for explicit preferences. Identify AI observations. Filter fields before returning records to staff, clients or an agent acting on their behalf. **Evidence and status.** Verified by the history test for staff, client and restricted delegated reads.
- [x] Exercise a payment correction, reschedule and summary correction. Each must appear on the next history read. Verify an unrelated instructor and a different client cannot obtain restricted fields. **Evidence and status.** Verified by `mounted Booking and Aladin reconcile verified payments, slot conflicts, meeting details and reminders` and the history permissions test.

## Private client–instructor chat · [#25](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/25)

Depends on #1 and #18 and the approved client sign-in and permission model.

- [ ] Link a one-to-one thread to the stable client and assigned instructor. Check current membership and assignment on opening a thread, reading history and sending each message. **Evidence and status.** Verified with fixture identity and instructor reassignment. Pending approved client sign-in and chat permission model.
- [ ] Store messages with stable IDs and expose accepted or failed send status. Support a safe retry after a lost response. Apply approved response-hour and notification arrangements where supplied. **Evidence and status.** Idempotent send and history verified by the private chat test. Pending approved response hours and notification arrangements.
- [x] Verify history order, outsider denial and a repeated send producing one message. Expose the authorised thread reference to User Context. **Evidence and status.** Verified with approved-model fixtures by `private chat preserves order and idempotency and checks the live assignment`.

## Backend release verification and handover · [#27](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/27)

Coordinate evidence from Agents 2 and 3 for the issues approved for release. Completion of this checklist covers the server handover only.

- [x] Run `npm run check -w server` and `npm test -w server`. Exercise public reads, protected management, invalid intake, enquiry delivery failure, slot conflict, unsuccessful payment, and confirmed booking with reminder through the mounted API. **Evidence and status.** Both commands passed with 64 tests. The mounted Booking and Aladin test exercised the release cases on a local MongoDB replica set. After review, the compiled entry point also passed readiness, API session protection and configured Booking and Aladin smoke checks.
- [x] Reconcile stored service, price, date, zone, meeting and delivery states against the booking result, staff response and email. Record which integrations were exercised with fixtures and which were checked against a provider. **Evidence and status.** Confirmed through mounted Booking, staff API, Calendar/Meet and Email fixtures. MongoDB was exercised directly. Live providers await approved access.
- [x] Assemble backend operating guidance for staff access, service editing, availability, booking changes, enquiries, failed deliveries and missing meeting links. Identify outstanding approvals and who owns each. **Evidence and status.** See [Backend operations](docs/backend-operations.md).
- [ ] At the approved release milestone, verify server readiness and protected routes at the agreed address and hand over access through the agreed channel. Record the release reference and smoke-test results. **Evidence and status.** Pending approved release milestone, live address, provider access and owner handover channel.

## Independent backend review — 4 December 2026

**Status: both review items resolved.**

- [x] **#27 · Start the approved features through the shipped server.** The entry point loads the optional `RUHMAYA_DEPLOYMENT_MODULE` and mounts the features it configures. The `server entry point loads Booking and Aladin from deployment configuration` test and a compiled startup smoke test verified available slots and an Aladin response against local fixtures. Client sign-in and intake stayed disabled without their approved configuration. [Deployment loader](server/src/ruhmaya/deployment.ts)
- [x] **#1 · Restore backend-only scope.** Staff sign in and out through the session API. Unauthenticated requests to Brainer return a JSON 401. The `public catalogue and health stay open while staff sessions protect both Brainer mounts` test exercised the session lifecycle and protected routes. The staff frontend owns sign-in presentation. [Host routes](server/src/ruhmaya/app.ts)

The review rerun passed the server checks, the build, and all 68 server tests with zero skips. Verification used a disposable MongoDB replica set and external-provider fixtures.
