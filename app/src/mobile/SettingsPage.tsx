// Mobile Settings tab: clean grouped Android preferences, smooth 1–32 connections control,
// scoped SAF folder picker/viewer, accurate permission labels, and debounced writes.

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../design/icons";
import { patchSettings, patchSettingsDebounced } from "../lib/actions";
import { api, type AndroidPermissionStates } from "../lib/api";
import { formatBytes, parseRate } from "../lib/format";
import { LANGUAGES, t } from "../lib/i18n";
import { resolveMotion, resolveTheme, useApp } from "../lib/store";
import { toast } from "../lib/ui";
import { haptic } from "./haptics";
import {
  MobileEmptyState,
  MobileSwitch,
  SectionCard,
  SettingRow,
} from "./MobilePrimitives";
import { PullToRefresh } from "./PullToRefresh";
import { useMobileUi } from "./mobileStore";

const ACCENTS = [
  { id: "prism", color: "#7c6cff" },
  { id: "cyan", color: "#2fcbe6" },
  { id: "emerald", color: "#2ed3a9" },
  { id: "amber", color: "#f2c14e" },
  { id: "rose", color: "#ff7f8f" },
  { id: "graphite", color: "#9ba1b4" },
] as const;

const MAX_CONNS = 32;
const MIN_CONNS = 1;
const CONN_PRESETS = [4, 8, 16, 32] as const;
const SNAP_THRESHOLD = 1;

export function snapConnectionsValue(raw: number): number {
  const clamped = Math.max(MIN_CONNS, Math.min(MAX_CONNS, Math.round(raw)));
  for (const preset of CONN_PRESETS) {
    if (Math.abs(clamped - preset) <= SNAP_THRESHOLD) return preset;
  }
  return clamped;
}

interface ConnectionsControlProps {
  value: number;
  onPreview: (next: number) => void;
  onCommit: (next: number) => void;
}

/**
 * Touch-friendly 1–32 connections control: smooth range slider with preset snap,
 * one-tap preset chips (4 / 8 / 16 / 32), and hold-to-repeat +/- buttons.
 * Local preview state updates at 60fps and persists once debounced.
 */
