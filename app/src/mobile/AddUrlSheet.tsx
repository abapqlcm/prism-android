// Bottom sheet for adding a single download URL (or receiving an Android Share Intent).

import { useEffect, useState } from "react";
import { Icon } from "../design/icons";
import { api, onCoreEvent, type CaptureDecision } from "../lib/api";
import { formatBytes } from "../lib/format";
import { t } from "../lib/i18n";
import { displayName } from "../lib/present";
import { useApp } from "../lib/store";
import type { CaptureInfo, Category, Queue, StartMode } from "../lib/types";
import { toast } from "../lib/ui";
import { readClipboardText } from "../lib/win";
import { BottomSheet } from "./BottomSheet";

export function AddUrlSheet({
  open,
  initialUrl,
  onClose,
  onAdded,
}: {
  open: boolean;
  initialUrl?: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const categories = useApp((s) => s.categories);
  const queues = useApp((s) => s.queues);
  const settings = useApp((s) => s.settings);

  const [url, setUrl] = useState(initialUrl ?? "");
  const [fileName, setFileName] = useState("");
  const [category, setCategory] = useState("");
  const [mode, setMode] = useState<"now" | "later" | "queue">("now");
  const [queueId, setQueueId] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [probing, setProbing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [capture, setCapture] = useState<CaptureInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);

  // Keep probed metadata (real fileName, size, category, resumable) in sync as Core emits CaptureUpdated.
  useEffect(() => {
    if (!open) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void onCoreEvent((ev) => {
      if (!active || ev.type !== "captureUpdated") return;
      setCapture((prev) => {
        if (!prev || prev.id !== ev.payload.id) return prev;
        if (ev.payload.fileName) setFileName(ev.payload.fileName);
        if (ev.payload.category) setCategory(ev.payload.category);
        return ev.payload;
      });
    }).then((fn) => {
      if (!active) fn();
      else unlisten = fn;
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      if (capture) void api.cancelCapture(capture.id).catch(() => undefined);
      setCapture(null);
      setError(null);
      setProbing(false);
      setSubmitting(false);
      setShowAdvanced(false);
      setUsername("");
      setPassword("");
      setFileName("");
      return;
    }
    setUrl(initialUrl ?? "");
    setMode(settings?.downloads.autoStart === false ? "later" : "now");
    if (initialUrl && initialUrl.trim()) {
      void probeUrl(initialUrl.trim());
    }
  }, [open, initialUrl]);

  const probeUrl = async (target: string): Promise<CaptureInfo | null> => {
    const clean = target.trim();
    if (!clean) return null;
    setError(null);
    setProbing(true);
    try {
      if (capture) void api.cancelCapture(capture.id).catch(() => undefined);
      const info = await api.addUrl({ url: clean });
      setCapture(info);
      setFileName(info.fileName || "");
      setCategory(info.category || "");
      // If user turned off capture confirmation dialog, start right away
      if (settings && !settings.general.showCaptureDialog && info.fileName) {
        await confirmWithInfo(info, info.fileName, info.category, settings.downloads.autoStart ? "now" : "later", "");
        return null;
      }
      return info;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setProbing(false);
    }
  };

  const confirmWithInfo = async (
    info: CaptureInfo,
    nameVal: string,
    catVal: string,
    modeVal: "now" | "later" | "queue",
    qIdVal: string,
  ) => {
    const startMode: StartMode =
      modeVal === "now"
        ? { type: "now" }
        : modeVal === "later"
          ? { type: "later" }
          : { type: "queue", queueId: qIdVal || queues[0]?.id || "main" };
    const decision: CaptureDecision = {
      id: info.id,
      fileName: nameVal.trim() || undefined,
      category: catVal || undefined,
      mode: startMode,
      username: username.trim() || undefined,
      password: password || undefined,
    };
    setSubmitting(true);
    try {
      await api.confirmCapture(decision);
      setCapture(null);
      toast(t("Download"), { kind: "success", body: nameVal.trim() || info.fileName, ms: 2400 });
      onAdded();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePaste = async () => {
    if (pasting) return;
    setPasting(true);
    try {
      const raw = await readClipboardText();
      const trimmed = raw.trim();
      const urlMatch = trimmed.match(/(?:https?|ftps?|magnet):[^\s<>"']+/i);
      const extracted = (urlMatch ? urlMatch[0] : trimmed).replace(/[.,;)\]]+$/, "");
      if (extracted) {
        setUrl(extracted);
        setError(null);
        if (/^(https?|ftps?|magnet):/i.test(extracted)) {
          void probeUrl(extracted);
        }
      } else {
        toast(t("Clipboard"), { ms: 1800 });
      }
    } finally {
      setPasting(false);
    }
  };

  const handleSubmit = async () => {
    const trimmed = url.trim();
    if (!trimmed) return;
    if (!capture) {
      const probed = await probeUrl(trimmed);
      if (probed && probed.fileName && !probed.probing) {
        await confirmWithInfo(probed, probed.fileName, probed.category, mode, queueId);
      }
      return;
    }
    await confirmWithInfo(capture, fileName, category, mode, queueId);
  };

  const canDirectStart = !!capture && (!capture.probing || !!capture.fileName);

  return (
    <BottomSheet
      open={open}
      title={t("Add URL")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="m-btn" onClick={onClose}>
            {t("Cancel")}
          </button>
          {!capture ? (
            <button
              type="button"
              className="m-btn m-btn--primary"
              style={{ flex: 1 }}
              disabled={!url.trim() || probing}
              onClick={() => void handleSubmit()}
            >
              <Icon name="search" size={18} />
              <span>{probing ? t("Connecting…") : t("Download")}</span>
            </button>
          ) : (
            <button
              type="button"
              className="m-btn m-btn--primary"
              style={{ flex: 1 }}
              disabled={!canDirectStart || submitting}
              onClick={() => void handleSubmit()}
            >
              <Icon name="download" size={18} />
              <span>{mode === "later" ? t("Download later") : t("Start download")}</span>
            </button>
          )}
        </>
      }
    >
      {!initialUrl && !capture ? (
        <div className="m-share-card">
          <div className="m-share-card__icon">
            <Icon name="prism" size={20} />
          </div>
          <div>
            <div className="m-share-card__title">{t("Share to Rism")}</div>
            <div className="m-share-card__text">
              {t("Tap Share in your browser or any app and choose Rism to download right away.")}
            </div>
          </div>
        </div>
      ) : null}

      <div className="m-field">
        <label className="m-label" htmlFor="m-add-url-input">
          <span>{t("Address")}</span>
        </label>
        <div className="m-input-row">
          <input
            id="m-add-url-input"
            className="m-input"
            type="url"
            inputMode="url"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            placeholder="https://example.com/file.zip"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              if (capture) {
                void api.cancelCapture(capture.id).catch(() => undefined);
                setCapture(null);
              }
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && url.trim()) {
                e.preventDefault();
                if (!capture) void probeUrl(url);
                else void handleSubmit();
              }
            }}
          />
          <button
            type="button"
            className="m-btn m-btn--sm m-btn--tonal m-paste-btn"
            disabled={pasting}
            onClick={() => void handlePaste()}
          >
            <Icon name="clipboard" size={16} />
            <span>{t("Clipboard")}</span>
          </button>
        </div>
      </div>

      {error ? <div className="m-card__err">{error}</div> : null}

      {probing ? (
        <div className="m-detail-box" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <span className="m-spin" style={{ color: "var(--m-accent)", display: "inline-flex" }}>
            <Icon name="refresh-url" size={18} />
          </span>
          <span>{t("Connecting…")}</span>
        </div>
      ) : null}

      {capture ? (
        <>
          <div className="m-detail-box">
            <div className="m-kv">
              <span className="m-kv__k">{t("File name")}</span>
              <span className="m-kv__v m-tnum">{capture.size ? formatBytes(capture.size) : "—"}</span>
            </div>
            <div className="m-kv">
              <span className="m-kv__k">{t("Status")}</span>
              <span className="m-kv__v">{capture.resumable ? t("Resume") : t("Download")}</span>
            </div>
          </div>

          <div className="m-field">
            <label className="m-label">{t("File name")}</label>
            <input
              className="m-input"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
            />
          </div>

          {categories.length > 0 ? (
            <div className="m-field">
              <label className="m-label">{t("Category")}</label>
              <div className="m-pills">
                {categories.map((cat: Category) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`m-pill-opt${category === cat.id ? " is-active" : ""}`}
                    onClick={() => setCategory(cat.id)}
                  >
                    {displayName(cat.name)}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="m-field">
            <label className="m-label">{t("Queue")}</label>
            <div className="m-pills">
              <button
                type="button"
                className={`m-pill-opt${mode === "now" ? " is-active" : ""}`}
                onClick={() => setMode("now")}
              >
                {t("Start download")}
              </button>
              <button
                type="button"
                className={`m-pill-opt${mode === "later" ? " is-active" : ""}`}
                onClick={() => setMode("later")}
              >
                {t("Download later")}
              </button>
              {queues.map((q: Queue) => (
                <button
                  key={q.id}
                  type="button"
                  className={`m-pill-opt${mode === "queue" && queueId === q.id ? " is-active" : ""}`}
                  onClick={() => {
                    setMode("queue");
                    setQueueId(q.id);
                  }}
                >
                  {displayName(q.name)}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="m-btn m-btn--ghost m-btn--sm"
            style={{ alignSelf: "flex-start" }}
            onClick={() => setShowAdvanced((v) => !v)}
          >
            <Icon name={showAdvanced ? "chevron-up" : "chevron-down"} size={16} />
            <span>{t("Advanced")}</span>
          </button>

          {showAdvanced ? (
            <div className="m-detail-box">
              <div className="m-field">
                <label className="m-label">{t("User name")}</label>
                <input className="m-input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
              </div>
              <div className="m-field">
                <label className="m-label">{t("Password")}</label>
                <input className="m-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </BottomSheet>
  );
}
