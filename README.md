<div align="center">
🎓 StuTor
Your learning journey. Your tutor. Your progress.
A student–tutor learning platform designed to bring discovery, communication, scheduling, and learning tools together in one mobile experience.
![Download Android APK](https://img.shields.io/badge/⬇️%20DOWNLOAD-ANDROID%20APK-238636?style=for-the-badge&logo=android&logoColor=white)
![Latest Release](https://img.shields.io/github/v/release/Maksud-kr-13/StuTor_-_Student-Tutor-Platform-?label=Latest%20Release&color=blue)
![Platform](https://img.shields.io/badge/Platform-Android-3DDC84?logo=android&logoColor=white)
![Built with Expo](https://img.shields.io/badge/Built%20with-Expo-000020?logo=expo)
![TypeScript](https://img.shields.io/badge/Language-TypeScript-3178C6?logo=typescript&logoColor=white)
⬇️ Get StuTor for Android · 📦 Explore the source code
</div>
---
✨ About StuTor
StuTor is an educational mobile application built to support the connection between students and tutors. It combines learning-related communication and everyday study-management tools in one place, helping learners and tutors stay connected and organised.
This project was independently developed over approximately six and a half months.
🚀 Features
🤝 Student & Tutor Connections
Student and tutor registration, sign-in, and role-based profiles.
Unique StuTor IDs.
Discover users and send, accept, decline, or cancel connection requests.
💬 Communication
One-to-one and group conversations.
Text messages, reactions, voice messages, photos, videos, stickers, and GIFs.
Shared-media browsing and offline caching of recent messages.
📚 Learning & Study Tools
Educational articles and readable article content.
Save articles for later reading.
Optional article translation.
Homework tracking, tutor notes, and learner progress tools.
🗓️ Organisation & Progress
Scheduling and reminders.
Gamification and learning engagement features.
Tutor salary calculation tools.
Sky Strike mini-game packaged for offline use in the native app.
> Feature availability may depend on app configuration and connected services.
📲 Download & Install
<div align="center">
Ready to get started with StuTor?
![Download the latest APK](https://img.shields.io/badge/GET%20STUTOR-DOWNLOAD%20APK-238636?style=for-the-badge&logo=android&logoColor=white)
Download the latest Android APK from GitHub Releases.
</div>
Open the latest StuTor release.
Under Assets, select the `.apk` file (for example, `StuTor-1.0.3.5.apk`).
Wait for the download to finish on your Android device.
Open the downloaded APK. If Android asks, allow installation from that source.
Follow the on-screen instructions to install StuTor.
Note: Android may display a security warning when installing an app outside the Play Store. Only install APKs you trust and have downloaded from this project's official release page.
🧰 Tech Stack
Area	Technologies
Mobile application	Expo, React Native, Expo Router
Language	TypeScript
Styling	NativeWind
Authentication & data	Firebase, Firestore, Realtime Database
Backend services	Node.js, Express, tRPC
Cloud services	Cloudflare Workers and R2-related integrations
Database tooling	Drizzle ORM, MySQL driver
Notifications	Expo Notifications
Testing	Vitest
Dependency versions are recorded in `package.json` and `pnpm-lock.yaml`.
💻 Run the Project Locally
Prerequisites
Node.js 22 or newer
pnpm (the project specifies pnpm 11)
Git
Required Firebase and other service configuration for features that depend on external services
Setup
Clone the repository:
```bash
git clone https://github.com/Maksud-kr-13/StuTor_-_Student-Tutor-Platform-.git
cd StuTor_-_Student-Tutor-Platform-
```
Enable Corepack and install dependencies:
```bash
corepack enable
pnpm install --frozen-lockfile
```
Run checks and tests:
```bash
pnpm check
pnpm test
```
Start the development environment:
```bash
pnpm dev
```
See `ENVIRONMENT_SETUP.md`, `LOCAL_BUILD.md`, and `START_HERE.md` for additional project-specific guidance. Some app functionality requires correctly configured external services and credentials.
🗂️ Repository Structure
```text
StuTor/
├── app/           # App screens and navigation routes
├── assets/        # Images, sounds, and game assets
├── cloudflare/    # Cloudflare-related project files
├── components/    # Reusable UI and feature components
├── constants/     # Shared constants
├── docs/          # Project documentation
├── drizzle/       # Database schema and migrations
├── hooks/         # Reusable React hooks
├── lib/           # Shared libraries and utilities
├── public/        # Public web assets
├── scripts/       # Development and maintenance scripts
├── server/        # Backend server code
├── shared/        # Shared application modules
├── tests/         # Automated tests
├── worker/        # Worker source code
├── app.config.ts  # Expo app configuration
├── package.json   # Project scripts and dependencies
└── pnpm-lock.yaml # Locked dependency versions
```
🔐 Security & Configuration
Do not commit `.env` files, passwords, private keys, service-account files, or production secrets.
Configure Firebase, Cloudflare, and other service credentials through the appropriate secure environment or service settings.
Review security rules and service permissions before deploying or using a production environment.
The repository contains configuration and integration code; access to external services may require credentials that are not included here.
🧪 Project Status & Release Notes
The source code in this repository represents the committed project snapshot. The downloadable Android APK is provided separately through GitHub Releases so that the large binary does not need to be stored in the Git source history.
Native-device behaviour, third-party service connectivity, and compatibility should be tested on the target devices and deployment environment. Check the release notes for the version-specific information.
🙌 Acknowledgements
Thank you for taking the time to explore StuTor. Feedback, bug reports, and thoughtful suggestions are welcome through the repository's GitHub Issues.
📄 License
No separate open-source license is currently included in this project snapshot. Unless a license is added, the source code is provided for viewing and reference; reuse and redistribution are not automatically granted.
---
<div align="center">
Made with 💙 for better learning and stronger student–tutor connections.
⬆ Back to top · Download APK
</div>
