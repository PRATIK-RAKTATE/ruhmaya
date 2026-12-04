# Agent 3 — Aladin, recording, summaries and automation

Aladin coordinates RUHMAYA's AI-assisted features. Brainer runs model calls. Booking, Email and User Context apply changes and enforce their own permissions. You own the server implementation of Aladin, the three assistant endpoints, consent-based recording, meeting summaries and automated follow-ups. See [the project scope](docs/project_features.md).

## Start here

1. Inspect `server/src/brainer/index.ts`, `contracts.ts`, `inference.ts`, `embed.ts`, and the existing Brainer tests under `server/test/`. Build on the shared runtime already used by management. Inspect the storage grants and signed-download operations in [the R2 Store guide](server/src/r2store/README.md).
2. Agree with Agent 1 on caller identity, field-level permission checks, client/session IDs, the User Context read/update interface, and Express router mounting. Agree with Agent 2 on Booking, Email, the session-to-Meet mapping and staff status reads. Export your feature routers for Agent 1 to mount.
3. Start the Brainer adapter and output-validation tests with synthetic fixtures. Use approved notes to exercise summaries independently of recording. Record any unavailable input, permission decision or provider approval beside the affected open box.

Check a box after verifying its server behavior. Add a test name, commit or provider check next to it. Keep pending release conditions visible in this file.

## Aladin and Brainer · [#19](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/19)

