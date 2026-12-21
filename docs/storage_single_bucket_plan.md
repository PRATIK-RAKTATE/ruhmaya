# Single R2 bucket for all application files

Status: plan, not yet built. Written 2026-12-21.

## Goal

Store every application file in one private Cloudflare R2 bucket, in one folder per feature. MongoDB keeps only small records that describe each file (key, size, type, checksum, owner, status), never the file bytes.

| File | Today | After |
|---|---|---|
| Brainer AI request/response copies | R2, Brainer's own bucket variables | `brainer/payloads/` |
| Brainer prompt templates | R2, Brainer's own bucket variables | `brainer/prompts/` |
| UPI payment QR image (up to 2 MB) | MongoDB, `qrData` field in business settings | `payments/upi-qr/` |
| Payment receipts (up to 5 MB each) | MongoDB, `data` field in the `receipts` collection | `payments/receipts/` |
| Session recordings (up to 512 MB each) | Railway volume at `/data/recordings` | `recordings/` |

Results:

- MongoDB stays small. The Atlas free tier holds only 512 MB, and a few hundred receipts would fill it today.
- No Railway volume is needed, so the server can be redeployed, moved or run as more than one copy without losing recordings.
- One set of credentials replaces the Brainer-only R2 variables.

## Variables

The four standard names that the existing storage module (`server/src/r2store`) already reads for its shared bucket:

| Variable | Value |
|---|---|
| `R2_ACCOUNT_ID` | Cloudflare account ID. `R2_ENDPOINT` (`https://<account-id>.r2.cloudflarestorage.com`) can be given instead. |
| `R2_BUCKET` | Bucket name, e.g. `ruhmaya-files` |
| `R2_ACCESS_KEY_ID` | R2 API token access key |
| `R2_SECRET_ACCESS_KEY` | R2 API token secret |

All four are secrets in Railway. They replace these, which are removed:

- `R2_BRAINER_ACCOUNT_ID`, `R2_BRAINER_ENDPOINT`, `R2_BRAINER_BUCKET`, `R2_BRAINER_ACCESS_KEY_ID`, `R2_BRAINER_SECRET_ACCESS_KEY`
- `RUHMAYA_RECORDING_DIR` and the Railway volume. Recordings use the server's temporary folder only while converting.

These stay as they are:

- `BRAINER_PAYLOAD_SECRET`, which still encrypts Brainer copies.
- `RUHMAYA_RECORDING_MONGODB_URI`, which still holds the recording records.

## Bucket layout

```
<R2_BUCKET>/
├── brainer/
│   ├── payloads/<requestId>/<phase>           encrypted request and response copies
│   └── prompts/<promptId>                     encrypted prompt templates
├── payments/
│   ├── upi-qr/<qrFileId>.<png|jpg>            current UPI QR image
│   └── receipts/<purchaseId>/<receiptId>.<ext> client payment receipts
└── recordings/
    └── <sessionId>/<recordingId>.<webm|mp4>   session recordings
```

- Keys use only server-generated UUIDs. No names, emails or phone numbers appear in a key.
- Each part of the code gets a storage handle limited to its own folder. Brainer can't read receipts, and recordings code can't read Brainer copies. The storage module already enforces this through per-consumer `objectPrefixes` grants (`server/src/r2store/storage.module.js`).

## Shared design

### One bucket, one wiring point

1. Add `server/src/storage/bucket.ts`. It calls `createStorageModule` once, using the shared `files` domain that reads the `R2_*` variables, and returns one handle per consumer:

   | Consumer | Folder | Operations |
   |---|---|---|
   | `brainer` | `brainer/` | upload, get, exists, list |
   | `payments` | `payments/` | upload, get, exists, delete, list |
   | `recordings` | `recordings/` | upload, get, exists, delete, list |

2. `server/src/ruhmaya/app.ts` builds it once at startup and passes each handle to its feature.
3. In memory mode (`BRAINER_MODE=memory`) and in tests, use an in-memory store with the same interface. Brainer's `MemoryObjects` can be generalised for this, and the tests can use the existing fake transport in `server/test/r2store/test-transport.js`.

