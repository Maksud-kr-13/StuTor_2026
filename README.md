# StuTor

StuTor is an educational mobile app for students and tutors. It brings learning, communication, schedules, and progress tools into one Expo / React Native application.

> I built StuTor independently as a solo project over six and a half months.

## What the app includes

- Student and tutor registration, sign-in, role profiles, and unique StuTor IDs.
- Discover and connection requests, including sending, accepting, declining, and canceling requests.
- One-to-one and group chat with text, reactions, voice messages, photos, videos, stickers, GIFs, shared-media browsing, and offline recent-message caching.
- Scheduling and reminders, homework tracking, tutor notes, learner progress, gamification, and tutor salary calculation.
- Educational articles, publisher-readable article content, saved reading, and optional translation.
- Sky Strike mini-game packaged for offline use in the native app.
- Firebase authentication and Firestore/Realtime Database integrations, plus Cloudflare Worker and R2-related services.

## Technology

Expo SDK `~58.1.5`, React Native `0.88.2`, Expo Router, TypeScript, NativeWind, Firebase, Cloudflare Workers, and Expo Notifications. Dependency versions are pinned in `pnpm-lock.yaml`.

## Run from source

Use Node.js 22 or newer and pnpm:

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm dev
```

This ZIP is a source snapshot at checkpoint `7d6ee3960059` (`7d6ee39600591ae1c36d5af0b7699e05a8e0a789`). It does not include `.git` history or private credentials. Create Android APK/AAB and iOS builds through the project's authorized build process. The included APK is an older build; see the note below before sharing it.

## APK included in this archive

`release-assets/StuTor-1.0.3.5.apk` is the APK provided by the project owner through Google Drive for this package update (Drive listed it as `stutor-1.0.3.5.apk`, 105 MB). The file passed ZIP/APK-structure integrity checks and contains an Android manifest and two DEX files. Its signing identity, installability on target devices, runtime behavior, and exact correspondence to checkpoint `7d6ee3960059` have **not** been independently verified; test it on target devices before treating it as a release. Because this APK is larger than 100 MB, attach it to a GitHub Release rather than committing it to the repository.

## Integrations and security

The project source includes Firebase client configuration and security-rule files. It does not contain Firebase user data or Cloudflare account data. Private Worker/API credentials and local `.env` values are excluded. Configure secrets in a secret manager or the relevant service dashboard; never commit them.

## Project status

This archive documents the code present at the checkpoint. Native-device behavior and third-party service delivery should be verified on the intended release build. Article text is available in-app when the publisher or licensed provider makes it readable; this project does not bypass paywalls or publisher restrictions.

No separate open-source license file is included in this snapshot. Add an appropriate license only if you choose to permit reuse.
