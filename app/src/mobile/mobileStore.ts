// Lightweight UI-only state for the Android mobile interface.
// Domain data (items, progress, queues, categories, settings) stays in lib/store.ts.

import { create } from "zustand";
import type { Category, Queue } from "../lib/types";

export type MobileTab = "downloads" | "queues" | "categories" | "settings";
export type DownloadFilter = "all" | "active" | "completed" | "paused" | "failed";

export type MobileSheet =
  | { kind: "addUrl"; initialUrl?: string }
  | { kind: "batch" }
  | { kind: "details"; itemId: string }
  | { kind: "cardActions"; itemId: string }
  | { kind: "queueForm"; queue?: Queue }
  | { kind: "categoryForm"; category?: Category }
  | { kind: "stats" }
  | { kind: "confirmDelete"; ids: string[]; trash: boolean }
  | { kind: "speedLimit" }
  | { kind: "folder" }
  | { kind: "permissionPrompt"; permission: "notifications" | "storage" | "installPackages"; itemId?: string };

interface MobileUiState {
  tab: MobileTab;
  setTab: (tab: MobileTab) => void;
  /** Optional drill-down filter when tapping a queue or category card. */
  filterQueueId: string | null;
  filterCategoryId: string | null;
  filterTrash: boolean;
  filterLabel: string | null;
  filterStatus: DownloadFilter;
  searchOpen: boolean;
  pendingInstallItemId: string | null;
  pendingInstallFileName: string | null;
  sheet: MobileSheet | null;
  setFilterStatus: (f: DownloadFilter) => void;
  openQueueItems: (q: Queue, label: string) => void;
  openCategoryItems: (c: Category, label: string) => void;
  openTrash: () => void;
  clearDrillDown: () => void;
  setSearchOpen: (open: boolean) => void;
  setPendingInstall: (itemId: string | null, fileName?: string | null) => void;
  openSheet: (sheet: MobileSheet) => void;
  closeSheet: () => void;
}

export const useMobileUi = create<MobileUiState>((set) => ({
  tab: "downloads",
  setTab: (tab) => set({ tab }),
  filterQueueId: null,
  filterCategoryId: null,
  filterTrash: false,
  filterLabel: null,
  filterStatus: "all",
  searchOpen: false,
  pendingInstallItemId: null,
  pendingInstallFileName: null,
  sheet: null,
  setFilterStatus: (filterStatus) => set({ filterStatus }),
  openQueueItems: (q, label) =>
    set({
      tab: "downloads",
      filterQueueId: q.id,
      filterCategoryId: null,
      filterTrash: false,
      filterLabel: label,
      filterStatus: "all",
      searchOpen: false,
    }),
  openCategoryItems: (c, label) =>
    set({
      tab: "downloads",
      filterQueueId: null,
      filterCategoryId: c.id,
      filterTrash: false,
      filterLabel: label,
      filterStatus: "all",
      searchOpen: false,
    }),
  openTrash: () =>
    set({
      tab: "downloads",
      filterQueueId: null,
      filterCategoryId: null,
      filterTrash: true,
      filterLabel: null,
      filterStatus: "all",
      searchOpen: false,
    }),
  clearDrillDown: () =>
    set({
      filterQueueId: null,
      filterCategoryId: null,
      filterTrash: false,
      filterLabel: null,
    }),
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  setPendingInstall: (pendingInstallItemId, pendingInstallFileName = null) =>
    set({ pendingInstallItemId, pendingInstallFileName }),
  openSheet: (sheet) => set({ sheet }),
  closeSheet: () => set({ sheet: null }),
}));
