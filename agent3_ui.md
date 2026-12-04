# Agent 3 UI — Reflection, assistants, private chat and session tools

Own the interactive Reflection Room, visitor and client assistants, client–instructor messages, and the instructor's Aladin session tools. Build feature modules that Agent 1 can mount in the shared React shell and Agent 2 can link to from a booking. Check each item after verifying it and record the route, test or remaining dependency.

## Start with @reference_ui

- [x] Read [the reference guide](reference_ui/combined/README.md) and open [the combined preview](reference_ui/combined/index.html). Inspect the step transitions, disclosure behavior, keyboard focus and reduced-motion treatment in [honter.css](reference_ui/combined/honter.css) and [honter.js](reference_ui/combined/honter.js). Compare desktop, tablet and phone at 1440, 1000 and 390 px.
  Opened the local preview in Chromium at all three widths. Step columns measured 560, 400 and 350 px. Enter and Space opened the disclosures, focus had a visible outline and reduced motion disabled smooth scrolling.
- [x] For reflection, use the reference's spacing and one clear primary action to give each prompt room. For session work, use compact disclosures for source, status and next steps. Build the React interactions with Agent 1's RUHMAYA tokens, accessible controls and Inter typography. Draw the content from RUHMAYA's approved materials.
  Compared the Reflection Room at all three widths. The feature CSS uses the shell’s `--rm-*` tokens and Inter. The journey copy comes from section 13.
- [x] Export a reflection route, an enquiry/booking-compatible visitor assistant, a client assistant, a thread view and staff session tools. Agent 1 owns navigation, identity and the request helper. Agent 2 provides the selected session ID and refreshes booking state after an Aladin scheduling command. Keep a private human conversation and an assistant interaction visibly distinct.
  The shell loads `client/src/modules/aladin/routes.tsx`. Booking supplies session IDs through its session-tools links. The client and staff guards use the shared signed-in session.

## Reflection Room · issue #6

This eight-stage journey is interactive and deliberately local. Its private writing is the one flow in this assignment with zero API integration. Use the complete approved introduction, prompts, choices, guidance and closing in [the original content, section 13](docs/old_website.md).

- [x] At `/reflect`, begin with “I AM READY TO REFLECT”. Present the eight stages in order: Arrive as you are, Listen within, Understand yourself with kindness, Return to your own voice, The mirror moment, Write what you need to hear, Choose one small step, Close with gratitude.
  Browser-verified all eight headings in order, starting with the approved entry action.
- [x] Include the three opening prompts and six unscored emotional choices. Support skipping every answer, optional mirror practice and optional writing. Explain beside writing fields that entries clear on refresh or close. Move keyboard focus to the new stage heading and respect reduced motion.
  Browser-verified the three fields, six choices, all-skipped completion, heading focus after each advance and reduced motion.
- [x] Keep answers in component memory and discard them on exit. Verify skipping to completion, reload/reset and leaving/reopening the route. Inspect the browser network and storage while typing: reflection answers must never enter URLs, storage, telemetry, intake, chat, AI calls, uploads or camera flows.
  Browser checks at all three widths confirmed empty fields after refresh and navigation, no API requests while typing, and no reflection text in the URL, cookies or browser storage.

## Assistants · issues #19, #22–#24

| Audience | API request | Interaction |
|---|---|---|
| Visitor | `POST /api/public/aladin/visitor` with `{question}` | Show the approved answer, offering and actual destination when returned. An enquiry result links to Agent 1's enquiry flow. |
| Client | `POST /api/client/aladin/client` with `{topic,sessionId?,after?}` | Offer the supported topics `appointments`, `programme`, `next_steps`. Render returned appointment facts and `nextCursor` pagination. |
| Assigned instructor or owner | `POST /api/owner/aladin/admin` with `{kind,sessionId}` for `context` or `draft` | Show the relevant pre-session context or a draft with subject/body. Label a draft clearly. |
| Staff scheduling | Same admin endpoint with `{kind:"schedule",sessionId,operationId,change}` | Confirm the change before submitting. Use `{kind:"reschedule",start}` or `{kind:"cancel"}`, then display the returned outcome and refresh Booking. |

- [x] Accept visitor questions up to the API limit of 500 characters. Handle unsupported questions through the returned enquiry destination. Coordinate the deployed destination mapping with Agents 1 and 2. Keep the public assistant scoped to approved service and booking information.
  Synthetic API returned the Clarity answer and `/book/clarity`, then `/enquiry` for an unsupported question. The form caps questions at 500 characters.
- [x] Make client topics actionable controls. Support empty history, four appointments in one programme, an empty next-step list and additional pages. Clear old answers when switching identities or sessions. Access uses the configured client session; omit client-supplied identity from the body.
  Synthetic browser checks covered a four-session programme, no shared next steps, the 20 + 5 appointment pages and a session-scoped result. Changing context cleared the previous answer.
