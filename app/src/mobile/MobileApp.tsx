// Root Android mobile shell: top bar, bottom navigation, FAB, 4 isolated tabs,
// bottom sheets, share-intent listener, and live speed header.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Icon } from "../design/icons";
import { api, onAppEvent } from "../lib/api";
import { t } from "../lib/i18n";
import { looksLikeUrl } from "../lib/present";
import { counts, useApp } from "../lib/store";
import type { DownloadItem } from "../lib/types";
import { attempt } from "../lib/ui";
import { AddUrlSheet } from "./AddUrlSheet";
import { BatchSheet } from "./BatchSheet";
import { CardActionsSheet } from "./CardActionsSheet";
import { CategoriesPage } from "./CategoriesPage";
import { DownloadsPage } from "./DownloadsPage";
import { CategoryFormSheet, QueueFormSheet } from "./EntityFormSheets";
import { ItemDetailsSheet } from "./ItemDetailsSheet";
import { MobileBottomNav, MobileFab, MobileTopBar } from "./MobileNavChrome";
import { MobileToastHost } from "./MobileToastHost";
import { QueuesPage } from "./QueuesPage";
import { SettingsPage } from "./SettingsPage";
import { ConfirmDeleteDialog, StatsSheet } from "./StatsAndDeleteSheets";
import { useMobileUi } from "./mobileStore";

