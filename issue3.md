# Agent 3 — Make the source-copy command complete and retryable

Running `npm run copy` with a fresh destination exits with `ENOENT` while reading the repository-root `README.md`. The destination already contains `.env.example` and `.gitignore`. Retrying with that path then fails because the directory exists.

## Reproduce

From the repository root, run `npm run copy -- ./source-copy-check` with an unused destination name. Inspect the exit status and destination contents. The source-copy branch in [copy.mjs](scripts/copy.mjs) assumes every root manifest entry exists. The drop-in branch already maps its README to [the Brainer guide](server/src/brainer/README.md).

## Acceptance

- Resolve the README source for the source-copy path. Verify that a fresh copy contains a usable guide, both npm manifests, the client, server and scripts.
- Simulate a required file being unavailable in a disposable checkout. After correcting the input, rerunning the command against the same destination should succeed without manual cleanup.
- Verify that an existing destination and its contents survive a rejected copy, and the generated source copy excludes the local `.env`, installed dependencies and build output.
