<div align="center">

<img src=".github/rism-logo.png" alt="Rism — Fast Open-Source Android Download Manager" width="132" height="132" />

<h1>Rism</h1>

<p>
  <strong>Fast Open-Source Android Download Manager &amp; Multi-Connection Download Accelerator</strong>
</p>

<p>
  A lightweight, ad-free <strong>Rust download manager</strong> and <strong>IDM alternative for Android</strong>.<br/>
  Accelerate downloads with up to <strong>32 parallel connections</strong>, pause &amp; resume anytime, auto-sort into <strong>8 categories</strong> under <code>Download/Rism/</code>, and enjoy a glassmorphic <strong>Material 3</strong> interface in <strong>17 languages</strong>.
</p>

<p>
  <a href="https://github.com/ip-rez/Rism/releases/latest">
    <img alt="Latest Release" src="https://img.shields.io/github/v/release/ip-rez/Rism?display_name=tag&sort=semver&style=for-the-badge&color=7c6cff&labelColor=151822" />
  </a>
  <a href="https://github.com/ip-rez/Rism/releases">
    <img alt="Total Downloads" src="https://img.shields.io/github/downloads/ip-rez/Rism/total?style=for-the-badge&color=2fcbe6&labelColor=151822" />
  </a>
  <a href="LICENSE">
    <img alt="MIT License" src="https://img.shields.io/badge/License-MIT-3dd68c?style=for-the-badge&labelColor=151822" />
  </a>
</p>

<p>
  <img alt="Platform Android 7.0+ arm64" src="https://img.shields.io/badge/Android%207.0%2B-arm64--v8a-3ddcd8?style=flat-square&logo=android&logoColor=white&labelColor=151822" />
  <img alt="APK Size" src="https://img.shields.io/badge/APK%20Size-24.9%20MB-5cc8f0?style=flat-square&labelColor=151822" />
  <img alt="Rust + Tauri 2" src="https://img.shields.io/badge/Rust%20%2B%20Tauri%202-Engine-f74c00?style=flat-square&logo=rust&logoColor=white&labelColor=151822" />
  <a href="https://github.com/ip-rez/Rism/actions/workflows/android-ci.yml">
    <img alt="Android CI" src="https://img.shields.io/github/actions/workflow/status/ip-rez/Rism/android-ci.yml?branch=android-port&label=Build&style=flat-square&labelColor=151822" />
  </a>
  <img alt="Languages" src="https://img.shields.io/badge/Languages-17%20%28RTL%29-a78bfa?style=flat-square&labelColor=151822" />
</p>

<p>
  <a href="https://github.com/ip-rez/Rism/releases/latest">
    <img alt="Download Rism APK" src="https://img.shields.io/badge/%E2%AC%87%EF%B8%8F%20Download%20Latest%20APK-Rism%20for%20Android-7c6cff?style=for-the-badge&logoColor=white&labelColor=5b4ce6" />
  </a>
</p>

<p>
  <a href="#why-rism-fast-download-manager-for-android">Why Rism</a> &middot;
  <a href="#feature-grid">Features</a> &middot;
  <a href="#screenshots">Screenshots</a> &middot;
  <a href="#download-and-install-apk">Install</a> &middot;
  <a href="#comparison-rism-vs-other-android-download-managers">Compare</a> &middot;
  <a href="#8-automatic-categories">Categories</a> &middot;
  <a href="#frequently-asked-questions">FAQ</a> &middot;
  <a href="#roadmap">Roadmap</a>
</p>

</div>

---

## Why Rism: Fast Download Manager for Android

Most Android browsers throttle files to a single TCP stream, drop progress when the screen turns off, and bury downloads in one cluttered folder. **Rism** is a dedicated **open source download manager** and **download accelerator** built in **Rust** to bring desktop-grade multi-connection downloading to Android — with zero ads, zero trackers, and a tiny **under 25 MB** APK.

Whether you need a **fast download manager Android** users can rely on as an **APK downloader**, a **multi-connection download** engine for large archives and ISOs, or a clean **IDM alternative Android** app with full **pause resume downloads** support, Rism handles it natively.

---

