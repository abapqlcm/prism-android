// Opens a completed download cleanly via Android FileProvider + MIME type,
// prompting gracefully for REQUEST_INSTALL_PACKAGES before opening .apk files.

import { api } from "../lib/api";
import { t } from "../lib/i18n";
import type { DownloadItem } from "../lib/types";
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
    haptic("light");
    return true;
  } catch (e) {
    const code = e instanceof Error ? e.message : String(e);
    if (code === "needs_install_permission") {
      haptic("warning");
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
