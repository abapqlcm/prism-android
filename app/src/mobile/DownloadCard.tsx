// Single-column Android download card with live progress, quick action, and swipe gestures.

import { memo } from "react";
import { motion } from "motion/react";
import { Icon } from "../design/icons";
import { formatDuration, formatSpeed, hostOf } from "../lib/format";
import { t } from "../lib/i18n";
import {
  bytesLine,
  canPause,
  canResume,
  formatPct,
  metaLine,
  progressOf,
  statusView,
} from "../lib/present";
import { isActive } from "../lib/store";
import type { Category, DownloadItem, Progress } from "../lib/types";
import { MobileFileTile, MobileProgressBar } from "./MobilePrimitives";
import { friendlyDownloadError } from "./storageErrors";
import { SwipeableCard, swipeLabels } from "./SwipeableCard";

export interface DownloadCardActions {
  onOpenDetails: (item: DownloadItem) => void;
  onToggleRun: (item: DownloadItem) => void;
  onOpenFile: (item: DownloadItem) => void;
  onDelete: (item: DownloadItem) => void;
  onRestore: (item: DownloadItem) => void;
  onMoreActions: (item: DownloadItem) => void;
}

interface Props {
  item: DownloadItem;
  progress?: Progress;
  categories: Category[];
  inTrash: boolean;
  index: number;
  actions: DownloadCardActions;
}

export const DownloadCard = memo(function DownloadCard({
  item,
  progress,
  categories,
  inTrash,
  index,
  actions,
}: Props) {
  const st = statusView(item, progress);
  const active = isActive(progress?.status ?? item.status);
  const pausable = canPause(progress?.status ?? item.status);
  const resumable = canResume(item.status);
  const completed = item.status === "completed";
  const { fraction, pct } = progressOf(item, progress);
  const speed = progress?.speed ?? 0;
  const eta = progress?.etaSecs ?? null;
  const conns = progress?.connections ?? item.connections;
  const host = hostOf(item.finalUrl || item.url);
  const subMeta = metaLine(item, categories);
  const swipe = swipeLabels(inTrash, pausable, completed);

  // Live ETA fallback when total & speed are known before the next 250ms tick.
  const effectiveEta =
    eta != null && eta > 0
      ? eta
      : active && speed > 0 && fraction != null
        ? (() => {
            const total = progress?.size ?? item.size ?? null;
            const done = progress?.downloaded ?? item.downloaded;
            if (total && total > done) return Math.ceil((total - done) / speed);
            return null;
          })()
        : null;

  const cardStateClass = active
    ? "m-card--active"
    : completed
      ? "m-card--done"
      : item.status === "failed"
        ? "m-card--failed"
        : item.status === "paused"
          ? "m-card--paused"
          : "";

  const statusBadgeClass = active
    ? "m-status-chip--active"
    : completed
      ? "m-status-chip--done"
      : item.status === "failed"
        ? "m-status-chip--failed"
        : item.status === "paused" || item.status === "retrying"
          ? "m-status-chip--paused"
          : "";

  const handleQuickAction = () => {
    if (inTrash) {
      actions.onRestore(item);
    } else if (pausable) {
      actions.onToggleRun(item);
    } else if (resumable) {
      actions.onToggleRun(item);
    } else if (completed) {
      actions.onOpenFile(item);
    }
  };

  const quickIcon = inTrash
    ? "restore"
    : pausable
      ? "pause"
      : resumable
        ? "play"
        : completed
          ? "open-file"
          : "info";

  const quickClass = inTrash
    ? "m-card__cta--resume"
    : pausable
      ? "m-card__cta--pause"
      : resumable
        ? "m-card__cta--resume"
        : completed
          ? "m-card__cta--open"
          : "";

  const cardBody = (
    <div className={`m-card ${cardStateClass}`} onClick={() => actions.onOpenDetails(item)}>
      <div className="m-card__head">
        <MobileFileTile item={item} />
        <div className="m-card__meta">
          <div className="m-card__name m-clamp2">{item.fileName || item.url}</div>
          <div className="m-card__sub">
            <span className={`m-status-chip ${statusBadgeClass}`}>
              <Icon name={st.icon} size={12} />
              <span>{st.label}</span>
            </span>
            {!inTrash && pct != null ? (
              <span className="m-card__pct m-tnum">{formatPct(pct)}</span>
            ) : null}
            {subMeta ? <span className="m-truncate">{subMeta}</span> : host ? <span className="m-truncate">{host}</span> : null}
          </div>
        </div>
        <div className="m-card__actions">
          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            className={`m-card__cta ${quickClass}`}
            aria-label={swipe.rightLabel}
            onClick={(e) => {
              e.stopPropagation();
              handleQuickAction();
            }}
          >
            <Icon name={quickIcon} size={18} />
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            className="m-card__cta m-card__cta--delete"
            aria-label={t("Delete")}
            onClick={(e) => {
              e.stopPropagation();
              actions.onDelete(item);
            }}
          >
            <Icon name="delete" size={17} />
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            className="m-card__cta m-card__cta--more"
            aria-label={t("More actions")}
            onClick={(e) => {
              e.stopPropagation();
              actions.onMoreActions(item);
            }}
          >
            <Icon name="more-vertical" size={17} />
          </motion.button>
        </div>
      </div>

      {!inTrash ? (
        <div className="m-prog-row">
          <MobileProgressBar fraction={fraction} state={st.bar} label={item.fileName} />
          <div className="m-card__stats m-tnum">
            <span className="m-truncate">{bytesLine(item, progress) || st.detail || "—"}</span>
            <span className="m-card__stats-end">
              {active && conns > 0 ? (
                <span className="m-card__stat-chip">{t("{count} conn", { count: conns })}</span>
              ) : null}
              {active && effectiveEta != null && effectiveEta > 0 ? (
                <span className="m-card__stat-chip">{formatDuration(effectiveEta)}</span>
              ) : null}
              {active && speed > 0 ? (
                <span className="m-card__speed">{formatSpeed(speed)}</span>
              ) : pct != null ? (
                <span className="m-card__pct">{formatPct(pct)}</span>
              ) : null}
            </span>
          </div>
        </div>
      ) : null}

      {item.status === "failed" && item.error ? (
        <div className="m-card__err">{friendlyDownloadError(item.error)}</div>
      ) : null}
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{
        duration: 0.24,
        delay: Math.min(index, 7) * 0.032,
        ease: [0.22, 1, 0.36, 1],
      }}
    >
      <SwipeableCard
        leftLabel={inTrash ? t("Delete") : t("Delete")}
        leftIcon={inTrash ? "delete" : "delete"}
        leftClass="m-swipe-act--delete"
        onLeftAction={() => (inTrash ? actions.onDelete(item) : actions.onDelete(item))}
        rightLabel={swipe.rightLabel}
        rightIcon={swipe.rightIcon}
        rightClass={
          completed
            ? "m-swipe-act--open"
            : pausable
              ? "m-swipe-act--pause"
              : "m-swipe-act--resume"
        }
        onRightAction={() => {
          if (inTrash) actions.onRestore(item);
          else if (completed) actions.onOpenFile(item);
          else actions.onToggleRun(item);
        }}
      >
        {cardBody}
      </SwipeableCard>
    </motion.div>
  );
});
