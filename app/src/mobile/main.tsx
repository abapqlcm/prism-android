// Dedicated entry point for the Android mobile bundle (vite.android.config.ts).
// Keeps desktop views/windows out of the Android bundle completely.

import { createRoot } from "react-dom/client";
import "./mobile.css";
import { setLanguage, t } from "../lib/i18n";
import { useApp } from "../lib/store";
import { attempt } from "../lib/ui";
import { MobileApp } from "./MobileApp";

const NOT_TEXT = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

function wantsWebMenu(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const field = target.closest("input, textarea, [contenteditable]");
  if (field instanceof HTMLInputElement) return !NOT_TEXT.has(field.type);
  if (field instanceof HTMLTextAreaElement || (field instanceof HTMLElement && field.isContentEditable)) return true;
  const sel = window.getSelection();
  return !!sel && !sel.isCollapsed && sel.toString().trim() !== "" && sel.containsNode(target, true);
}

window.addEventListener("contextmenu", (e) => {
  if (!wantsWebMenu(e.target)) e.preventDefault();
});

function MobileRoot() {
  const lang = setLanguage(useApp((s) => s.settings?.general.language));

  void lang;
  return <MobileApp />;
}

void attempt(useApp.getState().init(), t("Prism could not start"));

createRoot(document.getElementById("root")!).render(<MobileRoot />);
