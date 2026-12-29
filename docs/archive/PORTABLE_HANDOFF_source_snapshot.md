# StuTor portable handoff

## Snapshot identity

- Source: managed `main`, commit `8e6dc7a3171eaa4cb224d7c301104d4fb387e482`.
- This is the existing Expo/React Native StuTor project. Do not replace it with a generated starter app.
- Included source snapshot: 542 tracked files from that commit before this archive's updated handoff documents and blank `.env.example` were added.
- The archive's expanded project source/assets are approximately 124 MB before ZIP compression.

## Restore and continue

1. Extract the ZIP into a new folder. If restoring into an existing managed project, preserve its `.git`, `.env`, `node_modules`, and workspace-specific configuration; merge the source into the existing project rather than deleting/reinitializing the workspace.
2. Install Node.js 22+ and pnpm 9.12.0. Run `corepack enable` and `corepack prepare pnpm@9.12.0 --activate` if needed.
3. Run `pnpm install --frozen-lockfile`, then `pnpm check` and `pnpm test`.
4. Restore only required secrets from the correct protected provider/workspace store. `.env.example` is blank guidance and is not a credential backup.
5. Run `pnpm dev` for the API and Expo Web/Metro services (ports 3000 and 8081).
6. Use the existing Manus Mobile Build/EAS workflow for a native artifact. No Android/iOS build is contained here.

## Existing app and integrations retained

- Expo Router screens, app state, components, assets, games, tests, and the pinned pnpm lockfile.
- Firebase Authentication, Firestore, Storage client integration, rules and indexes; public Firebase client config is in source.
- Cloudflare client adapters and Worker source/configuration, including the chat, attachment, and TIRA integration files.
- Server-side GIPHY endpoint, configured to read `GIPHY_API_KEY` only on the API server.

## Fixes in this snapshot

- Connection removal is authoritative, leaves prior chat history intact/read-only, and allows a new connection request.
- GIPHY requests use a server-side key boundary; no GIPHY secret is in the ZIP.
- Chat reply/edit gestures use worklet-safe callbacks and primitive identifiers across the UI/JS boundary.
- Registration routes new/unverified accounts to the dedicated verification-pending screen, which displays the email-sent message and explicit login option; verified duplicate accounts receive an explicit account-exists screen. The screen can restore a UID-bound handoff without storing a password.

## Still requires confirmation

These are intentionally not represented as complete:

- The registration result reported by the user has not yet been successfully confirmed end-to-end from Complete registration in the user's current live Preview. The code and route exist, but keep this TODO open until that exact user-visible flow works.
- Firebase verification and password-reset links have previously been reported expired/failing; the user must validate a newly generated link. No claim is made that provider-side Firebase template/domain state or an email link has been repaired just by packaging source.
- The swipe crash change needs a fresh native build/install and device verification.

See `TODO.md` for the current acceptance language and progress.

## Secrets, live data, and deployment boundaries

This is application source, not an account backup. It does not include Firebase Auth accounts, Firestore/Storage user data, Cloudflare D1/R2 data, provider secrets, service-account keys, or Manus workspace secrets. Restore integrations from the user's own authorized Firebase/Cloudflare/Manus secret stores. Never put secrets or test-account passwords in `EXPO_PUBLIC_*`, this guide, or Git.

A local `.env` can be created privately from `.env.example` for an explicitly configured local environment. `DATABASE_URL` is only needed if intentionally using the server's managed database path; do not run `pnpm db:push` without reviewing the target and migration because the managed database can be shared with production.

The ZIP omits `.git`; its source identity is documented above. Keep the full SHA when importing to another repo so the exact snapshot can be identified.