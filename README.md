<div align="center">

<img src="docs/readme/banner.svg" alt="StuTor: students and tutors, learning together" width="100%">

<br><br>

<a href="https://github.com/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-/releases/download/v1.0.3.5/StuTor-1.0.3.5.apk"><img src="docs/readme/download-button.svg" alt="Download the StuTor Android APK" width="420"></a>

[Release notes and all files](https://github.com/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-/releases/tag/v1.0.3.5)

[![Release](https://img.shields.io/badge/release-v1.0.3.5-blue?style=flat-square)](https://github.com/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-/releases/tag/v1.0.3.5)
[![Downloads](https://img.shields.io/github/downloads/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-/total?style=flat-square&color=238636)](https://github.com/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-/releases)
[![Stars](https://img.shields.io/github/stars/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-?style=flat-square)](https://github.com/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-/stargazers)
![Android](https://img.shields.io/badge/platform-Android-3DDC84?style=flat-square&logo=android&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)

[**Features**](#-features) · [**Install**](#-install-in-three-steps) · [**Tech stack**](#️-built-with) · [**Run it**](#-run-from-source) · [**Developer**](#-about-the-developer)

</div>

---

## 👋 Why StuTor?

Tuition usually gets scattered: messages in one app, routines in another, homework on paper and payments in your head. **StuTor puts them in one place** for students and tutors.

## ✨ Features

| 🤝 Connect | 💬 Chat |
|---|---|
| Student and tutor profiles, unique StuTor IDs, QR invites and connection requests | One-to-one and group chat, voice messages, photos, videos, stickers, GIFs and reactions |

| 📅 Organise | 🤖 Learn |
|---|---|
| Shared routines, reminders, homework, student diary and tutor salary calculation | **TIRA** study assistant, educational articles, saved reading and optional translation |

| 🎯 Focus | 🎮 Play |
|---|---|
| Focus Clock, Smart Notes with rich text and drawing, and study streaks | Sudoku, Word Match, Word Trail, Dot Matching, badges and an offline Sky Strike mini-game |

<details>
<summary><b>🧑‍🎓 What a student can do</b></summary>
<br>

Find a tutor, send a request, chat, check assigned homework, mark it complete, write a reflection and keep a study streak going.
</details>

<details>
<summary><b>🧑‍🏫 What a tutor can do</b></summary>
<br>

Approve students, assign homework with due dates, share routines, follow progress and track monthly payments.
</details>

<details>
<summary><b>🥚 Psst... there's a secret</b></summary>
<br>

StuTor hides an Easter egg. Keep exploring.
</details>

<!-- Add screenshots: put PNG files in docs/readme/, then remove these comment markers.
## 📱 Screenshots
<p align="center">
<img src="docs/readme/home.png" width="23%"> <img src="docs/readme/chat.png" width="23%"> <img src="docs/readme/schedule.png" width="23%"> <img src="docs/readme/tira.png" width="23%">
</p>
-->

## 📲 Install in three steps

<table>
<tr>
<td>

1. **[Download StuTor-1.0.3.5.apk](https://github.com/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-/releases/download/v1.0.3.5/StuTor-1.0.3.5.apk)**
2. Open the file on your Android phone.
3. Allow installation if asked, then tap **Install**.

Reading on a computer? Scan the code with your phone.

</td>
<td align="center"><img src="docs/readme/download-qr.png" alt="QR code to download the APK" width="180"></td>
</tr>
</table>

> [!NOTE]
> Android warns about apps installed outside the Play Store. Only download StuTor from this repository.

<details>
<summary>Verify your download (SHA-256)</summary>

```text
7bf064abbfd592a96cf0eecd7cc8033a50dc1afbff9ec316c310096c4e048684
```
</details>

## 🛠️ Built with

| Area | Technology |
|---|---|
| App | React Native 0.88, Expo SDK 58, Expo Router |
| Language and UI | TypeScript, NativeWind |
| Auth and data | Firebase |
| Backend | Node.js, Express, tRPC, Drizzle ORM, MySQL |
| Cloud | Cloudflare Workers, R2 |
| Testing and packages | Vitest, pnpm |

## 🚀 Run from source

You need **Node.js 22+**, **pnpm 11** and **Git**.

```bash
git clone https://github.com/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-.git
cd StuTor-_-Student-Tutor-Platform-
corepack enable
pnpm install --frozen-lockfile
pnpm check   # type check
pnpm test    # tests
pnpm dev     # start server and app
```

Some features need your own Firebase, Cloudflare and database configuration. See [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md). Never commit private keys or `.env` files.

<details>
<summary><b>📂 Project structure</b></summary>

```text
app/          screens and navigation
components/   reusable UI
lib/          app logic
server/       backend services
cloudflare/   Cloudflare Workers
drizzle/      database schema
assets/       images, sounds, game files
tests/        test files
```
</details>

## 👨‍💻 About the developer

I'm a **Software Engineering student at Daffodil International University**, and StuTor is **my very first app**. I built it solo over about six and a half months.

## 💙 Support the project

- ⭐ **[Star this repository](https://github.com/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-)** to help others find it.
- 🐞 **[Report a bug or suggest a feature](https://github.com/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-/issues/new)**. Feedback on my first app means a lot.

StuTor is still in development, so features may change.

<div align="center">

<a href="https://github.com/Maksud-kr-13/StuTor-_-Student-Tutor-Platform-/releases/download/v1.0.3.5/StuTor-1.0.3.5.apk"><img src="docs/readme/download-button.svg" alt="Download StuTor" width="320"></a>

**Made with 💙 in Bangladesh**

</div>
