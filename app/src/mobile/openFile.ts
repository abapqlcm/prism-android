// Opens a completed download cleanly via Android FileProvider + MIME type,
// prompting gracefully for REQUEST_INSTALL_PACKAGES before opening .apk files.

import { api } from "../lib/api";
import { t } from "../lib/i18n";
import type { DownloadItem } from "../lib/types";
import { useApp } from "../lib/store";
import { toast } from "../lib/ui";
import { haptic } from "./haptics";
import { useMobileUi } from "./mobileStore";

export type OpenPromptReason = "installPackages" | "storage" | "notifications";

export async function openDownloadedFile(item: DownloadItem): Promise<boolean> {
  const isApk = /\.(apk|xapk|apks)$/i.test(item.fileName || "") || item.category === "apk";
  if (isApk) {
    const perms = await api.mobileGetPermissionStates().catch(() => null);
    if (perms && perms.installPackages === false) {
      haptic("warning");
      useMobileUi.getState().setPendingInstall(item.id, item.fileName || item.url);
      useMobileUi.getState().openSheet({
        kind: "permissionPrompt",
        permission: "installPackages",
        itemId: item.id,
      });
      return false;
    }
  }
  try {
    await api.openItem(item.id);
    useMobileUi.getState().setPendingInstall(null, null);
    haptic("light");
    return true;
  } catch (e) {
    const code = e instanceof Error ? e.message : String(e);
    if (code === "needs_install_permission") {
      haptic("warning");
      useMobileUi.getState().setPendingInstall(item.id, item.fileName || item.url);
      useMobileUi.getState().openSheet({
        kind: "permissionPrompt",
        permission: "installPackages",
        itemId: item.id,
      });
      return false;
    }
    haptic("error");
    const msg =
      code === "not_found"
        ? t("File missing")
        : code === "no_app"
          ? t("Could not open the file")
          : t("Could not open the file");
    toast(msg, { kind: "error", ms: 3200 });
    return false;
  }
}

/**
 * Called when MainActivity resumes from Android's "Install unknown apps" settings screen.
 * Automatically resumes the APK install if granted, or shows a clear human message if denied.
 */
export async function resumePendingApkInstall(): Promise<void> {
  const { pendingInstallItemId, pendingInstallFileName, setPendingInstall } = useMobileUi.getState();
  if (!pendingInstallItemId) return;
  const perms = await api.mobileGetPermissionStates().catch(() => null);
  if (!perms) return;
  if (perms.installPackages) {
    const item = useApp.getState().items[pendingInstallItemId];
    setPendingInstall(null, null);
    if (item) {
      await openDownloadedFile(item);
    }
  } else {
    setPendingInstall(null, null);
    const label = pendingInstallFileName || "APK";
    toast(t("Could not open the file"), {
      kind: "error",
      body: `${label} — ${t("Allow")} APK`,
      ms: 4200,
    });
  }
}
