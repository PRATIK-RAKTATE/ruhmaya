# Frequency Lab homepage

A single-page recreation of the Frequency Lab homepage built with Next.js, React, TypeScript and Tailwind CSS. The original imagery, typography and looping background videos are served locally. Trustmary supplies the live review carousel and YouTube supplies the studio video.

## Run locally

From this directory, use Node.js 20.9 or later.

```sh
npm ci
npm run dev
```

Open [localhost:3012](http://localhost:3012). For a production preview, run `npm run build` followed by `npm start`.

## Scope

The homepage includes the responsive menu, bookings and package links, science disclosures, cookie preference, newsletter form and review carousel. Links to booking, gift vouchers and other pages go to the original destinations. The newsletter validates in the browser and displays a local confirmation.

`app/page.tsx` contains the page sections, `app/content.ts` holds the repeatable copy and destinations, and `app/components.tsx` contains the interactive UI. The reference URL and visual verification are documented in the target directory.

## Verify

Start the production preview, then run the following from the target's `tools/` directory.

```sh
npm ci
npx playwright install chromium
node verify.mjs 1
```

The verifier uses local captures in `evidence/reference/`. Generate fresh ones with `node capture-reference.mjs`. Screenshots and detailed scores are written to `reports/screens/`.