## Feature Grid

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>⚡ Multi-Connection Download Accelerator</h3>
      Split files across <strong>1–32 parallel connections</strong> with adaptive request sizing and dynamic work-stealing so slow segments never bottleneck completion.
    </td>
    <td width="50%" valign="top">
      <h3>⏸️ Reliable Pause &amp; Resume Downloads</h3>
      Byte-range resume checkpoints persist to disk cleanly — pause, resume, or retry interrupted transfers without starting over.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🗂️ 8 Automatic Categories &amp; APK Downloader</h3>
      Automatically routes <code>.apk</code>, videos, music, archives, documents, images, and programs into tidy <code>Rism/&lt;Category&gt;/</code> folders.
    </td>
    <td width="50%" valign="top">
      <h3>🔗 Native Android Share-to-Download</h3>
      Tap <strong>Share</strong> in Chrome, Firefox, Telegram, or any app and pick <strong>Rism</strong> — the URL opens pre-filled with one-tap <strong>Clipboard</strong> paste.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>📊 Live Speed Graph &amp; Segment Map</h3>
      Inspect real-time throughput, peak &amp; current speed, ETA, active connection lanes, and per-segment byte progress right on your phone.
    </td>
    <td width="50%" valign="top">
      <h3>🦀 Lightweight Rust Download Manager</h3>
      Powered by a native compiled <strong>Rust</strong> engine (<code>tokio</code> + <code>rustls</code> with Mozilla WebPKI roots) inside a <strong>24.9 MB</strong> R8-minified APK.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🌙 Modern Material 3 UI &amp; Gestures</h3>
      Dark, Light, and System themes, 6 accent swatches, swipe-to-delete/pause cards, pull-to-refresh, direct card controls, and bottom sheets.
    </td>
    <td width="50%" valign="top">
      <h3>🌍 17 Languages with Full RTL</h3>
      English, فارسی, العربية, 简体中文, 日本語, Deutsch, Español, Français, Русский, Türkçe, and 7 more — with native right-to-left layout mirroring.
    </td>
  </tr>
</table>

---

## Screenshots

<div align="center">

> *Real device screenshots will be added here. Rism features a custom touch-first Material 3 mobile interface built specifically for Android.*

<table>
  <tr>
    <th align="center">Downloads</th>
    <th align="center">Add URL &amp; Clipboard</th>
    <th align="center">Details &amp; Speed Graph</th>
    <th align="center">Settings &amp; Themes</th>
  </tr>
  <tr>
    <td align="center" width="25%">
      <img src=".github/rism-logo.png" alt="Downloads tab preview" width="72" height="72" /><br/>
      <sub>Swipeable cards, live % / speed / ETA, direct Pause &amp; Delete buttons, segmented filters</sub>
    </td>
    <td align="center" width="25%">
      <img src=".github/rism-logo.png" alt="Add URL sheet preview" width="72" height="72" /><br/>
      <sub>One-tap native Clipboard paste, Android Share target, auto-probe, category &amp; queue picker</sub>
    </td>
    <td align="center" width="25%">
      <img src=".github/rism-logo.png" alt="Details and speed graph preview" width="72" height="72" /><br/>
      <sub>Real-time speed graph, segment map, connection lanes, peak speed &amp; ETA</sub>
    </td>
    <td align="center" width="25%">
      <img src=".github/rism-logo.png" alt="Settings and themes preview" width="72" height="72" /><br/>
      <sub>6 accent swatches, Dark/Light/System themes, 1–16 connections stepper, 17 languages</sub>
    </td>
  </tr>
</table>

</div>

---

## Download and Install APK

<div align="center">

<a href="https://github.com/ip-rez/Rism/releases/latest">
  <img alt="Download Rism arm64 Release APK" src="https://img.shields.io/badge/Download%20Signed%20APK-arm64--v8a%20%7C%20%3C25%20MB-7c6cff?style=for-the-badge&logo=android&logoColor=white" />
</a>

</div>

