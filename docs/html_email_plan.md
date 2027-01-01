# HTML emails

Status: built on branch `feature/html-emails`. Written 2027-01-01.

## Goal

Every RUHMAYA email has an HTML version in the homepage style that is easy to read on a phone and a computer. The plain-text version, subjects, recipients and sending stay as they were, except that the rejected-receipt email now gives the date as well as the time the slot is held until.

## Emails

| Email | Goes to | Sent today |
|---|---|---|
| Verification code | Client | Yes |
| Payment receipt received | Client | Yes |
| New session booking | Owner | Yes |
| Receipt rejected, action needed | Client | Yes |
| Session confirmed | Client and owner | Yes |
| Google Meet link | Client and owner | Yes, when the link was not ready at confirmation |
| 24-hour reminder, with preparation steps | Client | Yes |
| 2-hour reminder, with the session flow | Client | Yes |
| Session will not take place | Client and owner | Yes, when the owner cancels |
| Session has moved | Client and owner | No, rescheduling is off |
| Form and enquiry notices, follow-ups | – | No. They have no wording in the code yet, so there is nothing to design. |

## Design

- **Look:** navy bar with a gold line, logo on white, navy serif heading with its last words in gold italics, details in a cream card, navy buttons.
- **Size:** body text is 19px, about 20% above the usual 16px. Headings are 34px, or 28px on a phone.
- **Fonts:** Georgia and Arial. Web fonts do not load in most mail apps.
- **Wording:** unchanged, apart from that date. The HTML adds short labels (Session, Format, Date and time) and button names.
- **2-hour reminder:** the HTML shows the session details and the Meet button before the long session flow. The plain text keeps its order.
- **Dark mode:** the email asks for light colours. The logo has its own white background, so it stays readable in apps that darken the email anyway.

## How it works

- `server/src/booking/email-layout.ts` holds the one shared layout. Each email lists its content once, and both the text and the HTML are made from that list.
- Every value is escaped. Only web, mail and phone addresses become links.
- Gmail sending is unchanged: it already sent a text part and an HTML part together.
- Emails already waiting in the outbox when the new build starts are sent as they were written. Their ids do not depend on the content, so none is sent twice.

## Logo

The logo is a 13 KB image at `/_ruhmaya/assets/email/ruhmaya-logo-v1.png` on `RUHMAYA_ORIGIN`. The server already serves that folder publicly.

- It is in `client/public`, so its name does not change between builds. The website's own logo gets a new name when its file changes, which would break the image in old emails.
- Attaching the logo to each email was the alternative. It makes every email larger, can show up as an attachment, and needs changes to the sending code.
- **Never edit or delete this file.** For a new logo, add `ruhmaya-logo-v2.png` and change `emailLogoPath`.
- When a mail app blocks images, the name RUHMAYA shows in its place.

## Checks

- Tests compare the plain text of the booking and payment emails with `docs/stage1-agent2-email-copy.md`, and the verification text with a fixed copy.
- Hostile names, addresses, reasons and links cannot add markup.
- After deploying, send one test booking to a Gmail and an Outlook address. The code cannot test how real mail apps show the emails.

## Rollback

Deploy the previous build. No data changes are involved. Emails already sent in the new style lose only their logo image and show the name instead.
