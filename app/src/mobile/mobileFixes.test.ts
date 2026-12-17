import { describe, expect, it } from "vitest";
import { progressOf } from "../lib/present";
import type { DownloadItem, Progress } from "../lib/types";

// Vitest stubs CSS imports, so read source files from disk (same pattern as layers.test.ts).
declare const process: { getBuiltinModule(id: "node:fs"): { readFileSync(path: URL, encoding: "utf8"): string } };
const read = (rel: string) => process.getBuiltinModule("node:fs").readFileSync(new URL(rel, import.meta.url), "utf8");

const SOURCES = import.meta.glob(
  [
    "./AddUrlSheet.tsx",
    "./DownloadCard.tsx",
    "./ItemDetailsSheet.tsx",
    "./MobileApp.tsx",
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
  saveDir: "/storage/emulated/0/Rism/APK",
  size: 10_000,
  downloaded: 2_500,
  status: "downloading",
  category: "apk",
  description: "",
  addedAt: 1_700_000_000_000,
  connections: 8,
  speedLimit: 0,
  trashed: false,
  position: 0,
  mirrors: [],
  ...overrides,
});

describe("Android mobile fixes", () => {
  it("shows an indeterminate bar until the size is known, then real progress", () => {
    const item = baseItem({ size: null, downloaded: 0 });
    const connecting: Progress = { id: item.id, status: "connecting", downloaded: 0, size: null, speed: 0, connections: 0 };
    expect(progressOf(item, connecting).fraction).toBeNull();
    const active = { ...item, size: 10_000, downloaded: 2_500 };
    const dl: Progress = { id: item.id, status: "downloading", downloaded: 2_500, size: 10_000, speed: 1_000, etaSecs: 8, connections: 4 };
    expect(progressOf(active, dl).fraction).toBeCloseTo(0.25);
  });

  it("the indeterminate bar is one GPU transform animation, without the shimmer overlay", () => {
    const css = read("./mobile.css");
    expect(css).toContain("@keyframes m-indeterminate");
    expect(css).toMatch(/m-indeterminate[^{]*\{[^}]*translate3d\(-110%, 0, 0\)/);
    expect(css).not.toContain(".m-bar__fill::after");
    expect(css).not.toContain("m-shimmer");
  });

  it("tabs switch without the wait-mode exit animation or the boot skeleton", () => {
    const app = src("MobileApp.tsx");
    expect(app).not.toContain('mode="wait"');
    expect(app).not.toContain("MobileBootSkeleton");
  });

  it("the download card carries percent, sizes, speed, ETA and direct actions", () => {
    const card = src("DownloadCard.tsx");
    expect(card).toContain("m-card__pct");
    expect(card).toContain("formatDuration(effectiveEta)");
    expect(card).toContain("formatSpeed(speed)");
    expect(card).toContain("m-card__cta--delete");
    expect(card).toContain("onMoreActions");
  });

  it("the details sheet shows real speed, time left and added date with a speed graph", () => {
    const details = src("ItemDetailsSheet.tsx");
    expect(details).toContain('t("Time left")');
    expect(details).toContain("formatDate(item.addedAt)");
    expect(details).toContain("<SpeedChart");
  });

  it("the clipboard button sits beside the address field and reads the clipboard natively first", () => {
    expect(src("AddUrlSheet.tsx")).toContain("m-input-row");
    expect(src("win.ts")).toMatch(/export async function readClipboardText[\s\S]*if \(inTauri\)[\s\S]*clipboard_read/);
    const kt = read("../../src-tauri/gen/android/app/src/main/java/app/rism/manager/MainActivity.kt");
    expect(kt).toContain("fun readClipboardText()");
    expect(kt).toContain("fun writeClipboardText(");
  });

  it("connections are capped at 16 by a stepper and Rism/ path is standalone", () => {
    const settings = src("SettingsPage.tsx");
    expect(settings).toContain("const maxConns = 16");
    expect(settings).toContain("m-stepper");
    expect(settings).not.toContain("24, 32");
    expect(settings).toContain("Rism/Video");
    expect(settings).not.toContain("Downloads/Video");
    const kt = read("../../src-tauri/gen/android/app/src/main/java/app/rism/manager/MainActivity.kt");
    expect(kt).toContain("getExternalFilesDir(null)");
    expect(kt).not.toContain("getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)");
    expect(kt).toContain("package app.rism.manager");
    expect(kt).not.toContain("dev.prism.manager");
    const gradle = read("../../src-tauri/gen/android/app/build.gradle.kts");
    expect(gradle).toContain('applicationId = "app.rism.manager"');
    expect(gradle).toContain('namespace = "app.rism.manager"');
    const tauriAndroid = read("../../src-tauri/tauri.android.conf.json");
    expect(tauriAndroid).toContain('"identifier": "app.rism.manager"');
    const cmdsRs = read("../../src-tauri/src/mobile/commands.rs");
    expect(cmdsRs).toContain('"app.rism.manager.MainActivity"');
    expect(cmdsRs).not.toContain("dev.prism.manager");
  });
});
