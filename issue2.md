# Agent 2 — Keep appointment selections through client sign-in

A signed-out visitor can choose appointment times, including all four sessions of a programme, before following “Sign in to continue”. On return, the picker starts empty and the visitor has to find those times again.

## Evidence and reproduction

In [BookPage.tsx](client/src/modules/booking/BookPage.tsx), the selected slots live in the local state of `PurchasePicker`. The sign-in return path contains only the service ID. A full-page redirect discards the component, and the picker also remounts when its identity key changes.

On a fixture deployment with browser sign-in enabled, open a bookable service while signed out, select a time and follow the sign-in link. Return to the booking page and inspect the selection count. Repeat with four times on an enabled programme.

## Acceptance

- Restore the intended service and still-available selections on return from sign-in. Recheck availability before presenting restored choices as valid.
- If one selected appointment became unavailable during sign-in, explain which choice needs replacing and retain the others.
- A fresh booking or a different client using the same browser must start with their own choices. Limit any handoff data to the service and selected times, and clear it once consumed.
- Verify the one-session and four-session journeys through the browser sign-in redirect. Returning from sign-in alone must never submit a purchase.
