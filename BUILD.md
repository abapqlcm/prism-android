# Building Prism Android

There is no local Android toolchain in the port workflow: every build runs on
**GitHub Actions** ([`.github/workflows/android-ci.yml`](.github/workflows/android-ci.yml)).
The desktop build instructions live upstream:
[FortoGraphy/prism-download-manager → BUILD.md](https://github.com/FortoGraphy/prism-download-manager/blob/main/BUILD.md).

## CI build (the supported build)

1. Push to `android-port` (or run **Android CI → Run workflow** manually).
2. The workflow: checkout → Rust stable + `aarch64-linux-android` target → JDK 21
   (temurin) → Android SDK environment (the runner image ships the SDK, NDK 27.3 and
   pre-accepted licenses) → `npm ci` → `npx vite build --config vite.android.config.ts`
   → `npx tauri android build --target aarch64 --debug --config src-tauri/tauri.android.conf.json`.
3. Download the artifact **`prism-android-debug-aarch64`** (`app-universal-debug.apk`)
   and sideload it on an arm64 device (Settings → install unknown apps). Debug APKs are
   for testing only; release signing comes in a later port step.

## Local build (optional)

| Tool | Version |
|---|---|
| Rust | stable ≥ 1.88, `rustup target add aarch64-linux-android` |
| Node.js | 24 LTS |
| Android SDK/NDK | platform 35, NDK 27, JDK 21 (Android Studio default bundle) |

```bash
cd app
npm ci
npx vite build --config vite.android.config.ts
npx tauri android build --target aarch64 --debug --config src-tauri/tauri.android.conf.json
# APK: src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

Rust calls are driven by the npm-local Tauri CLI (`@tauri-apps/cli`, pinned in
`app/package.json`); a globally installed `cargo tauri` is not used. compileSdk is
pinned to 35 and targetSdk to 34; AGP 8.7.3 + Gradle 8.9 are pinned in the Gradle project
(any file re-fetched from the CLI template must be re-checked against these pins — see
ANDROID_PORT.md, fix cycles 10–14).

## Checks without the Android toolchain

```bash
cargo test --workspace --exclude prism-app     # engine, core, video tests
npm test --prefix app && npm run typecheck --prefix app
```
