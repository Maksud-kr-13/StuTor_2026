# Start StuTor from this source snapshot

This is the existing StuTor mobile app, snapshot commit `8e6dc7a3171eaa4cb224d7c301104d4fb387e482`. It is not a new scaffold. For the complete restore/security notes, read `PORTABLE_HANDOFF.md` and `README.md` first.

## Quick start

1. Install Node.js 22+ and pnpm 9.12.0.
2. In this project folder run:

   ```sh
   corepack enable
   corepack prepare pnpm@9.12.0 --activate
   pnpm install --frozen-lockfile
   pnpm check
   pnpm test
   pnpm dev
   ```

3. Configure local credentials only if required. Start with blank `.env.example`; restore values from protected account secret stores. Never add filled `.env` values or service-account keys to Git.

`pnpm dev` runs the API on port 3000 and Expo Web/Metro on port 8081. The project ZIP does not contain `node_modules`, Git history, secrets, live Firebase/Cloudflare data, or a native APK/AAB/IPA. Native builds require the existing Manus Build controls or your configured EAS setup.

The registration completion route currently includes a dedicated verification-pending screen with an explicit sent-email message and Go to login control. See `TODO.md` for flows that still need live Preview, Firebase email-link, and native-device confirmation.