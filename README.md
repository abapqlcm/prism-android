# Prism Android

**Prism Android** is the Android port of [Prism Download Manager](https://github.com/FortoGraphy/prism-download-manager) — a fast, multi-connection download manager built on the same Rust download engine that powers the desktop app (up to 32 connections per download, work-stealing segment splitting, HLS/DASH support, resume, and per-chain speed limiting), wrapped in a Tauri 2 mobile shell.

This repository is used for porting only. All builds run on **GitHub Actions**; nothing is built locally in the port sessions.

## Port status

The port is in its **skeleton stage**: the Tauri Android project structure and the CI build are in place, no features are ported yet.

- Current status, obstacle map, and step log: [**ANDROID_PORT.md**](ANDROID_PORT.md)
- Branch: `android-port` (the `main` branch stays a pristine copy of the upstream base commit)
- CI: [`.github/workflows/android-ci.yml`](.github/workflows/android-ci.yml) — debug APK for `aarch64` (arm64-v8a), currently red; first failure and the exact fix plan are recorded in ANDROID_PORT.md

## Planned for Android

Planned capabilities, ported incrementally (one step per session, tracked in ANDROID_PORT.md):

- Multi-connection download engine (Rust `prism-engine`: HTTP(S)/FTP(S), HLS/DASH, resume, speed limits)
- Foreground service for background downloads with wakelock and Doze handling
- Share-target intents: send links from any browser/app straight into Prism (replaces the desktop browser extension)
- Scoped storage: save to user-visible Downloads via SAF/MediaStore, partial `.prismpart` files in app-private storage
- Queue management and scheduler, progress notifications
- Touch-adapted UI; the upstream UI already ships 17 languages including RTL (Persian/Arabic)

Compared with the desktop version, these parts are **dropped or gated out** on Android:

- Browser extension and native messaging host
- External `yt-dlp` / `ffmpeg` / `ffprobe` / `deno` binaries (video download management)
- System tray, popup windows, desktop-only window management
- Shutting down / sleeping the system after downloads
- Clipboard monitoring
- Signed auto-updater (updates will ship as APKs), desktop packaging (MSIX/deb/rpm/AppImage/NSIS)
- MCP server and CLI for AI agents

## Building

Builds run on GitHub Actions — there is no requirement to install Android SDK/NDK or JDK locally.

1. Go to the **Actions** tab → **Android CI**.
2. A run triggers automatically on every push to `android-port`; you can also run it manually with **Run workflow** (`workflow_dispatch`).
3. Open a finished run and download the artifact **`prism-android-debug-aarch64`** — a debug APK for arm64-v8a devices.
4. Sideload the APK to test (Settings → install unknown apps). Debug APKs are for testing only.

Release APKs/signing will be added in a later port step; until then only debug builds are produced.

## Attribution and license

This project is a fork of [**Prism Download Manager**](https://github.com/FortoGraphy/prism-download-manager) by Jan Sechovec and Prism contributors, ported to Android with upstream remaining authoritative for the desktop.

Licensed under the [MIT License](LICENSE); the upstream LICENSE file is preserved in this repository. The Rust/TypeScript code base originates from the upstream project; port-specific changes are documented in [ANDROID_PORT.md](ANDROID_PORT.md).