### Startup rules

| Situation | Behaviour |
|---|---|
| Bucket not configured, booking off | Starts. Brainer copies are skipped, as today (fail-open), and recordings are off. |
| Bucket not configured, booking on, production | Refuses to start with "Set R2_BUCKET for payment files", because receipts and the QR need it. |
| Only some of the four variables set | Refuses to start, as the storage module already does. |
| Bucket set | `/healthz` also checks that the bucket can be reached, with a short list request. |

### Write order: file first, then record

R2 isn't part of MongoDB transactions. Every upload follows the same order so that a record never points at a missing file:

1. Check the file (type, size, checksum) in memory or on scratch disk.
2. Upload it to R2 under a new UUID key, using `ifAbsent` so it never overwrites.
3. Save or update the MongoDB record, with the key, inside the existing transaction.
4. If step 3 fails, delete the object (best effort).
5. A daily sweep lists each folder and deletes objects older than 24 hours that no record references. This covers crashes between steps 2 and 3.

Deletes go the other way: delete the object, then mark the record deleted. Deleting a missing object counts as success, so a retry is safe.

## Part 1: Brainer (`brainer/`)

Changes:

- `server/src/brainer/object-store.ts`: drop `brainerBucket()` and the `R2_BRAINER_*` and legacy names, and take the `brainer` handle from `bucket.ts` instead.
- `server/src/brainer/payload.ts`: change the prefixes from `r2store_payload/v1/` and `r2store_prompt/v1/` to `brainer/payloads/` and `brainer/prompts/`.
- Encryption with `BRAINER_PAYLOAD_SECRET` stays exactly as it is.

Nothing has been stored in production yet, so the old prefixes need no migration. The encryption context is `{requestKey, phase}` and doesn't include the object key, so a later copy between prefixes would still decrypt.

Done when the Brainer tests pass with the new prefixes, and a payload written in memory mode reads back.

## Part 2: UPI QR (`payments/upi-qr/`)

Today `replaceQr` in `server/src/ruhmaya/business-settings.ts` saves the image bytes in the business settings document, and `GET /api/ruhmaya/payment-settings/qr` sends them.

Changes:

1. `replaceQr`: check type and size (PNG or JPEG, up to 2 MB, unchanged). Upload to `payments/upi-qr/<qrFileId>.<ext>`, then update settings with `qrFileId` and `qrContentType` only. After the update succeeds, delete the previous QR object.
2. Remove `qrData` from the settings document.
3. `readQr`: stream the object from R2. Keep the `Cache-Control: public, max-age=300` header.

Done when uploading a QR, reading it back and replacing it leaves exactly one QR object in the bucket, and the settings document has no image bytes.

## Part 3: Payment receipts (`payments/receipts/`)

Today `storeReceipt` (`server/src/booking/receipts.ts:35`) saves the bytes as `data: Binary` inside the payment transaction. `purgeReceipts` (`server/src/booking/booking.ts:595`) removes `data` 180 days after review, and staff read receipts through `receiptFile`.

Changes:

1. `submitReceipt` (`server/src/booking/payments.ts:171`): run `checkReceipt` as today. Then upload to `payments/receipts/<purchaseId>/<receiptId>.<ext>` before the transaction starts.
2. `storeReceipt`: save `{ _id, purchaseId, attemptId, key, contentType, size, sha256, createdAt }`, without `data`. If the transaction throws, for example because the receipt was already reviewed, delete the uploaded object.
3. Staff receipt view: stream the object from R2 with the same access checks and headers as today.
4. `purgeReceipts`: delete the object, then set `deletedAt`. Keep the 180-day rule and the batches of 50.
5. Remove `data?: Binary` from the receipt type in `server/src/booking/store.ts`.
6. Duplicate-receipt detection by `sha256` is unchanged, because the checksum stays in MongoDB.

Done when:

