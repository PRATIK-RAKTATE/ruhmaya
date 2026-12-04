# Agent 2 — Booking, payments, Calendar, Meet and email

You own the transaction from a visitor choosing a service through to staff managing the appointment. Booking owns appointment state, Payments owns verified money movements, and Email owns delivery. A paid purchase, a confirmed appointment, a ready Meet link and a sent email are four distinct facts. Preserve each in storage and API responses. See [the agreed scope](docs/project_features.md).

## Start here

1. Build feature modules in the existing Express/TypeScript server with MongoDB records and indexes. Export the routers for Agent 1 to mount in `server/src/index.ts`. Agree with Agent 1 on principal, service, intake, client and session identifiers and how to read catalogue prices.
2. Give Agent 1 the email submission and delivery-status contracts early for intake and enquiries. Give Agents 1 and 3 the booking lookup, availability/change operations, programme/session links and permission-filtered status reads. Agent 3 uses these for workflows and recording eligibility.
3. Agree booking states and transitions before integrating a provider. Record open business decisions beside the affected checklist item. Use provider fixtures to exercise transitions while the gateway, credentials or live policies are pending.

Mark each box after verifying the stated behavior. Add a test name, commit or provider check beside it. Record a blocker beside an open box so another agent can see which contract or decision is missing.

## Availability and booking · [#11](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/11)