export function MobileApp() {
  const ready = useApp((s) => s.ready);
  const version = useApp((s) => s.version);
  const progressMap = useApp((s) => s.progress);
  const queues = useApp((s) => s.queues);
  const categories = useApp((s) => s.categories);
  const search = useApp((s) => s.search);
  const reduced = useApp((s) => s.settings?.appearance.motion);

  const tab = useMobileUi((s) => s.tab);
  const setTab = useMobileUi((s) => s.setTab);
  const filterTrash = useMobileUi((s) => s.filterTrash);
  const filterLabel = useMobileUi((s) => s.filterLabel);
  const clearDrillDown = useMobileUi((s) => s.clearDrillDown);
  const searchOpen = useMobileUi((s) => s.searchOpen);
  const setSearchOpen = useMobileUi((s) => s.setSearchOpen);
  const sheet = useMobileUi((s) => s.sheet);
  const openSheet = useMobileUi((s) => s.openSheet);
  const closeSheet = useMobileUi((s) => s.closeSheet);

  const [pendingShareUrl, setPendingShareUrl] = useState<string | undefined>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const openSharedUrl = useCallback(
    (rawUrl: string) => {
      const trimmed = rawUrl.trim().replace(/^"(.*)"$/, "$1");
      if (!trimmed || !looksLikeUrl(trimmed)) return;
      setTab("downloads");
      setPendingShareUrl(trimmed);
      openSheet({ kind: "addUrl", initialUrl: trimmed });
    },
    [setTab, openSheet],
  );

  useEffect(() => {
    if (!ready) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    // Cold-start share intent check
    void api
      .takePendingShare()
      .then((url) => {
        if (active && url && url !== "handled") openSharedUrl(url);
      })
      .catch(() => undefined);

    const drainShare = () => {
      void api
        .takePendingShare()
        .then((url) => {
          if (active && url) openSharedUrl(url);
        })
        .catch(() => undefined);
    };

    // Warm-start share intent signal dispatched by MainActivity.onNewIntent / onWebViewCreate
    window.addEventListener("prism:share-ready", drainShare);

    // Also accept Tauri event if emitted
    void onAppEvent<string>("prism://share", (url) => {
      if (active && url) openSharedUrl(url);
    }).then((fn) => {
      if (!active) fn();
      else unlisten = fn;
    });

    return () => {
      active = false;
      window.removeEventListener("prism:share-ready", drainShare);
      unlisten?.();
    };
  }, [ready, openSharedUrl]);

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [searchOpen]);

  const c = counts(useApp.getState());
  const totalSpeed = useMemo(() => {
    let sum = 0;
    for (const p of Object.values(progressMap)) sum += p.speed || 0;
    return sum;
  }, [progressMap]);

  const handleRefresh = useCallback(async () => {
    await Promise.all([
      useApp.getState().init().catch(() => undefined),
      useApp.getState().refreshMissing().catch(() => undefined),
    ]);
  }, []);

  const handleMenuAction = useCallback(
    (action: "resumeAll" | "pauseAll" | "removeCompleted" | "emptyTrash") => {
      setMenuOpen(false);
      if (action === "resumeAll") {
        void attempt(api.resumeAll(), t("Could not start downloads"));
      } else if (action === "pauseAll") {
        void attempt(api.pauseAll(), t("Could not stop downloads"));
      } else if (action === "removeCompleted") {
        void attempt(api.removeCompleted(), t("Could not remove completed downloads"));
      } else if (action === "emptyTrash") {
        void attempt(api.emptyTrash(), t("Could not empty the trash"));
      }
    },
    [],
  );

  const openDetails = useCallback(
    (item: DownloadItem) => openSheet({ kind: "details", itemId: item.id }),
    [openSheet],
  );

  const headerTitle =
    tab === "downloads"
      ? filterTrash
        ? t("Trash")
        : filterLabel || t("Rism")
      : tab === "queues"
        ? t("Queues")
        : tab === "categories"
          ? t("Categories")
          : t("Settings");

  const headerSub =
    tab === "downloads"
      ? c.active > 0
        ? `${c.active} ${t("Active")} · ${c.all} ${t("Downloads")}`
        : `${c.all} ${t("Downloads")}`
      : tab === "queues"
        ? `${queues.length} ${t("Queues")}`
      : tab === "categories"
        ? `${categories.length} ${t("Categories")}`
        : version
          ? t("Version {version}", { version })
          : undefined;

  if (!ready) {
    return (
      <MotionConfig reducedMotion={reduced === "reduced" ? "always" : reduced === "full" ? "never" : "user"}>
        <div className="m-shell">
          <MobileTopBar
            title="Rism"
            totalSpeed={0}
            activeCount={0}
            searchOpen={false}
            onToggleSearch={() => undefined}
            menuOpen={false}
            onToggleMenu={() => undefined}
            showSearchButton={false}
          />
          <main className="m-main">
            <div className="m-boot-loading" aria-busy="true" aria-label="Loading">
              <span className="m-spin m-boot-loading__ring">
                <Icon name="prism" size={24} />
              </span>
            </div>
          </main>
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion={reduced === "reduced" ? "always" : reduced === "full" ? "never" : "user"}>
      <div className="m-shell">
        <MobileTopBar
          title={headerTitle}
          subtitle={headerSub}
          showBack={tab === "downloads" && (filterTrash || !!filterLabel)}
          onBack={clearDrillDown}
          totalSpeed={totalSpeed}
          activeCount={c.active}
          searchOpen={searchOpen}
          onToggleSearch={() => {
            setSearchOpen(!searchOpen);
            if (searchOpen) useApp.getState().setSearch("");
          }}
          menuOpen={menuOpen}
          onToggleMenu={() => setMenuOpen((v) => !v)}
          showSearchButton={tab === "downloads"}
        />

        <AnimatePresence>
          {searchOpen && tab === "downloads" ? (
            <motion.div
              className="m-search-wrap"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              style={{ overflow: "hidden" }}
            >
              <div className="m-search">
                <Icon name="search" size={18} />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={search}
                  placeholder={t("Search downloads")}
                  onChange={(e) => useApp.getState().setSearch(e.target.value)}
                />
                {search ? (
                  <button
                    type="button"
                    className="m-icon-btn m-icon-btn--ghost"
                    aria-label={t("Clear search")}
                    onClick={() => useApp.getState().setSearch("")}
                  >
                    <Icon name="close" size={17} />
                  </button>
                ) : null}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <main className="m-main">
          <div className="m-page-wrap">
            {tab === "downloads" ? (
              <DownloadsPage
                onOpenDetails={openDetails}
                onOpenAddUrl={() => openSheet({ kind: "addUrl" })}
                onOpenMenuAction={handleMenuAction}
              />
            ) : tab === "queues" ? (
              <QueuesPage onRefresh={handleRefresh} />
            ) : tab === "categories" ? (
              <CategoriesPage onRefresh={handleRefresh} />
            ) : (
              <SettingsPage onRefresh={handleRefresh} />
            )}
          </div>
        </main>

        {/* FAB — opens Add URL on Downloads tab, New Queue on Queues, New Category on Categories */}
        <AnimatePresence>
          {tab !== "settings" ? (
            <MobileFab
              key={tab}
              onClick={() => {
                if (tab === "downloads") openSheet({ kind: "addUrl" });
                else if (tab === "queues") openSheet({ kind: "queueForm" });
                else if (tab === "categories") openSheet({ kind: "categoryForm" });
              }}
            />
          ) : null}
        </AnimatePresence>

        {/* Bottom Navigation */}
        <MobileBottomNav
          activeTab={tab}
          activeDownloads={c.active}
          onSelect={(next) => {
            setMenuOpen(false);
            if (next === "downloads" && tab === "downloads") clearDrillDown();
            setTab(next);
          }}
        />

        {/* Overflow dropdown menu */}
        <AnimatePresence>
          {menuOpen ? (
            <>
              <motion.div
                className="m-menu-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setMenuOpen(false)}
              />
              <motion.div
                className="m-menu"
                initial={{ opacity: 0, scale: 0.92, y: -8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.92, y: -8 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                {tab === "downloads" ? (
                  <>
                    <button
                      type="button"
                      className="m-menu__item"
                      onClick={() => {
                        setMenuOpen(false);
                        openSheet({ kind: "addUrl" });
                      }}
                    >
                      <Icon name="add-url" size={18} />
                      <span>{t("Add URL")}</span>
                    </button>
                    <button
                      type="button"
                      className="m-menu__item"
                      onClick={() => {
                        setMenuOpen(false);
                        openSheet({ kind: "batch" });
                      }}
                    >
                      <Icon name="batch" size={18} />
                      <span>{t("Batch download")}</span>
                    </button>
                    <div className="m-menu__sep" />
                    <button
                      type="button"
                      className="m-menu__item"
                      onClick={() => handleMenuAction("resumeAll")}
                    >
                      <Icon name="play" size={18} />
                      <span>{t("Start download")}</span>
                    </button>
                    <button
                      type="button"
                      className="m-menu__item"
                      onClick={() => handleMenuAction("pauseAll")}
                    >
                      <Icon name="pause" size={18} />
                      <span>{t("Pause")}</span>
                    </button>
                    <button
                      type="button"
                      className="m-menu__item"
                      onClick={() => handleMenuAction("removeCompleted")}
                    >
                      <Icon name="delete-completed" size={18} />
                      <span>{t("Remove completed from the list")}</span>
                    </button>
                    <div className="m-menu__sep" />
                    <button
                      type="button"
                      className="m-menu__item"
                      onClick={() => {
                        setMenuOpen(false);
                        useMobileUi.getState().openTrash();
                      }}
                    >
                      <Icon name="trash" size={18} />
                      <span>{t("Trash")}{c.trash > 0 ? ` (${c.trash})` : ""}</span>
                    </button>
                    {c.trash > 0 ? (
                      <button
                        type="button"
                        className="m-menu__item m-menu__item--danger"
                        onClick={() => handleMenuAction("emptyTrash")}
                      >
                        <Icon name="delete" size={18} />
                        <span>{t("Empty trash")}</span>
                      </button>
                    ) : null}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="m-menu__item"
                      onClick={() => {
                        setMenuOpen(false);
                        openSheet({ kind: "addUrl" });
                      }}
                    >
                      <Icon name="add-url" size={18} />
                      <span>{t("Add URL")}</span>
                    </button>
                    <button
                      type="button"
                      className="m-menu__item"
                      onClick={() => {
                        setMenuOpen(false);
                        openSheet({ kind: "stats" });
                      }}
                    >
                      <Icon name="stats" size={18} />
                      <span>{t("Statistics")}</span>
                    </button>
                  </>
                )}
              </motion.div>
            </>
          ) : null}
        </AnimatePresence>

        {/* Bottom Sheets & Dialogs */}
        <AddUrlSheet
          open={sheet?.kind === "addUrl"}
          initialUrl={sheet?.kind === "addUrl" ? sheet.initialUrl : pendingShareUrl}
          onClose={() => {
            setPendingShareUrl(undefined);
            closeSheet();
          }}
          onAdded={() => {
            setTab("downloads");
            clearDrillDown();
          }}
        />
        <BatchSheet
          open={sheet?.kind === "batch"}
          onClose={closeSheet}
          onAdded={() => setTab("downloads")}
        />
        <ItemDetailsSheet
          open={sheet?.kind === "details"}
          itemId={sheet?.kind === "details" ? sheet.itemId : null}
          onClose={closeSheet}
        />
        <CardActionsSheet
          open={sheet?.kind === "cardActions"}
          itemId={sheet?.kind === "cardActions" ? sheet.itemId : null}
          onClose={closeSheet}
        />
        <QueueFormSheet
          open={sheet?.kind === "queueForm"}
          queue={sheet?.kind === "queueForm" ? sheet.queue : undefined}
          onClose={closeSheet}
        />
        <CategoryFormSheet
          open={sheet?.kind === "categoryForm"}
          category={sheet?.kind === "categoryForm" ? sheet.category : undefined}
          onClose={closeSheet}
        />
        <StatsSheet open={sheet?.kind === "stats"} onClose={closeSheet} />
        <ConfirmDeleteDialog />

        <MobileToastHost />
      </div>
    </MotionConfig>
  );
}
