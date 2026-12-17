// Native-feeling bottom sheet: drag handle to dismiss, scrim tap, Escape key.

import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "../design/icons";
import { t } from "../lib/i18n";

export function BottomSheet({
  open,
  title,
  onClose,
  headerRight,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  headerRight?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const dragStartY = useRef<number | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="m-sheet-scrim"
          className="m-sheet-scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={sheetRef}
            className="m-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 390, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="m-sheet__handle-zone"
              onPointerDown={(e) => {
                dragStartY.current = e.clientY;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (dragStartY.current == null || !sheetRef.current) return;
                const dy = Math.max(0, e.clientY - dragStartY.current);
                sheetRef.current.style.transform = `translateY(${dy}px)`;
              }}
              onPointerUp={(e) => {
                if (dragStartY.current == null) return;
                const dy = e.clientY - dragStartY.current;
                dragStartY.current = null;
                if (sheetRef.current) {
                  sheetRef.current.style.transition = "transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1)";
                  sheetRef.current.style.transform = "";
                  setTimeout(() => {
                    if (sheetRef.current) sheetRef.current.style.transition = "";
                  }, 330);
                }
                if (dy > 84) onClose();
              }}
              onPointerCancel={() => {
                dragStartY.current = null;
                if (sheetRef.current) {
                  sheetRef.current.style.transition = "transform 280ms cubic-bezier(0.34, 1.56, 0.64, 1)";
                  sheetRef.current.style.transform = "";
                  setTimeout(() => {
                    if (sheetRef.current) sheetRef.current.style.transition = "";
                  }, 290);
                }
              }}
            >
              <div className="m-sheet__handle" />
            </div>
            <div className="m-sheet__header">
              <h2 className="m-sheet__title">{title}</h2>
              {headerRight}
              <button type="button" className="m-icon-btn m-icon-btn--ghost" aria-label={t("Close")} onClick={onClose}>
                <Icon name="close" size={20} />
              </button>
            </div>
            <div className="m-sheet__body">{children}</div>
            {footer ? <div className="m-sheet__footer">{footer}</div> : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
