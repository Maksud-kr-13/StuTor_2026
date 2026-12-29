# Secure restore notes

This source archive intentionally excludes private `.env` values, Firebase service-account private keys, user passwords, live Firebase/Cloudflare data, Manus workspace secrets, Git history, dependencies, and generated build output. `.env.example` contains blank names/placeholders only.

## Restore secrets safely

- Restore `GIPHY_API_KEY` only to the API server environment or protected Manus secret store. The client must call the existing server route and must never receive the provider key.
- Firebase client settings in `lib/firebase-config.ts` are public app configuration. A service-account JSON document is private and must remain in the appropriate Cloudflare Worker secret store.
- Gemini/Groq keys, R2 signing secret, service-account JSON, and similar values belong in protected Cloudflare Worker secrets, not in source, this ZIP, or `EXPO_PUBLIC_*` variables.
- Manus OAuth/JWT/Forge/database values must be obtained from the authorized Manus project/environment or your own configured service. Do not invent replacement values for a production deployment.
- User accounts and Firestore/Storage/D1/R2 records are not copied by this archive. Preserve/restore them through their provider's authorized backup or migration path.

For local-only configuration, copy `.env.example` to an untracked `.env` and fill only the values the local feature requires. Never print secrets in terminal output, commit them, or paste them into chat. Do not use real user passwords for smoke testing; use approved test accounts and keep credentials out of logs.

See `PORTABLE_HANDOFF.md` for source identity, restore steps, and unresolved verification items.