- the existing manual-payment tests pass,
- a test where the transaction fails leaves no object behind,
- a test where the purge runs removes the object, and
- no `receipts` document contains file bytes.

## Part 4: Session recordings (`recordings/`)

Today, uploads are written to `RUHMAYA_RECORDING_DIR` as `.part` files, sealed, renamed, converted from WebM to MP4 with FFmpeg, and served with `res.sendFile` (`server/src/recordings/routes.ts:76`). Capacity is checked with `statfs` on the volume.

New flow, with R2 as the durable copy at every stage:

1. **Upload:** chunks still stream to a `.part` file in a scratch folder (the server's temporary folder). Nothing there needs to survive a restart.
2. **Seal:** verify the checksum as today, then upload the WebM to `recordings/<sessionId>/<recordingId>.webm` with a multipart upload, which the storage module already supports. Set `storageStatus: 'stored'` and the object key, then delete the scratch file.
3. **Convert:** the worker downloads the WebM to scratch, runs FFmpeg as today, and uploads the MP4 to `recordings/<sessionId>/<recordingId>.mp4`. It then updates the record to MP4, under the same "never roll back a committed MP4" rule, and deletes the WebM object. If the server restarts mid-conversion, the WebM is still in R2 and the job is retried.
4. **Play and download:** stream from R2 through the server, keeping today's access checks. Pass the browser's `Range` header through so the video can seek, and return `206 Partial Content`. The storage module's `get` already accepts a byte range and returns `contentRange`.
5. **Capacity:** replace the `statfs` check with the sum of `size` for stored recordings in MongoDB, against the same 10 GB limit (`RUHMAYA_RECORDING_TOTAL_BYTES`). Keep a scratch-space check before upload and conversion.
6. **Retention and cleanup:** the cleanup job deletes expired objects, then their records. The orphan sweep covers `recordings/`.

FFmpeg is still installed through `railpack.json`.

Done when:

- the recording tests pass against the in-memory store,
- a restart between seal and conversion still produces an MP4,
- seeking works (a Range request returns 206), and
- the Railway service has no volume.

## Part 5: Configuration and docs

- `.env.example`: replace the `R2_BRAINER_*` block with the four `R2_*` variables, under one comment that lists the three folders.
- `server/production.env`: remove `RUHMAYA_RECORDING_DIR`.
- `docs/backend-operations.md`: describe the bucket, the folders and the startup rules, and remove the volume step.
- `server/src/brainer/README.md`: point to the shared bucket.

## Bucket setup in Cloudflare

1. Create one bucket, e.g. `ruhmaya-files`. Leave public access and the `r2.dev` URL **off**.
2. Create an R2 API token with **Object Read & Write**, limited to this bucket only.
3. Add a lifecycle rule: abort incomplete multipart uploads after 1 day.
4. No CORS rule is needed. Browsers never talk to the bucket directly; every file passes through the server's access checks.

## Order of work

Each step can be merged and deployed on its own:

1. Shared wiring (`bucket.ts`, memory store, health check) and Part 1 (Brainer).
2. Part 2 (UPI QR).
3. Part 3 (receipts).
4. Part 4 (recordings). This is the largest step.
5. Part 5 (configuration and docs), plus removing the Railway volume.

## Existing data

Nothing has been deployed with real data yet, so if this ships before launch, no data migration is needed and old local test data can be discarded. If receipts, a QR image or recordings exist in production before this ships, add a one-off script `server/scripts/move-files-to-r2.mjs`. It would upload each stored file to its new key, record the key, and only then remove the bytes from MongoDB or the volume. It should be safe to run twice.

## Decisions (confirmed 2026-12-21)

1. **Encryption: R2's built-in encryption only.** Receipts, the UPI QR and recordings rely on R2's at-rest encryption, a private bucket and a token limited to that bucket. The app adds no encryption of its own for them. Brainer copies keep their existing app encryption with `BRAINER_PAYLOAD_SECRET`.
2. **Recording playback: through the server.** Every recording is streamed through the server with today's access checks and `Range` support, as described in Part 4. No signed R2 links are issued.