1. **Download** the latest `Rism-vX.Y.Z-android.N-arm64-release.apk` from [**GitHub Releases**](https://github.com/ip-rez/Rism/releases/latest).
2. **Open** the downloaded APK on your Android 7.0+ (`arm64-v8a`) device and allow **Install unknown apps** if prompted.
3. **Launch Rism** (`app.rism.manager`), paste any direct link or share one from your browser, and tap **Start download**.

> [!TIP]
> Every green build on `android-port` is automatically tested, verified to contain package ID `app.rism.manager`, size-checked under 50 MB, and published to [**Releases**](https://github.com/ip-rez/Rism/releases).

---

## Comparison: Rism vs Other Android Download Managers

Looking for an **IDM alternative on Android**? Here is how Rism compares to popular Android download managers:

| Feature | **Rism** | ADM (Advanced Download Manager) | 1DM (IDM) | FDM (Free Download Manager) |
|---|:---:|:---:|:---:|:---:|
| **Open source** | ✅ MIT | ❌ Closed / Ad-supported | ❌ Closed / Ad-supported | ⚠️ Partial / Freeware |
| **100% Ad-free & No Trackers** | ✅ Yes | ❌ Ads in free tier | ❌ Ads in free tier | ✅ Yes |
| **APK size** | ✅ **~25 MB** | ~15–25 MB | ~40–60 MB | ~40–60 MB |
| **Multi-connection download** | ✅ Up to 32 threads | ✅ Up to 16 | ✅ Up to 16 / 32 | ✅ Multi-threaded |
| **Pause & resume downloads** | ✅ Yes (checkpoints) | ✅ Yes | ✅ Yes | ✅ Yes |
| **Modern Material 3 UI** | ✅ Native dark/light | ⚠️ Legacy UI | ⚠️ Dated UI | ⚠️ Desktop-style UI |
| **Auto-category folders (`Rism/`)** | ✅ 8 built-in + custom | ✅ Basic | ✅ Basic | ⚠️ Manual |
| **Live speed graph & segment map** | ✅ Built-in | ⚠️ Limited | ⚠️ Limited | ⚠️ Basic |
| **17 languages incl. Persian/Arabic RTL** | ✅ Full RTL | ⚠️ Partial | ⚠️ Partial | ⚠️ Partial |
| **Rust engine (memory-safe)** | ✅ Rust + Tauri 2 | ❌ Java/NDK | ❌ Java/NDK | ❌ C++ |

---

## 8 Automatic Categories

Rism works out of the box as an organized **APK downloader**, media saver, and archive manager — automatically sorting completed files into a standalone `Rism/` directory:

| Category | Common Extensions | Destination Folder |
|---|---|---|
| 📱 **APK** | `.apk`, `.xapk`, `.apks` | `Rism/APK/` |
| 🎬 **Video** | `.mp4`, `.mkv`, `.webm`, `.mov`, `.avi`, `.ts` | `Rism/Video/` |
| 🎵 **Music** | `.mp3`, `.flac`, `.m4a`, `.ogg`, `.opus`, `.wav` | `Rism/Music/` |
| 🖼️ **Images** | `.jpg`, `.png`, `.webp`, `.gif`, `.avif`, `.heic` | `Rism/Images/` |
| 📦 **Compressed** | `.zip`, `.rar`, `.7z`, `.tar`, `.gz`, `.xz`, `.zst` | `Rism/Compressed/` |
| 📄 **Documents** | `.pdf`, `.docx`, `.epub`, `.xlsx`, `.pptx`, `.txt` | `Rism/Documents/` |
| 💻 **Programs** | `.exe`, `.msi`, `.deb`, `.appimage`, `.bin`, `.jar` | `Rism/Programs/` |
| 📁 **Other** | Any other file type | `Rism/` |

---

## Connections, Queues & Speed Control

- **Connections per download (`1–32`)**: Tune concurrency per download with the `−` / `+` stepper in **Settings → Downloads** (default 8, up to 32). Rism reports real active connections on every card and automatically respects server limits.
- **Simultaneous downloads**: Run unlimited downloads or cap concurrency (`1`, `2`, `3`, `5`, `8`) while queued items wait automatically.
- **Global & per-queue speed limiter**: Throttle bandwidth (e.g. `500k`, `2M`, `1.5 MB/s`) and toggle it directly from the live top-bar speed pill.
- **HTTP protocol control**: Choose `HTTP/1.1` (one socket per parallel segment for maximum throughput) or `Automatic` (HTTP/2 + HTTP/1.1).

---

## Video Downloader Android & Stream Roadmap

Direct media links (`.mp4`, `.webm`, `.mkv`, `.mp3`, `.m4a`, `.flac`) download today at full multi-connection speed straight into `Rism/Video/` and `Rism/Music/` — making Rism a fast direct **video downloader for Android** right away. Native HLS/DASH stream muxing and torrent downloads are on the near-term roadmap below.

---

## Languages (17 Locales + RTL)

`English` · `فارسی (Persian RTL)` · `العربية (Arabic RTL)` · `简体中文` · `日本語` · `Deutsch` · `Español` · `Français` · `Italiano` · `Português (Brasil)` · `Русский` · `Türkçe` · `Čeština` · `Ελληνικά` · `Bahasa Indonesia` · `Tiếng Việt` · `বাংলা`

Rism follows your Android system language automatically, or you can switch anytime in **Settings → General → Language**.

---

## Frequently Asked Questions

<details>
<summary><strong>Is Rism a free, open-source IDM alternative for Android?</strong></summary>
<br/>
Yes. Rism is 100% free, ad-free, and open source under the MIT License. It brings IDM-style multi-connection download acceleration, automatic categorization, speed limits, queues, and live segment graphs to Android.
</details>

<details>
<summary><strong>How does multi-connection download acceleration make files faster?</strong></summary>
<br/>
Instead of downloading a file over a single throttled HTTP stream, Rism's Rust engine splits the file into dynamic byte ranges and downloads up to 16 segments in parallel over HTTP/1.1, then reassembles them atomically on disk.
</details>

<details>
<summary><strong>Where does Rism save my downloaded files?</strong></summary>
<br/>
Rism saves directly into the single public <code>/storage/emulated/0/Download/Rism/&lt;Category&gt;/</code> folder (visible in every Android file manager, with automatic MediaStore Downloads fallback when scoped storage blocks direct writes), organized into <code>APK/</code>, <code>Video/</code>, <code>Music/</code>, <code>Images/</code>, <code>Compressed/</code>, <code>Documents/</code>, <code>Programs/</code>, and <code>Other/</code>.
</details>

<details>
<summary><strong>Why is the APK around 25 MB instead of 100+ MB?</strong></summary>
<br/>
Rism compiles its Rust download engine with size optimization (<code>opt-level = "s"</code>, Thin LTO, stripped symbols), ships only the touch-first Android mobile frontend (zero desktop bloat), and enables R8 code &amp; resource shrinking for <code>arm64-v8a</code>.
</details>

<details>
<summary><strong>Does Rism support pause and resume if my connection drops?</strong></summary>
<br/>
Yes. Active downloads flush and checkpoint progress cleanly so you can pause, resume, or retry from the card without re-downloading completed byte ranges.
</details>

<details>
<summary><strong>How do I send links from Chrome, Telegram, or other apps to Rism?</strong></summary>
<br/>
Tap <strong>Share</strong> on any link or page and select <strong>Rism</strong>, or copy a link and tap the <strong>Clipboard</strong> button inside Rism's Add URL sheet.
</details>

---

## Build from Source

```bash
git clone https://github.com/ip-rez/Rism.git
cd Rism/app
npm ci
npm run typecheck && npm test
npx vite build --config vite.android.config.ts

# Build signed release arm64-v8a APK (requires Rust stable + aarch64-linux-android, JDK 21, Android SDK/NDK 27)
npx tauri android build --target aarch64 --config src-tauri/tauri.android.conf.json
```

See [BUILD.md](BUILD.md) and [ARCHITECTURE.md](ARCHITECTURE.md) for CI details and module layout.

---

## Roadmap

- [x] Dedicated touch-first Material 3 Android UI (bottom nav, FAB, swipeable cards, bottom sheets)
- [x] Multi-connection Rust download engine (1–16 connections) with bundled Mozilla WebPKI HTTPS
- [x] Reliable pause, resume, checkpoints &amp; live speed graph + segment map
- [x] Native Android `ACTION_SEND` Share-to-download &amp; one-tap Clipboard paste
- [x] 8 automatic categories into standalone `Rism/<Category>/`
- [x] 17 languages including full Persian &amp; Arabic RTL
- [x] Automatic signed GitHub Releases (`< 25 MB` APK, `app.rism.manager`)
- [ ] Android Foreground Service with live notification progress bar &amp; partial wakelock
- [ ] SAF / MediaStore export to public shared Downloads
- [ ] Native HLS / DASH video stream downloading on Android
- [ ] BitTorrent / magnet engine support on Android
- [ ] Multi-ABI builds (`armeabi-v7a`, `x86_64`) &amp; F-Droid packaging

---

## Contributing &amp; Security

Contributions, bug reports, and translations are welcome! Read [CONTRIBUTING.md](CONTRIBUTING.md) and the development log in [RISM_ANDROID.md](RISM_ANDROID.md). For security reports, see [SECURITY.md](SECURITY.md).

## License

Released under the [**MIT License**](LICENSE). Originally derived from [Prism Download Manager](https://github.com/FortoGraphy/prism-download-manager) (MIT); third-party notices are preserved in [THIRD_PARTY.md](THIRD_PARTY.md).
