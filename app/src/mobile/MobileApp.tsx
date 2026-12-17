// Root Android mobile shell: top bar, bottom navigation, FAB (Downloads only), 4 kept-mounted tabs,
// bottom sheets, full-screen luxury permission onboarding, completion toasts, haptics, share-intent & APK auto-resume.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Icon } from "../design/icons";
import { api, onAppEvent, onCoreEvent, type AndroidPermissionStates } from "../lib/api";
import { t } from "../lib/i18n";
import { looksLikeUrl } from "../lib/present";
import { counts, isActive, isReducedMotion, resolveMotion, useApp } from "../lib/store";
import type { DownloadItem } from "../lib/types";
import { attempt, toast } from "../lib/ui";
import { AddUrlSheet } from "./AddUrlSheet";
import { BatchSheet } from "./BatchSheet";
import { CardActionsSheet } from "./CardActionsSheet";
import { CategoriesPage } from "./CategoriesPage";
import { DownloadsPage } from "./DownloadsPage";
import { CategoryFormSheet, QueueFormSheet } from "./EntityFormSheets";
import { FolderSheet } from "./FolderSheet";
import { haptic } from "./haptics";
import { ItemDetailsSheet } from "./ItemDetailsSheet";
import { MobileBottomNav, MobileFab, MobileTopBar } from "./MobileNavChrome";
import { MobileToastHost } from "./MobileToastHost";
import { openDownloadedFile, resumePendingApkInstall } from "./openFile";
import {
  hasCompletedPermissionOnboarding,
  PermissionOnboarding,
  type PermissionKey,
} from "./PermissionOnboarding";
import { QueuesPage } from "./QueuesPage";
import { SettingsPage } from "./SettingsPage";
import { ConfirmDeleteDialog, StatsSheet } from "./StatsAndDeleteSheets";
import { friendlyDownloadError } from "./storageErrors";
import { useMobileUi } from "./mobileStore";

