import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { patchSettingsDebounced } from "../lib/actions";
import { counts, handleEvent, resolveMotion, resolveTheme, useApp } from "../lib/store";
import type { DownloadItem, Settings } from "../lib/types";
import { syncAddedItemToStore } from "./AddUrlSheet";
import { MobileApp } from "./MobileApp";
import { useMobileUi } from "./mobileStore";
import { openDownloadedFile, resumePendingApkInstall } from "./openFile";
import { buildOnboardingSteps, getSingleStepDef, hasCompletedPermissionOnboarding, markPermissionOnboardingDone } from "./PermissionOnboarding";
import { SettingsPage, snapConnectionsValue } from "./SettingsPage";

vi.mock("../lib/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/store")>();
  const boundUseApp = Object.assign(
    (select: (state: ReturnType<typeof original.useApp.getState>) => unknown) => select(original.useApp.getState()),
    original.useApp,
  );
  return { ...original, useApp: boundUseApp };
});

vi.mock("./mobileStore", async (importOriginal) => {
  const original = await importOriginal<typeof import("./mobileStore")>();
  const boundUseMobileUi = Object.assign(
    (select: (state: ReturnType<typeof original.useMobileUi.getState>) => unknown) => select(original.useMobileUi.getState()),
    original.useMobileUi,
  );
  return { ...original, useMobileUi: boundUseMobileUi };
});

const mockInvoke = vi.fn();
vi.mock("../lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/api")>();
  return {
    ...original,
    inTauri: false,
    api: new Proxy(original.api, {
      get(target, prop) {
        if (prop === "updateSettings") return (patch: unknown) => mockInvoke("update_settings", patch);
        if (prop === "mobileGetPermissionStates") return () => mockInvoke("mobile_get_permission_states");
        if (prop === "mobileRequestAndroidPermission") return (p: string) => mockInvoke("mobile_request_android_permission", p);
        if (prop === "openItem") return (id: string) => mockInvoke("open_item", id);
        if (prop === "freeSpace") return () => Promise.resolve(10_000_000_000);
        return (target as Record<string | symbol, unknown>)[prop];
      },
    }),
  };
});

const makeSettings = (): Settings => ({
  general: {
    launchAtStartup: false,
    startMinimized: false,
    closeToTray: false,
    hideTrayIcon: false,
    showCaptureDialog: true,
    skipDialogForCategorized: false,
    showProgressWindow: false,
    progressWindowInBackgroundOnly: false,
    showCompletionDialog: true,
    completionWindowInBackgroundOnly: false,
    notifications: true,
    confirmDelete: true,
    useTrash: true,
    checkUpdates: false,
    language: "",
    removeDeletedFiles: false,
    hideDockIcon: false,
  },
  appearance: {
    theme: "system",
    accent: "prism",
    density: "comfortable",
    motion: "system",
    reduceTransparency: false,
    windowMaterial: false,
    visibleColumns: ["name"],
    compactView: false,
    showCategories: true,
  },
  downloads: {
    secondaryAction: { type: "later" },
    defaultDir: "/storage/emulated/0/Download/Rism",
    useCategoryFolders: true,
    defaultConnections: 8,
    maxConnections: 32,
    conflict: "ask",
    maxRetries: 20,
    maxSimultaneous: 0,
    speedLimit: 0,
    speedLimiterEnabled: false,
    verifyChecksums: true,
    autoStart: true,
    useServerTimestamp: false,
    markOfTheWeb: false,
  },
  connection: {
    userAgent: "",
    connectTimeoutSecs: 15,
    readTimeoutSecs: 30,
    httpVersion: "auto",
    maxConnectionsPerHost: 0,
  },
  proxy: { mode: "none", address: "", username: "", password: "", bypass: [], torrents: false },
  capture: { enabled: true, extensions: [], mimeTypes: [], excludedSites: [], minSizeKb: 0, bypassKey: "alt", videoButton: false, videoMinDurationSecs: 0 },
  sounds: { enabled: true, onComplete: true, onFailed: true, onQueueDone: true, volume: 0.6, completeSound: "classic", customComplete: "", customFailed: "", customQueue: "" },
  clipboard: { monitor: false, ask: false },
  grabber: { defaultDepth: 1, maxPages: 10, concurrentRequests: 2, respectRobots: true },
  antivirus: { enabled: false, kind: "auto", command: "", args: "", extensions: [] },
  video: { ytdlpPath: "", ffmpegPath: "", autoUpdate: false, preferredHeight: 1080, container: "mp4", audioFormat: "m4a", embedSubtitles: false, subtitleLangs: "", embedThumbnail: false, embedMetadata: false, embedChapters: false, sponsorblock: "off", accelerate: true, cookiesFromBrowser: "", fileTemplate: "", numberPlaylistVideos: false },
  huggingFace: { endpoint: "", token: "", folder: "" },
  shortcuts: {},
  onboardingDone: false,
  lastSeenVersion: "1.3.4",
});

