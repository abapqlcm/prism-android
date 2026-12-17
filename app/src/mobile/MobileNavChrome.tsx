// Bottom Navigation bar + Floating Action Button (FAB) + Mobile Top Bar.

import { motion } from "motion/react";
import { Icon } from "../design/icons";
import { formatSpeed } from "../lib/format";
import { t } from "../lib/i18n";
import { patchSettings } from "../lib/actions";
import { useApp } from "../lib/store";
import type { IconName } from "../design/icons/names";
import type { MobileTab } from "./mobileStore";

export function MobileTopBar({
  title,
  subtitle,
  showBack,
  onBack,
  totalSpeed,
  activeCount,
  searchOpen,
  onToggleSearch,
  menuOpen,
  onToggleMenu,
  showSearchButton,
}: {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  totalSpeed: number;
  activeCount: number;
  searchOpen: boolean;
  onToggleSearch: () => void;
  menuOpen: boolean;
  onToggleMenu: () => void;
  showSearchButton?: boolean;
}) {
  const settings = useApp((s) => s.settings);
  const limiterOn = !!settings?.downloads.speedLimiterEnabled;

  return (
    <header className="m-topbar">
      {showBack ? (
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          className="m-icon-btn m-icon-btn--ghost"
          aria-label={t("Back")}
          onClick={onBack}
        >
          <Icon name="arrow-left" size={20} />
        </motion.button>
      ) : (
        <div className="m-topbar__brand" aria-hidden="true">
          <Icon name="prism" size={19} />
        </div>
      )}

      <div className="m-topbar__titles">
        <h1 className="m-topbar__title">{title}</h1>
        {subtitle ? <div className="m-topbar__sub m-tnum">{subtitle}</div> : null}
      </div>

      {totalSpeed > 0 ? (
        <motion.button
          type="button"
          whileTap={{ scale: 0.94 }}
          className={`m-speed-pill${activeCount > 0 ? " m-speed-pill--active" : ""}`}
          onClick={() =>
            void patchSettings({
              downloads: { speedLimiterEnabled: !limiterOn },
            })
          }
          aria-label={t("Speed limiter")}
        >
          {activeCount > 0 ? <span className="m-pulse-dot" /> : null}
          <Icon name={limiterOn ? "speed-limiter" : "arrow-down"} size={15} />
          <span className="m-tnum">{formatSpeed(totalSpeed)}</span>
        </motion.button>
      ) : showSearchButton ? (
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          className={`m-icon-btn${searchOpen ? " m-icon-btn--active" : ""}`}
          aria-label={t("Search")}
          onClick={onToggleSearch}
        >
          <Icon name="search" size={20} />
        </motion.button>
      ) : null}

      {totalSpeed > 0 && showSearchButton ? (
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          className={`m-icon-btn${searchOpen ? " m-icon-btn--active" : ""}`}
          aria-label={t("Search")}
          onClick={onToggleSearch}
        >
          <Icon name="search" size={20} />
        </motion.button>
      ) : null}

      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        className={`m-icon-btn${menuOpen ? " m-icon-btn--active" : ""}`}
        aria-label={t("More")}
        onClick={onToggleMenu}
      >
        <Icon name="more-vertical" size={20} />
      </motion.button>
    </header>
  );
}

const NAV_ITEMS: { id: MobileTab; label: string; icon: IconName }[] = [
  { id: "downloads", label: t("Downloads"), icon: "download" },
  { id: "queues", label: t("Queues"), icon: "queue" },
  { id: "categories", label: t("Categories"), icon: "tag" },
  { id: "settings", label: t("Settings"), icon: "settings" },
];

export function MobileBottomNav({
  activeTab,
  activeDownloads,
  onSelect,
}: {
  activeTab: MobileTab;
  activeDownloads: number;
  onSelect: (tab: MobileTab) => void;
}) {
  return (
    <nav className="m-nav" aria-label="Navigation">
      {NAV_ITEMS.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            className={`m-nav__item${active ? " is-active" : ""}`}
            aria-current={active ? "page" : undefined}
            onClick={() => onSelect(item.id)}
          >
            <span className="m-nav__pill">
              {active ? (
                <motion.span
                  layoutId="m-nav-indicator"
                  className="m-nav__pill-bg"
                  transition={{ type: "spring", stiffness: 460, damping: 34 }}
                />
              ) : null}
              <Icon name={item.icon} size={22} strokeWidth={active ? 2.1 : 1.75} />
            </span>
            {item.id === "downloads" && activeDownloads > 0 ? (
              <motion.span
                key={activeDownloads}
                initial={{ scale: 0.6 }}
                animate={{ scale: 1 }}
                className="m-nav__badge m-tnum"
              >
                {activeDownloads > 99 ? "99+" : activeDownloads}
              </motion.span>
            ) : null}
            <span className="m-nav__label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function MobileFab({ onClick }: { onClick: () => void }) {
  return (
    <motion.button
      type="button"
      className="m-fab"
      aria-label={t("Add URL")}
      initial={{ scale: 0, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ scale: 0, opacity: 0 }}
      whileTap={{ scale: 0.88 }}
      transition={{ type: "spring", stiffness: 420, damping: 26 }}
      onClick={onClick}
    >
      <Icon name="plus" size={26} strokeWidth={2.3} />
    </motion.button>
  );
}
