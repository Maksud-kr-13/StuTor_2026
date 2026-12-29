# StuTor — start here

This is the complete existing StuTor mobile-app source, not a replacement scaffold. It preserves the Expo Router / React Native / TypeScript app, its Firebase and Cloudflare integrations, existing product features, assets, tests, and deployment/source configuration.

## Restore and run

Use Node.js 22.13.0 and pnpm 11.0.0 (the package manager version is pinned in `package.json`). From this directory:

```bash
pnpm install --frozen-lockfile
pnpm sync:game
pnpm check
pnpm test
pnpm dev
```

The local API uses port **3000** and Expo/Metro Web Preview uses port **8081**. Unset an inherited `CI` variable before starting Metro if it disables hot reload. To build the Web preview bundle, run `pnpm build:web`. Do not run `pnpm db:push` unless you have reviewed and authorized the database target.

## Integrations and credentials

Firebase client configuration, rules and indexes, Cloudflare client/Worker source, server/API source, assets, tests, native configuration, and the frozen dependency lockfile are included. Private `.env` files, provider secrets, signing keys, `.git` history, installed `node_modules`, production databases, user messages/media, and APK/AAB/IPA binaries are not included. Re-provision private credentials through an authorized secret store; never put secrets in Expo public variables or commit them. Production deployment, Firebase rules publishing, and database migrations require separate review and authorization.

## Chat work and feature status

The source includes group-chat typing presence with membership filtering and a 5-second lease, viewability-scoped Seen receipts (including grouped photo rows), and receipt retry handling, alongside the existing StuTor app and its Firebase/Cloudflare integrations. The production `stutor-chat-worker` was deployed from the verified candidate while preserving its existing D1 and Firebase bindings. The production D1 `chat_group_typing` table is present with the expected columns and `(group_id, uid)` primary key; the group-message read-receipt table and index are also present. Cloudflare telemetry showed no exception or D1/SQLite error events in the checked post-deployment window. This telemetry check did not establish that a real authenticated multi-account chat session was exercised.

The earlier regression run recorded 1,196 passing tests and 1 skipped. This source archive is not a native-device test result or installable release binary. Use the managed Android/iOS build flow and the correct signing credentials to create release artifacts.

`PORTABLE_HANDOFF.md` contains the restore/security boundary. `EXPORT_MANIFEST.json` lists every archive file (except itself) with byte size and SHA-256.