const ConnectionsControl = memo(function ConnectionsControl({
  value,
  onPreview,
  onCommit,
}: ConnectionsControlProps) {
  const [localVal, setLocalVal] = useState(() => Math.max(MIN_CONNS, Math.min(MAX_CONNS, value || 8)));
  const draggingRef = useRef(false);
  const latestRef = useRef(localVal);
  const lastPresetRef = useRef<number | null>(null);
  const repeatTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!draggingRef.current) {
      const clamped = Math.max(MIN_CONNS, Math.min(MAX_CONNS, value || 8));
      latestRef.current = clamped;
      setLocalVal(clamped);
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (repeatTimeoutRef.current) clearTimeout(repeatTimeoutRef.current);
      if (repeatIntervalRef.current) clearInterval(repeatIntervalRef.current);
    };
  }, []);

  const updateLocal = useCallback(
    (raw: number, commitNow = false) => {
      const snapped = snapConnectionsValue(raw);
      const isPreset = (CONN_PRESETS as readonly number[]).includes(snapped);
      if (isPreset && lastPresetRef.current !== snapped) {
        lastPresetRef.current = snapped;
        haptic("light");
      } else if (!isPreset) {
        lastPresetRef.current = null;
      }
      latestRef.current = snapped;
      setLocalVal(snapped);
      onPreview(snapped);
      if (commitNow) onCommit(snapped);
    },
    [onPreview, onCommit],
  );

  const stopRepeat = useCallback(() => {
    if (repeatTimeoutRef.current) {
      clearTimeout(repeatTimeoutRef.current);
      repeatTimeoutRef.current = null;
    }
    if (repeatIntervalRef.current) {
      clearInterval(repeatIntervalRef.current);
      repeatIntervalRef.current = null;
    }
  }, []);

  const startRepeat = useCallback(
    (delta: number) => {
      stopRepeat();
      draggingRef.current = true;
      updateLocal(latestRef.current + delta, false);
      repeatTimeoutRef.current = setTimeout(() => {
        repeatIntervalRef.current = setInterval(() => {
          const next = Math.max(MIN_CONNS, Math.min(MAX_CONNS, latestRef.current + delta));
          if (next === latestRef.current) {
            stopRepeat();
            return;
          }
          updateLocal(next, false);
        }, 65);
      }, 320);
    },
    [stopRepeat, updateLocal],
  );

  const finishInteraction = useCallback(() => {
    stopRepeat();
    if (draggingRef.current) {
      draggingRef.current = false;
      onCommit(latestRef.current);
    }
  }, [stopRepeat, onCommit]);

  const sliderPct = ((localVal - MIN_CONNS) / (MAX_CONNS - MIN_CONNS)) * 100;

  return (
    <div className="m-conn-control">
      <div className="m-conn-control__top">
        <span className="m-row__icon" aria-hidden="true">
          <Icon name="activity" size={19} />
        </span>
        <div className="m-conn-control__meta">
          <span className="m-row__title">{t("Connections per download")}</span>
          <span className="m-row__desc">1–32</span>
        </div>
        <span className="m-conn-control__badge m-tnum" aria-live="polite">
          {localVal}
        </span>
      </div>

      <div className="m-conn-slider-row">
        <button
          type="button"
          className="m-stepper__btn"
          aria-label={t("Connections per download")}
          disabled={localVal <= MIN_CONNS}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            startRepeat(-1);
          }}
          onPointerUp={finishInteraction}
          onPointerLeave={finishInteraction}
          onPointerCancel={finishInteraction}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              updateLocal(latestRef.current - 1, true);
            }
          }}
        >
          <Icon name="minus" size={15} />
        </button>
        <input
          type="range"
          className="m-range"
          min={MIN_CONNS}
          max={MAX_CONNS}
          step={1}
          value={localVal}
          aria-label={t("Connections per download")}
          aria-valuenow={localVal}
          aria-valuemin={MIN_CONNS}
          aria-valuemax={MAX_CONNS}
          style={{ "--range-pct": `${sliderPct}%` } as React.CSSProperties}
          onPointerDown={() => {
            draggingRef.current = true;
          }}
          onChange={(e) => {
            draggingRef.current = true;
            updateLocal(Number(e.target.value), false);
          }}
          onPointerUp={finishInteraction}
          onPointerCancel={finishInteraction}
          onBlur={finishInteraction}
        />
        <button
          type="button"
          className="m-stepper__btn"
          aria-label={t("Connections per download")}
          disabled={localVal >= MAX_CONNS}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            startRepeat(1);
          }}
          onPointerUp={finishInteraction}
          onPointerLeave={finishInteraction}
          onPointerCancel={finishInteraction}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              updateLocal(latestRef.current + 1, true);
            }
          }}
        >
          <Icon name="plus" size={15} />
        </button>
      </div>

      <div className="m-conn-presets" role="group" aria-label={t("Connections per download")}>
        {CONN_PRESETS.map((preset) => {
          const active = localVal === preset;
          return (
            <button
              key={preset}
              type="button"
              className={`m-conn-preset m-tnum${active ? " is-active" : ""}`}
              aria-pressed={active}
              onClick={() => {
                draggingRef.current = false;
                lastPresetRef.current = preset;
                haptic("light");
                latestRef.current = preset;
                setLocalVal(preset);
                onPreview(preset);
                onCommit(preset);
              }}
            >
              {preset}
            </button>
          );
        })}
      </div>
    </div>
  );
});

