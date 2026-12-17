// Root Android mobile shell: top bar, bottom navigation, FAB, 4 isolated tabs,
// bottom sheets, luxury permission onboarding, completion toasts, haptics, share-intent & foreground service sync.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Icon } from "../design/icons";
import { api, onAppEvent, onCoreEvent, type AndroidPermissionStates } from "../lib/api";
import { t } from "../lib/i18n";
import { looksLikeUrl } from "../lib/present";
import { counts, isActive, useApp } from "../lib/store";
import type { DownloadItem } from "../lib/types";
import { attempt, toast } from "../lib/ui";
import { AddUrlSheet } from "./AddUrlSheet";
import { BatchSheet } from "./BatchSheet";
import { CardActionsSheet } from "./CardActionsSheet";
import { CategoriesPage } from "./CategoriesPage";
import { DownloadsPage } from "./DownloadsPage";
import { CategoryFormSheet, QueueFormSheet } from "./EntityFormSheets";
import { haptic } from "./haptics";
import { ItemDetailsSheet } from "./ItemDetailsSheet";
import { MobileBottomNav, MobileFab, MobileTopBar } from "./MobileNavChrome";
import { MobileToastHost } from "./MobileToastHost";
import { openDownloadedFile } from "./openFile";
import {
  hasCompletedPermissionOnboarding,
  PermissionOnboarding,
  type PermissionKey,
} from "./PermissionOnboarding";
import { QueuesPage } from "./QueuesPage";
import { SettingsPage } from "./SettingsPage";
import { ConfirmDeleteDialog, StatsSheet } from "./StatsAndDeleteSheets";
import { useMobileUi } from "./mobileStore";