Depends on the catalogue (#8) and intake (#9). Google free/busy from #13 feeds this calculation. Confirm direct booking versus request, step order, hold or unpaid-booking policy, working hours, minimum notice, duration and time zone before enabling the affected flow.

- [x] List eligible slots for the selected service using its approved duration, the business schedule, timezone boundaries, existing appointments and Google availability. Return the slot instant and display zone unambiguously. Verified by `booking availability applies local working hours, notice, timezone and provider overlap`, including a repeated daylight-saving hour.
- [ ] Validate the service and required intake at the agreed stage. Recheck availability before confirmation and persist the transition with a concurrency guard covering overlapping appointments. The mounted RUHMAYA fixtures verify both signed-in intake and an anonymous receipt claimed by the signed-in buyer. Enabling the live flow requires approval of that order, direct versus request booking, whether slots are held, and the business schedule.
- [x] Exercise competing requests for the same time and overlapping durations. Return a recoverable unavailable-slot result to the losing request. Verify calendar lookup failure cannot falsely confirm availability. Verified by `MongoDB replica set serializes overlapping confirmations across workers` and the Calendar failure fixture.
- [x] Preserve verified payment when a slot is lost. Expose the paid-but-unconfirmed case to staff for resolution and return the actual appointment state to the visitor. The contention tests verify both views and staff rebooking with the original successful attempt.

## Gateway checkout and callbacks · [#12](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/12)

Depends on #11. Each attempt belongs to one booking or programme purchase. Use the agreed gateway, collection timing and cancellation/refund rules.

- [x] Create the provider checkout from the server catalogue price. Persist the quoted amount, currency, service, purchase reference and provider attempt ID. If the displayed price is stale, require agreement to the new quote before charging. Leave payment instrument details with the gateway. Verified through mounted checkout and timeout fixtures.
- [ ] Verify callback authenticity per the selected provider. Match the attempt, amount, currency and purchase before applying a transition. Return status from the verified server record. The mounted callback fixture exercises raw-body verification and binding. The payment gateway, signing scheme and provider sandbox are pending.
- [x] Persist pending, successful, failed and cancelled outcomes. Exercise duplicate and out-of-order callbacks, amount mismatch and invalid verification. A replay must produce one payment transition and at most one booking confirmation. Verified by `mounted result and callbacks handle stale quotes, expiry, signed replay, mismatch, payment correction and cross-client denial`.
- [ ] Implement allowed retries and unpaid booking expiry under the approved policy. Reflect applicable provider refund outcomes and expose unresolved payment/booking discrepancies to staff. Fixtures cover retry limits, checkout recovery, late payment and refunds received before and after confirmation. Live collection timing, retry limits, expiry, cancellation and refund rules remain open.

## Google Calendar and Meet · [#13](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/13)

Use RUHMAYA's calendar for #11. Each confirmed online appointment has one event and one joining link. Those references feed result, staff, recording and email consumers.

- [x] Implement the availability lookup and create a linked event for a confirmed appointment. Persist session ID, provider event ID, conference request reference and separate event/Meet statuses. Verified with the Google HTTP fixture.
- [x] Handle event-created/Meet-pending and failure states. On retry, find or reuse the same event and conference request, including after a provider timeout. Surface failures to staff. Verified by the ambiguous insert and four-session tests. An explicit terminal conference failure permits a new request ID on the same event.
- [x] Apply a reschedule or cancellation through Booking and reconcile the linked event. Provide joining details only to authorised recipients. Expose whether the link exists independently of whether Email delivered it. Verified by the four-session and mounted result tests.
- [ ] Verify free/busy conflict, event success with conference failure, retry, reschedule and cancellation. Hand Agent 3 the session-to-meeting lookup needed for #20. HTTP fixtures cover those provider responses and `booking.meeting(principal, sessionId)` returns the authorised mapping. Live checks require RUHMAYA's calendar, an OAuth credential with event access and a Meet-enabled account.

## Self Discovery programme · [#14](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/14)

Depends on #12 and #13. One ₹3,999 programme purchase covers four sessions over four weeks. Duration and scheduling/change rules need approval.

- [x] Persist one purchase and four distinct session identities with individual dates and statuses. Keep the purchase reference stable across appointment changes and payment retries. Verified by `programme keeps one purchase and four session identities across Meet retry and an isolated reschedule` at ₹3,999.
- [ ] Use Booking's availability checks and Calendar/Meet lifecycle for each confirmed appointment. Apply the approved scheduling rules for the programme. Fixtures use four weekly sessions. The host catalogue still requires approval of the session duration and the rules for scheduling and changing sessions.
- [x] Verify that changing one session updates its own event while the other three retain their dates, statuses and purchase link. Provide the four-session read contract for Agent 1's #18. The programme test exercises the isolated move and `clientPurchases`. The host feature also supplies User Context booking and payment sources.

## Transactional email · [#15](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/15)

Depends on #12 and #13 for booking notices. Agent 1 also needs the delivery primitive for accepted intake and enquiries. Agent 3 submits approved follow-ups through this service.

- [x] Implement durable send requests, attempt history and delivery status for approved recipients. Distinguish provider acceptance, confirmed delivery where available, and failure. Return staff-readable failure details. Verified by `email survives an ambiguous send and worker restart, tracks provider delivery and cancels a replaced reminder`.
- [ ] Send the applicable visitor and RUHMAYA confirmations when booking/payment requirements are met. Include service, appointment date, local time, zone, programme details and available joining instructions. The programme fixture verifies the visitor message against the booking and Meet data. The mail provider, sender, approved copy and business recipient are pending.
- [ ] Schedule reminders at the approved time. On a change, update or cancel outstanding reminders and issue the approved notice. Apply the approved sender, recipient and wording to each message type. The reminder replacement fixture uses a 60-minute lead. Live reminder timing and change notice copy are pending.
- [x] Replay events and exercise worker restart, delivery failure and a reschedule before a reminder fires. Verify no duplicate logical notice and no stale reminder. Make delivery results available to #10, #16 and #17. The email and host fixtures verify restart, stale reminder cancellation, submission delivery and the independent joining-instructions status.

## Booking result API · [#16](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/16)

Depends on #12 and #13. A checkout return request needs a trustworthy result even if payment, booking or Meet is still pending.

- [ ] Authorise access to the specific purchase under the agreed visitor journey. Derive the result from stored verified state. Return service, payment status, appointment status, date/time/zone, available joining details and permitted next action. The host fixture verifies authorised client accounts. Production enablement needs approval of client identity, verified buyer email and any guest checkout access.
- [x] Cover successful, pending, failed and cancelled payments, allowed retry, missing joining details and paid-but-unconfirmed status. Verify the result cannot be changed by checkout return parameters. Verified by the mounted callback/result and contention tests.
- [x] Compare one result with the underlying booking, staff response and confirmation email. Verify a different visitor cannot retrieve it. Verified by the programme and mounted RUHMAYA host tests.

## Staff booking operations · [#17](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/17)

Depends on #3, #9, #10, #14 and #15. Agent 1 supplies identity and submission reads. You own the authorised operational API, which also serves #24 scheduling requests.

- [ ] Return appointments, linked intake/enquiries as permitted, programme, payment, event, Meet and delivery details from their owners. Include pending and failed states, and authorised summary/recording references as Agent 3 delivers them. The mounted fixture verifies the accepted intake and current booking, payment, Meet and email records. The staff links contract accepts permission-filtered links from source owners. Enquiry association and production summary/recording sources await their approved linkage and access rules.
- [x] Authorise staff availability changes, booking status changes, reschedules and cancellations. Invoke the same Booking operations and propagate changes to Calendar, Meet and Email. Verified by the host, programme, competing staff change and reminder tests.
- [x] Verify unauthorised access, competing reschedules, a payment correction and partial provider failures. Check the next staff read reflects each source change. Verified by `competing staff reschedules serialize against the same slot and both source reads reflect the outcome`, the signed refund fixture and the Google failure fixture.
- [x] Run `npm run check -w server` and `npm test -w server`. Evidence for #27 is in `server/test/booking.test.ts`. Booking contention also passed against a disposable MongoDB replica set. The gateway, Google Calendar/Meet account and email provider still require live verification.

## Server handoff

- The deployment module configured by `RUHMAYA_DEPLOYMENT_MODULE` supplies approved `booking` and `clients` options to the host. `createRuhmayaBookingFeature(host, options)` uses the host DB, catalogue, accepted intake and access checks, registers User Context sources, and shuts down its workers with the host.
- Public slot reads are under `/api/public/booking/availability/:serviceId`. Authenticated purchase creation, checkout and result reads are under `/api/client/booking/purchases`. Staff views and changes are under `/api/owner/booking`. The signed provider callbacks are under `/api/callbacks/booking` and consume the original request bytes.
- On authenticated purchase creation, supply `intakeId` for an intake already owned by the buyer. For a newly submitted anonymous intake, also supply its `receiptToken` as `intakeReceiptToken` in the JSON body. The authenticated account must have a verified email. The receipt can bind that intake to only one account. Earlier records without an anonymous receipt marker keep their original ownership.
- For scheduling and recordings, use `booking.session`, `booking.meeting`, `booking.reschedule` and `booking.cancel` with the caller, or pass `aladinBooking` to the approved admin flow. Use a stable operation ID for retries. `booking.clientPurchases` returns the four session identities under one programme purchase.
- For intake and enquiries, the feature's submission email adapter hands the approved draft to Email and maps the delivery state back to the source record. For an approved follow-up, call `email.submit` with the delegated principal, stable action key, session ID and expected revision. `email.followUpStatus` returns the permitted outcome. The sender must support idempotent sends across ambiguous network failures.
- The implemented flow is configurable direct checkout before confirmation without a reservation. MongoDB serializes RUHMAYA appointment changes against one business calendar. Calendar is checked before that write. Edits made independently on Google are governed by Google's API and can race the local commit. Review late charges, multiple captures, mismatched verified events and refunds from the staff view.

## Independent backend review — 4 December 2026

**Status.** Review changes are verified with fixtures. Production booking and provider acceptance still require the approvals listed above.

- [x] **#9, #11, #12, #16 · Resolve the visitor identity handoff.** `signed-in checkout claims anonymous intake, preserves the original submission and protects the result` exercises intake → sign-in → purchase → checkout → protected result. `MongoDB allows only one client to claim an anonymous intake receipt` verifies competing claims and checks that a receipt cannot transfer an already owned intake. See [intake receipts](server/src/ruhmaya/submissions.ts) and [Booking host adapter](server/src/booking/ruhmaya.ts).
- [x] **#12 · Retain regression coverage for a refund received before confirmation.** `refunds verified before confirmation leave the slot available and queue no booking email` covers a refund included in the first success and a refund received between success and confirmation. Both cases verify the stored appointment and visitor result after expiry, no booking email or Calendar event, and availability for another buyer. See [payment transitions](server/src/booking/payments.ts).
- [x] **#27 · Update the progress evidence.** The checklist distinguishes verified server behavior from live approvals. `server entry point loads Booking and Aladin from deployment configuration` exercises Agent 1’s configured startup with fixture adapters, a Booking availability read and an Aladin response.

The server type and storage-import checks passed. All 73 server tests passed with zero skips against a disposable MongoDB replica set and provider fixtures. The compiled entry point also passed a configured startup smoke check for staff protection, Booking availability, Aladin and graceful shutdown.