- [x] Show pending, unavailable and rejected responses. Retain inference IDs when returned for troubleshooting. Avoid sensitive payloads in logs. Render returned text safely. Distinguish staff previewing a draft from sending any communication. For a repeated scheduling request, reuse its operation ID.
  Chromium confirmed an unsent staff draft, a rejected slot, booking refresh and a retry after the response was lost. Each new scheduling confirmation has its own operation ID. Returned inference IDs are visible in results and errors.

## Private human messaging · issue #25

Use `B = /api/client/clients/:clientId` for clients and `B = /api/owner/clients/:clientId` for the assigned instructor. Get authorised client context from Agent 1's history or approved identity integration. The chat API enforces membership even for staff.

- [x] Open the current thread with `GET B/chat` and read `GET B/chat/:threadId/messages?before=…`. Use `nextCursor` for older messages, prepend pages in chronological order, and deduplicate by `messageId`. Keep the reader's position when loading older history.
  Loading the older page grew the synthetic thread from 50 to 53 messages without shifting the reader’s position. Both routes verify that the resolved thread matches the URL before loading messages.
- [x] Send `POST B/chat/:threadId/messages` with `{requestId,text}`. Generate a UUID per logical message and reuse it with the original text on retry. Show sending, accepted and failed distinctly. Preserve the draft on failure and reconcile the acknowledgement with refreshed history.
  Simulated a lost acknowledgement after a real accepted POST. The retry preserved the text and UUID and rendered exactly one message.
- [x] Use refresh or bounded polling for the visible thread. Clean up on navigation or logout. If permissions or assignment change, clear messages, resolve the current thread again and avoid sending an old draft to a new instructor. Verify another client's thread is inaccessible.
  The conversation revalidates its assignment on refresh, before sending and on Agent 1’s client-scoped event. The browser verified that a reassignment clears the affected draft and preserves the other client’s draft and history. The server enforces thread membership.

## Staff summaries, sharing and follow-ups · issues #20, #21, #26

For the table, `S = /api/owner/aladin/sessions/:sessionId`. Link to these tools from Agent 2's appointment detail and Agent 1's permitted history.

| Task | Contract |
|---|---|
| Read or generate a summary | `GET S/summary`, `POST S/summary`. Generation resolves the approved source on the server. |
| Correct the current version | `PATCH S/summary` with `{expectedVersion,summary:{keyPoints,nextSteps}}` |
| Share selected next steps | `PUT S/summary/shared-next-steps` with `{expectedVersion,indices}` using positions in the displayed version |
| Inspect follow-ups | `GET S/follow-ups` and `GET S/follow-ups/:id` |
| Pause, cancel or resume | `PATCH S/follow-ups/:id` with `{expectedRevision,state}`; resume uses `pending` |

- [x] Handle a missing summary, missing source, generating, incomplete output, generation failure and completed status. If the response includes an earlier completed version, distinguish its content from the latest attempt. Use source and inference references supplied by the server.
  The browser generated and displayed a completed summary. The server summary tests covered missing source, incomplete or failed generation, source references and earlier completed content.
- [x] Support deliberate correction and sharing. Send the current version, handle a stale version by refetching, and reconfirm selections against the latest text. Distinguish staff-only key points from next steps explicitly released to the client. Verify client history after publishing and after correcting a summary.
  Verified the selected step in client history and the client assistant after sharing, then verified it disappeared from client history after correction. On version conflict the editor discards its selections and reloads the current summary.
- [x] Show workflow state, action, result and available timing. Allow eligible staff overrides using the record revision. Refetch on conflict or after a mutation; do not claim an in-flight action was prevented until the server confirms. Exercise paused, resumed, cancelled, failed and completed examples.
  Browser-verified pause, resume and cancellation, plus failed and completed states. A competing revision update caused a conflict and refreshed the visible state.
- [x] For recording, show only the authorised status/reference if supplied by history or booking. Recording controls, consent capture and signed download playback depend on #20 approval and a concrete API. Track that dependency separately. Keep private storage keys, tokens and provider credentials out of client code.
  History displays the authorised recording status and reference when supplied. Recording capture, consent and signed playback remain tracked below.

## Acceptance and handoff · issue #27

- [x] Walk through a known visitor answer and an enquiry fallback, a client programme and shared next step, an instructor draft and rejected schedule change, a message retry and an override conflict. Use the configured API with synthetic records. Keep fixtures confined to tests.
  Completed the synthetic browser walkthrough with the real application APIs. A temporary test harness injected a lost response for retry verification.
- [x] Check phone layout with the keyboard open, keyboard-only disclosure and thread navigation, announced send errors, route changes during loading and reduced motion. Run `npm run check -w client` and `npm run build -w client`.
  Verified at 390 px with a shortened 480 px viewport and focused text fields to simulate the space available with the keyboard open. Keyboard disclosure and thread navigation, announced send errors, navigation during a private lookup and reduced motion passed. See the checks below.
