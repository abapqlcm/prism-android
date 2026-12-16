# Contributing to Prism Android

This repository is the Android port of
[Prism Download Manager](https://github.com/FortoGraphy/prism-download-manager). Port work
is coordinated through [ANDROID_PORT.md](ANDROID_PORT.md) — read it before changing
anything: it holds the obstacle map (A1–A12, B1–B8), the session rules and the step log.
Upstream stays authoritative for the desktop app.

## How port work happens

* One capability per step, on the `android-port` branch; `main` is a pristine copy of the
  upstream base commit.
* Every step updates the step log in ANDROID_PORT.md (what was done, what broke, the fix).
* Builds run on GitHub Actions only ([BUILD.md](BUILD.md)); CI must be green before a
  step counts as done.
* Desktop-only code is not deleted blindly: keep it `cfg`-gated where the Android build
  compiles the file, and remove a path only after checking that nothing in the Android
  build references it.

## Development setup

* No Android SDK/NDK/JDK is required for the port workflow — see [BUILD.md](BUILD.md)
  for the CI build and the optional local build.
* Frontend checks: `npm test --prefix app && npm run typecheck --prefix app`.
* Rust tests (desktop target): `cargo test --workspace --exclude prism-app`.

## Where things live

| Path | What lives there |
|---|---|
| `crates/prism-engine` | Download engine: segmented HTTP/FTP, HLS/DASH, resume, speed limiter |
| `crates/prism-core` | App logic: download manager, SQLite, queues, scheduler, grabber |
| `crates/prism-video` | yt-dlp / ffmpeg / deno management (desktop-only; gated out on Android) |
| `crates/prism-torrent` | BitTorrent / magnet support (gated out of the Android build for now, B7) |
| `crates/prism-testserver` | Configurable local HTTP server for tests and benchmarks |
| `crates/prism-native-host` | Native messaging host (desktop-only, not a workspace member) |
| `app/` | React UI (`src/`) and the Tauri shell (`src-tauri/`, incl. `gen/android/`) |
| `ANDROID_PORT.md` | Port status, obstacle map, step log — the source of truth |

## Pull requests

* Keep changes focused; one port step per PR.
* Match the upstream code style (rustfmt / the existing TS style).
* UI changes: include screenshots from the device or emulator (dark and light themes).
* Engine changes: add a test against `prism-testserver`.

## Code of conduct

Be kind and constructive. Harassment or discrimination of any kind is not tolerated.

By contributing you agree that your contributions are licensed under the MIT License.