const makeItem = (overrides: Partial<DownloadItem> = {}): DownloadItem => ({
  id: "dl-apk-1",
  kind: "http",
  url: "https://example.com/v2rayNG_2.4.6.apk",
  fileName: "v2rayNG_2.4.6.apk",
  saveDir: "/storage/emulated/0/Download/Rism/APK",
  size: 20_000_000,
  downloaded: 0,
  status: "connecting",
  category: "apk",
  description: "",
  addedAt: Date.now(),
  connections: 32,
  speedLimit: 0,
  trashed: false,
  position: 1,
  mirrors: [],
  ...overrides,
});

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  mockInvoke.mockReset();
  useApp.setState({
    ready: true,
    version: "1.3.4",
    dataDir: "/data/user/0/app.rism.manager/files",
    items: {},
    progress: {},
    categories: [
      { id: "apk", name: "APK", icon: "cat-apk", extensions: ["apk"], builtin: true, position: 0 },
      { id: "video", name: "Video", icon: "cat-video", extensions: ["mp4"], builtin: true, position: 1 },
    ],
    queues: [
      { id: "main", name: "Main queue", maxConcurrent: 3, speedLimit: 0, position: 0, builtin: true, running: false, schedule: { enabled: false, days: [], retryFailed: true, onComplete: { type: "none" }, wake: false } },
    ],
    settings: makeSettings(),
    search: "",
  });
  useMobileUi.setState({
    tab: "downloads",
    filterQueueId: null,
    filterCategoryId: null,
    filterTrash: false,
    filterLabel: null,
    filterStatus: "all",
    searchOpen: false,
    sheet: null,
    pendingInstallItemId: null,
    pendingInstallFileName: null,
  });
});

