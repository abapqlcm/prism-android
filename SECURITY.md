# Security policy

Upstream remains authoritative for the desktop app; its security policy lives at
[FortoGraphy/prism-download-manager → SECURITY.md](https://github.com/FortoGraphy/prism-download-manager/blob/main/SECURITY.md).

## Scope of this repository

In scope: the Android shell (Tauri 2 mobile entry, `app/src-tauri/src/lib.rs`), the port
build (Gradle project under `app/src-tauri/gen/android/`, CI workflow), and the ported
Android capabilities as they land.

Out of scope for this repository: the desktop app, the browser extension and native
messaging host (desktop-only, removed from the Android build), the upstream website, and
bugs in third-party tools (`yt-dlp`, `ffmpeg`, `deno`).

## Reporting a vulnerability

Please report desktop issues privately upstream:
[**Report a vulnerability**](https://github.com/FortoGraphy/prism-download-manager/security/advisories/new).

For Android-port issues, open a private security advisory on this repository
(Security → Advisories → New draft security advisory) rather than a public issue. Include:

* the APK (debug artifact name and build commit) affected;
* the component: Android shell, Gradle/CI build, or a ported capability;
* steps or a proof of concept to reproduce;
* the impact and the conditions to trigger it.

## Debug builds

The CI artifact is a **debug** APK (debuggable flag, unstripped Rust symbols). It is for
testing only — do not use it as a daily driver, and do not sign in or store secrets on a
device running only debug builds. Signed release builds will replace them in a later
port step.

## Verify a build

Every APK comes from the `Android CI` workflow of this repository on the recorded
commit. Until release provenance is added, compare the build commit in ANDROID_PORT.md
with the workflow run that produced the artifact.