export function MobileApp() {
  const ready = useApp((s) => s.ready);
  const version = useApp((s) => s.version);
  const itemsMap = useApp((s) => s.items);
  const progressMap = useApp((s) => s.progress);
  const queues = useApp((s) => s.queues);
  const categories = useApp((s) => s.categories);
  const search = useApp((s) => s.search);
  const motionPref = useApp((s) => s.settings?.appearance.motion);
  const resolvedMotion = resolveMotion(motionPref);
  const motionConfigMode = motionPref
    ? isReducedMotion(resolvedMotion)
      ? "always"
      : "never"
    : "user";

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
  const seenCompletedRef = useRef<Set<string>>(new Set());
  const showOnboardingRef = useRef(false);
  const sheetKindRef = useRef<string | null>(null);

  useEffect(() => {
    showOnboardingRef.current = showOnboarding;
  }, [showOnboarding]);

  useEffect(() => {
    sheetKindRef.current = sheet?.kind ?? null;
  }, [sheet]);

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

  // Check Android permissions on first launch — show full-screen onboarding (Notifications -> File Access ONLY).
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    void refreshPermissions().then((st) => {
      if (!alive) return;
      const done = hasCompletedPermissionOnboarding();
      const needsOnb = !done && (!st || !st.notifications || !st.storage);
      if (needsOnb) {
        setShowOnboarding(true);
      }
    });
    const onResume = () => {
      void refreshPermissions().then(() => {
        if (!alive) return;
        // Auto-resume APK install if user returned from Android "Install unknown apps" settings
        if (!showOnboardingRef.current && sheetKindRef.current !== "permissionPrompt") {
          void resumePendingApkInstall();
        }
      });
    };
    window.addEventListener("focus", onResume);
    window.addEventListener("rism:resume", onResume);
    return () => {
      alive = false;
      window.removeEventListener("focus", onResume);
      window.removeEventListener("rism:resume", onResume);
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

  // Completion toast + Open action, failure toast, and foreground notification Pause/Cancel actions.
  useEffect(() => {
    if (!ready) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    void onCoreEvent((ev) => {
      if (!active) return;
      if (ev.type === "completed") {
        const item = ev.payload;
        if (seenCompletedRef.current.has(item.id)) return;
        seenCompletedRef.current.add(item.id);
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
        const item = ev.payload;
        haptic("error");
        toast(t("Failed"), {
          kind: "error",
          body: friendlyDownloadError(item.error) || item.fileName || undefined,
          ms: 5000,
        });
      }
    }).then((fn) => {
      if (!active) fn();
      else unlisten = fn;
    });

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

  const c = useMemo(() => counts({ items: itemsMap } as Parameters<typeof counts>[0]), [itemsMap]);
  const totalSpeed = useMemo(() => {
    let sum = 0;
    for (const p of Object.values(progressMap)) sum += p.speed || 0;
    return sum;
  }, [progressMap]);

  const handleRefresh = useCallback(async () => {
    await Promise.all([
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

  const openAddUrl = useCallback(() => openSheet({ kind: "addUrl" }), [openSheet]);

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

  // Clean full-screen branded splash during cold-start bootstrap — zero half-built UI flash.
  if (!ready) {
    return (
      <MotionConfig reducedMotion={motionConfigMode}>
        <div className="m-shell m-boot-splash" aria-busy="true" aria-label="Loading">
          <div className="m-boot-splash__center">
            <img src="/rism-logo.png" alt="Rism" className="m-boot-splash__logo" width={72} height={72} />
            <span className="m-boot-splash__name">Rism</span>
          </div>
        </div>
      </MotionConfig>
    );
  }

  const needsNotifBanner = !bannerDismissed && !showOnboarding && permStates && !permStates.notifications;
  const needsStorageBanner = !bannerDismissed && !showOnboarding && permStates && !permStates.storage;
  const promptPermItem = sheet?.kind === "permissionPrompt" && sheet.itemId ? itemsMap[sheet.itemId] : undefined;
  const showFab = tab === "downloads" && !showOnboarding;

  return (
    <MotionConfig reducedMotion={motionConfigMode}>
      <div className={`m-shell${showFab ? " m-shell--with-fab" : ""}`}>
        <motion.div
          className="m-chrome-layer"
          inert={showOnboarding || undefined}
          aria-hidden={showOnboarding || undefined}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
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
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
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

          {/* All 4 tab pages remain mounted so switching tabs is instant with zero black flash or remount */}
          <main className="m-main">
            <section
              className={`m-tab-pane${tab === "downloads" ? " is-active" : ""}`}
              hidden={tab !== "downloads"}
              aria-label={t("Downloads")}
            >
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
                onOpenAddUrl={openAddUrl}
                onOpenMenuAction={handleMenuAction}
              />
            </section>

            <section
              className={`m-tab-pane${tab === "queues" ? " is-active" : ""}`}
              hidden={tab !== "queues"}
              aria-label={t("Queues")}
            >
              <QueuesPage onRefresh={handleRefresh} />
            </section>

            <section
              className={`m-tab-pane${tab === "categories" ? " is-active" : ""}`}
              hidden={tab !== "categories"}
              aria-label={t("Categories")}
            >
              <CategoriesPage onRefresh={handleRefresh} />
            </section>

            <section
              className={`m-tab-pane${tab === "settings" ? " is-active" : ""}`}
              hidden={tab !== "settings"}
              aria-label={t("Settings")}
            >
              <SettingsPage onRefresh={handleRefresh} />
            </section>
          </main>

          {/* FAB: rendered strictly on Downloads tab, positioned bottom-right above nav, never clipped */}
          {showFab ? <MobileFab onClick={openAddUrl} /> : null}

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
                  transition={{ duration: 0.14 }}
                  onClick={() => setMenuOpen(false)}
                />
                <motion.div
                  className="m-menu"
                  initial={{ opacity: 0, scale: 0.94, y: -6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.94, y: -6 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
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
                      {tab === "queues" ? (
                        <button
                          type="button"
                          className="m-menu__item"
                          onClick={() => {
                            setMenuOpen(false);
                            openSheet({ kind: "queueForm" });
                          }}
                        >
                          <Icon name="queue" size={18} />
                          <span>{t("New queue")}</span>
                        </button>
                      ) : null}
                      {tab === "categories" ? (
                        <button
                          type="button"
                          className="m-menu__item"
                          onClick={() => {
                            setMenuOpen(false);
                            openSheet({ kind: "categoryForm" });
                          }}
                        >
                          <Icon name="tag" size={18} />
                          <span>{t("New category")}</span>
                        </button>
                      ) : null}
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
        </motion.div>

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
        <FolderSheet open={sheet?.kind === "folder"} onClose={closeSheet} />
        <ConfirmDeleteDialog />

        {/* Luxury Full-Screen First-Launch Onboarding (Notifications -> File Access ONLY, portaled above all chrome) */}
        <PermissionOnboarding
          open={showOnboarding}
          states={permStates}
          initialStep={0}
          onComplete={() => {
            setShowOnboarding(false);
            void refreshPermissions();
          }}
        />

        {/* Contextual Single-Permission Luxury Modal (Just-in-time APK install / Storage / Notifications) */}
        <PermissionOnboarding
          open={sheet?.kind === "permissionPrompt"}
          states={permStates}
          singlePermission={sheet?.kind === "permissionPrompt" ? sheet.permission : undefined}
          onComplete={(_perm, granted) => {
            const pendingItem = promptPermItem;
            const perm: PermissionKey | null = sheet?.kind === "permissionPrompt" ? sheet.permission : null;
            closeSheet();
            void refreshPermissions().then((st) => {
              if (perm === "installPackages" && pendingItem) {
                if (granted || st?.installPackages) {
                  useMobileUi.getState().setPendingInstall(null, null);
                  void openDownloadedFile(pendingItem);
                } else {
                  useMobileUi.getState().setPendingInstall(pendingItem.id, pendingItem.fileName || pendingItem.url);
                }
              }
            });
          }}
        />

        <MobileToastHost />
      </div>
    </MotionConfig>
  );
}