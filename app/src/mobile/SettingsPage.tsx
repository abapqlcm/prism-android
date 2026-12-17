// Mobile Settings tab: clean grouped Android preferences, zero desktop-only noise.

import { useEffect, useState } from "react";
import { Icon } from "../design/icons";
import { LANGUAGES } from "../lib/i18n";
import { formatBytes } from "../lib/format";
import { t } from "../lib/i18n";
import { parseRate } from "../lib/format";
import { patchSettings } from "../lib/actions";
import { api } from "../lib/api";
import type { AndroidPermissionStates } from "../lib/api";
import { useApp } from "../lib/store";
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

export function SettingsPage({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const settings = useApp((s) => s.settings);
  const version = useApp((s) => s.version);
  const dataDir = useApp((s) => s.dataDir);
  const openSheet = useMobileUi((s) => s.openSheet);
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const [speedInput, setSpeedInput] = useState("");
  const [editingSpeed, setEditingSpeed] = useState(false);
  const [perms, setPerms] = useState<AndroidPermissionStates | null>(null);

  useEffect(() => {
    if (!dataDir) return;
    const probeDir = useApp.getState().settings?.downloads.defaultDir || dataDir;
    void api.freeSpace(probeDir).then((b) => (b != null ? setFreeBytes(b) : api.freeSpace(dataDir).then(setFreeBytes))).catch(() => undefined);
    void api.mobileGetPermissionStates().then(setPerms).catch(() => undefined);
  }, [dataDir]);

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

  const currentSpeedText = d.speedLimit > 0 ? formatBytes(d.speedLimit) + "/s" : t("Unlimited");
  const maxConns = 32;
  const clampedConns = Math.max(1, Math.min(maxConns, d.defaultConnections || 8));

  const setConnections = (nextRaw: number) => {
    haptic("light");
    const next = Math.max(1, Math.min(maxConns, nextRaw));
    void patchSettings({ downloads: { defaultConnections: next, maxConnections: next } });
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
      <div className="m-card-list" style={{ gap: 18 }}>
        {/* Appearance */}
        <SectionCard title={t("Appearance")}>
          <SettingRow icon="moon" title={t("Theme")} />
          <div className="m-swatches" style={{ paddingTop: 0 }}>
            {(["dark", "light", "system"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`m-pill-opt${a.theme === mode ? " is-active" : ""}`}
                style={{ flex: 1, justifyContent: "center" }}
                onClick={() => void patchSettings({ appearance: { theme: mode } })}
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
                  onClick={() => void patchSettings({ appearance: { accent: acc.id } })}
                >
                  {active ? <Icon name="check" size={16} strokeWidth={2.5} /> : null}
                </button>
              );
            })}
          </div>
          <SettingRow icon="bolt" title={t("Motion")} />
          <div className="m-swatches" style={{ paddingTop: 0, paddingBottom: 14 }}>
            {(["system", "full", "reduced"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`m-pill-opt${a.motion === m ? " is-active" : ""}`}
                style={{ flex: 1, justifyContent: "center" }}
                onClick={() => void patchSettings({ appearance: { motion: m } })}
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
            description={d.defaultDir || "/storage/emulated/0/Download/Rism"}
            onClick={() => {
              haptic("light");
              void api.openPath(d.defaultDir || "/storage/emulated/0/Download/Rism").catch(() => undefined);
            }}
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
          <SettingRow
            icon="activity"
            title={t("Connections per download")}
            description="1–32"
            right={
              <div className="m-stepper">
                <button
                  type="button"
                  className="m-stepper__btn"
                  aria-label={t("Connections per download")}
                  disabled={clampedConns <= 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    setConnections(clampedConns - 1);
                  }}
                >
                  <Icon name="minus" size={15} />
                </button>
                <span className="m-stepper__val m-tnum">{clampedConns}</span>
                <button
                  type="button"
                  className="m-stepper__btn"
                  aria-label={t("Connections per download")}
                  disabled={clampedConns >= maxConns}
                  onClick={(e) => {
                    e.stopPropagation();
                    setConnections(clampedConns + 1);
                  }}
                >
                  <Icon name="plus" size={15} />
                </button>
              </div>
            }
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
              setEditingSpeed(true);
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

        {/* Permissions */}
        {perms ? (
          <SectionCard title={t("Notifications")}>
            <SettingRow
              icon="bell"
              title={t("Notifications")}
              value={perms.notifications ? t("Completed") : t("Allow")}
              onClick={() => {
                haptic("light");
                void (perms.notifications ? api.mobileOpenAppSettings() : api.mobileRequestAndroidPermission("notifications"))
                  .finally(() => api.mobileGetPermissionStates().then(setPerms).catch(() => undefined));
              }}
            />
            <SettingRow
              icon="folder"
              title={t("Download folder")}
              value={perms.storage ? t("Completed") : t("Allow")}
              onClick={() => {
                haptic("light");
                void (perms.storage ? api.mobileOpenAppSettings() : api.mobileRequestAndroidPermission("storage"))
                  .finally(() => api.mobileGetPermissionStates().then(setPerms).catch(() => undefined));
              }}
            />
            <SettingRow
              icon="programs"
              title="APK"
              value={perms.installPackages ? t("Completed") : t("Allow")}
              onClick={() => {
                haptic("light");
                void (perms.installPackages ? api.mobileOpenAppSettings() : api.mobileRequestAndroidPermission("installPackages"))
                  .finally(() => api.mobileGetPermissionStates().then(setPerms).catch(() => undefined));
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
