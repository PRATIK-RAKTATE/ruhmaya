# Agent 2 UI — Booking, checkout, results and staff scheduling

Own the visitor's transaction from service selection to a verified appointment result. Give authorised staff a way to inspect the same booking and manage availability and changes. Build a feature module under `client/src/modules/booking` and export it to Agent 1 for route registration. Check each box after verification and add a test name or browser scenario beside it.

## Start with @reference_ui

- [x] Open [the reference guide](reference_ui/combined/README.md) and [combined preview](reference_ui/combined/index.html). Inspect the responsive step layout and secondary actions in [honter.css](reference_ui/combined/honter.css) and the primary button hierarchy in [theme.css](reference_ui/combined/theme.css). Compare 1440, 1000 and 390 px.
  **Verified.** Compared the reference in Chromium at 1440, 1000 and 390 px. The step column measured 560 px at 1440 and 400 px at 1000, then stacked at 390. Checked filled primary and secondary pill actions.
- [x] Apply that hierarchy to a working appointment picker. Put the service, date and available times in reading order, with a concise order summary beside them on desktop and immediately before checkout on mobile. Use Agent 1's RUHMAYA tokens and controls. On staff screens favour scannable rows with expanded details; on narrow screens retain service, time, status and next action before secondary fields.
  **Verified.** Rendered the built picker at all three widths and checked the staff list at 390 px. Verified the two-column summary, mobile reading order, keyboard slot selection and absence of horizontal overflow.
- [x] Use Agent 1's request helper, routes, identity and intake component. Agent 3 owns assistant actions and session summaries. Give Agent 3 a route builder and a way to invalidate booking reads after an approved scheduling action.
  **Verified.** Mounted in the shared RUHMAYA shell. Verified embedded intake, owner and client routes, staff links and the Aladin invalidation integration described below.

## Browser journey and API contract · issues #8, #9, #11, #12, #14, #16

In the table, `C` means `/api/client/booking`. Purchasing requires the configured client identity. The public availability endpoint can be called before sign-in. Confirm the deployment's approved intake and identity sequence with Agent 1.

| Screen | Request | Use the response |
|---|---|---|
| Service selection, `/book/:serviceId` | `GET /api/public/services` or `/api/public/services/:serviceId` | Show price from `amountMinor`, currency, duration, session count, pending terms and eligibility. |
| Slot selection | `GET /api/public/booking/availability/:serviceId?from=…&to=…` | Send offset-bearing ISO timestamps using URLSearchParams. Read `zone` and `slots[].start/end`. |
| Create purchase | `POST C/purchases` with `{requestKey,serviceId,starts,intakeId?,intakeReceiptToken?}` | Use the returned purchase ID and sessions. The receipt token from Agent 1 is required for the approved anonymous-intake claim path. |
| Checkout | `POST C/purchases/:purchaseId/checkout` with `{amountMinor,currency}` | Open the hosted checkout `url` returned by the server. The provider collects payment details. |
| Result, `/booking/result/:purchaseId` | `GET C/purchases/:purchaseId` | Render verified payment, refund amount, sessions, email information where available, expiry and `nextAction`. |
| Reschedule picker | `GET C/sessions/:sessionId/reschedule/availability?from=…&to=…` | Show replacement times for the authorised appointment using its saved service duration. |
| Joining and changes | `GET C/sessions/:sessionId/meeting`; `POST C/sessions/:sessionId/reschedule` or `/cancel` | Show available joining details. Send `{start,operationId}` for a move or `{operationId}` for cancellation. Refetch the purchase. |

- [x] Build service choice into the transaction. Show INR amounts in rupees. Gate selection using returned terms and `schedulingEligible`. For an enabled four-session programme, collect four distinct slots for one purchase and keep their session IDs on return. Leave unapproved programme terms to the catalogue.
  **Verified.** Verified the public catalogue link, INR pricing and an enabled synthetic four-session programme. All four IDs survived the checkout return and the later reschedule.
- [x] Present dates and times in the server's IANA zone. Label any visitor-local conversion explicitly. Support keyboard selection, empty dates, loading, unavailable calendar, a changed slot, and a stale request returning after a new date was selected.
  **Verified.** Ran the picker with the browser set to America/Los_Angeles and the schedule set to Asia/Kolkata. Exercised keyboard selection, loading, an empty date, a calendar 503, a late availability response and a changed slot.
