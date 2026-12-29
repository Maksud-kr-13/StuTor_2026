# StuTor Compact Project Handoff

Complete StuTor project at checkpoint `d6eff00a6c5cf6144261c816172d114207581adc`.

The Skystrike binaries are stored once under `assets/game/`; duplicated `public/game/` output is omitted. After extraction run `pnpm install` followed by `pnpm sync:game` to restore the web Preview bundle. Native Skystrike uses `assets/game/` directly.

Skystrike web/native WASM and PCK parts are split into transport-safe chunks of 2 MB or less to avoid Preview failures on large static assets.

Includes Firebase/Cloudflare/TIRA, offline queue/cache, manuals, Bonus/Skystrike source and native assets, tests, workers, docs, and configuration templates. Secrets and generated dependencies are excluded.

Created: 2026-10-18T23:11:25.802692+00:00
