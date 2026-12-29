# StuTor project handoff

**Snapshot:** managed `main` commit `8e6dc7a3171eaa4cb224d7c301104d4fb387e482`<br>
**Stack:** Expo SDK 57 / Expo Router / React Native / TypeScript / NativeWind<br>
**Source:** complete existing app project, not a replacement scaffold.

Start with `README.md` and `PORTABLE_HANDOFF.md`. Install from the frozen lockfile, run `pnpm check` and `pnpm test`, and restore integration secrets only from their authorized protected stores.

The source includes the current connection-removal behavior, server-side GIPHY implementation, Reanimated-safe reply/edit gesture changes, and a dedicated registration verification screen with explicit email-sent and Go to login copy. `TODO.md` deliberately keeps the registration handoff open until it is confirmed in the user's live Preview; expired Firebase verification/password-reset links remain to be verified with newly issued links; the native gesture fix still requires a fresh build and device check.

The archive includes application code, assets, tests, Firebase rules/indexes, Cloudflare Worker sources/configuration, and the dependency lockfile. It excludes Git history, `node_modules`, `.env` secrets, Firebase/Cloudflare user data, service-account private keys, and native release artifacts.
