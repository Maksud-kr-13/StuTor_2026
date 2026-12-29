# StuTor managed Mobile continuation plan

## Scope and implementation
Continue the supplied StuTor Expo Router / React Native / TypeScript / NativeWind app from the uploaded ZIP in the managed Mobile workspace. The ZIP is the product source; the managed starter is only a hosting/runtime shell and must not replace the StuTor experience. Keep the new workspace's Manus-managed Git identity and fixed Mobile runtime configuration. Copy the complete existing app, its assets, Firebase client/rules/indexes, Cloudflare Worker/client sources and Wrangler settings, tests, server code, docs and lockfile. Exclude only stale workspace identity and generated files from the archive (including its `.manus-starter-init.json`, `.git`, `node_modules`, `.expo`, and local private environment files), never replace provider-side credentials or data.

Preserve StuTor's routes, navigation, app slug, scheme, iOS/Android identifiers, native feature settings, brand assets and Firebase identity as declared by the source. For the user's expressly authorized closed-app-push work, deploy only the maintained Cloudflare Worker source through a code-only content update that preserves the live Worker’s bindings, secrets, compatibility settings, Durable Object class mapping and migration metadata. Link the existing Expo/EAS project, add a matching Android app registration to the existing Firebase project without changing StuTor's package, and store any FCM private credential only in Expo's protected credential store. Keep production secrets out of source and public Expo configuration. Do not change DNS/WAF, Firebase data or rules, D1 schema, Durable Object migration history, or shared databases. Re-provision the GIPHY server key only through the managed protected-secret flow if the existing GIPHY proxy is to be validated in this new project.

Restore dependencies from the archived pnpm lockfile with its pinned toolchain and approved lifecycle-build settings. Use the Mobile runtime's fixed API port 3000 and Metro/Web Preview port 8081 via the managed runtime process declarations. Do not run `pnpm db:push`; no database migration is part of this task. Validate from source/tests and finite commands, including diagnostics, relevant tests, API health and the route manifest. Confirm the production API relay is enabled and deployed from the expected source before relying on it; do not change the API origin or overwrite an external deployment until its ownership/source is traced. Then commit and push the source as a Manus-managed checkpoint. Do not publish the app or claim reliable closed-app delivery until a matching native build has been installed and tested on a physical device.

## Existing product design continuity
Reuse the app's existing navy StuTor visual language and screen architecture. Keep the portrait-first learning and communication flows, one-handed tab navigation, established logos and palette, existing chat/learning/schedule/profile/game/notes/Article Corner surfaces, and platform-aware keyboard/safe-area behavior. Do not redesign or introduce replacement demo screens.

- **Design movement:** continuity-first mobile learning product, using the existing StuTor visual identity rather than a fresh design system.
- **Core principles:** preserve familiar flows; keep primary actions thumb-reachable; maintain readable information hierarchy; respect native platform conventions.
- **Color philosophy:** retain the established deep-navy identity and existing accent/neutral palette; do not invent a replacement brand palette.
- **Layout paradigm:** portrait-first, content-led screens with bottom-tab navigation and screen-specific vertical flows rather than a generic dashboard grid.
- **Signature elements:** the existing StuTor monogram/wordmark; navy surfaces and established accent treatments; the existing floating connectivity notice and stable bottom navigation.
- **Interaction philosophy:** use native-feeling navigation, confirmations and tap targets; preserve offline, keyboard, notification and accessibility behavior already encoded in the source.
- **Animation:** keep existing restrained tab/gesture motion; avoid introducing decorative motion or changing interaction timing without a product reason.
- **Typography:** retain the bundled/system and NativeWind typography already used by the source; preserve current sizes and weights for familiar hierarchy.
- **Brand essence:** a practical learning and communication companion for students and tutors; clear, supportive, reliable.
- **Brand voice:** concise, reassuring and task-focused. Preserve existing copy, including “Verification email sent. Please check your inbox.” and “Go to login.”
- **Wordmark/logo and signature color:** use the supplied StuTor logo/monogram assets and the existing deep-navy brand color from the app source.

## Project structure
- `app/`: Expo Router routes, tab layouts and product screens.
- `components/`, `hooks/`, `constants/`, `lib/`: reusable UI, hooks, app identity/theme and Firebase/Cloudflare/client integration code.
- `server/`, `shared/`, `drizzle/`: Express/tRPC server, shared contracts and optional SQL schema.
- `cloudflare/`, `worker/`, Firebase rules/index files: preserved external provider source/configuration; not deployed by this migration.
- `assets/`, `scripts/`: existing brand, game, avatar, canvas, sound and utility assets.
- `tests/`: existing regression tests for app behavior and integrations.
