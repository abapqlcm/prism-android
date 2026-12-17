<p align="center">
  <img src=".github/rism-logo.png" alt="Rism" width="128" height="128" />
</p>

<h1 align="center">Rism</h1>

<p align="center">
  <strong>Fast, native multi-connection download manager for Android.</strong><br/>
  Split downloads across up to 16 connections, sort files automatically into 8 categories, and enjoy a beautiful Material 3 interface in 17 languages.
</p>

<p align="center">
  <a href="https://github.com/abapqlcm/Rism/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/abapqlcm/Rism?display_name=tag&sort=semver&style=flat-square&color=7c6cff" /></a>
  <a href="https://github.com/abapqlcm/Rism/actions/workflows/android-ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/abapqlcm/Rism/android-ci.yml?branch=android-port&label=CI&style=flat-square" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-3dd68c?style=flat-square" /></a>
  <img alt="Platform" src="https://img.shields.io/badge/platform-Android%207.0%2B%20%E2%80%A2%20arm64-3ddcd8?style=flat-square" />
  <img alt="APK size" src="https://img.shields.io/badge/APK-24.4%20MB-5cc8f0?style=flat-square" />
  <img alt="Rust + Tauri" src="https://img.shields.io/badge/Rust%20%2B%20Tauri%202-DEA584?style=flat-square" />
</p>

<p align="center">
  <a href="https://github.com/abapqlcm/Rism/releases/latest"><img alt="Get it on GitHub" src="https://img.shields.io/badge/Download-APK-7c6cff?style=for-the-badge&logo=github&logoColor=white" /></a>
</p>

---

## ✨ Features

- ⚡ **Multi-connection downloads** — up to 16 parallel connections per file with dynamic work-stealing so every connection stays busy.
- 📁 **8 automatic categories** — APK, Video, Music, Images, Compressed, Documents, Programs and Other, each sorted into its own sub-folder under `Rism/`.
- ⏸️ **Pause, resume & retry** — segmented downloads resume exactly where they stopped; failed transfers retry with smart backoff.
- 🛡️ **Secure by default** — HTTPS with Mozilla's trusted root store, optional checksum verification, and a real speed limiter.
- 🔄 **Share-to-download** — tap **Share** in any browser or app and choose Rism; the link lands in the Add URL sheet ready to go.
- 📊 **Live details** — per-download speed graph, connection lanes, segment map, ETA, peak speed and progress history.
- 🌐 **17 languages** — English, فارسی, العربية, বাংলা, Čeština, Deutsch, Ελληνικά, Español, Français, Bahasa Indonesia, Italiano, 日本語, Português (Brasil), Русский, Türkçe, Tiếng Việt, 简体中文, with full RTL support.
- 🌙 **Material 3 & theming** — dark, light or system theme; 6 accent colours; motion settings; edge-to-edge Android 15/16 style bars.
- 🧲 **Queues & schedules** — group downloads, limit how many run at once, per-queue speed limits and start/stop schedules.
- 🚀 **Built for speed** — a Rust download engine (no Electron, no WebView overhead for the engine), Thin-LTO, R8-minified, `arm64-v8a` only.

## 📱 Screenshots

> Screenshots coming soon — Rism has a fully custom mobile UI: bottom navigation, floating Add URL button, swipeable cards and bottom sheets.

<p align="center">
  <em>Downloads</em> &nbsp;|&nbsp; <em>Add URL</em> &nbsp;|&nbsp; <em>Details</em> &nbsp;|&nbsp; <em>Settings</em>
</p>

## 📥 Download & install

1. Grab the latest **`Rism-vX.Y.Z-android.N-arm64-release.apk`** from the [**Releases**](https://github.com/abapqlcm/Rism/releases/latest) page.
2. Open it on your phone. If asked, allow **install unknown apps** for your browser or file manager.
3. Install, open Rism, paste or share a link, and hit **Start download**.

> [!NOTE]
> Every green build on `android-port` automatically publishes a signed release APK (**arm64-v8a**, under 50 MB). The package ID is `app.rism.manager`.

## 🗂 Categories

| Category | Examples | Saved to |
|---|---|---|
| **APK** | `.apk` `.xapk` `.apks` | `Rism/APK` |
| **Video** | `.mp4` `.mkv` `.webm` `.mov` `.avi` | `Rism/Video` |
| **Music** | `.mp3` `.flac` `.m4a` `.ogg` `.opus` | `Rism/Music` |
| **Images** | `.jpg` `.png` `.gif` `.webp` `.avif` | `Rism/Images` |
| **Compressed** | `.zip` `.rar` `.7z` `.tar` `.gz` | `Rism/Compressed` |
| **Documents** | `.pdf` `.docx` `.epub` `.txt` | `Rism/Documents` |
| **Programs** | `.exe` `.msi` `.deb` `.appimage` | `Rism/Programs` |
| **Other** | anything else | `Rism/` |

Turn **Sort into category folders** off in Settings to send everything to the main `Rism/` folder.

## ⚙️ Connections & speed

- **Connections per download**: 1–16, adjustable with a stepper in Settings. More connections can multiply throughput on servers that throttle single connections.
- **Downloads at once**: unlimited, or 1 / 2 / 3 / 5 / 8 to stay polite to servers.
- **Global speed limiter**: cap total bandwidth (e.g. `2M`, `500k`, `1.5 MB/s`) with a quick toggle from the top bar.
- **Per-queue speed limits** and **per-download overrides** from the details sheet.

## 🌍 Languages

English · فارسی · العربية · বাংলা · Čeština · Deutsch · Ελληνικά · Español · Français · Bahasa Indonesia · Italiano · 日本語 · Português (Brasil) · Русский · Türkçe · Tiếng Việt · 简体中文

Rism follows your system language by default; pick another in **Settings → Language**. Persian and Arabic layouts are fully right-to-left.

## 🛠 Build from source

```bash
git clone https://github.com/abapqlcm/Rism.git
cd Rism
cd app && npm ci
npm run typecheck && npm test
npx vite build --config vite.android.config.ts

# Android (needs Rust stable + `aarch64-linux-android` target, JDK 21, Android SDK/NDK 27)
npx tauri android build --target aarch64 --config src-tauri/tauri.android.conf.json
```

Every push to `android-port` runs the full pipeline on GitHub Actions: frontend tests, real HTTPS download tests, the Rust download tests, a signed release build, a < 50 MB size gate and automatic GitHub Release publishing. See [BUILD.md](BUILD.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

## 🗺 Roadmap

- [x] Native Material 3 mobile UI with bottom navigation, FAB, swipeable cards and bottom sheets
- [x] Multi-connection HTTPS engine with pause/resume and real speed graph
- [x] Share-to-download (`ACTION_SEND`) from any app
- [x] 8 automatic categories into `Rism/<Category>/`
- [x] Automatic signed releases on every green build
- [ ] Foreground service with notification progress and wakelock for background downloads
- [ ] SAF / MediaStore export to the shared Downloads collection
- [ ] HLS / DASH video downloads on Android
- [ ] Torrent support on Android
- [ ] Multiple ABIs (armv7, x86_64) and F-Droid builds

## 🤝 Contributing

Issues and pull requests are welcome — read [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: see [SECURITY.md](SECURITY.md). The development log lives in [RISM_ANDROID.md](RISM_ANDROID.md).

## License

Rism is released under the [MIT License](LICENSE). It originated as an Android port of [Prism Download Manager](https://github.com/FortoGraphy/prism-download-manager) by Jan Sechovec and contributors (MIT); third-party notices are in [THIRD_PARTY.md](THIRD_PARTY.md).
