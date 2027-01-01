# Owner notifications with sound

Status: built 2027-01-01. Setup is in [Backend operations](backend-operations.md#owner-notifications). A test push was checked in Chrome on Linux. Firefox, Android, macOS, iPhone and iPad still need checking on real devices.

Code references are to `main` at `228c6e4`. Line numbers will move.

## Summary

After signing in, the owner sees a **Turn on notifications** button. Once they tap it and allow notifications, that phone or computer gets a notification when:

1. a client submits an onboarding form or an enquiry
2. a client uploads a payment receipt, which is then waiting for the owner's check
3. a payment is approved or rejected
4. a booking is confirmed, or can't be confirmed after approval
5. a reminder email goes out to a client

The same notifications also appear in a **bell** in the owner header, with an unread count, a list and "mark as read". The bell works even if the owner never allows phone notifications.

What to expect from sound and phones:

- **The phone or computer chooses the notification sound.** No browser lets a website play its own sound when the site is closed. The owner can change or mute the sound in the device's settings.
- **RUHMAYA's own chime plays only while an owner page is open and visible**, and only after the owner has clicked something on it.
- **On iPhone and iPad, the site must first be added to the Home Screen** and opened from there (iOS or iPadOS 16.4 or later). On Android and computers, the browser is enough.
- **A computer gets notifications only while its browser is running.** An Android phone gets them with the browser closed.

Emails stay as they are. Notifications are an addition, not a replacement.

## Events

| # | What happens | Notification text | Opens | Push |
|---|---|---|---|---|
| 1a | Client submits an onboarding form | **New onboarding form** · Clarity | `/owner/intakes/<id>` | Yes |
| 1b | Visitor sends an enquiry | **New enquiry** · Open to read it | `/owner/enquiries/<id>` | Yes |
| 2 | Client uploads a receipt | **Receipt to check** · RUH0012 · 6 Jan, 12:00 pm | `/owner/bookings/RUH0012` | Yes |
| 3a | Owner approves it | **Payment approved** · RUH0012 | same booking | List only (decision 1) |
| 3b | Owner rejects it | **Payment rejected** · RUH0012 | same booking | List only (decision 1) |
| 4a | Booking is confirmed | **Booking confirmed** · RUH0012 · 6 Jan, 12:00 pm | same booking | Yes |
| 4b | Payment approved, but the slot is no longer available | **Booking needs attention** · RUH0012 · The slot is not available | same booking | Yes |
| 5a | Reminder email is sent | **Reminder sent** · RUH0012 · Session 6 Jan, 12:00 pm | same booking | Yes (decision 2) |
| 5b | Reminder email fails after every retry | **Reminder email failed** · RUH0012 | same booking | Yes |

Notes:

- **"Client paid" and "receipt to check" are one event.** Payment is by UPI, so the site learns of it only when the receipt arrives. Two notifications for one upload would be noise.
- **Enquiries are included.** They use the same storage and owner pages as onboarding forms.
- **4b is an addition.** Today the booking is only flagged, and nobody is told that a paying client has no slot.
- **Sound:** every push uses the device's notification sound. List-only entries play the chime if an owner page is open.

## What browsers allow

Checked on 2027-01-01.

| Question | Answer | Source |
|---|---|---|
| Where does Web Push work? | Chrome, Edge and Firefox on desktop and Android. Safari 16 on macOS 13 or later. iPhone and iPad from 16.4, only for a web app saved to the Home Screen. | [MDN compatibility data](https://github.com/mdn/browser-compat-data/blob/main/api/PushManager.json), [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers) |
| Can the site ask for permission by itself after sign-in? | No. Firefox and iPhone require a tap or click, and MDN advises it everywhere. | [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Notification/requestPermission_static) |
| Does iPhone need anything else? | A web app manifest with a non-default `display`, such as `standalone`. | [MDN compatibility data](https://github.com/mdn/browser-compat-data/blob/main/api/Notification.json) |
| Can a push play our own sound? | No. The standard offers only `silent`. Otherwise the sound is "left to platform conventions". A `sound` option was proposed, but no browser supports it. | [Notifications standard](https://notifications.spec.whatwg.org/), [web.dev](https://web.dev/articles/push-notifications-display-a-notification) |
| Can an open page play our own sound? | Yes, normally once the user has clicked or tapped on the site. Before that, browsers usually block it. | [Chrome](https://developer.chrome.com/blog/autoplay), [MDN](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay) |
| Does push arrive when the browser is closed? | On Android, yes. On a computer, only if the browser is still running, with or without a window. | [web.dev](https://web.dev/articles/push-notifications-faq) |
| Can we send a push without showing it? | No. Safari removes the site's permission if a push doesn't show a notification immediately. | [Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers) |

Silent mode, Do Not Disturb, Focus and the site's own notification settings on the device can all mute the sound. The site can't detect or override that.

## Permission flow

Browsers need a click, so the site shows its own banner first. The browser's permission box opens from that button.

| State on this device | What the owner sees |
|---|---|
| Not asked yet | Banner on the first owner page after sign-in: "Get a notification when a client books or pays." **Turn on notifications** / **Not now** |
| Chose "Not now" | Banner hidden on this device for 7 days. **Turn on notifications** stays in the bell panel. |
| Closed the browser's box without choosing | Same as "Not asked yet". The browser may limit repeat requests. |
| Allowed | "Notifications are on for this device", with **Send a test** and **Turn off** |
| Blocked | "Notifications are blocked for this site. Allow them in your browser's site settings, then reload." The site can't ask again. |
| iPhone or iPad, in a Safari tab | "Tap Share, then Add to Home Screen. Open RUHMAYA from the new icon and sign in there." |
| Browser without push, or push not configured on the server | The bell works. There is no banner. |

- **Each device is separate.** The owner turns notifications on once per phone or computer.
- **Session expiry keeps notifications on.** Staff sessions last 8 hours (`server/src/ruhmaya/staff.ts:14`). Stopping then would miss everything overnight. Tapping a notification after expiry opens sign-in, which returns to the right page (`client/src/app/App.tsx:65-75`).
- **Signing out turns them off on that device.** Before the sign-out request (`client/src/modules/ruhmaya/session.tsx:138-142`), the page removes the device on the server and unsubscribes the browser. If the server call fails, sign-out still goes ahead. The dead subscription is removed when the next push to it is refused.
- **Changing the owner's password turns off every device** until the owner signs in again and opens an owner page there.

## Design

Everything lives in the existing server and database. There is no notification company and no second worker.

```
event ──(same transaction)──> notification + one push job per device
                                   │                  │
                     bell reads the list      booking worker sends the job
```

### Why the booking store

- Four of the five events are already saved inside a booking transaction. Those transactions run one at a time and cover every booking collection (`server/src/booking/store.ts:130-135`, `:156-158`).
- The booking worker already polls every 5 seconds, can be woken early, and runs its parts in order (`server/src/booking/index.ts:39-76`).
- Onboarding forms and enquiries use a different store, `Records`. It saves one record at a time and has no transactions (`server/src/ruhmaya/records.ts:56-82`), so they need the extra step described below.

### Where each event is recorded

| Event | Recorded inside | Identity, so it can't repeat |
|---|---|---|
| Receipt to check | `submitReceipt` transaction, beside the owner's email (`server/src/booking/payments.ts:182-210`) | payment attempt |
| Approved / rejected | `reviewReceipt` transaction (`payments.ts:299-304`) | payment attempt + decision |
| Booking confirmed | confirm transaction, once per booking and not per session (`server/src/booking/booking.ts:718-732`) | booking |
| Needs attention | the transaction that flags `slot_unavailable` (`booking.ts:633-651`) | booking + payment attempt |
| Reminder sent / failed | the transaction that saves the send result, when `booking.kind` is `reminder` (`server/src/booking/email.ts:366-383`) | email record |

The identity is hashed into the record's `_id`, the same way emails do it (`email.ts:241-242`). If the record exists, nothing is written. A receipt replaced before review therefore notifies once, and a new attempt after a rejection notifies again.

"Reminder sent" means that Gmail accepted the email. It doesn't prove the client received it. Reminders go only to the client (`email.ts:198-199`), 24 hours and 2 hours before each session.

**Forms and enquiries.** Each is saved with one insert (`server/src/ruhmaya/submissions.ts:233`, `:278`). To lose nothing without a transaction:

1. Save the submission with `noticePending: true` in that same insert.
2. Record the notification, with an identity taken from the submission id.
3. Set `noticePending` to `false`.

If the server stops between steps, a sweep at startup and every 5 minutes repeats steps 2 and 3 for anything still pending. The identity makes the repeat harmless. Older submissions don't have the field, so going live doesn't notify about them. Remove the field in `view()` (`submissions.ts:357-361`) so that the API doesn't return it.

`Submissions` gets the recorder from a booking feature hook, like the existing `email` hook (`server/src/ruhmaya/app.ts:251-256`).

### Data

Three new collections in the booking store. Nothing existing changes, apart from the `noticePending` field on new submissions.

| Collection | Fields | Kept |
|---|---|---|
| `notifications` | `_id`, `kind`, `title`, `body`, `path`, `createdAt`, `readBy` (staff ids) | 90 days |
| `pushDevices` | `_id` (hash of the endpoint), `accountId`, `credentialVersion`, `endpoint`, `keys`, `createdAt`, `seenAt` | until turned off, refused, or unseen for 90 days |
| `pushJobs` | `_id` (hash of notification + device), `status`, `dueAt`, `lease`, `attempts`, `failure` | 7 days |

- **Expiry** uses a date field and a TTL index, as `receiptUploads` does (`store.ts:107`).
- **Indexes:** `notifications` by `createdAt`, `pushDevices` by `accountId`, `pushJobs` by `status` + `dueAt`.
- **`credentialVersion`** is the same value sessions use (`staff.ts:97`, `:109`). It lets the worker skip devices registered before a password change.
- **Limit:** 10 devices per owner. Registering another removes the one unseen for longest.

### API

Mounted in the existing staff booking router, which already has the private-response and same-origin checks (`app.ts:424-426`).

| Request under `/api/booking/staff` | Purpose |
|---|---|
| `GET /notifications?before=` | Newest 30, unread count (shown as "99+" above 99), next page |
| `POST /notifications/read` | Mark the given ids, or everything up to a given notification, as read |
| `GET /notifications/push` | The public key, or `null` when push is not configured |
| `PUT /notifications/devices` | Register or refresh this device |
| `DELETE /notifications/devices` | Turn off this device |
| `POST /notifications/test` | Queue a test push to this device |

**Every handler must check for the owner.** Despite its name, `ownerApiAccess` lets instructors through (`app.ts:281-289`). Add a `staff:notifications` action to the owner-only group (`server/src/booking/ruhmaya.ts:64-65`) and require it in each handler. `DELETE` and `test` act only on the caller's own devices.

### Sending

Use the [`web-push`](https://github.com/web-push-libs/web-push) package, which handles the message encryption and sender signature. Version 4.0.0 (MPL-2.0, Node 16 or later) was published on 2026-11-06. The separate type package is still at 3.6.4, so check it against version 4 or declare the one function used.

Add a `notifications` part to the worker, after `booking` and before `calendar`, so that a slow email doesn't delay a push. Follow the email pattern (`email.ts:326-384`):

1. Take the job in a short transaction with a 1-minute lease.
2. Check that the device's account still exists, is still an owner, and has the same `credentialVersion`. If not, delete the device.
3. Send outside the transaction with a 10-second timeout, `urgency: high` and a 12-hour lifetime. After 12 hours the push service drops it, and the bell still has it.
4. Save the result only if this process still holds the lease.

| Push service answers | Action |
|---|---|
| 2xx | Done |
| 404 or 410 | The subscription has ended. Delete the device and its waiting jobs. |
| 429, 5xx or no answer | Retry after 1, 2 and 3 minutes, or later if the service says so. Stop after 4 attempts. |
| Other 4xx | Stop, and log the status code without the endpoint. It usually means a wrong key or a bad request. |

A retry can deliver the same push twice if the first answer was lost. Each push carries its notification id as the `tag`, so the second copy replaces the first instead of adding another.

**Endpoint check.** The server sends requests to a URL supplied by the browser. Accept only `https` URLs on the known push hosts (Google, Mozilla, Microsoft and Apple), so that the endpoint can't point the server at an internal address. Apple documents `*.push.apple.com`. Confirm the other host names from real subscriptions in step 4.

### Service worker and manifest

Push needs a small script that the browser runs in the background, called a service worker.

- **File:** `client/public/owner-sw.js`, plain JavaScript. It handles `push` and `notificationclick` only. It has no `fetch` handler, so it can't serve old pages or affect clients.
- **Address:** `/owner-sw.js`. Only `/_ruhmaya/assets` is served as static files today (`app.ts:452-454`), with a one-year cache. A service worker there would be limited to that folder and hard to update. Add one route, before the final catch-all (`app.ts:462`), that serves it from the site root with `Cache-Control: no-cache`.
- **Registered only on owner pages**, after the owner taps the button.
- **Manifest:** `/owner.webmanifest` with `display: standalone`, `start_url: /staff`, and 192 px and 512 px PNG icons, which need to be made. Owner pages add the manifest link, so a client who saves the site doesn't get the staff app.
- **Security header:** no change. `default-src 'self'` (`app.ts:457`) already allows a same-site worker, manifest, sound file and API calls.
- **On tap:** bring an open owner page to the front and ask it to go to the booking. Otherwise open a new window. Accept only paths that start with `/owner/`.

### Bell and chime

- The bell sits in the staff header actions (`client/src/app/App.tsx:210-216`), for owners only.
- Despite its name, `useBookingRefresh` doesn't poll. It refreshes after a change on the same page or when the browser restores a page (`client/src/modules/booking/support.ts:25-41`). The bell needs its own check: every 30 seconds while the page is visible, and immediately when the page becomes visible or a push arrives.
- The chime is one short file in the client assets. It plays when a check finds something new **and this device has no active push**. Devices with push already make their own sound, so this avoids two sounds for one event.
- If the browser blocks the chime, the count still updates.
- The panel has a chime on/off switch, saved on the device. The unread count is also announced to screen readers, and the panel works by keyboard.

## Privacy and access

- **Owner only.** Instructors see only their assigned clients, and these events cover everyone. Instructor notifications would need their own filtering.
- **Nothing that identifies a client on the lock screen.** The text has the event, booking number and session time. It never includes a name, email, amount, payment reference, answers, enquiry text or Meet link.
- **Push services can't read the text.** It is encrypted for the device ([RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)). They can still see that a message was sent, and when.
- **Logs** never contain endpoints, device keys or notification text.

## Environment variables

| Variable | Secret | Value |
|---|---|---|
| `RUHMAYA_PUSH_PUBLIC_KEY` | No | Public half of the key pair |
| `RUHMAYA_PUSH_PRIVATE_KEY` | **Yes** | Private half of the key pair |

- Generate the pair once with `npx web-push generate-vapid-keys`. Set both on the server, beside the other secrets.
- Setting only one stops startup with a clear message, like the Calendar values (`server/src/booking/calendar-config.ts:31`). With neither, the bell works and push is off.
- The sender contact that push services may ask for is `RUHMAYA_ORIGIN`. [RFC 8292](https://www.rfc-editor.org/rfc/rfc8292) accepts an `https` address, so no email address is shared.
- **Don't change the keys later.** Every device would have to be turned on again.

## Build steps

| # | Step | Done when |
|---|---|---|
| 1 | Add the `notifications` collection and recorder. Record the booking, payment and reminder events. | Each event gives exactly one notification. Repeated requests and worker retries add none. If the transaction fails, there is none. |
| 2 | Add `noticePending` and its sweep for forms and enquiries. | Stopping the server between saving and recording still gives one notification after restart. Old submissions give none. |
| 3 | Add the list and read API, the bell, the panel and the chime. | The owner sees a new event within 30 seconds without reloading, and read state carries over to another device. An instructor gets 403. **This can go live on its own.** |
| 4 | Add keys, device registration, push jobs and the worker part. | A test push reaches desktop Chrome and Firefox. A refused device is removed. A failed send retries and stops after 4 attempts. |
| 5 | Add the service worker, manifest, icons, permission banner and sign-out cleanup. | Every row of the permission table behaves as written. Tapping a notification opens the right booking, including after the session has expired. |
| 6 | Check on real devices, then update `.env.example`, `docs/stage1_runbook.md` and `docs/backend-operations.md`. | The device list below passes. |

## Tests

**Automated**

- **Recording:** one notification per event, including a replaced receipt, a second attempt, a four-session package and two workers running together. Run these on MongoDB as well as in memory.
- **Sending:** each answer in the table above, lost leases, a removed account, a changed password and several devices, using a fake push service.
- **Access:** instructors, clients and signed-out visitors are refused on every route. One owner can't remove or test another owner's device. Endpoints on other hosts are refused.
- **Privacy:** no notification text contains the client's email, amount, payment reference or answers.
- **Browser:** banner states, bell count, mark as read, keyboard use, and sign-out removing the device.

**By hand, on real devices**

- Android Chrome with the browser closed and the phone locked
- iPhone from the Home Screen icon, locked, and in a normal Safari tab, which should show the instructions
- Windows or Mac Chrome with the window closed but the browser running
- Sound on each, then again with the phone on silent

## Going live and going back

1. Back up the database.
2. Set the two keys on the server.
3. Deploy and restart the usual way. The new collections and indexes are created at startup.
4. The server must be able to reach the push services over `https`.
5. Sign in as the owner, turn notifications on, and use **Send a test** on each device.

**To turn push off:** remove both keys and restart. The bell keeps working.

**To go back to the old build:** deploy it. It ignores the new collections, and no pushes are sent. Booking, payment and reminder events from that period are not added later. Forms saved just before the change may still be pending, and are added when the new build returns.

## Not included

- Notifications for clients or instructors
- SMS, WhatsApp or a phone app from an app store
- A choice of sound for closed-site notifications, which browsers don't allow
- Settings to switch individual events on or off
- Cancellations, which only the owner can make
- Changes to any email

## Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| 1 | Should approving or rejecting a payment also send a push? | **List only.** The owner has just clicked the button, and "Booking confirmed" normally follows within seconds. If someone else also checks payments, turn the push on. |
| 2 | Should every reminder email send a push? | **Yes, as requested, and review after two weeks.** Each session normally has two reminders, so this will be the most frequent notification. Failed reminders should always push. |
| 3 | What may the lock screen show? | **Booking number and time only.** Anyone holding the phone can read it. Names or emails would identify someone as a client. |
| 4 | Does the owner use an iPhone or Android? | No choice to make, but it decides the setup. An iPhone needs the Home Screen step and a real-device check before promising it works. |

## Still to confirm while building

- The push host names for Google, Mozilla and Microsoft
- That iPhone picks up a manifest link added by the page. If it doesn't, the server must put the link in the HTML of owner pages.
- Whether the owner has to sign in again inside the iPhone Home Screen app. The instructions assume they do.
- `web-push` 4.0.0 with its older type package
