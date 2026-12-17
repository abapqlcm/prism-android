// Luxury full-screen glassmorphism pre-permission onboarding flow.
// Shows one permission per screen with bespoke animated crystal artwork BEFORE any Android system dialog.

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "../design/icons";
import { api, type AndroidPermissionStates } from "../lib/api";
import { t } from "../lib/i18n";
import { haptic } from "./haptics";

export type PermissionKey = "notifications" | "storage" | "installPackages";

const STORAGE_DONE_KEY = "rism.permissionsOnboarded.v1";

export function hasCompletedPermissionOnboarding(): boolean {
  try {
    return localStorage.getItem(STORAGE_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markPermissionOnboardingDone(): void {
  try {
    localStorage.setItem(STORAGE_DONE_KEY, "1");
  } catch {
    /* ignore */
  }
}

interface StepDef {
  key: PermissionKey;
  headline: string;
  benefit: string;
  badge: string;
  allowLabel: string;
}

const STEPS: StepDef[] = [
  {
    key: "notifications",
    headline: t("Stay in the loop"),
    benefit: t("Live progress in your notification shade and know the moment your download finishes."),
    badge: t("Notifications"),
    allowLabel: t("Allow"),
  },
  {
    key: "storage",
    headline: t("Save to Download/Rism"),
    benefit: t("Keep every file neatly sorted in Download/Rism so any file manager can see it."),
    badge: t("Download folder"),
    allowLabel: t("Allow"),
  },
  {
    key: "installPackages",
    headline: t("One-tap APK install"),
    benefit: t("Open downloaded APK files directly in the Android installer with a single tap."),
    badge: "APK",
    allowLabel: t("Allow"),
  },
];

function CrystalIllustration({ kind }: { kind: PermissionKey }) {
  return (
    <div className="m-onb__stage" aria-hidden="true">
      <span className="m-onb__aura m-onb__aura--cyan" />
      <span className="m-onb__aura m-onb__aura--violet" />
      <span className="m-onb__orbit m-onb__orbit--1" />
      <span className="m-onb__orbit m-onb__orbit--2" />
      <div className="m-onb__crystal-card">
        {kind === "notifications" ? (
          <svg viewBox="0 0 96 96" width="88" height="88">
            <defs>
              <linearGradient id="rismBellG" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#3ddcd8" />
                <stop offset="52%" stopColor="#7c6cff" />
                <stop offset="100%" stopColor="#d946ef" />
              </linearGradient>
            </defs>
            <motion.path
              d="M48 16 C34 16 25 26 25 40 V55 L18 65 H78 L71 55 V40 C71 26 62 16 48 16 Z"
              fill="url(#rismBellG)"
              fillOpacity="0.22"
              stroke="url(#rismBellG)"
              strokeWidth="3.2"
              strokeLinejoin="round"
              animate={{ rotate: [0, -7, 6, -4, 0] }}
              transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
              style={{ transformOrigin: "48px 18px" }}
            />
            <motion.circle
              cx="48"
              cy="73"
              r="6"
              fill="url(#rismBellG)"
              animate={{ scale: [0.9, 1.15, 0.9] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
            />
            <circle cx="70" cy="24" r="7" fill="#3dd68c" />
          </svg>
        ) : kind === "storage" ? (
          <svg viewBox="0 0 96 96" width="88" height="88">
            <defs>
              <linearGradient id="rismFoldG" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#38bdf8" />
                <stop offset="55%" stopColor="#7c6cff" />
                <stop offset="100%" stopColor="#ec4899" />
              </linearGradient>
            </defs>
            <motion.path
              d="M16 30 C16 24 20 20 26 20 H40 L47 28 H70 C76 28 80 32 80 38 V68 C80 74 76 78 70 78 H26 C20 78 16 74 16 68 Z"
              fill="url(#rismFoldG)"
              fillOpacity="0.22"
              stroke="url(#rismFoldG)"
              strokeWidth="3.2"
              strokeLinejoin="round"
              animate={{ y: [0, -4, 0] }}
              transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
            />
            <motion.path
              d="M48 39 V60 M39 52 L48 61 L57 52"
              fill="none"
              stroke="#ffffff"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              animate={{ y: [0, 3, 0] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
            />
          </svg>
        ) : (
          <svg viewBox="0 0 96 96" width="88" height="88">
            <defs>
              <linearGradient id="rismApkG" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#2fcbe6" />
                <stop offset="50%" stopColor="#8b5cf6" />
                <stop offset="100%" stopColor="#f43f5e" />
              </linearGradient>
            </defs>
            <motion.rect
              x="22"
              y="16"
              width="52"
              height="64"
              rx="14"
              fill="url(#rismApkG)"
              fillOpacity="0.20"
              stroke="url(#rismApkG)"
              strokeWidth="3.2"
              animate={{ scale: [0.98, 1.02, 0.98] }}
              transition={{ duration: 2.5, repeat: Infinity, ease: "easeInOut" }}
            />
            <text x="48" y="53" textAnchor="middle" fill="#ffffff" fontSize="16" fontWeight="800" fontFamily="system-ui, sans-serif">APK</text>
            <path d="M36 66 H60" stroke="#3dd68c" strokeWidth="3.2" strokeLinecap="round" />
          </svg>
        )}
      </div>
    </div>
  );
}

export function PermissionOnboarding({
  open,
  states,
  initialStep = 0,
  onComplete,
}: {
  open: boolean;
  states: AndroidPermissionStates | null;
  initialStep?: number;
  onComplete: () => void;
}) {
  const [stepIdx, setStepIdx] = useState(initialStep);
  const [direction, setDirection] = useState(1);
  const [busy, setBusy] = useState(false);

  const visibleSteps = STEPS.filter((s) => {
    if (initialStep === 0 && !states) return true;
    if (s.key === "notifications" && states?.notifications && initialStep === 0) return false;
    if (s.key === "storage" && states?.storage && initialStep === 0) return false;
    if (s.key === "installPackages" && states?.installPackages && initialStep === 0) return false;
    return true;
  });

  const activeStep = visibleSteps[stepIdx] ?? STEPS[Math.min(initialStep, STEPS.length - 1)];

  const finish = () => {
    if (initialStep === 0) markPermissionOnboardingDone();
    haptic("success");
    onComplete();
  };

  const advance = () => {
    if (stepIdx + 1 < visibleSteps.length) {
      setDirection(1);
      setStepIdx((i) => i + 1);
    } else {
      finish();
    }
  };

  const handleAllow = async () => {
    if (busy) return;
    setBusy(true);
    haptic("light");
    try {
      const granted = await api.mobileRequestAndroidPermission(activeStep.key).catch(() => false);
      if (granted) haptic("success");
    } finally {
      setBusy(false);
      advance();
    }
  };

  const handleNotNow = () => {
    haptic("light");
    advance();
  };

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="m-onb-scrim"
          className="m-onb-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={activeStep.headline}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24 }}
        >
          <div className="m-onb__bg-glow m-onb__bg-glow--1" aria-hidden="true" />
          <div className="m-onb__bg-glow m-onb__bg-glow--2" aria-hidden="true" />

          <div className="m-onb__top">
            <img src="/rism-logo.png" alt="Rism" className="m-onb__brand" width={28} height={28} />
            <div className="m-onb__dots" aria-label="Step progress">
              {visibleSteps.map((s, i) => (
                <span
                  key={s.key}
                  className={`m-onb__dot${i === stepIdx ? " is-active" : i < stepIdx ? " is-done" : ""}`}
                />
              ))}
            </div>
            <button type="button" className="m-btn m-btn--ghost m-btn--sm" onClick={finish}>
              {t("Skip")}
            </button>
          </div>

          <div className="m-onb__stage-wrap">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeStep.key}
                className="m-onb__card"
                initial={{ opacity: 0, x: direction * 36, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: direction * -28, scale: 0.96 }}
                transition={{ type: "spring", stiffness: 360, damping: 32 }}
              >
                <CrystalIllustration kind={activeStep.key} />
                <span className="m-onb__chip">{activeStep.badge}</span>
                <h2 className="m-onb__title">{activeStep.headline}</h2>
                <p className="m-onb__desc">{activeStep.benefit}</p>
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="m-onb__actions">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              disabled={busy}
              className="m-btn m-btn--primary m-btn--lg m-btn--full m-onb__allow"
              onClick={() => void handleAllow()}
            >
              <Icon name="check" size={19} strokeWidth={2.4} />
              <span>{activeStep.allowLabel}</span>
            </motion.button>
            <button
              type="button"
              disabled={busy}
              className="m-btn m-btn--ghost m-onb__later"
              onClick={handleNotNow}
            >
              {t("Not now")}
            </button>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}