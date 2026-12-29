# StuTor portable source handoff

This archive contains the existing StuTor application source at commit `bc62d14e99797ec50208c35aa879815be9a99cef`, including its Expo/React Native screens, Firebase and Cloudflare integrations, assets, tests, lockfile, native configuration, and project documentation. It is not a new scaffold.

## Restore

Validated toolchain: Node.js 22.13.0 and pnpm 11.0.0. Run `pnpm install --frozen-lockfile`, `pnpm sync:game`, `pnpm check`, `pnpm test`, and `pnpm dev`. API and Expo/Metro Web Preview use ports 3000 and 8081. `pnpm build:web` exports the Web app. Review the target before running database migrations or deployment commands.

## Security and data boundary

The archive contains public Firebase client configuration and checked-in Firebase/Cloudflare source, but no private environment values, provider secrets, signing material, `node_modules`, `.git` history, production databases, user messages, uploaded objects, or device-local data. Re-provision protected secrets using an authorized secret store. Do not copy credentials into Expo public variables or commit them. Production deployments, rules changes, and migrations should be reviewed and authorized separately.

## Typing and Seen work

The source includes the group typing membership/lease fixes, viewability-scoped Seen receipts (including grouped photo rows), and receipt retry handling. The production chat Worker candidate was deployed while preserving the existing `CHAT_DB` D1 binding and Firebase environment variables. The production D1 schema was verified: `chat_group_typing` exists with `(group_id, uid)` as its primary key; `chat_group_message_reads` and its group/message index exist as well. Read-only post-deployment telemetry returned zero exception events and zero D1/SQLite-related error matches during the inspected window. A real authenticated multi-account chat exercise was not performed, so the ZIP does not claim that end-to-end production behavior was independently device-tested.

The existing regression run recorded 1,196 passing tests and 1 skipped. This ZIP is source code, not an APK/AAB/IPA or signing-key backup. Production databases, accounts, user data, secrets, and uploaded media are not bundled.

For archive integrity, see `EXPORT_MANIFEST.json`; it records the path, byte count, and SHA-256 of every archive file except the manifest itself.
