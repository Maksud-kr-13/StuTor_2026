# Local development and native build

This ZIP is source code from managed `main` commit `8e6dc7a3171eaa4cb224d7c301104d4fb387e482`; it is not an APK/AAB/IPA or a public release.

## Install, check, and run

Use Node.js 22+ and pnpm 9.12.0:

```sh
corepack enable
corepack prepare pnpm@9.12.0 --activate
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm dev
```

`pnpm dev` starts the API on port 3000 and Expo Web/Metro on port 8081. Configure secrets privately per `.env.example` and `ENVIRONMENT_SETUP.md` only as required for your chosen environment.

## Native build

No native release artifact or signing credentials are included. Build Android/iOS using the existing Manus Mobile Build controls or an authorized Expo/EAS setup after restoring needed credentials. A source push or running Preview does not create or install a new native binary. Verify app behavior on the resulting build before calling a native fix complete.

## Release caution

Review `app.config.ts`, bundle identifiers, Firebase authorized domains, Worker URLs/bindings, and TODO acceptance status before releasing. Never publish or migrate production data solely as part of a local build.