// Download details bottom sheet: live metrics, speed chart, clean 32-connection list (no run-together text),
// explicit Delete (no Trash), portaled cleanly with zero ghosting.

import { useState } from "react";
import { Icon } from "../design/icons";
import { api } from "../lib/api";
import { formatBytes, formatDate, formatDuration, formatSpeed } from "../lib/format";
import { t } from "../lib/i18n";
import {
  bytesLine,
  canPause,
  canResume,
  formatPct,
  progressOf,
  statusView,
} from "../lib/present";
import { useApp } from "../lib/store";
import type { SegmentInfo } from "../lib/types";
import { attempt, toast } from "../lib/ui";
import { copyText } from "../lib/win";
import { useItemDetails } from "../components/useItemDetails";
import { FileMap, SpeedChart } from "../components/Visuals";
import { BottomSheet } from "./BottomSheet";
import { AnimatedSpeed, CompletionCheck, MobileFileTile, MobileProgressBar } from "./MobilePrimitives";
import { openDownloadedFile } from "./openFile";
import { friendlyDownloadError } from "./storageErrors";
import { useMobileUi } from "./mobileStore";

const SPECTRUM = ["#8b7bff", "#6a8cff", "#46a8ff", "#2fcbe6", "#2ed3a9", "#7ad66a", "#f2c14e", "#ff7f8f"];

/** Clean mobile connection table showing ALL active connections (up to 32) with crisp separated columns. */
export function MobileConnectionsList({ segments }: { segments: SegmentInfo[] }) {
  const active = segments.filter((s) => s.state === "active");
  if (active.length === 0) {
    return <div className="m-row__desc">{t("No active connections.")}</div>;
  }
  const topSpeed = Math.max(1, ...active.map((s) => s.speed || 0));
  return (
    <div className="m-conn-table" role="list">
      {active.map((s, i) => {
        const span = Math.max(1, s.end - s.start);
        const frac = Math.min(1, Math.max(0, (s.pos - s.start) / span));
        const color = SPECTRUM[i % SPECTRUM.length];
        return (
          <div key={`${s.start}-${s.end}-${i}`} className="m-conn-row" role="listitem">
            <span className="m-conn-row__id m-tnum" style={{ color }}>{`#${String(i + 1).padStart(2, "0")}`}</span>
            <span className="m-conn-row__range m-tnum">{`${formatBytes(s.start)} – ${formatBytes(s.end)}`}</span>
            <span className="m-conn-row__bar" aria-hidden="true">
              <span className="m-conn-row__fill" style={{ width: `${Math.round(frac * 100)}%`, background: color }} />
            </span>
            <span className="m-conn-row__speed m-tnum">{formatSpeed(s.speed)}</span>
          </div>
        );
      })}
      {topSpeed > 0 ? null : null}
    </div>
  );
}

