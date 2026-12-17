# Rism for Android

**Rism** is a fast, native Android download manager powered by the multi-connection Rust download engine from [Prism Download Manager](https://github.com/FortoGraphy/prism-download-manager) (up to 32 connections per download, work-stealing segment splitting, pause/resume, queues, and speed limits), wrapped in a touch-first Tauri 2 Android app.

## Features

- **Native Android mobile UI**: Bottom Navigation (`Rism`, `Queues`, `Categories`, `Settings`), Floating Action Button (FAB), swipe gestures (left to delete, right to pause/resume/open), pull-to-refresh, animated progress cards, and dark Obsidian theme.
- **Automatic categorization into `Rism/`**: Automatically creates a writable `Rism` download directory and sorts downloads by extension into `APK`, `Video`, `Music`, `Images`, `Compressed`, `Documents`, `Programs`, and `Other`.
- **Android Share Intent (`ACTION_SEND`)**: Share any download link directly from your browser or other apps into Rism.
- **17 languages including Persian (RTL) and Arabic (RTL)**.

## Download & Install

Every green build on `android-port` automatically publishes a signed release APK (`arm64-v8a`, under 25 MB) on the [**GitHub Releases**](https://github.com/abapqlcm/prism-android/releases) page.

1. Open **Releases** and download the latest `Rism-*-arm64-release.apk`.
2. Sideload the APK on your Android device (allow installing from unknown apps if prompted).

## Port Status & Build Log

- Detailed progress, architecture, obstacle map, and APK size breakdown: [**ANDROID_PORT.md**](ANDROID_PORT.md)
- Branch: `android-port` (`main` stays a pristine copy of the upstream base)
- CI workflow: [`.github/workflows/android-ci.yml`](.github/workflows/android-ci.yml)

## Attribution and License

This project is an Android port of [**Prism Download Manager**](https://github.com/FortoGraphy/prism-download-manager) by Jan Sechovec and Prism contributors.

Licensed under the [MIT License](LICENSE); the upstream LICENSE file is preserved in this repository. Port-specific changes are documented in [ANDROID_PORT.md](ANDROID_PORT.md).