export function MobileApp() {
  const ready = useApp((s) => s.ready);
  const version = useApp((s) => s.version);
  const itemsMap = useApp((s) => s.items);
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
  const [permStates, setPermStates] = useState<AndroidPermissionStates | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const refreshPermissions = useCallback(async () => {
    const st = await api.mobileGetPermissionStates().catch(() => null);
    if (st) setPermStates(st);
    return st;
  }, []);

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

  // Check Android permissions on first boot — show custom luxury onboarding BEFORE any system dialog.
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    void refreshPermissions().then((st) => {
      if (!alive) return;
      const done = hasCompletedPermissionOnboarding();
      const missingAny = st && (!st.notifications || !st.storage || !st.installPackages);
      if (!done && (missingAny || !st)) {
        setShowOnboarding(true);
      }
    });
    const onFocus = () => {
      void refreshPermissions();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [ready, refreshPermissions]);

  // Share intent listener (cold start + warm start)
  useEffect(() => {
    if (!ready) return;
    let active = true;
    let unlisten: (() => void) | null = null;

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

    window.addEventListener("rism:share-ready", drainShare);
    void onAppEvent<string>("rism://share", (url) => {
      if (active && url) openSharedUrl(url);
    }).then((fn) => {
      if (!active) fn();
      else unlisten = fn;
    });

    return () => {
      active = false;
      window.removeEventListener("rism:share-ready", drainShare);
      unlisten?.();
    };
  }, [ready, openSharedUrl]);

  // Foreground service sync + notification Pause/Cancel actions + luxury completion toast + haptics
  useEffect(() => {
    if (!ready) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    const seenCompleted = new Set<string>();

    void onCoreEvent((ev) => {
      if (!active) return;
      if (ev.type === "completed") {
        const item = ev.payload;
        if (seenCompleted.has(item.id)) return;
        seenCompleted.add(item.id);
        const name = item.fileName || item.url;
        haptic("success");
        toast(t("Download complete: {name}", { name }), {
          kind: "success",
          action: {
            label: t("Open"),
            run: () => {
              void openDownloadedFile(item);
            },
          },
          ms: 6500,
        });
      } else if (ev.type === "failed") {
        haptic("error");
      }
    }).then((fn) => {
      if (!active) fn();
      else unlisten = fn;
    });

    // Handle Pause / Cancel buttons tapped directly in the Android foreground notification
    const onNotifAction = (e: Event) => {
      const detail = (e as CustomEvent<{ action?: string; itemId?: string }>).detail;
      if (!detail?.itemId) return;
      if (detail.action === "pause") {
        void attempt(api.pauseItems([detail.itemId]), t("Could not stop downloads"));
      } else if (detail.action === "cancel") {
        const permanent = !(useApp.getState().settings?.general.useTrash ?? true);
        void attempt(api.deleteItems([detail.itemId], false, permanent), t("Could not delete"));
      }
    };
    window.addEventListener("rism:notification-action", onNotifAction);

    return () => {
      active = false;
      unlisten?.();
      window.removeEventListener("rism:notification-action", onNotifAction);
    };
  }, [ready]);

  // Keep Android foreground service in sync with active downloads (progress + speed + ETA + background survival)
  const activeItems = useMemo(
    () => Object.values(itemsMap).filter((i) => !i.trashed && isActive(progressMap[i.id]?.status ?? i.status)),
    [itemsMap, progressMap],
  );

  useEffect(() => {
    if (!ready) return;
    if (activeItems.length === 0) {
      void api.mobileSyncDownloadService({ active: false }).catch(() => undefined);
      return;
    }
    const lead = activeItems[0];
    const p = progressMap[lead.id];
    const total = p?.size ?? lead.size ?? null;
    const done = p?.downloaded ?? lead.downloaded;
    const pct = total && total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : -1;
    void api
      .mobileSyncDownloadService({
        active: true,
        itemId: lead.id,
        fileName: lead.fileName || lead.url,
        percent: pct,
        speedBps: p?.speed ?? 0,
        etaSecs: p?.etaSecs ?? null,
        status: p?.status ?? lead.status,
        count: activeItems.length,
      })
      .catch(() => undefined);
  }, [ready, activeItems, progressMap]);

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
      refreshPermissions(),
    ]);
  }, [refreshPermissions]);

  const handleMenuAction = useCallback(
    (action: "resumeAll" | "pauseAll" | "removeCompleted" | "emptyTrash") => {
      setMenuOpen(false);
      haptic("light");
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
        : filterLabel || "Rism"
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
          <main className="m-main">
            <div className="m-boot-loading" aria-busy="true" aria-label="Loading">
              <img src="/rism-logo.png" alt="Rism" className="m-boot-loading__logo" width={52} height={52} />
            </div>
          </main>
        </div>
      </MotionConfig>
    );
  }

  const needsNotifBanner = !bannerDismissed && !showOnboarding && permStates && !permStates.notifications && c.all > 0;
  const needsStorageBanner = !bannerDismissed && !showOnboarding && permStates && !permStates.storage;

  const promptPermItem = sheet?.kind === "permissionPrompt" && sheet.itemId ? itemsMap[sheet.itemId] : undefined;

  return (
    <MotionConfig reducedMotion={reduced === "reduced" ? "always" : reduced === "full" ? "never" : "user"}>
      <div className="m-shell">
        <div className="m-aura m-aura--cyan" aria-hidden="true" />
        <div className="m-aura m-aura--violet" aria-hidden="true" />

        <MobileTopBar
          title={headerTitle}
          subtitle={headerSub}
          showBack={tab === "downloads" && (filterTrash || !!filterLabel)}
          onBack={clearDrillDown}
          totalSpeed={totalSpeed}
          activeCount={c.active}
          searchOpen={searchOpen}
          onToggleSearch={() => {
            haptic("light");
            setSearchOpen(!searchOpen);
            if (searchOpen) useApp.getState().setSearch("");
          }}
          menuOpen={menuOpen}
          onToggleMenu={() => {
            haptic("light");
            setMenuOpen((v) => !v);
          }}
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
          <motion.div
            key={tab}
            className="m-page-wrap"
            initial={{ opacity: 0.4 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: "easeOut" }}
          >
            {tab === "downloads" ? (
              <>
                {needsNotifBanner || needsStorageBanner ? (
                  <div className="m-perm-banner">
                    <span className="m-perm-banner__icon"><Icon name="bell" size={16} /></span>
                    <span className="m-perm-banner__text">
                      {needsStorageBanner ? t("Save to Download/Rism") : t("Notifications")}
                    </span>
                    <button
                      type="button"
                      className="m-btn m-btn--sm m-btn--tonal"
                      onClick={() => {
                        haptic("light");
                        openSheet({
                          kind: "permissionPrompt",
                          permission: needsStorageBanner ? "storage" : "notifications",
                        });
                      }}
                    >
                      {t("Allow")}
                    </button>
                    <button
                      type="button"
                      className="m-icon-btn m-icon-btn--ghost"
                      style={{ width: 32, height: 32 }}
                      aria-label={t("Close")}
                      onClick={() => setBannerDismissed(true)}
                    >
                      <Icon name="close" size={15} />
                    </button>
                  </div>
                ) : null}
                <DownloadsPage
                  onOpenDetails={openDetails}
                  onOpenAddUrl={() => openSheet({ kind: "addUrl" })}
                  onOpenMenuAction={handleMenuAction}
                />
              </>
            ) : tab === "queues" ? (
              <QueuesPage onRefresh={handleRefresh} />
            ) : tab === "categories" ? (
              <CategoriesPage onRefresh={handleRefresh} />
            ) : (
              <SettingsPage onRefresh={handleRefresh} />
            )}
          </motion.div>
        </main>

        {/* FAB */}
        <AnimatePresence>
          {tab !== "settings" ? (
            <MobileFab
              key={tab}
              onClick={() => {
                haptic("light");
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
            if (next !== tab) haptic("light");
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
                transition={{ type: "spring", stiffness: 460, damping: 32 }}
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
        <BatchSheet open={sheet?.kind === "batch"} onClose={closeSheet} onAdded={() => setTab("downloads")} />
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

        {/* Luxury First-Launch Pre-Permission Onboarding */}
        <PermissionOnboarding
          open={showOnboarding}
          states={permStates}
          initialStep={0}
          onComplete={() => {
            setShowOnboarding(false);
            void refreshPermissions();
          }}
        />

        {/* Contextual Single-Permission Luxury Sheet (APK install / Storage / Notifications) */}
        <PermissionOnboarding
          open={sheet?.kind === "permissionPrompt"}
          states={permStates}
          initialStep={
            sheet?.kind === "permissionPrompt"
              ? sheet.permission === "storage"
                ? 1
                : sheet.permission === "installPackages"
                  ? 2
                  : 0
              : 0
          }
          onComplete={() => {
            const pendingItem = promptPermItem;
            const perm: PermissionKey | null = sheet?.kind === "permissionPrompt" ? sheet.permission : null;
            closeSheet();
            void refreshPermissions().then((st) => {
              if (perm === "installPackages" && pendingItem && st?.installPackages !== false) {
                void openDownloadedFile(pendingItem);
              }
            });
          }}
        />

        <MobileToastHost />
      </div>
    </MotionConfig>
  );
}