- [x] Generate a stable request key for one purchase intent. Reuse it on a transport retry; start a new intent when its inputs change. After a conflict, refresh availability and preserve still-valid choices. Carry only the accepted intake identifiers between steps.
  **Verified.** Dropped a successful create response and checked that a retry sent the same request key and body. Double-click issued one create. A programme conflict kept three valid selections. Verified the authenticated intake and transient anonymous receipt paths.
- [x] If checkout returns `quote_changed`, show the new total and ask the buyer to accept it before retrying. Handle expired purchases, checkout limits and gateway outages. Use the approved provider return URL to restore the purchase result, including on a hard refresh.
  **Verified.** Changed the server price before checkout and accepted the revised total explicitly. Exercised gateway outage, expiry, a failed payment, the attempt limit and a hard reload of the provider return route.
- [x] Render payment, appointment, meeting and email state independently. A paid purchase with an unavailable or expired appointment needs staff resolution. A confirmed appointment may still lack a Meet link. Display refund amount when present. Drive retry/resume actions from the server's `nextAction`. Use bounded status refresh while pending, stop on unmount or a terminal result, and provide manual refresh. The browser never calls provider callback routes.
  **Verified.** Verified independent paid, unconfirmed, expired, Meet pending, joining and refund states. Checked that pending status refresh stopped at its limit, on a terminal result and on navigation. Manual refresh remained available. The browser issued zero callback requests.

## Staff workspace · issues #13–#17

Use `O = /api/owner/booking` for these API paths. Use the role-aware shell supplied by Agent 1. Server permission checks apply on every read and mutation.

| Staff task | Request |
|---|---|
| Booking list and details | `GET O/purchases?after=…` using returned `next`, then `GET O/purchases/:purchaseId` |
| Set working hours | `GET O/schedule` and `PUT O/schedule` with `zone,stepMinutes,noticeMinutes,horizonDays,hours`; each hours row uses `weekday,startMinute,endMinute` |
| Reschedule or cancel a session | `GET O/sessions/:sessionId/reschedule/availability?from=…&to=…` to load replacement times. `POST O/sessions/:sessionId/reschedule` with `{start,operationId}` or `POST O/sessions/:sessionId/cancel` with `{operationId}` to make the change. |
| Resolve an unconfirmed purchase | `POST O/purchases/:purchaseId/resolve` with `{starts}` |
| Check a provider payment | `POST O/purchases/:purchaseId/payments/:attemptId/reconcile` |
| Retry Calendar/Meet | `POST O/sessions/:sessionId/calendar/retry` |

- [x] In `/owner/bookings`, display the permitted purchases. Continue pagination when a filtered page is empty but includes a next cursor. In detail, show each appointment and its own event, Meet, email attempts, payment attempts and staff-attention reasons. Open Agent 1's linked intake/history and Agent 3's tools using server-returned IDs.
  **Verified.** Followed an empty page with a next cursor and opened the returned purchase. Verified per-session Calendar, Meet and email, separate payment attempts and staff attention, an instructor permission boundary and links to the shared intake, history and session tools routes.
- [x] In `/owner/schedule`, round-trip the complete schedule. Interpret weekday 0 as Sunday and minutes as local wall time. Validate intervals before submitting; if the schedule is unconfigured, show the permitted setup action. Explain rejected updates and retain edits.
  **Verified.** Set up an unconfigured schedule, verified Sunday as weekday 0 and round-tripped 24:00. A reversed interval was rejected locally and a test API rejection retained edits.
- [x] Confirm the target session and the consequence before a cancellation or reschedule. Reuse an operation ID for a retry of the same action. A 204 means the command completed; reload the purchase to see actual payment, meeting and delivery results. Do the same after resolution, reconciliation or a Calendar retry.
  **Verified.** Verified cancellation confirmation and a retry of a committed cancellation with the same operation ID. Verified a targeted reschedule, an unconfirmed purchase resolution and refetches after payment reconciliation and Calendar retry.
- [x] Support the approved communication flow by showing delivery state, failure and reminder changes. Where a meeting link is pending or a provider action is unavailable, display the known state. Use the permissions and API actions actually available for recovery.
  **Verified.** Verified pending Meet, Calendar retry, historical and current email states, and a reschedule that cancelled the old reminder and queued a replacement.

## Acceptance and handoff · issue #27

- [x] Against a configured test server, verify intake → authenticated purchase → hosted checkout → direct result URL. Exercise changed price, conflicting slot, expired or failed payment, paid-but-unconfirmed and delayed Meet. Use synthetic services and sandbox provider flows.
  **Verified.** Ran the production-built client against the local Express host with synthetic catalogue, identity, gateway, Calendar and email adapters. The hosted checkout page was simulated in Chromium and returned to the real result URL. Covered changed price, slot conflict, failed and expired payment, paid-but-unconfirmed and delayed Meet.
