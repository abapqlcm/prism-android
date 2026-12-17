// Touch swipeable card: swipe left for Delete, swipe right for Pause/Resume (or Open).
// Respects vertical scrolling and RTL direction automatically.

import { useRef, useState, type ReactNode } from "react";
import { Icon } from "../design/icons";
import { t } from "../lib/i18n";

const ACTION_W = 92;
const TRIGGER_THRESHOLD = 148;
const LOCK_SLOP = 10;

export function SwipeableCard({
  leftLabel,
  leftIcon,
  leftClass,
  onLeftAction,
  rightLabel,
  rightIcon,
  rightClass,
  onRightAction,
  children,
}: {
  leftLabel: string;
  leftIcon: "delete" | "restore";
  leftClass: string;
  onLeftAction: () => void;
  rightLabel: string;
  rightIcon: "pause" | "play" | "open-file";
  rightClass: string;
  onRightAction: () => void;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; base: number } | null>(null);
  const axis = useRef<"none" | "x" | "y">("none");

  const clamp = (v: number) => Math.max(-TRIGGER_THRESHOLD, Math.min(TRIGGER_THRESHOLD, v));

  return (
    <div className="m-swipe-wrap">
      <div className="m-swipe-bg">
        <button
          type="button"
          className={`m-swipe-act ${rightClass}`}
          onClick={() => {
            setOffset(0);
            onRightAction();
          }}
        >
          <Icon name={rightIcon} size={20} />
          <span>{rightLabel}</span>
        </button>
        <button
          type="button"
          className={`m-swipe-act ${leftClass}`}
          onClick={() => {
            setOffset(0);
            onLeftAction();
          }}
        >
          <Icon name={leftIcon} size={20} />
          <span>{leftLabel}</span>
        </button>
      </div>
      <div
        className="m-card-gesture-layer"
        style={{
          transform: `translateX(${offset}px)`,
          transition: dragging ? "none" : "transform 260ms var(--m-ease)",
          touchAction: "pan-y",
          position: "relative",
          zIndex: 1,
        }}
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          const touch = e.touches[0];
          start.current = { x: touch.clientX, y: touch.clientY, base: offset };
          axis.current = "none";
          setDragging(false);
        }}
        onTouchMove={(e) => {
          if (!start.current || e.touches.length !== 1) return;
          const touch = e.touches[0];
          const dx = touch.clientX - start.current.x;
          const dy = touch.clientY - start.current.y;
          if (axis.current === "none") {
            if (Math.abs(dx) > LOCK_SLOP && Math.abs(dx) > Math.abs(dy) * 1.25) {
              axis.current = "x";
              setDragging(true);
            } else if (Math.abs(dy) > LOCK_SLOP) {
              axis.current = "y";
              return;
            }
          }
          if (axis.current === "x") {
            setOffset(clamp(start.current.base + dx));
          }
        }}
        onTouchEnd={() => {
          const finalOffset = offset;
          start.current = null;
          axis.current = "none";
          setDragging(false);
          if (finalOffset <= -TRIGGER_THRESHOLD * 0.85) {
            setOffset(0);
            onLeftAction();
          } else if (finalOffset >= TRIGGER_THRESHOLD * 0.85) {
            setOffset(0);
            onRightAction();
          } else if (finalOffset <= -ACTION_W * 0.6) {
            setOffset(-ACTION_W);
          } else if (finalOffset >= ACTION_W * 0.6) {
            setOffset(ACTION_W);
          } else {
            setOffset(0);
          }
        }}
        onTouchCancel={() => {
          start.current = null;
          axis.current = "none";
          setDragging(false);
          setOffset(0);
        }}
        onClick={() => {
          if (offset !== 0) setOffset(0);
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function swipeLabels(inTrash: boolean, canPause: boolean, isCompleted: boolean) {
  const leftLabel = inTrash ? t("Delete") : t("Delete");
  if (isCompleted) {
    return { leftLabel, rightLabel: t("Open"), rightIcon: "open-file" as const };
  }
  if (canPause) {
    return { leftLabel, rightLabel: t("Pause"), rightIcon: "pause" as const };
  }
  return { leftLabel, rightLabel: t("Resume"), rightIcon: "play" as const };
}
