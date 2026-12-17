import { describe, expect, it } from "vitest";
import { progressOf } from "../lib/present";
import { humanizeError } from "../lib/ui";
import type { DownloadItem, Progress } from "../lib/types";

declare const process: { getBuiltinModule(id: "node:fs"): { readFileSync(path: URL, encoding: "utf8"): string } };
const read = (rel: string) => process.getBuiltinModule("node:fs").readFileSync(new URL(rel, import.meta.url), "utf8");

const SOURCES = import.meta.glob(
  [
    "./AddUrlSheet.tsx",
    "./DownloadCard.tsx",
    "./ItemDetailsSheet.tsx",
    "./MobileApp.tsx",
    "./PermissionOnboarding.tsx",
    "./SettingsPage.tsx",
    "../lib/win.ts",
  ],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;
const src = (name: string) => SOURCES[`./${name}`] ?? SOURCES[`../lib/${name}`] ?? "";

const baseItem = (overrides: Partial<DownloadItem> = {}): DownloadItem => ({
  id: "item-1",
  kind: "http",
  url: "https://example.com/app.apk",
  fileName: "app.apk",
  saveDir: "/storage/emulated/0/Download/Rism/APK",
  size: 10_000,
  downloaded: 2_500,
  status: "downloading",
  category: "apk",
  description: "",
  addedAt: 1_700_000_000_000,
  connections: 16,
  speedLimit: 0,
  trashed: false,
  position: 0,
  mirrors: [],
  ...overrides,
});

describe("Rism Android Phase 2 fixes", () => {
  it("switches progress bar from indeterminate to determinate once size is known", () => {
    const item = baseItem({ size: null, downloaded: 0 });
    const connecting: Progress = { id: item.id, status: "connecting", downloaded: 0, size: null, speed: 0, connections: 0 };
    expect(progressOf(item, connecting).fraction).toBeNull();
    const active = { ...item, size: 10_000, downloaded: 2_500 };
    const dl: Progress = { id: item.id, status: "downloading", downloaded: 2_500, size: 10_000, speed: 1_000, etaSecs: 8, connections: 16 };
    expect(progressOf(active, dl).fraction).toBeCloseTo(0.25);
  });

  it("uses GPU translate3d indeterminate bar without white glitch or mode=wait black flash", () => {
    const css = read("./mobile.css");
    expect(css).toContain("@keyframes m-indeterminate");
    expect(css).toMatch(/m-indeterminate[^{]*\{[^}]*translate3d\(-110%, 0, 0\)/);
    expect(css).not.toContain(".m-bar__fill::after");
    expect(css).toContain("backdrop-filter: blur");
    expect(src("MobileApp.tsx")).not.toContain('mode="wait"');
  });

  it("declares foreground dataSync service and runtime permissions in AndroidManifest.xml", () => {
    const manifest = read("../../src-tauri/gen/android/app/src/main/AndroidManifest.xml");
    expect(manifest).toContain("android.permission.POST_NOTIFICATIONS");
    expect(manifest).toContain("android.permission.FOREGROUND_SERVICE");
    expect(manifest).toContain("android.permission.FOREGROUND_SERVICE_DATA_SYNC");
    expect(manifest).toContain("android.permission.REQUEST_INSTALL_PACKAGES");
    expect(manifest).toContain("android.permission.MANAGE_EXTERNAL_STORAGE");
    expect(manifest).toContain('android:foregroundServiceType="dataSync"');
    expect(manifest).toContain(".RismDownloadService");
  });

  it("opens files via FileProvider JNI bridge (no broken opener string arg) and sanitizes raw Java errors", () => {
    const cmds = read("../../src-tauri/src/mobile/commands.rs");
    expect(cmds).not.toContain("app.opener().open_path");
    expect(cmds).toContain("android_jni::open_file");
    expect(cmds).toContain("application/vnd.android.package-archive");
    const sanitized = humanizeError(
      "Cannot construct instance of app.tauri.opener.OpenArgs (no String-argument constructor)",
      "Could not open the file",
    );
    expect(sanitized).toBe("Could not open the file");
    expect(sanitized).not.toContain("OpenArgs");
  });

  it("unifies on canonical /storage/emulated/0/Download/Rism and caps connections at 1-32", () => {
    const kt = read("../../src-tauri/gen/android/app/src/main/java/app/rism/manager/MainActivity.kt");
    expect(kt).toContain("Environment.DIRECTORY_DOWNLOADS");
    expect(kt).toContain("MediaStore.Downloads.RELATIVE_PATH");
    expect(kt).toContain("package app.rism.manager");
    expect(kt).not.toContain("getExternalFilesDir(null)");
    const settings = src("SettingsPage.tsx");
    expect(settings).toContain("const maxConns = 32");
    expect(settings).toContain("m-stepper");
  });

  it("shows luxury pre-permission onboarding with Allow and Not now before any system dialog", () => {
    const onb = src("PermissionOnboarding.tsx");
    expect(onb).toContain('t("Allow")');
    expect(onb).toContain('t("Not now")');
    expect(onb).toContain("mobileRequestAndroidPermission");
    expect(onb).toContain("m-onb__card");
  });

  it("warns on duplicate URLs with Open/Download again and keeps Add-URL layout stable", () => {
    const addUrl = src("AddUrlSheet.tsx");
    expect(addUrl).toContain("m-input-row");
    expect(addUrl).toContain("m-dup-card");
    expect(addUrl).toContain("Already in your downloads");
    expect(addUrl).toContain("m-share-card--compact");
    expect(src("win.ts")).toMatch(/export async function readClipboardText[\s\S]*if \(inTauri\)[\s\S]*clipboard_read/);
  });

  it("shows completion toast with Open action and direct card actions", () => {
    const app = src("MobileApp.tsx");
    expect(app).toContain("Download complete: {name}");
    const card = src("DownloadCard.tsx");
    expect(card).toContain("m-card__cta--delete");
    expect(card).toContain("CompletionCheck");
  });
});