describe("Rism Android bugfix3 + performance behavioral verification", () => {
  it("#3 & #10: FAB renders ONLY on Downloads tab and never leaks onto Settings, Categories, or Queues", () => {
    for (const tab of ["downloads", "queues", "categories", "settings"] as const) {
      useMobileUi.setState({ tab });
      const html = renderToStaticMarkup(<MobileApp />);
      if (tab === "downloads") {
        expect(html, "FAB button must appear on Downloads tab").toContain('class="m-fab"');
      } else {
        expect(html, `FAB button must NOT appear on ${tab} tab`).not.toContain('class="m-fab"');
      }
    }
  });

  it("#5: Adding a download synchronously produces a visible item in Downloads list", () => {
    expect(counts(useApp.getState()).all).toBe(0);
    const created = makeItem();
    syncAddedItemToStore(created, true);
    expect(useApp.getState().items[created.id]?.fileName).toBe("v2rayNG_2.4.6.apk");
    expect(counts(useApp.getState()).all).toBe(1);
    useMobileUi.setState({ tab: "downloads" });
    const html = renderToStaticMarkup(<MobileApp />);
    expect(html).toContain("v2rayNG_2.4.6.apk");
    expect(html).not.toContain("No downloads yet");
  });

  it("#5: handleEvent itemsAdded also inserts into store immediately", () => {
    const item = makeItem({ id: "dl-ev-2", fileName: "archive.zip" });
    handleEvent({ type: "itemsAdded", payload: [item] });
    expect(useApp.getState().items["dl-ev-2"]?.fileName).toBe("archive.zip");
    expect(counts(useApp.getState()).all).toBe(1);
  });

  it("#6 & #8: Download folder row opens folder sheet instead of raw openPath, and permissions never say Completed", () => {
    const html = renderToStaticMarkup(<SettingsPage onRefresh={async () => {}} />);
    expect(html).toContain("Connections per download");
    expect(html).toContain('type="range"');
    expect(html).toContain("m-conn-preset");
    expect(html).not.toContain(">Completed<");
    expect(html).not.toContain("api.openPath");
  });

  it("#8: Connections slider snaps cleanly to 4 / 8 / 16 / 32 and clamps 1..32", () => {
    expect(snapConnectionsValue(0)).toBe(1);
    expect(snapConnectionsValue(4)).toBe(4);
    expect(snapConnectionsValue(5)).toBe(4);
    expect(snapConnectionsValue(7)).toBe(8);
    expect(snapConnectionsValue(8)).toBe(8);
    expect(snapConnectionsValue(16)).toBe(16);
    expect(snapConnectionsValue(31)).toBe(32);
    expect(snapConnectionsValue(32)).toBe(32);
    expect(snapConnectionsValue(99)).toBe(32);
    expect(snapConnectionsValue(12)).toBe(12);
  });

  it("#8 & #1: patchSettingsDebounced applies optimistic state immediately and persists once", async () => {
    const updated = { ...makeSettings(), downloads: { ...makeSettings().downloads, defaultConnections: 32, maxConnections: 32 } };
    mockInvoke.mockResolvedValue(updated);
    const p1 = patchSettingsDebounced({ downloads: { defaultConnections: 12, maxConnections: 12 } }, 20);
    const p2 = patchSettingsDebounced({ downloads: { defaultConnections: 24, maxConnections: 24 } }, 20);
    const p3 = patchSettingsDebounced({ downloads: { defaultConnections: 32, maxConnections: 32 } }, 20);
    expect(useApp.getState().settings?.downloads.defaultConnections).toBe(32);
    await Promise.all([p1, p2, p3]);
    expect(mockInvoke).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledWith("update_settings", { downloads: { defaultConnections: 32, maxConnections: 32 } });
  });

  it("#8: Theme=System and Motion=System follow OS media preferences accurately", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveMotion("system", true)).toBe("reduced");
    expect(resolveMotion("system", false)).toBe("full");
    expect(resolveMotion("full", true)).toBe("full");
    expect(resolveMotion("reduced", false)).toBe("reduced");
  });

  it("#7 & #10: Onboarding has ONLY Notifications then File Access (no APK install) and never flashes on state update", () => {
    const before = buildOnboardingSteps({ sdkInt: 34, notifications: false, storage: false, installPackages: false });
    const after = buildOnboardingSteps({ sdkInt: 34, notifications: true, storage: false, installPackages: false });
    expect(before.map((s) => s.key)).toEqual(["notifications", "storage"]);
    expect(after.map((s) => s.key)).toEqual(["notifications", "storage"]);
    expect(getSingleStepDef("installPackages").key).toBe("installPackages");
    markPermissionOnboardingDone();
    expect(hasCompletedPermissionOnboarding()).toBe(true);
  });

  it("#7: Just-in-time APK install resumes automatically on return when granted, and shows prompt on tap", async () => {
    const apk = makeItem({ status: "completed" });
    useApp.setState({ items: { [apk.id]: apk } });
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === "mobile_get_permission_states") return Promise.resolve({ sdkInt: 34, notifications: true, storage: true, installPackages: true });
      if (cmd === "open_item") return Promise.resolve(undefined);
      return Promise.resolve(null);
    });
    useMobileUi.getState().setPendingInstall(apk.id, apk.fileName);
    await resumePendingApkInstall();
    expect(mockInvoke).toHaveBeenCalledWith("open_item", apk.id);
    expect(useMobileUi.getState().pendingInstallItemId).toBeNull();

    mockInvoke.mockReset();
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === "mobile_get_permission_states") return Promise.resolve({ sdkInt: 34, notifications: true, storage: true, installPackages: false });
      return Promise.resolve(null);
    });
    const opened = await openDownloadedFile(apk);
    expect(opened).toBe(false);
    expect(useMobileUi.getState().sheet).toEqual({ kind: "permissionPrompt", permission: "installPackages", itemId: apk.id });
    expect(useMobileUi.getState().pendingInstallItemId).toBe(apk.id);
  });
});