export function SettingsPage({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const settings = useApp((s) => s.settings);
  const version = useApp((s) => s.version);
  const dataDir = useApp((s) => s.dataDir);
  const openSheet = useMobileUi((s) => s.openSheet);
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const [speedInput, setSpeedInput] = useState("");
  const [editingSpeed, setEditingSpeed] = useState(false);
  const [perms, setPerms] = useState<AndroidPermissionStates | null>(null);
  const [themeTick, setThemeTick] = useState(0);

  useEffect(() => {
    let alive = true;
    const loadInfo = () => {
      const probeDir = useApp.getState().settings?.downloads.defaultDir || dataDir;
      if (probeDir) {
        void api
          .freeSpace(probeDir)
          .then((b) => (alive ? (b != null ? setFreeBytes(b) : api.freeSpace(dataDir).then(setFreeBytes)) : undefined))
          .catch(() => undefined);
      }
      void api.mobileGetPermissionStates().then((st) => {
        if (alive) setPerms(st);
      }).catch(() => undefined);
    };
    loadInfo();
    const onFocus = () => loadInfo();
    const onTheme = () => setThemeTick((n) => n + 1);
    window.addEventListener("focus", onFocus);
    window.addEventListener("rism:resume", onFocus);
    const darkMq = window.matchMedia?.("(prefers-color-scheme: dark)");
    darkMq?.addEventListener?.("change", onTheme);
    return () => {
      alive = false;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("rism:resume", onFocus);
      darkMq?.removeEventListener?.("change", onTheme);
    };
  }, [dataDir]);

  const handlePreviewConnections = useCallback((next: number) => {
    void patchSettingsDebounced({ downloads: { defaultConnections: next, maxConnections: next } }, 260);
  }, []);

  const handleCommitConnections = useCallback((next: number) => {
    void patchSettingsDebounced({ downloads: { defaultConnections: next, maxConnections: next } }, 120);
  }, []);

  if (!settings) {
    return (
      <PullToRefresh onRefresh={onRefresh}>
        <MobileEmptyState icon="settings" title={t("Settings")} description="" />
      </PullToRefresh>
    );
  }

  const g = settings.general;
  const d = settings.downloads;
  const c = settings.connection;
  const a = settings.appearance;
  const snd = settings.sounds;
  void themeTick;
  const effectiveTheme = resolveTheme(a.theme);
  const effectiveMotion = resolveMotion(a.motion);

  const currentSpeedText = d.speedLimit > 0 ? formatBytes(d.speedLimit) + "/s" : t("Unlimited");
  const clampedConns = Math.max(MIN_CONNS, Math.min(MAX_CONNS, d.defaultConnections || 8));
  const downloadDir = d.defaultDir || "/storage/emulated/0/Download/Rism";

  const openFolderActions = () => {
    haptic("light");
    openSheet({ kind: "folder" });
  };

  const saveSpeedLimit = () => {
    const trimmed = speedInput.trim();
    setEditingSpeed(false);
    if (!trimmed) {
      void patchSettings({ downloads: { speedLimit: 0, speedLimiterEnabled: false } });
      toast(t("Speed limit removed"), { ms: 2000 });
      return;
    }
    const rate = parseRate(trimmed);
    if (rate > 0) {
      void patchSettings({ downloads: { speedLimit: rate, speedLimiterEnabled: true } });
      toast(t("Limited to {speed}", { speed: formatBytes(rate) + "/s" }), { kind: "success", ms: 2200 });
    }
  };

  return (
    <PullToRefresh onRefresh={onRefresh}>
      <div className="m-card-list m-settings-list" style={{ gap: 18 }}>
        {/* Appearance */}
        <SectionCard title={t("Appearance")}>
          <SettingRow
            icon="moon"
            title={t("Theme")}
            value={effectiveTheme === "dark" ? t("Dark") : t("Light")}
          />
          <div className="m-swatches" style={{ paddingTop: 0 }}>
            {(["dark", "light", "system"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`m-pill-opt${a.theme === mode ? " is-active" : ""}`}
                style={{ flex: 1, justifyContent: "center" }}
                onClick={() => {
                  haptic("light");
                  void patchSettings({ appearance: { theme: mode } });
                }}
              >
                <span>{mode === "dark" ? t("Dark") : mode === "light" ? t("Light") : t("System")}</span>
              </button>
            ))}
          </div>
          <SettingRow icon="prism" title={t("Accent colour")} />
          <div className="m-swatches" style={{ paddingTop: 0 }}>
            {ACCENTS.map((acc) => {
              const active = (a.accent || "prism") === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  aria-label={acc.id}
                  className={`m-swatch${active ? " is-active" : ""}`}
                  style={{ background: acc.color }}
                  onClick={() => {
                    haptic("light");
                    void patchSettings({ appearance: { accent: acc.id } });
                  }}
                >
                  {active ? <Icon name="check" size={16} strokeWidth={2.5} /> : null}
                </button>
              );
            })}
          </div>
          <SettingRow
            icon="bolt"
            title={t("Motion")}
            value={effectiveMotion === "reduced" ? t("Reduced") : t("Full")}
          />
          <div className="m-swatches" style={{ paddingTop: 0, paddingBottom: 14 }}>
            {(["system", "full", "reduced"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`m-pill-opt${a.motion === m ? " is-active" : ""}`}
                style={{ flex: 1, justifyContent: "center" }}
                onClick={() => {
                  haptic("light");
                  void patchSettings({ appearance: { motion: m } });
                }}
              >
                <span>{m === "system" ? t("System") : m === "full" ? t("Full") : t("Reduced")}</span>
              </button>
            ))}
          </div>
        </SectionCard>

        {/* Downloads */}
        <SectionCard title={t("Downloads")}>
          <SettingRow
            icon="folder"
            title={t("Download folder")}
            description={downloadDir}
            value={t("Open folder")}
            onClick={openFolderActions}
          />
          <SettingRow
            icon="bolt"
            title={t("Downloads at once")}
            description={t("0 = no limit. The others wait and start as downloads finish, queues included")}
            value={String(d.maxSimultaneous)}
            onClick={() => {
              const steps = [1, 2, 3, 5, 8, 0];
              const next = steps[(steps.indexOf(d.maxSimultaneous) + 1) % steps.length];
              void patchSettings({ downloads: { maxSimultaneous: next } });
            }}
          />
          <ConnectionsControl
            value={clampedConns}
            onPreview={handlePreviewConnections}
            onCommit={handleCommitConnections}
          />
          <SettingRow
            icon="speed-limiter"
            title={t("Global speed limiter")}
            description={currentSpeedText}
            right={
              <MobileSwitch
                checked={d.speedLimiterEnabled}
                ariaLabel={t("Global speed limiter")}
                onChange={(on) => void patchSettings({ downloads: { speedLimiterEnabled: on } })}
              />
            }
            onClick={() => {
              setSpeedInput(d.speedLimit > 0 ? formatBytes(d.speedLimit) + "/s" : "");
              setEditingSpeed((v) => !v);
            }}
          />
          {editingSpeed ? (
            <div style={{ padding: "0 16px 14px", display: "flex", gap: 8 }}>
              <input
                className="m-input"
                placeholder={t("e.g. 500k, 2M, 1.5 MB/s. Empty = unlimited.")}
                value={speedInput}
                onChange={(e) => setSpeedInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveSpeedLimit();
                }}
              />
              <button type="button" className="m-btn m-btn--primary m-btn--sm" onClick={saveSpeedLimit}>
                {t("Save")}
              </button>
            </div>
          ) : null}
          <SettingRow
            icon="play"
            title={t("Start downloads automatically")}
            right={
              <MobileSwitch
                checked={d.autoStart}
                ariaLabel={t("Start downloads automatically")}
                onChange={(on) => void patchSettings({ downloads: { autoStart: on } })}
              />
            }
          />
          <SettingRow
            icon="shield"
            title={t("Verify checksums when known")}
            right={
              <MobileSwitch
                checked={d.verifyChecksums}
                ariaLabel={t("Verify checksums when known")}
                onChange={(on) => void patchSettings({ downloads: { verifyChecksums: on } })}
              />
            }
          />
          <SettingRow
            icon="folder-open"
            title={t("Sort into category folders")}
            description="Video → Rism/Video, Programs → Rism/Programs"
            right={
              <MobileSwitch
                checked={d.useCategoryFolders}
                ariaLabel={t("Sort into category folders")}
                onChange={(on) => void patchSettings({ downloads: { useCategoryFolders: on } })}
              />
            }
          />
          <SettingRow
            icon="bell"
            title={t("Show the Download File dialog")}
            right={
              <MobileSwitch
                checked={g.showCaptureDialog}
                ariaLabel={t("Show the Download File dialog")}
                onChange={(on) => void patchSettings({ general: { showCaptureDialog: on } })}
              />
            }
          />
        </SectionCard>

        {/* Permissions (describes setting state — never shows download "Completed") */}
        {perms ? (
          <SectionCard title={t("System")}>
            <SettingRow
              icon="bell"
              title={t("Notifications")}
              description={perms.notifications ? t("System notifications") : t("Off")}
              value={perms.notifications ? t("Active") : t("Allow")}
              onClick={() => {
                haptic("light");
                if (perms.notifications) {
                  void api.mobileOpenAppSettings();
                } else {
                  openSheet({ kind: "permissionPrompt", permission: "notifications" });
                }
              }}
            />
            <SettingRow
              icon="folder"
              title={t("Download folder")}
              description={downloadDir}
              value={perms.storage ? t("Ready") : t("Allow")}
              onClick={() => {
                haptic("light");
                if (perms.storage) {
                  openSheet({ kind: "folder" });
                } else {
                  openSheet({ kind: "permissionPrompt", permission: "storage" });
                }
              }}
            />
            <SettingRow
              icon="programs"
              title={t("APK")}
              description={perms.installPackages ? t("Ready") : t("Settings")}
              value={perms.installPackages ? t("Active") : t("Allow")}
              onClick={() => {
                haptic("light");
                if (perms.installPackages) {
                  void api.mobileOpenAppSettings();
                } else {
                  openSheet({ kind: "permissionPrompt", permission: "installPackages" });
                }
              }}
            />
          </SectionCard>
        ) : null}

        {/* General & Notifications */}
        <SectionCard title={t("General")}>
          <SettingRow
            icon="bell"
            title={t("System notifications")}
            description={t("When downloads finish or fail while Rism is in the background")}
            right={
              <MobileSwitch
                checked={g.notifications}
                ariaLabel={t("System notifications")}
                onChange={(on) => void patchSettings({ general: { notifications: on } })}
              />
            }
          />
          <SettingRow
            icon="trash"
            title={t("Use the trash")}
            description={t("Deleted downloads can be restored until you empty the trash")}
            right={
              <MobileSwitch
                checked={g.useTrash}
                ariaLabel={t("Use the trash")}
                onChange={(on) => void patchSettings({ general: { useTrash: on } })}
              />
            }
          />
          <SettingRow
            icon="warning"
            title={t("Confirm before deleting")}
            right={
              <MobileSwitch
                checked={g.confirmDelete}
                ariaLabel={t("Confirm before deleting")}
                onChange={(on) => void patchSettings({ general: { confirmDelete: on } })}
              />
            }
          />
          <SettingRow
            icon="play"
            title={t("Play sounds")}
            right={
              <MobileSwitch
                checked={snd.enabled}
                ariaLabel={t("Play sounds")}
                onChange={(on) => void patchSettings({ sounds: { enabled: on } })}
              />
            }
          />
          <SettingRow
            icon="globe"
            title={t("Language")}
            description={t("Rism follows your system's language unless you pick one here")}
            right={
              <select
                className="m-select"
                style={{ width: "auto", minHeight: 38, padding: "6px 10px", fontSize: 13 }}
                aria-label={t("Language")}
                value={g.language || ""}
                onChange={(e) => void patchSettings({ general: { language: e.target.value } })}
              >
                <option value="">{t("System")}</option>
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
            }
          />
        </SectionCard>

        {/* Connection */}
        <SectionCard title={t("Connection")}>
          <SettingRow
            icon="globe"
            title={t("HTTP version")}
            right={
              <select
                className="m-select"
                style={{ width: "auto", minHeight: 38, padding: "6px 10px", fontSize: 13 }}
                aria-label={t("HTTP version")}
                value={c.httpVersion}
                onChange={(e) =>
                  void patchSettings({
                    connection: { httpVersion: e.target.value as "http1" | "auto" | "http3" },
                  })
                }
              >
                <option value="auto">{t("Automatic")}</option>
                <option value="http1">HTTP/1.1</option>
                <option value="http3">HTTP/3</option>
              </select>
            }
          />
          <SettingRow
            icon="hard-drive"
            title={t("Data folder")}
            description={dataDir || "—"}
            value={freeBytes != null ? formatBytes(freeBytes) : undefined}
          />
        </SectionCard>

        {/* Statistics & About */}
        <SectionCard title={t("Statistics")}>
          <SettingRow
            icon="stats"
            title={t("Statistics")}
            description={t("By category")}
            onClick={() => openSheet({ kind: "stats" })}
          />
          <SettingRow
            icon="info"
            title={t("About Rism")}
            value={t("Version {version}", { version: version || "1.3.4" })}
          />
        </SectionCard>
      </div>
    </PullToRefresh>
  );
}