- [x] Verify one four-session purchase, a change to exactly one session, its reminder update and a staff reconciliation. Exercise unauthorised result access and double-click/retry behavior. Record any scenario awaiting provider or business approval.
  **Verified.** Verified all four returned session IDs, a change to one session and its reminders, staff reconciliation with a refund, cross-client result denial, and replay after a dropped response. See release dependencies below.
- [x] Run `npm run check -w client` and `npm run build -w client`. Check keyboard use, narrow-screen slots, time-zone labels and direct URLs. Hand Agent 1 the module exports and Agent 3 the session links. Read [route schemas](server/src/booking/routes.ts), [host adapter](server/src/booking/ruhmaya.ts), [booking results](server/src/booking/booking.ts) and [payment responses](server/src/booking/payments.ts).
  **Verified.** Both client commands passed. Browser scenarios verified keyboard selection, 390 px layout, IANA labels and direct result and staff URLs. Reviewed route schemas, the host adapter, result projection and payment responses.

### Integration handoff

- Agent 1 registers the `routes` export from [booking/routes.tsx](client/src/modules/booking/routes.tsx). It provides `/book`, `/book/:serviceId`, `/booking/result/:purchaseId`, `/owner/bookings`, `/owner/bookings/:purchaseId`, and `/owner/schedule`. The availability picker is public. Purchase APIs and results use the configured client session. Staff detail is visible to owners and assigned instructors. Working hours, reconciliation, resolution and Calendar recovery use owner access.
- The browser reads `/api/public/client-access` and uses its sign-in path with a same-origin return destination. The embedded booking intake follows sign-in, so a full-page identity redirect leaves no intake to recover. The standalone intake follows the deployment's configured sequence. An accepted anonymous receipt can be claimed when the same application session survives sign-in. After a full-page redirect, the buyer can submit intake again with their verified account.
- Agent 3 can use `bookingPaths.staff(purchaseId, sessionId)` and `bookingPaths.result(purchaseId, sessionId)` from the [booking module](client/src/modules/booking/index.tsx) to link directly to a session with the appropriate audience. Staff tools link to `/owner/sessions/:sessionId` using the returned session ID. After an approved schedule change, call `invalidateBookingReads(purchaseId)` when the purchase ID is known or `invalidateBookingReads()` for all mounted booking reads. The Aladin route uses the latter.
- Configure the gateway adapter's hosted return to `/booking/result/:purchaseId` on the approved application origin, with the server-created purchase ID. The result reads the verified purchase from the booking API. A provider return can precede payment verification.

### Release dependencies

- The deployed client sign-in, real hosted gateway return, Calendar and Meet, email sender and reminder timing still require approval and verification with the actual deployment accounts. Browser verification used deterministic adapters and a simulated provider page.
- Self Discovery and Progress remain subject to the catalogue's production terms and eligibility. The four-session browser scenario enabled the programme only in the test fixture.
- The Booking server suite passed 13 tests. Two replica-set-only cases were skipped in this run because no disposable MongoDB replica set was configured.

## Independent UI review and rework — 4 December 2026

The built app passed the local booking walkthrough against the Express host with synthetic providers, including checkout retries, four-session scheduling, payment reconciliation and reminder replacement. The review added two regression scenarios.

- [x] **#12, #16 — Recover an already-paid purchase after its slot expires.** Chromium showed the rebooking link on an unpaid expiry. After the provider callback verified payment, reloading the same URL showed the paid amount, booking reference and Contact RUHMAYA action for staff resolution. The result offered no rebooking or checkout action, and staff could choose replacement times on the paid purchase. [Booking result](client/src/modules/booking/ResultPage.tsx) · [Late-payment handling](server/src/booking/payments.ts)
- [x] **#11, #17 — Offer valid times that overlap the appointment being moved.** In Chromium, the buyer and staff pickers both offered and saved a move from 09:00 to 09:15 for a 45-minute appointment. The 09:30 option conflicted with a 10:00 appointment and both change APIs rejected it. Calendar blocks remained unavailable. The server regression also verifies public availability, another client's denial and individual Calendar intervals, including all-day events and pagination. [Change form](client/src/modules/booking/SessionChange.tsx) · [Booking availability and rescheduling](server/src/booking/booking.ts) · [Google Calendar Events response](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)

The client typecheck and both production builds passed. Live payment, calendar and email acceptance remain subject to the deployment dependencies above.