- [x] Give Agent 1 route exports and approved destinations; give Agent 2 the staff session tools link and booking-refresh contract. Record which flows were verified and which integrations await approval. See [Aladin routes](server/src/aladin/http.ts), [assistant responses](server/src/aladin/assistants.ts), [summary behavior](server/src/aladin/summaries.ts) and [chat service](server/src/ruhmaya/chat.ts).
  The shell and booking links use the routes and contracts below. Direct loads, refreshes, sign-out and protected client routes were exercised against the built application.

### Routes and checks

| Surface | Browser route or integration |
|---|---|
| Reflection Room | `/reflect` |
| Visitor assistant | `/assistant`. Embed `VisitorAssistant` from `client/src/modules/aladin` on enquiry or booking screens. |
| Client assistant | `/client/assistant`. Pass `?sessionId=…` to scope the topics to an appointment or its programme. |
| Private messages | `/client/clients/:clientId/chat/:threadId` and `/owner/clients/:clientId/chat/:threadId`. Link from permitted history. The thread view requires the URL’s thread ID to match the authorised assignment. For a stale link, the current conversation is available through an explicit link when authorised. |
| Staff session tools | `/owner/sessions/:sessionId`. Booking uses `paths.sessionTools(sessionId)`. The route calls Booking’s `invalidateBookingReads()` after a returned scheduling outcome. Embedders supply `onBookingRefresh(sessionId)`. |

- `npm run check -w client` and `npm run build -w client` passed.
- The Aladin and RUHMAYA server suite passed 17 tests. Two MongoDB-backed tests skipped in the synthetic run.
- Chromium exercised the development app and the built app served by the RUHMAYA host with a synthetic deployment. The built app passed direct loads and refreshes for Reflection, staff session tools and private chat. The browser also exercised the staff sign-out guard, history-to-thread link, client pagination and client identity check.

### Deployment dependencies

- The deployment owns the approved public content and destination mapping. This browser walkthrough used `/enquiry` and `/book/clarity`; use `/services` for an offering without online booking. The assistant follows the local path actually returned by the API. Production content, client sign-in and appointment operations require the deployment’s configured integrations.
- Issue #20 still requires approval and an API for recording capture, consent and signed playback.
- The mobile walkthrough used Chromium viewport emulation. A native on-screen keyboard was outside this run.

## Independent UI review and rework — 4 December 2026

**Changes requested.** The client typecheck and both production builds passed. Chromium confirmed the Reflection Room clears writing on reload. The following cases were reproduced against the built app with synthetic API responses.

- [x] **High · #24 — Use a fresh operation ID for each new scheduling intent.** The staff tool cached IDs by change payload for the lifetime of the mounted session. Confirming moves to time A, then B, then A produced only two distinct IDs. Booking replays its saved result for the last request, so the UI can say “Applied” while the appointment remains at B. Keep the ID across an uncertain transport retry of one intent. Retire it after a definitive outcome and use a fresh ID for the next deliberate change. Verify three distinct IDs and final stored time A, plus one repeated ID when an acknowledgement is lost. [Staff scheduling](client/src/modules/aladin/StaffSessionTools.tsx) · [Booking change receipts](server/src/booking/booking.ts)
  **Browser evidence.** A → B → A produced three distinct IDs and the Booking service stored A. Dropping the response after a fourth change applied to Booking and then retrying reused the same ID and payload.
- [x] **High · #25 — Bind a chat link to the intended conversation.** Both chat routes discarded the URL's thread ID. Opening an old link loaded the newly assigned instructor's history and enabled the composer under the old URL. This can direct a message to an unintended recipient even though the API authorises the current thread. Pass the requested thread ID into the view, compare it with the resolved assignment, and show that the old conversation has closed. Offer an explicit link to the current conversation before enabling its composer. Verify a stale bookmark and a reassignment while composing. [Chat routes](client/src/modules/aladin/routes.tsx) · [Thread resolution](client/src/modules/aladin/PrivateThread.tsx)
  **Browser evidence.** The client’s stale bookmark and the stale staff link displayed the closed conversation with an explicit link when the current thread was authorised. Neither stale page requested messages or displayed a composer. Reassigning without a notification and clicking Send caused a preflight check with no message POST.
- [x] **#25 — Preserve unrelated drafts.** The thread component previously remounted on every assignment broadcast. A synthetic broadcast erased a draft even when the active client, thread and instructor were unchanged. Consume Agent 1's client-scoped assignment event and reset only when the relevant assignment changes. Verify unrelated-client drafts survive, and that a real reassignment clears the affected draft and prevents sending it to the new instructor. [Thread subscriber](client/src/modules/aladin/PrivateThread.tsx) · [Agent 1 handoff](agent1_ui.md)
  **Browser evidence.** Saving A’s reassignment in the owner tab refreshed A’s conversation and cleared its draft. B’s tab retained its message history and draft and made no chat request. A notification for an unchanged assignment also preserved the draft.

Client type-check and both production builds passed after rework. Chromium exercised the built app using synthetic records, the RUHMAYA chat endpoints and Booking’s reschedule and receipt logic. The focused server suite passed 31 tests and skipped four database-dependent tests. Recording approval and native mobile keyboard testing remain separate from these findings.