Integrates with Email (#15) and User Context (#18). One operation may make several inference attempts. Preserve the relationship between the business operation, inference, attempts and any resulting action.

- [x] Wrap the existing SDK with feature, operationId, promptVersion, authorised input or file references, expected output format and applicable clientId/sessionId. Resolve caller permissions before assembling context. Return the validated result and inferenceId. **`client agent filters model input and returns four current appointments to their owner` and `approved notes summaries retain source and inference and surface missing, incomplete, failed and corrected states`.**
- [x] Exercise success, failure, retry and fallback. For each attempt verify requested and served model, provider, attempt ID, available provider request ID, timestamps, latency, status, retry number and error code where applicable. **`Brainer links retries and fallback attempts and retains provider metadata and pending versus estimated costs`.**
- [x] Retain available input/output/cached tokens and applicable audio duration. Record cost, currency and whether it is provider-reported, estimated or pending. Verify missing cost stays pending. **`OpenRouter usage keeps duration, cached tokens and a reported zero cost` and the Brainer retry fixture.**
- [x] Apply the approved capture policy to inputs and outputs. Support metadata-only capture and permitted inline or private R2 references. Verify Reflection Room entries stay outside inference, capture and logs. **`visitor answers use approved content and live prices, with enquiry fallback and no reflection inference` and the summary fixture. Metadata-only and encrypted private capture were exercised. Release requires per-feature capture approval.**
- [ ] Route model-backed replies, summaries, generated follow-ups and any approved model transcription through Brainer. Validate structured results before dispatching approved actions to Booking, Email or User Context with the original caller or workflow permissions. **Replies, summaries and generated drafts use Brainer and schema validation. Booking confirmation follow-up email is wired to the Email owner and verified with a fixture provider. Production policies, the remaining workflow dispatch adapters, and model transcription approval are pending.**

## Meet recording and private files · [#20](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/20)

Depends on Google Meet (#13) and staff operations (#17). Recording changes the draft SOW. Obtain client sign-off on recording, consent, access and retention and confirm provider capabilities **before implementing recording**.

- [ ] Record sign-off, the eligible meeting/account configuration, whose consent is required, and the approved access and retention rules. Record the provider's supported automatic recording mechanism. **Pending client sign-off, approved consent, eligible accounts, provider recording capability, access and retention rules.**
- [ ] Link the Meet event to the correct session. Evaluate eligibility and current participant consent before automatic recording. Store consent evidence and session-level missing-consent, recording, ready or failure status for authorised staff. **Blocked by client sign-off and approved Meet recording mechanism.**
- [ ] Associate the provider result with the session. When using R2, reuse scoped storage operations and track file ID, object key, purpose, owner, client/session, type, size, checksum and retention date. Verify the upload before marking ready. **Blocked by recording approval and a provider completion contract.**
- [ ] Check record permission before issuing a short-lived download. Apply deletion/retention rules and handle failed or abandoned uploads. Give Agent 1 the source reference and Agent 2 the authorised status read. **Blocked by recording access and retention approval.**
- [ ] Exercise missing consent, an ineligible meeting, provider failure, duplicate completion, upload failure and denial of access by an unrelated caller. Record which cases were verified with the approved provider. **Provider recording scenarios await sign-off and approved provider access.**

## Meeting summaries · [#21](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/21)

Depends on staff operations (#17) and Aladin (#19). Recording (#20) is a dependency only when an approved recording supplies the transcript. Approved notes are an independent source.

- [ ] For an eligible session, resolve authorised notes or an authorised transcript. Where transcription is required, confirm the method and provider and route model transcription through Brainer. **The approved-notes fixture and scoped source port work independently. A production notes source, transcript eligibility, and any transcription provider approval are pending.**
- [x] Generate through Aladin and validate both key points and next steps. Attach the summary, source reference and inferenceId to the correct session and provide an authorised staff read. **`approved notes summaries retain source and inference and surface missing, incomplete, failed and corrected states`.**
- [x] Persist missing-source, incomplete-output and generation-failure states. Verify each remains distinguishable from a completed summary. Verify the staff read and User Context show the current authorised version after a correction. **`RUHMAYA mounts protected Aladin routes and User Context reads a corrected summary` and the approved-notes fixture.**

## Visitor assistant · [#22](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/22)

Depends on offerings (#8), enquiry (#10) and Aladin (#19). Public requests use approved RUHMAYA content and public catalogue data.

- [x] Provide a public endpoint that answers supported questions and returns the relevant offering or booking step. Use the current public catalogue for prices and service details. **`visitor answers use approved content and live prices, with enquiry fallback and no reflection inference` and the RUHMAYA host test. Release needs the approved question mapping and public destinations.**
- [x] Return the enquiry destination when approved material provides no answer. Keep guidance within RUHMAYA's approved scope and exclude diagnosis, automated counselling and private client history. **`visitor answers use approved content and live prices, with enquiry fallback and no reflection inference`. Approved answers are looked up using public content and catalogue data.**
- [x] Verify an approved answer, current offering reference and unsupported-question fallback. Check model-backed replies carry the inference reference. **The visitor fixture covers all three cases. Visitor replies use approved reference data directly. The client fixture verifies an inference reference for model-backed replies.**

## Client agent · [#23](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/23)

Depends on #18 and #19. Delivery requires the approved client sign-in and permissions model under #1.

- [x] Derive client identity from the authenticated caller. Request that client's permitted User Context and use Aladin to answer questions about appointments, programme sessions and agreed next steps. **`client agent filters model input and returns four current appointments to their owner`. Production client authentication and granted actions are pending approval.**
- [x] Verify a client with four linked sessions receives the correct permitted history. Verify that changing a supplied ID or asking about another client yields no private data. **`client agent filters model input and returns four current appointments to their owner`.**
- [x] Inspect the model input as well as the response in a fixture test. Staff-only notes and other clients' records must be excluded before inference. **`client agent filters model input and returns four current appointments to their owner`.**

## Admin agent · [#24](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/24)

Depends on staff booking operations (#17), User Context (#18) and Aladin (#19). Staff need accurate pre-session context and a way to request permitted scheduling changes.

- [x] Resolve the staff principal and permitted target session. Return relevant session details, linked history or a generated follow-up draft according to the request. **`staff context and drafts require assignment and scheduling returns the owning service outcome`.**
- [x] Dispatch an approved scheduling request to Agent 2's Booking operation under the caller's permissions. Report the actual booking outcome, including an unavailable slot or rejected action. **`staff context and drafts require assignment and scheduling returns the owning service outcome`. The Booking integration receives the original principal and operation ID.**
- [x] Verify an assigned instructor can retrieve permitted context, an unrelated instructor is denied, and a draft request sends no email. Confirm a successful schedule change appears in the staff booking read. **`staff context and drafts require assignment and scheduling returns the owning service outcome` verifies read-after-write against the Booking fixture.**

## Follow-ups, record updates and staff overrides · [#26](https://github.com/PRATIK-RAKTATE/ruhmaya/issues/26)

Depends on Email (#15), staff operations (#17) and Aladin (#19). Use the approved trigger, timing and rule version for each workflow. Booking reminders already scheduled by Email have one delivery owner.

- [x] Persist each trigger, rule version, target, action, state, result and related inference IDs. Give an action a stable identity across retries and propagate it to the owning service. **`follow-up workers deduplicate triggers and recover a recorded dispatch after restart`.**
- [ ] Route scheduling to Booking, messages to Email and permitted record updates to User Context. Use Brainer for generated content. Coordinate reminder ownership with Agent 2 to prevent a second send for the same event. **Booking confirmation events durably enqueue approved follow-up email rules. Email checks its delegated permissions and the live Booking revision and records a stable delivery reference. Automated scheduling and record updates still require their owning-service dispatch adapters. Production follow-up timing, wording, and recipients require approval.**
- [x] Provide authorised staff operations to pause or cancel pending actions. Recheck the live appointment and override immediately before execution and coordinate concurrent workers so one eligible action executes once. **`staff override and live cancellation prevent pending follow-up dispatch` and `cancelling while a follow-up prepares prevents its worker from entering dispatch`.**
- [x] Exercise a duplicate trigger, two workers, a restart after dispatch, a last-minute cancellation and a staff override. Verify one logical side effect, an accurate recorded outcome and a visible staff status. **The follow-up worker and staff override fixtures cover both workers, restart, last-minute cancellation, and one email side effect. Live owner and provider checks remain pending.**
- [x] Run `npm run check -w server` and `npm test -w server`. Give Agent 1 evidence for #27 covering permission-filtered inference, missing summary source, failed recording where approved, and a cancelled follow-up. Identify any pending provider or approval checks. **See the verification and integration notes below.**

## Integration and verification

- Configure `aladin` in the RUHMAYA host with the shared MongoDB connection, Brainer SDK, authenticated principals, and User Context. It exports the visitor, client and admin routers at `/api/public/aladin/visitor`, `/api/client/aladin/client` and `/api/owner/aladin/admin`. The owner router also provides session summary and follow-up reads and mutations. The configuration supplies the approved public question mapping, destinations, permissions, summary sources and inference capture policy.
- Use Booking's session lookup and scheduling operation with the original principal and the scheduling request's operation ID. `bookingSessionAccess` combines the Booking lookup with the host's permission decision for each Aladin feature. User Context consumes the summary and follow-up history sources through its field-level checks. Summary corrections use the latest version and retain the original inference and source references.
- Enable `aladin.runFollowUps` with approved `booking.confirmed` rules. Booking writes confirmation events with the appointment revision in its transaction. Aladin acknowledges each event after durable enqueue and deduplicates replay across rule versions. Supply `aladin.bookingFollowUpEmail` with a delegated principal and an approved renderer. Email validates the recipient, content, and live appointment revision and stores a delivery reference. Booking continues to schedule ordinary reminders.
- The Node suite uses synthetic notes, model outputs and owner services. The RUHMAYA host test covers route isolation, staff authentication and corrected summary reads. Provider usage parsing was checked against the OpenRouter documentation and fixtures for [generation metadata](https://openrouter.ai/docs/api/api-reference/generations/get-generation) and [audio transcription accounting](https://openrouter.ai/blog/tutorials/transcription-on-openrouter/).
- `npm run check -w server` and `npm test -w server` passed against a disposable local MongoDB replica set. The suite passed 73 tests with zero skips.
- For #27, the named fixtures cover permission-filtered inference, missing approved summary source and a cancelled follow-up. Recording failure cannot be included until the recording scope and provider mechanism are approved.

## Independent backend review — 4 December 2026

**Status: all three implementation findings resolved.** The release conditions below remain open.

- [x] **#26 · Connect a real trigger to the follow-up queue.** The mounted Booking and Aladin fixture begins with a verified payment and confirms that Booking publishes one durable event. Reprocessing it after a rule version change preserves the original action. A staff cancellation prevents delivery for that action, and another confirmed appointment produces one message through the Email service.
- [x] **#23 · Preserve approved client next steps through User Context.** Assigned staff publish selected indices for a specific summary version through `PUT /api/owner/aladin/sessions/:sessionId/summary/shared-next-steps`. An empty selection revokes sharing, and corrections require approval for the revised steps. The mounted client test verifies that only the approved step reaches the response and Brainer input. Staff summary text and the private step remain private.
- [x] **#23, #24 · Handle clients with more than 100 sessions.** Client requests can select a session and its programme or read bounded pages using `after` and `nextCursor`. Staff context prioritises the requested session and its programme before applying limits. The long-history route test verifies client pagination, all four programme sessions, and a staff draft for a target beyond 100 appointments.

Recording (#20) still requires client sign-off, consent and retention rules, and provider eligibility. Live capture, approved source material and provider behavior also remain unverified. Keep those release conditions distinct from the implementation fixes above.

The review checks used a disposable local MongoDB replica set and fixture providers. Production recording approvals and provider checks remain separate from this verification.
