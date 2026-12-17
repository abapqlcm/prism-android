// Statistics sheet and Delete confirmation modal dialog.

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "../design/icons";
import { api } from "../lib/api";
import { formatBytes } from "../lib/format";
import { t } from "../lib/i18n";
import { displayName } from "../lib/present";
import { useApp } from "../lib/store";
import type { Statistics } from "../lib/types";
import { attempt, toast } from "../lib/ui";
import { BottomSheet } from "./BottomSheet";
import { MobileSwitch } from "./MobilePrimitives";
import { useMobileUi } from "./mobileStore";

export function StatsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const categories = useApp((s) => s.categories);
  const [stats, setStats] = useState<Statistics | null>(null);

  useEffect(() => {
    if (!open) return;
    void api.statistics().then(setStats).catch(() => setStats(null));
  }, [open]);

  const clear = async () => {
    const res = await attempt(api.clearStatistics(), t("Could not clear the statistics"));
    if (res !== undefined) {
      setStats(null);
      toast(t("Clear"), { kind: "success", ms: 1800 });
      onClose();
    }
  };

  return (
    <BottomSheet open={open} title={t("Statistics")} onClose={onClose}>
      {!stats || stats.total.files === 0 ? (
        <div className="m-empty" style={{ minHeight: "30dvh" }}>
          <div className="m-empty__art">
            <Icon name="stats" size={34} />
          </div>
          <div className="m-empty__title">{t("Statistics")}</div>
          <div className="m-empty__desc">{t("Nothing finished yet. Downloads count here once they finish.")}</div>
        </div>
      ) : (
        <>
          <div className="m-stats-hero">
            <div>
              <div className="m-stats-hero__num m-tnum">{formatBytes(stats.total.bytes)}</div>
              <div className="m-stats-hero__lbl">{t("Downloaded")}</div>
            </div>
            <div style={{ textAlign: "end" }}>
              <div className="m-stats-hero__num m-tnum">{t("{count} files", { count: stats.total.files })}</div>
              <div className="m-stats-hero__lbl">{t("Completed")}</div>
            </div>
          </div>

          {stats.categories.length > 0 ? (
            <div className="m-section">
              <div className="m-section__title">{t("By category")}</div>
              <div className="m-group">
                {stats.categories.slice(0, 6).map((c) => {
                  const cat = categories.find((x) => x.id === c.key);
                  return (
                    <div key={c.key} className="m-row">
                      <span className="m-row__body">
                        <span className="m-row__title">{cat ? displayName(cat.name) : c.key}</span>
                        <span className="m-row__desc m-tnum">{t("{count} files", { count: c.files })}</span>
                      </span>
                      <span className="m-row__val m-tnum">{formatBytes(c.bytes)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {stats.hosts.length > 0 ? (
            <div className="m-section">
              <div className="m-section__title">{t("Top sites")}</div>
              <div className="m-group">
                {stats.hosts.slice(0, 6).map((h) => (
                  <div key={h.key} className="m-row">
                    <span className="m-row__body">
                      <span className="m-row__title m-truncate">{h.key}</span>
                      <span className="m-row__desc m-tnum">{t("{count} files", { count: h.files })}</span>
                    </span>
                    <span className="m-row__val m-tnum">{formatBytes(h.bytes)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <button type="button" className="m-btn m-btn--danger m-btn--full" onClick={() => void clear()}>
            <Icon name="delete" size={18} />
            <span>{t("Clear statistics…")}</span>
          </button>
        </>
      )}
    </BottomSheet>
  );
}

export function ConfirmDeleteDialog() {
  const sheet = useMobileUi((s) => s.sheet);
  const closeSheet = useMobileUi((s) => s.closeSheet);
  const items = useApp((s) => s.items);
  const settings = useApp((s) => s.settings);
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [busy, setBusy] = useState(false);

  const open = sheet?.kind === "confirmDelete";
  const ids = open ? sheet.ids : [];
  const trash = open ? sheet.trash : false;

  const confirm = async () => {
    setBusy(true);
    try {
      const permanent = trash || !(settings?.general.useTrash ?? true);
      const res = await attempt(api.deleteItems(ids, deleteFiles, permanent), t("Could not delete"));
      if (res !== undefined) {
        closeSheet();
        setDeleteFiles(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const firstName = ids.length === 1 ? items[ids[0]]?.fileName : undefined;
  const title = trash || !settings?.general.useTrash ? t("Delete permanently?") : t("Move to trash?");
  const body =
    ids.length === 1 && firstName
      ? trash || !settings?.general.useTrash
        ? `“${firstName}” — ${t("Delete permanently?")}`
        : t("“{name}” will move to the trash. You can restore it from there.", { name: firstName })
      : trash || !settings?.general.useTrash
        ? t("{count} downloads and their files will be deleted. The files can't be restored.", { count: ids.length })
        : t("{count} downloads will move to the trash. You can restore it from there.", { count: ids.length });

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="m-dialog-scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) {
              closeSheet();
              setDeleteFiles(false);
            }
          }}
        >
          <motion.div
            className="m-dialog"
            role="alertdialog"
            aria-modal="true"
            initial={{ scale: 0.92, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.92, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="m-dialog__title">{title}</div>
            <div className="m-dialog__text">{body}</div>
            {!trash ? (
              <div className="m-group">
                <div className="m-row" onClick={() => setDeleteFiles((v) => !v)}>
                  <span className="m-row__body">
                    <span className="m-row__title">{t("Delete with files")}</span>
                  </span>
                  <MobileSwitch checked={deleteFiles} ariaLabel={t("Delete with files")} onChange={setDeleteFiles} />
                </div>
              </div>
            ) : null}
            <div className="m-dialog__actions">
              <button
                type="button"
                className="m-btn"
                disabled={busy}
                onClick={() => {
                  closeSheet();
                  setDeleteFiles(false);
                }}
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="m-btn m-btn--danger-solid"
                disabled={busy}
                onClick={() => void confirm()}
              >
                {trash ? t("Delete") : t("Move to trash")}
              </button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