export function ItemDetailsSheet({
  open,
  itemId,
  onClose,
}: {
  open: boolean;
  itemId: string | null;
  onClose: () => void;
}) {
  const item = useApp((s) => (itemId ? s.items[itemId] : undefined));
  const live = useApp((s) => (itemId ? s.progress[itemId] : undefined));
  const categories = useApp((s) => s.categories);
  const queues = useApp((s) => s.queues);
  const details = useItemDetails(itemId, 600, open && !!item);
  const openSheet = useMobileUi((s) => s.openSheet);
  const [copied, setCopied] = useState(false);

  if (!item) {
    return (
      <BottomSheet open={open} title={t("Details")} onClose={onClose}>
        <div className="m-row__desc">{t("This download no longer exists.")}</div>
      </BottomSheet>
    );
  }

  const st = statusView(item, live ?? details?.progress);
  const prog = live ?? details?.progress;
  const { fraction, pct } = progressOf(item, prog);
  const pausable = canPause(prog?.status ?? item.status);
  const resumable = canResume(item.status);
  const completed = item.status === "completed";
  const speed = prog?.speed ?? 0;
  const eta = prog?.etaSecs ?? null;
  const conns = prog?.connections ?? item.connections;
  const effectiveEta =
    eta != null && eta > 0
      ? eta
      : prog && speed > 0 && prog.size && prog.size > prog.downloaded
        ? Math.ceil((prog.size - prog.downloaded) / speed)
        : null;
  const fallbackHistory = details?.speedHistory?.length ? details.speedHistory : [speed, speed];
  const peakSpeed = fallbackHistory.length > 0 ? Math.max(speed, ...fallbackHistory) : speed;

  const doCopy = async () => {
    if (await copyText(item.url)) {
      setCopied(true);
      toast(t("Address copied"), { kind: "success", ms: 1800 });
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <BottomSheet
      open={open}
      title={t("Details")}
      onClose={onClose}
      headerRight={
        <button
          type="button"
          className={`m-icon-btn m-icon-btn--ghost${item.pinned ? " m-icon-btn--active" : ""}`}
          aria-label={t("Pin")}
          onClick={() => void attempt(api.setPinned([item.id], !item.pinned), t("Could not change the download"))}
        >
          <Icon name="pin" size={19} />
        </button>
      }
      footer={
        <>
          {completed ? (
            <button
              type="button"
              className="m-btn m-btn--primary"
              style={{ flex: 1 }}
              onClick={() => {
                void openDownloadedFile(item);
                onClose();
              }}
            >
              <Icon name="open-file" size={18} />
              <span>{t("Open")}</span>
            </button>
          ) : pausable ? (
            <button
              type="button"
              className="m-btn m-btn--tonal"
              style={{ flex: 1 }}
              onClick={() => void attempt(api.pauseItems([item.id]), t("Could not stop downloads"))}
            >
              <Icon name="pause" size={18} />
              <span>{t("Pause")}</span>
            </button>
          ) : resumable ? (
            <button
              type="button"
              className="m-btn m-btn--primary"
              style={{ flex: 1 }}
              onClick={() => void attempt(api.startItems([item.id]), t("Could not start downloads"))}
            >
              <Icon name="play" size={18} />
              <span>{t("Resume")}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="m-btn m-btn--danger"
            onClick={() => {
              onClose();
              openSheet({ kind: "confirmDelete", ids: [item.id] });
            }}
          >
            <Icon name="delete" size={18} />
            <span>{t("Delete")}</span>
          </button>
        </>
      }
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {completed ? <CompletionCheck size={40} /> : <MobileFileTile item={item} small />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="m-card__name m-clamp2 m-selectable">{item.fileName || item.url}</div>
          <div className="m-card__sub" style={{ marginTop: 4 }}>
            <span className="m-status-chip">
              <Icon name={st.icon} size={11} />
              <span>{st.label}</span>
            </span>
            <span className="m-tnum">{bytesLine(item, prog)}</span>
            <span className="m-tnum">{formatPct(pct)}</span>
          </div>
        </div>
      </div>

      <MobileProgressBar fraction={fraction} state={st.bar} />

      {item.error ? (
        <div className="m-card__err">{friendlyDownloadError(item.error)}</div>
      ) : null}

      <div className="m-metrics m-tnum">
        <div className="m-metric">
          <span className="m-metric__k">{t("Status")}</span>
          <span className="m-metric__v">
            {st.label}{pct != null ? ` · ${formatPct(pct)}` : ""}
          </span>
        </div>
        <div className="m-metric">
          <span className="m-metric__k">{t("Speed")}</span>
          <span className="m-metric__v">
            {speed > 0
              ? <AnimatedSpeed bps={speed} />
              : peakSpeed > 0
                ? `${t("Peak")} ${formatSpeed(peakSpeed)}`
                : "—"}
          </span>
        </div>
        <div className="m-metric">
          <span className="m-metric__k">{t("Time left")}</span>
          <span className="m-metric__v">{effectiveEta != null && effectiveEta > 0 ? formatDuration(effectiveEta) : "—"}</span>
        </div>
        <div className="m-metric">
          <span className="m-metric__k">{t("Connections")}</span>
          <span className="m-metric__v">{conns > 0 ? `${conns} / ${item.connections}` : String(item.connections)}</span>
        </div>
        <div className="m-metric">
          <span className="m-metric__k">{t("Added")}</span>
          <span className="m-metric__v">{formatDate(item.addedAt)}</span>
        </div>
        <div className="m-metric">
          <span className="m-metric__k">{t("Peak")}</span>
          <span className="m-metric__v">{peakSpeed > 0 ? formatSpeed(peakSpeed) : "—"}</span>
        </div>
      </div>

      <div className="m-detail-box m-speed-chart-box">
        <div className="m-label">
          <span>{t("Speed")}</span>
          <span className="m-tnum">
            {speed > 0
              ? formatSpeed(speed)
              : peakSpeed > 0
                ? `${t("Peak")} ${formatSpeed(peakSpeed)}`
                : "—"}
          </span>
        </div>
        <SpeedChart samples={fallbackHistory} height={110} labels={false} />
      </div>

      {details && details.segments.length > 0 && (item.size ?? 0) > 0 ? (
        <>
          <div className="m-detail-box">
            <div className="m-label">
              <span>{t("Connections")}</span>
              <span className="m-tnum">{details.segments.filter((s) => s.state === "active").length || details.segments.length}</span>
            </div>
            <FileMap segments={details.segments} size={item.size ?? 0} />
          </div>
          <div className="m-detail-box">
            <div className="m-label">
              <span>{t("Connections")}</span>
              <span className="m-tnum">{details.segments.filter((s) => s.state === "active").length} / {item.connections}</span>
            </div>
            <MobileConnectionsList segments={details.segments} />
          </div>
        </>
      ) : null}

      <div className="m-detail-box">
        <div className="m-kv">
          <span className="m-kv__k">{t("Address")}</span>
          <span className="m-kv__v m-selectable">{item.url}</span>
        </div>
        <div className="m-kv">
          <span className="m-kv__k">{t("Saved to")}</span>
          <span className="m-kv__v m-selectable">{item.saveDir}</span>
        </div>
        <div className="m-kv">
          <span className="m-kv__k">{t("Added")}</span>
          <span className="m-kv__v m-tnum">{formatDate(item.addedAt)}</span>
        </div>
      </div>

      {categories.length > 0 ? (
        <div className="m-field">
          <span className="m-label">{t("Category")}</span>
          <div className="m-pills">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`m-pill-opt${item.category === c.id ? " is-active" : ""}`}
                onClick={() => void attempt(api.updateItem(item.id, { category: c.id }), t("Could not change the download"))}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {queues.length > 0 ? (
        <div className="m-field">
          <span className="m-label">{t("Queue")}</span>
          <div className="m-pills">
            <button
              type="button"
              className={`m-pill-opt${!item.queueId ? " is-active" : ""}`}
              onClick={() => void attempt(api.assignToQueue([item.id], null), t("Could not move to queue"))}
            >
              {t("Remove from queue")}
            </button>
            {queues.map((q) => (
              <button
                key={q.id}
                type="button"
                className={`m-pill-opt${item.queueId === q.id ? " is-active" : ""}`}
                onClick={() => void attempt(api.assignToQueue([item.id], q.id), t("Could not move to queue"))}
              >
                {q.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="m-pills">
        <button type="button" className="m-pill-opt" onClick={() => void doCopy()}>
          <Icon name={copied ? "check" : "copy"} size={15} />
          <span>{t("Copy link")}</span>
        </button>
        {completed ? (
          <>
            <button
              type="button"
              className="m-pill-opt"
              onClick={() => void attempt(api.revealItem(item.id), t("Could not open the folder"))}
            >
              <Icon name="folder-open" size={15} />
              <span>{t("Open folder")}</span>
            </button>
            <button
              type="button"
              className="m-pill-opt"
              onClick={() => {
                void attempt(api.redownload(item.id), t("Could not restart the download"));
                onClose();
              }}
            >
              <Icon name="download-again" size={15} />
              <span>{t("Download again")}</span>
            </button>
          </>
        ) : null}
      </div>
    </BottomSheet>
  );
}