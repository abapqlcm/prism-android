// Shared mobile UI primitives: switch, progress bar, file tile, empty state, skeleton.

import { memo, type ReactNode } from "react";
import { Icon } from "../design/icons";
import type { IconName } from "../design/icons/names";
import { formatClock } from "../lib/format";
import { fileVisual, type ProgressState } from "../lib/present";
import type { DownloadItem } from "../lib/types";

export function MobileSwitch({
  checked,
  onChange,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`m-switch${checked ? " is-on" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span className="m-switch__thumb" />
    </button>
  );
}

export const MobileProgressBar = memo(function MobileProgressBar({
  fraction,
  state,
  label,
}: {
  fraction: number | null;
  state: ProgressState;
  label?: string;
}) {
  const indeterminate = fraction == null && state === "active";
  const clamped = fraction == null ? 0 : Math.max(0, Math.min(1, fraction));
  return (
    <div
      className={`m-bar m-bar--${state}${indeterminate ? " m-bar--indeterminate" : ""}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(clamped * 100)}
    >
      <div
        className="m-bar__fill"
        style={indeterminate ? undefined : { transform: `scaleX(${clamped})` }}
      />
    </div>
  );
});

export const MobileFileTile = memo(function MobileFileTile({
  item,
  small,
}: {
  item: Pick<DownloadItem, "fileName" | "kind" | "category" | "media">;
  small?: boolean;
}) {
  const thumb = item.media?.thumbnail;
  if (thumb) {
    const part = item.media?.section;
    const dur = part ? part.end - part.start : item.media?.duration;
    return (
      <span
        className={`m-card__tile m-card__tile--thumb${small ? " m-card__tile--sm" : ""}`}
        style={{ backgroundImage: `url("${thumb}")` }}
      >
        {dur ? (
          <span
            style={{
              position: "absolute",
              bottom: 3,
              insetInlineEnd: 3,
              padding: "1px 4px",
              borderRadius: 5,
              background: "rgb(0 0 0 / 0.72)",
              color: "#fff",
              fontSize: 9.5,
              fontWeight: 700,
            }}
            className="m-tnum"
          >
            {formatClock(dur)}
          </span>
        ) : null}
      </span>
    );
  }
  const v = fileVisual(item);
  return (
    <span
      className={`m-card__tile${small ? " m-card__tile--sm" : ""}`}
      style={{
        background: `rgb(from var(${v.tint}) r g b / 0.16)`,
        color: `var(${v.tint})`,
      }}
    >
      <Icon name={v.icon} size={small ? 19 : 22} />
    </span>
  );
});

export function MobileEmptyState({
  icon,
  title,
  description,
  actionLabel,
  actionIcon,
  onAction,
}: {
  icon: IconName;
  title: string;
  description: string;
  actionLabel?: string;
  actionIcon?: IconName;
  onAction?: () => void;
}) {
  return (
    <div className="m-empty">
      <div className="m-empty__art">
        <Icon name={icon} size={38} strokeWidth={1.6} />
      </div>
      <div className="m-empty__title">{title}</div>
      <div className="m-empty__desc">{description}</div>
      {actionLabel && onAction ? (
        <button type="button" className="m-btn m-btn--primary m-empty__cta" onClick={onAction}>
          {actionIcon ? <Icon name={actionIcon} size={18} /> : null}
          <span>{actionLabel}</span>
        </button>
      ) : null}
    </div>
  );
}

export function MobileSkeletonList({ count = 5 }: { count?: number }) {
  return (
    <div className="m-card-list" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="m-skel-card">
          <div className="m-skel-row">
            <div className="m-skel-box m-skel-tile" />
            <div className="m-skel-lines">
              <div className="m-skel-box m-skel-l1" />
              <div className="m-skel-box m-skel-l2" />
            </div>
          </div>
          <div className="m-skel-box m-skel-bar" />
        </div>
      ))}
    </div>
  );
}

export function MobileBootSkeleton() {
  return (
    <div className="m-shell">
      <div className="m-topbar">
        <div className="m-topbar__brand">
          <Icon name="prism" size={19} />
        </div>
        <div className="m-topbar__titles">
          <div className="m-topbar__title">Prism</div>
        </div>
      </div>
      <div style={{ padding: "8px 16px", flex: 1, overflow: "hidden" }}>
        <MobileSkeletonList count={6} />
      </div>
    </div>
  );
}

export function SectionCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="m-section">
      <div className="m-section__title">{title}</div>
      <div className="m-group">{children}</div>
    </div>
  );
}

export function SettingRow({
  icon,
  title,
  description,
  value,
  right,
  onClick,
  danger,
}: {
  icon?: IconName;
  title: string;
  description?: string;
  value?: string;
  right?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
}) {
  const inner = (
    <>
      {icon ? (
        <span
          className="m-row__icon"
          style={danger ? { background: "rgb(255 107 107 / 0.14)", color: "var(--m-danger)" } : undefined}
        >
          <Icon name={icon} size={19} />
        </span>
      ) : null}
      <span className="m-row__body">
        <span className="m-row__title" style={danger ? { color: "var(--m-danger)" } : undefined}>
          {title}
        </span>
        {description ? <span className="m-row__desc">{description}</span> : null}
      </span>
      {value ? <span className="m-row__val m-tnum">{value}</span> : null}
      {right}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="m-row" onClick={onClick}>
        {inner}
      </button>
    );
  }
  return <div className="m-row">{inner}</div>;
}
