# StuTor environment setup

This guide accompanies the existing Expo SDK 57 / React Native app in source snapshot `8e6dc7a3171eaa4cb224d7c301104d4fb387e482`. Install with Node.js 22+ and pnpm 9.12.0.

## Local setup

```sh
corepack enable
corepack prepare pnpm@9.12.0 --activate
pnpm install --frozen-lockfile
pnpm check
pnpm test
```

For local API and Expo Web/Metro services, configure only values required by the environment, then run `pnpm dev`. The fixed local service ports are API 3000 and Expo/Metro 8081. See `.env.example` for blank variable names; it contains no credentials.

## Firebase

The public Firebase client configuration for the existing project is in `lib/firebase-config.ts`. It is client configuration, not a Firebase service-account private key. The archive includes Firebase rules and indexes but does not include Firebase Auth user accounts, Firestore/Storage records, console configuration, or service-account JSON. Confirm authorized domains, providers, rules, and indexes in the intended Firebase project before deployment.

## Cloudflare

Client adapters and Worker source/configuration are under `lib/` and `cloudflare/`. The source includes default Worker endpoints where applicable, but live bindings, D1/R2 data, provider keys and Cloudflare account authorization are external. Configure `GEMINI_API_KEY`, `GROQ_API_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`, and `R2_SIGNING_SECRET` only as Cloudflare Worker secrets for the Worker that requires them. Do not place them in the Expo bundle.

## GIPHY and API server

The existing API route reads `GIPHY_API_KEY` in `server/_core/env.ts` on the server. The value is not included in this ZIP. Restore it from the protected Manus project secret or your provider secret store. Do not use `EXPO_PUBLIC_GIPHY_API_KEY`.

The application server can also use Manus-provided `MANUS_PROJECT_ID`, `MANUS_JWT_SECRET`, `MANUS_OAUTH_API_URL`, `OWNER_OPEN_ID`, `BUILT_IN_FORGE_API_URL`, and `BUILT_IN_FORGE_API_KEY`. Configure through the appropriate protected environment; local development may not have access to managed Manus services without those values.

## Database caution

Firebase remains the application's user/auth/data system. The server's optional managed database uses `DATABASE_URL`; only configure or migrate it if that server path is intentionally needed. `pnpm db:push` can affect shared data, so inspect migrations and target database before running it.