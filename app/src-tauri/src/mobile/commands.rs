//! `invoke` commands exposed to the mobile UI. Thin wrappers over `prism_core::manager::Core`,
//! mirroring `crate::desktop::commands` so the React UI can use the same `api` layer
//! unchanged; desktop-only commands keep the same names and answer with the same shapes
//! but report their feature as unavailable (see ANDROID_PORT.md, Step 5).

use crate::mobile::APP_RUN_ID;
use prism_core::events::{BatchInfo, CaptureInfo, VideoCapture};
use prism_core::grabber::GrabberConfig;
use prism_core::manager::{
    BatchDecision, Bootstrap, CaptureDecision, Core, ItemDetails, ItemPatch, NewItem, StartMode,
    VideoDecision,
};
use prism_core::model::{self, *};
use prism_core::settings::Settings;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

pub(crate) type CmdResult<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

// ----- startup -------------------------------------------------------------------------------

/// Fallback private files dir when Tauri's path resolver yields a non-absolute path.
pub(crate) fn android_files_dir() -> PathBuf {
    let fallback = prism_core::paths::default_download_dir();
    if fallback.is_absolute() {
        return fallback;
    }
    std::env::temp_dir().join("RismData")
}

/// Validates that `dir` is an absolute writable directory, returning a user-facing message on failure.
fn validate_writable_dir(dir: &std::path::Path) -> Result<PathBuf, String> {
    if dir.as_os_str().is_empty() || !dir.is_absolute() {
        return Err("Download folder must be an absolute path. Choose a folder in Settings.".into());
    }
    #[cfg(target_os = "android")]
    {
        std::fs::create_dir_all(dir).map_err(|e| {
            if e.kind() == std::io::ErrorKind::PermissionDenied || e.raw_os_error() == Some(30) {
                "Storage permission is required to write to this folder.".to_string()
            } else {
                format!("Could not write to this download folder ({e}).")
            }
        })?;
        Ok(dir.to_path_buf())
    }
    #[cfg(not(target_os = "android"))]
    {
        std::fs::create_dir_all(dir).map_err(|e| {
            if e.kind() == std::io::ErrorKind::PermissionDenied || e.raw_os_error() == Some(30) {
                "Storage permission is required to write to this folder. Choose another folder in Settings.".to_string()
            } else {
                format!("Could not write to this download folder ({e}). Choose another folder in Settings.")
            }
        })?;
        Ok(dir.to_path_buf())
    }
}

/// Resolves a guaranteed-writable absolute default download directory on Android and creates it.
pub(crate) fn ensure_writable_download_dir(app: &AppHandle) -> PathBuf {
    #[cfg(target_os = "android")]
    {
        let _ = app;
        let resolved = android_jni::resolve_default_download_dir();
        let p = PathBuf::from(&resolved);
        if p.is_absolute() {
            let _ = std::fs::create_dir_all(&p);
            return p;
        }
    }
    let fallback = app
        .path()
        .download_dir()
        .ok()
        .filter(|p| p.is_absolute())
        .or_else(|| app.path().app_data_dir().ok().map(|d| d.join("Downloads")))
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| std::env::temp_dir().join("Rism"));
    let _ = std::fs::create_dir_all(&fallback);
    fallback
}

/// Auto-repairs a stale relative or unwritable `default_dir` (e.g. `.` persisted by an older
/// build) before capturing or starting downloads so category subfolders are always absolute.
fn ensure_core_download_dir(core: &Core) {
    let current = core.settings().downloads.default_dir;
    let current_str = current.to_string_lossy();
    let norm = current_str.trim_end_matches(['/', '\\']);
    let stale = norm.ends_with("/Download/Rism")
        || norm.ends_with("/Download/Prism")
        || norm.ends_with("/files/Download")
        || norm.ends_with("/files/Downloads");
    let needs_fix = !current.is_absolute() || stale || std::fs::create_dir_all(&current).is_err();
    if needs_fix {
        let fallback = android_default_dir();
        if fallback.is_absolute() {
            let _ = std::fs::create_dir_all(&fallback);
            unsafe {
                std::env::set_var(
                    prism_core::paths::DOWNLOAD_DIR_ENV,
                    fallback.to_string_lossy().as_ref(),
                );
            }
            if fallback != current {
                let _ = core.update_settings(&serde_json::json!({
                    "downloads": { "defaultDir": fallback.to_string_lossy() }
                }));
            }
        }
    }
}

fn android_default_dir() -> PathBuf {
    #[cfg(target_os = "android")]
    {
        let p = PathBuf::from(android_jni::resolve_default_download_dir());
        if p.is_absolute() {
            return p;
        }
    }
    prism_core::paths::default_download_dir()
}

#[tauri::command]
pub async fn bootstrap(app: AppHandle, core: State<'_, Core>) -> CmdResult<Bootstrap> {
    ensure_core_download_dir(&core);
    let _ = &app;
    Ok(core.bootstrap())
}

#[tauri::command]
pub async fn update_settings(
    app: AppHandle,
    core: State<'_, Core>,
    patch: serde_json::Value,
) -> CmdResult<Settings> {
    if let Some(dir_str) = patch
        .get("downloads")
        .and_then(|d| d.get("defaultDir"))
        .and_then(|v| v.as_str())
    {
        let validated = validate_writable_dir(std::path::Path::new(dir_str))?;
        unsafe {
            std::env::set_var(
                prism_core::paths::DOWNLOAD_DIR_ENV,
                validated.to_string_lossy().as_ref(),
            );
        }
    }
    let settings = core.update_settings(&patch).map_err(err)?;
    apply_appearance(&app, &settings);
    Ok(settings)
}

#[tauri::command]
pub async fn toggle_speed_limiter(core: State<'_, Core>) -> CmdResult<bool> {
    core.toggle_speed_limiter().map_err(err)
}

/// The desktop shell answers with whether the OS draws a material behind the window; it
/// doesn't on Android, and the UI keeps its plain background.
#[tauri::command]
pub fn native_material() -> bool {
    false
}

// ----- adding downloads ----------------------------------------------------------------------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddUrlArgs {
    url: String,
    referer: Option<String>,
    username: Option<String>,
    password: Option<String>,
    file_name: Option<String>,
}

#[tauri::command]
pub async fn add_url(core: State<'_, Core>, args: AddUrlArgs) -> CmdResult<CaptureInfo> {
    ensure_core_download_dir(&core);
    let url = args.url.trim().to_string();
    if url.is_empty() {
        return Err("Enter an address".into());
    }
    if !(url.contains("://") || url.starts_with("magnet:")) {
        return Err("The address must start with http://, https://, ftp:// or magnet:".into());
    }
    let n = NewItem {
        url,
        referer: args.referer,
        username: args.username.filter(|u| !u.is_empty()),
        password: args.password,
        file_name: args.file_name.filter(|f| !f.is_empty()),
        ..Default::default()
    };
    Ok(core.capture(n, prism_core::events::CaptureSource::Manual))
}

#[tauri::command]
pub async fn get_capture(core: State<'_, Core>, id: String) -> CmdResult<Option<CaptureInfo>> {
    Ok(core.pending_capture(&id))
}

#[tauri::command]
pub async fn confirm_capture(
    core: State<'_, Core>,
    decision: CaptureDecision,
) -> CmdResult<DownloadItem> {
    ensure_core_download_dir(&core);
    let mut decision = decision;
    if let Some(dir) = &decision.save_dir {
        let norm = dir.to_string_lossy().trim_end_matches(['/', '\\']).to_string();
        if norm.ends_with("/Download/Rism") || norm.ends_with("/Download/Prism") {
            let base = core.settings().downloads.default_dir;
            let suffix = if norm.ends_with("/Download/Rism") {
                "Rism"
            } else {
                "Prism"
            };
            if let Some(prefix) = norm.strip_suffix(&format!("/Download/{suffix}")) {
                let fixed = PathBuf::from(format!("{prefix}/{suffix}"));
                decision.save_dir = Some(if fixed.is_absolute() {
                    fixed
                } else {
                    base
                });
            }
        }
    }
    core.confirm_capture(decision).map_err(err)
}

#[tauri::command]
pub async fn cancel_capture(core: State<'_, Core>, id: String) -> CmdResult<()> {
    core.cancel_capture(&id);
    Ok(())
}

#[tauri::command]
pub async fn reprobe_capture(
    core: State<'_, Core>,
    id: String,
    username: Option<String>,
    password: Option<String>,
) -> CmdResult<()> {
    core.reprobe_capture(&id, username, password);
    Ok(())
}

// ----- "What's inside" a ZIP in the Download File window -------------------------------------

#[tauri::command]
pub async fn zip_contents(
    core: State<'_, Core>,
    id: String,
) -> CmdResult<Vec<prism_core::manager::ZipFile>> {
    core.zip_contents(&id).await.map_err(err)
}

#[tauri::command]
pub async fn extract_zip_file(
    core: State<'_, Core>,
    id: String,
    index: u32,
    dir: PathBuf,
) -> CmdResult<PathBuf> {
    core.extract_zip_file(&id, index, &dir).await.map_err(err)
}

#[tauri::command]
pub async fn cancel_zip_file(core: State<'_, Core>, id: String, index: u32) -> CmdResult<()> {
    core.cancel_zip_file(&id, index);
    Ok(())
}

// ----- batch ---------------------------------------------------------------------------------

#[tauri::command]
pub async fn batch_from_pattern(core: State<'_, Core>, pattern: String) -> CmdResult<BatchInfo> {
    core.batch_from_pattern(&pattern).map_err(err)
}

#[tauri::command]
pub async fn batch_from_text(core: State<'_, Core>, text: String) -> CmdResult<BatchInfo> {
    let entries: Vec<prism_core::events::BatchEntry> = text
        .split_whitespace()
        .filter(|t| t.contains("://") || t.starts_with("magnet:"))
        .map(|u| prism_core::events::BatchEntry {
            url: u.to_string(),
            ..Default::default()
        })
        .collect();
    if entries.is_empty() {
        return Err("No addresses found".into());
    }
    Ok(core.open_batch("Links from text".into(), None, entries))
}

#[tauri::command]
pub async fn get_batch(core: State<'_, Core>, id: String) -> CmdResult<Option<BatchInfo>> {
    Ok(core.pending_batch(&id))
}

#[tauri::command]
pub async fn confirm_batch(core: State<'_, Core>, decision: BatchDecision) -> CmdResult<usize> {
    core.confirm_batch(decision).map(|v| v.len()).map_err(err)
}

#[tauri::command]
pub async fn cancel_batch(core: State<'_, Core>, id: String) -> CmdResult<()> {
    core.cancel_batch(&id);
    Ok(())
}

// ----- video (yt-dlp flows are desktop-only, A2; the shell keeps the API surface) -------------

#[tauri::command]
pub async fn get_video(core: State<'_, Core>, id: String) -> CmdResult<Option<VideoCapture>> {
    Ok(core.pending_video(&id))
}

#[tauri::command]
pub async fn open_video_url(core: State<'_, Core>, url: String) -> CmdResult<VideoCapture> {
    Ok(core.open_video(url, None, Vec::new(), None))
}

#[tauri::command]
pub async fn probe_video(core: State<'_, Core>, url: String) -> CmdResult<serde_json::Value> {
    core.probe_video_for_window(&url)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub async fn confirm_video(core: State<'_, Core>, decision: VideoDecision) -> CmdResult<usize> {
    core.confirm_video(decision).map(|v| v.len()).map_err(err)
}

#[tauri::command]
pub async fn video_file_exists(
    core: State<'_, Core>,
    save_dir: Option<PathBuf>,
    file_name: String,
    audio: bool,
) -> CmdResult<bool> {
    Ok(core.video_file_exists(save_dir, &file_name, audio))
}

#[tauri::command]
pub async fn cancel_video(core: State<'_, Core>, id: String) -> CmdResult<()> {
    core.cancel_video(&id);
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamArgs {
    stream: prism_core::events::SniffedStream,
    page_url: Option<String>,
    title: Option<String>,
}

#[tauri::command]
pub async fn add_stream(core: State<'_, Core>, args: StreamArgs) -> CmdResult<DownloadItem> {
    core.add_stream(args.stream, args.page_url, args.title, StartMode::Now)
        .map_err(err)
}

// ----- list & items --------------------------------------------------------------------------

#[tauri::command]
pub async fn set_pinned(core: State<'_, Core>, ids: Vec<String>, pinned: bool) -> CmdResult<()> {
    core.set_pinned(&ids, pinned);
    Ok(())
}

#[tauri::command]
pub async fn statistics(core: State<'_, Core>) -> CmdResult<prism_core::stats::Statistics> {
    core.statistics().map_err(err)
}

#[tauri::command]
pub async fn clear_statistics(core: State<'_, Core>) -> CmdResult<()> {
    core.clear_statistics().map_err(err)
}

#[tauri::command]
pub async fn missing_files(core: State<'_, Core>) -> CmdResult<Vec<String>> {
    let core = core.inner().clone();
    tauri::async_runtime::spawn_blocking(move || core.missing_files())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn remove_old_finished(core: State<'_, Core>) -> CmdResult<usize> {
    Ok(core.remove_old_finished().await)
}

#[tauri::command]
pub async fn remove_deleted_files(core: State<'_, Core>) -> CmdResult<usize> {
    Ok(core.remove_deleted_files().await)
}

#[tauri::command]
pub async fn start_items(core: State<'_, Core>, ids: Vec<String>) -> CmdResult<()> {
    core.start_items(&ids);
    Ok(())
}

#[tauri::command]
pub async fn pause_items(core: State<'_, Core>, ids: Vec<String>) -> CmdResult<()> {
    core.pause_items(&ids);
    Ok(())
}

#[tauri::command]
pub async fn pause_all(core: State<'_, Core>) -> CmdResult<()> {
    core.pause_all();
    Ok(())
}

#[tauri::command]
pub async fn resume_all(core: State<'_, Core>) -> CmdResult<()> {
    core.resume_all();
    Ok(())
}

#[tauri::command]
pub async fn delete_items(
    core: State<'_, Core>,
    ids: Vec<String>,
    delete_files: bool,
    permanent: bool,
) -> CmdResult<()> {
    core.delete_items(&ids, delete_files, permanent)
        .await
        .map_err(err)
}

#[tauri::command]
pub async fn restore_items(core: State<'_, Core>, ids: Vec<String>) -> CmdResult<()> {
    core.restore_items(&ids);
    Ok(())
}

#[tauri::command]
pub async fn empty_trash(core: State<'_, Core>) -> CmdResult<()> {
    core.empty_trash().await.map_err(err)
}

#[tauri::command]
pub async fn remove_completed(core: State<'_, Core>) -> CmdResult<()> {
    core.remove_completed().await.map_err(err)
}

#[tauri::command]
pub async fn redownload(core: State<'_, Core>, id: String) -> CmdResult<()> {
    core.redownload(&id).map_err(err)
}

#[tauri::command]
pub async fn update_item(
    core: State<'_, Core>,
    id: String,
    patch: ItemPatch,
) -> CmdResult<DownloadItem> {
    core.update_item(&id, patch).map_err(err)
}

#[tauri::command]
pub async fn item_details(core: State<'_, Core>, id: String) -> CmdResult<Option<ItemDetails>> {
    Ok(core.item_details(&id))
}

/// The opener plugin opens files and folders through the OS (SAF view intents on Android).
#[tauri::command]
pub async fn open_item(core: State<'_, Core>, app: AppHandle, id: String) -> CmdResult<()> {
    let item = core.item(&id).ok_or("unknown item")?;
    app.opener()
        .open_path(item.path().to_string_lossy(), None::<&str>)
        .map_err(err)
}

#[tauri::command]
pub async fn reveal_item(core: State<'_, Core>, app: AppHandle, id: String) -> CmdResult<()> {
    let item = core.item(&id).ok_or("unknown item")?;
    std::fs::create_dir_all(&item.save_dir).ok();
    app.opener()
        .open_path(item.save_dir.to_string_lossy(), None::<&str>)
        .map_err(err)
}

#[tauri::command]
pub async fn extract_item(core: State<'_, Core>, app: AppHandle, id: String) -> CmdResult<()> {
    let item = core.item(&id).ok_or("unknown item")?;
    if item.status != Status::Completed
        || !item
            .path()
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("zip"))
    {
        return Err("not a finished ZIP".into());
    }
    let path = item.path();
    let dir = tokio::task::spawn_blocking(move || prism_core::unzip::extract_zip(&path))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("{e:#}"))?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(err)
}

#[tauri::command]
pub async fn open_path(app: AppHandle, path: PathBuf) -> CmdResult<()> {
    if !path.exists() {
        std::fs::create_dir_all(&path).map_err(err)?;
    }
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(err)
}

// ----- queues & categories -------------------------------------------------------------------

#[tauri::command]
pub async fn assign_to_queue(
    core: State<'_, Core>,
    ids: Vec<String>,
    queue_id: Option<String>,
) -> CmdResult<()> {
    core.assign_to_queue(&ids, queue_id);
    Ok(())
}

#[tauri::command]
pub async fn move_to_folder(
    core: State<'_, Core>,
    ids: Vec<String>,
    dir: String,
) -> CmdResult<(usize, usize)> {
    let core = core.inner().clone();
    tokio::task::spawn_blocking(move || core.move_to_folder(&ids, std::path::Path::new(&dir)))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn move_in_queue(core: State<'_, Core>, ids: Vec<String>, delta: i64) -> CmdResult<()> {
    core.move_in_queue(&ids, delta);
    Ok(())
}

#[tauri::command]
pub async fn upsert_queue(core: State<'_, Core>, queue: Queue) -> CmdResult<Vec<Queue>> {
    let r = core.upsert_queue(queue).map_err(err);
    core.arm_wake_timers();
    r
}

#[tauri::command]
pub async fn delete_queue(core: State<'_, Core>, id: String) -> CmdResult<Vec<Queue>> {
    core.delete_queue(&id).map_err(err)
}

#[tauri::command]
pub async fn start_queue(core: State<'_, Core>, id: String) -> CmdResult<()> {
    core.start_queue(&id);
    Ok(())
}

#[tauri::command]
pub async fn stop_queue(core: State<'_, Core>, id: String) -> CmdResult<()> {
    core.stop_queue(&id);
    Ok(())
}

#[tauri::command]
pub async fn next_schedule_runs(
    core: State<'_, Core>,
) -> CmdResult<Vec<(String, Option<String>)>> {
    Ok(core.next_schedule_runs())
}

#[tauri::command]
pub async fn cancel_post_action(core: State<'_, Core>) -> CmdResult<()> {
    core.cancel_post_action();
    Ok(())
}

#[tauri::command]
pub async fn upsert_category(
    core: State<'_, Core>,
    category: Category,
) -> CmdResult<Vec<Category>> {
    core.upsert_category(category).map_err(err)
}

#[tauri::command]
pub async fn delete_category(core: State<'_, Core>, id: String) -> CmdResult<Vec<Category>> {
    core.delete_category(&id).map_err(err)
}

// ----- grabber -------------------------------------------------------------------------------

#[tauri::command]
pub async fn grabber_projects(
    core: State<'_, Core>,
) -> CmdResult<Vec<prism_core::model::GrabberProject>> {
    Ok(core.grabber_projects())
}

#[tauri::command]
pub async fn start_grabber(
    core: State<'_, Core>,
    project_id: Option<String>,
    name: String,
    config: GrabberConfig,
) -> CmdResult<prism_core::model::GrabberProject> {
    core.start_grabber(project_id, name, config).map_err(err)
}

#[tauri::command]
pub async fn stop_grabber(core: State<'_, Core>, project_id: String) -> CmdResult<()> {
    core.stop_grabber(&project_id);
    Ok(())
}

#[tauri::command]
pub async fn delete_grabber_project(core: State<'_, Core>, project_id: String) -> CmdResult<()> {
    core.delete_grabber_project(&project_id).map_err(err)
}

#[tauri::command]
pub async fn download_grabbed(
    core: State<'_, Core>,
    project_id: String,
    urls: Vec<String>,
    save_dir: Option<PathBuf>,
    keep_structure: bool,
    mode: Option<StartMode>,
) -> CmdResult<usize> {
    core.download_grabbed(
        &project_id,
        &urls,
        save_dir,
        keep_structure,
        mode.unwrap_or(StartMode::Now),
    )
    .map(|v| v.len())
    .map_err(err)
}

// ----- import / export -----------------------------------------------------------------------

#[tauri::command]
pub async fn export_list(core: State<'_, Core>, path: PathBuf) -> CmdResult<()> {
    std::fs::write(path, core.export_list().map_err(err)?).map_err(err)
}

#[tauri::command]
pub async fn import_list(core: State<'_, Core>, path: PathBuf) -> CmdResult<usize> {
    let text = std::fs::read_to_string(path).map_err(err)?;
    core.import_list(&text).map_err(err)
}

#[tauri::command]
pub async fn export_settings(core: State<'_, Core>, path: PathBuf) -> CmdResult<()> {
    std::fs::write(path, core.export_settings().map_err(err)?).map_err(err)
}

#[tauri::command]
pub async fn import_settings(
    app: AppHandle,
    core: State<'_, Core>,
    path: PathBuf,
) -> CmdResult<Settings> {
    let text = std::fs::read_to_string(path).map_err(err)?;
    let s = core.import_settings(&text).map_err(err)?;
    apply_appearance(&app, &s);
    Ok(s)
}

#[tauri::command]
pub async fn export_diagnostics(core: State<'_, Core>, path: PathBuf) -> CmdResult<()> {
    core.export_diagnostics(&path).map_err(err)
}

// ----- Hugging Face models (#29) -------------------------------------------------------------

#[tauri::command]
pub async fn hf_context(core: State<'_, Core>) -> CmdResult<prism_core::huggingface::Context> {
    Ok(core.hf_context())
}

#[tauri::command]
pub async fn hf_repo(
    core: State<'_, Core>,
    input: String,
) -> CmdResult<prism_core::huggingface::Repo> {
    core.hf_repo(&input).await.map_err(err)
}

#[tauri::command]
pub async fn hf_search(
    core: State<'_, Core>,
    query: String,
) -> CmdResult<Vec<prism_core::huggingface::Hit>> {
    core.hf_search(&query).await.map_err(err)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfPresentArgs {
    kind: prism_core::huggingface::RepoKind,
    id: String,
    sha: String,
    folder: PathBuf,
    files: Vec<prism_core::huggingface::RepoFile>,
}

#[tauri::command]
pub async fn hf_present(
    core: State<'_, Core>,
    args: HfPresentArgs,
) -> CmdResult<prism_core::huggingface::Present> {
    let core = core.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.hf_present(args.kind, &args.id, &args.sha, &args.folder, &args.files)
    })
    .await
    .map_err(err)
}

#[tauri::command]
pub async fn hf_add(
    core: State<'_, Core>,
    args: prism_core::huggingface::AddModel,
) -> CmdResult<usize> {
    core.hf_add(args).map_err(err)
}

// ----- tools (media jobs drive ffmpeg only; they start but report the missing tool) ----------

#[tauri::command]
pub async fn media_inspect(
    core: State<'_, Core>,
    paths: Vec<PathBuf>,
) -> CmdResult<Vec<prism_core::media::MediaInfo>> {
    Ok(core.media_inspect(paths).await)
}

#[tauri::command]
pub fn media_plan(
    core: State<'_, Core>,
    files: Vec<prism_core::media::MediaInfo>,
    target_bytes: u64,
) -> Vec<prism_core::media::ShrinkPlan> {
    core.media_plan(&files, target_bytes)
}

#[tauri::command]
pub async fn media_start(
    core: State<'_, Core>,
    request: prism_core::media::MediaRequest,
) -> CmdResult<Vec<prism_core::media::MediaJob>> {
    core.media_start(request).map_err(err)
}

#[tauri::command]
pub fn media_cancel(core: State<'_, Core>, id: String) {
    core.media_cancel(&id);
}

#[tauri::command]
pub fn media_jobs(core: State<'_, Core>) -> Vec<prism_core::media::MediaJob> {
    core.media_jobs()
}

#[tauri::command]
pub fn media_clear(core: State<'_, Core>) -> Vec<prism_core::media::MediaJob> {
    core.media_clear()
}

#[tauri::command]
pub async fn tool_status(core: State<'_, Core>) -> CmdResult<serde_json::Value> {
    Ok(core.tool_status().await)
}

#[tauri::command]
pub async fn ensure_tools(core: State<'_, Core>) -> CmdResult<serde_json::Value> {
    core.ensure_tools().await.map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub async fn update_ytdlp(core: State<'_, Core>) -> CmdResult<serde_json::Value> {
    core.update_ytdlp().await.map_err(|e| format!("{e:#}"))
}

// ----- desktop-integration surfaces the settings UI reads ------------------------------------

/// The desktop shell reports the native-messaging registration; Android has no browser
/// integration (A1), so every browser shows as unsupported.
#[tauri::command]
pub async fn integration_status(core: State<'_, Core>) -> CmdResult<serde_json::Value> {
    Ok(with_extension_state(desktop_stub_status(), &core))
}

#[tauri::command]
pub async fn repair_integration(core: State<'_, Core>) -> CmdResult<serde_json::Value> {
    Ok(with_extension_state(desktop_stub_status(), &core))
}

fn desktop_stub_status() -> serde_json::Value {
    serde_json::json!({ "browsers": [], "hostExists": false, "hostPath": null })
}

fn with_extension_state(mut status: serde_json::Value, core: &Core) -> serde_json::Value {
    let seen = core.extension_last_seen();
    status["lastSeen"] = serde_json::json!(seen);
    status["extensionConnected"] =
        serde_json::json!(seen.is_some_and(|t| now_ms() - t < 10 * 60 * 1000));
    status["extensionVersion"] = serde_json::json!(core.extension_version());
    status["extensionInstallType"] = serde_json::json!(core.extension_install_type());
    status["extensionOutdated"] = serde_json::json!(core.extension_outdated());
    status["appVersion"] = serde_json::json!(prism_core::APP_VERSION);
    status
}

#[tauri::command]
pub async fn extension_dir() -> CmdResult<Option<PathBuf>> {
    Ok(None)
}

#[tauri::command]
pub async fn extension_folder(firefox: bool) -> CmdResult<Option<PathBuf>> {
    let _ = firefox;
    Ok(None)
}

#[tauri::command]
pub async fn open_browser(browser: String) -> CmdResult<()> {
    Err(format!("browser integration is not available on Android ({browser})"))
}

#[tauri::command]
pub async fn open_extension_store(app: AppHandle, browser: String) -> CmdResult<()> {
    // Same store URL the desktop shell opens; useful for reporting issues from the device.
    app.opener()
        .open_url(store_url(&browser), None::<&str>)
        .map_err(err)
}

fn store_url(browser: &str) -> String {
    match browser {
        "firefox" => "https://addons.mozilla.org/firefox/addon/prism-download-manager/".into(),
        _ => "https://chromewebstore.google.com/detail/prism-download-manager/".into(),
    }
}

// ----- shell / windows -----------------------------------------------------------------------

/// The desktop shell opens secondary windows (dialogs, tools, capture...); on Android the
/// single activity shows everything, so this is a no-op that reports success.
#[tauri::command]
pub async fn open_window(_kind: String, _id: Option<String>) -> CmdResult<()> {
    Ok(())
}

#[tauri::command]
pub async fn open_details(_id: String) -> CmdResult<()> {
    Ok(())
}

/// The desktop shell opens the Tools window with paths picked in a dialog; Android's
/// single activity has no window to open (the UI's Tools tab lives inside the main view).
#[tauri::command]
pub async fn open_tools(_request: serde_json::Value) -> CmdResult<()> {
    Ok(())
}

#[tauri::command]
pub async fn open_file(app: AppHandle, path: PathBuf) -> CmdResult<()> {
    if !path.is_file() {
        return Err("The file isn't there any more".into());
    }
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(err)
}

/// Show a file in its folder; Android has no file manager reveal, so open the parent.
#[tauri::command]
pub async fn reveal_path(app: AppHandle, path: PathBuf) -> CmdResult<()> {
    let dir = if path.is_dir() {
        path
    } else {
        path.parent()
            .filter(|d| d.is_dir())
            .ok_or("The folder isn't there any more")?
            .to_path_buf()
    };
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(err)
}

#[tauri::command]
pub async fn toggle_mini() -> CmdResult<bool> {
    Ok(false)
}

#[tauri::command]
pub async fn toggle_dropzone() -> CmdResult<bool> {
    Ok(false)
}

#[tauri::command]
pub async fn dispose_window() -> CmdResult<()> {
    Ok(())
}

#[tauri::command]
pub async fn show_main() -> CmdResult<()> {
    Ok(())
}

#[tauri::command]
pub async fn main_window_starts_visible() -> CmdResult<bool> {
    Ok(true)
}

/// Identifies this run of Prism, so the UI can keep choices that last until Prism quits.
#[tauri::command]
pub fn app_run_id() -> u64 {
    APP_RUN_ID.get().copied().unwrap_or(1)
}

#[tauri::command]
pub async fn set_ui_language(_language: String) -> CmdResult<()> {
    Ok(())
}

// ----- updates (signed desktop updater is desktop-only, A6) ----------------------------------

#[tauri::command]
pub async fn check_update() -> CmdResult<Option<serde_json::Value>> {
    Ok(None)
}

#[tauri::command]
pub async fn install_update() -> CmdResult<()> {
    Err("updates ship as new APKs on Android".into())
}

// ----- misc ----------------------------------------------------------------------------------

/// Linux-only desktop sound playback; elsewhere the webview plays the sound itself.
#[tauri::command]
pub async fn play_sound(_kind: String, _complete_sound: Option<String>) -> CmdResult<()> {
    Ok(())
}

/// A sound file of the user's own, for the window to play (#67). Only the files chosen in
/// Settings › Sounds are read, and only audio files of a sound's size.
#[tauri::command]
pub async fn read_sound_file(
    core: State<'_, Core>,
    path: String,
) -> CmdResult<tauri::ipc::Response> {
    const MAX: u64 = 8 * 1024 * 1024;
    if !core.settings().sounds.is_custom_file(&path) {
        return Err("not a chosen sound file".into());
    }
    let p = std::path::PathBuf::from(&path);
    let ext = p
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if !prism_core::settings::SOUND_FILE_EXTENSIONS.contains(&ext.as_str()) {
        return Err("not an audio file".into());
    }
    let len = std::fs::metadata(&p).map_err(|e| e.to_string())?.len();
    if len > MAX {
        return Err("the sound file is too large".into());
    }
    let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Reads text from Android's native ClipboardManager via JNI (with WebView fallback).
#[tauri::command]
pub async fn clipboard_read() -> CmdResult<String> {
    #[cfg(target_os = "android")]
    {
        let text = tauri::async_runtime::spawn_blocking(|| {
            android_jni::read_clipboard_text().unwrap_or_default()
        })
        .await
        .unwrap_or_default();
        Ok(text)
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(String::new())
    }
}

#[tauri::command]
pub async fn clipboard_write(text: String) -> CmdResult<()> {
    #[cfg(target_os = "android")]
    {
        let ok = tauri::async_runtime::spawn_blocking(move || {
            android_jni::write_clipboard_text(&text)
        })
        .await
        .unwrap_or(false);
        if ok {
            Ok(())
        } else {
            Err("Could not access Android clipboard".into())
        }
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = text;
        Err("use the webview's own copy button on Android".into())
    }
}

/// Desktop autostart; Android has no login autostart (the foreground service, B1, will
/// handle "resume queue after reboot" later via RECEIVE_BOOT_COMPLETED).
#[tauri::command]
pub async fn set_autostart(enabled: bool) -> CmdResult<bool> {
    let _ = enabled;
    Ok(false)
}

#[tauri::command]
pub async fn quit_app(app: AppHandle) {
    use tauri::Manager;
    app.exit(0);
}

#[tauri::command]
pub async fn free_space(path: PathBuf) -> CmdResult<Option<u64>> {
    let direct = prism_core::platform::available_space(&path);
    if direct.is_some() {
        return Ok(direct);
    }
    #[cfg(target_os = "android")]
    {
        Ok(android_jni::available_space_android(&path))
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(None)
    }
}

/// The diagnostics dialog shows the data dir; the desktop version hides it for MSIX (packaged.rs).
#[tauri::command]
pub async fn data_dir(core: State<'_, Core>) -> CmdResult<PathBuf> {
    Ok(core.data_dir().to_path_buf())
}

// ----- helpers -------------------------------------------------------------------------------

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// The desktop shell applies window material/zoom on settings changes; Android only needs
/// the core events to flow (the UI reads the new settings from `settingsChanged`).
fn apply_appearance(app: &AppHandle, settings: &Settings) {
    use tauri::Emitter;
    let _ = app.emit(
        "core",
        &prism_core::events::CoreEvent::SettingsChanged(Box::new(settings.clone())),
    );
}


// ----- Android Share Intent & Clipboard (JNI bridge to MainActivity) --------------------------

/// Pops the next URL queued by Android's `ACTION_SEND` share intent in `MainActivity`.
/// Returns `None` when the app was launched normally or the queue is empty.
#[tauri::command]
pub async fn take_pending_share() -> CmdResult<Option<String>> {
    #[cfg(target_os = "android")]
    {
        Ok(android_jni::take_pending_share())
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(None)
    }
}


#[cfg(target_os = "android")]
mod android_jni {
    use jni::objects::{JObject, JString, JValue};

    fn with_env<T>(f: impl FnOnce(&mut jni::JNIEnv<'_>, &JObject<'_>) -> Option<T>) -> Option<T> {
        let ctx = std::panic::catch_unwind(ndk_context::android_context).ok()?;
        let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) }.ok()?;
        let mut env = vm.attach_current_thread_permanently().ok()?;
        let ctx_obj = unsafe { JObject::from_raw(ctx.context().cast()) };
        f(&mut env, &ctx_obj)
    }

    fn clear_exc(env: &mut jni::JNIEnv<'_>) {
        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_clear();
        }
    }

    fn load_app_class<'local>(
        env: &mut jni::JNIEnv<'local>,
        ctx: &JObject<'_>,
        dot_name: &str,
    ) -> Option<jni::objects::JClass<'local>> {
        let loader = match env.call_method(ctx, "getClassLoader", "()Ljava/lang/ClassLoader;", &[]) {
            Ok(v) => match v.l() {
                Ok(o) if !o.is_null() => o,
                _ => {
                    clear_exc(env);
                    return None;
                }
            },
            Err(_) => {
                clear_exc(env);
                return None;
            }
        };
        let jname = match env.new_string(dot_name) {
            Ok(s) => s,
            Err(_) => {
                clear_exc(env);
                return None;
            }
        };
        let cls_obj = match env.call_method(
            &loader,
            "loadClass",
            "(Ljava/lang/String;)Ljava/lang/Class;",
            &[JValue::Object(&jname)],
        ) {
            Ok(v) => match v.l() {
                Ok(o) if !o.is_null() => o,
                _ => {
                    clear_exc(env);
                    return None;
                }
            },
            Err(_) => {
                clear_exc(env);
                return None;
            }
        };
        Some(jni::objects::JClass::from(cls_obj))
    }

    fn call_static_string(
        env: &mut jni::JNIEnv<'_>,
        ctx: &JObject<'_>,
        method: &str,
    ) -> Option<String> {
        let cls = load_app_class(env, ctx, "dev.prism.manager.MainActivity").or_else(|| {
            clear_exc(env);
            None
        })?;
        let val = match env.call_static_method(cls, method, "()Ljava/lang/String;", &[]) {
            Ok(v) => v,
            Err(_) => {
                clear_exc(env);
                return None;
            }
        };
        let obj = match val.l() {
            Ok(o) if !o.is_null() => o,
            _ => {
                clear_exc(env);
                return None;
            }
        };
        let jstr = JString::from(obj);
        match env.get_string(&jstr) {
            Ok(v) => Some(v.to_string_lossy().to_string()),
            Err(_) => {
                clear_exc(env);
                None
            }
        }
    }

    pub fn resolve_default_download_dir() -> String {
        with_env(|env, ctx| call_static_string(env, ctx, "resolveDefaultDownloadDir"))
            .unwrap_or_else(|| {
                prism_core::paths::default_download_dir()
                    .to_string_lossy()
                    .to_string()
            })
    }

    pub fn available_space_android(path: &std::path::Path) -> Option<u64> {
        let path_str = path.to_string_lossy().to_string();
        with_env(|env, _ctx| {
            let cls = match env.find_class("android/os/StatFs") {
                Ok(c) => c,
                Err(_) => {
                    clear_exc(env);
                    return None;
                }
            };
            let jpath = match env.new_string(path_str.as_str()) {
                Ok(s) => s,
                Err(_) => {
                    clear_exc(env);
                    return None;
                }
            };
            let stat = match env.new_object(cls, "(Ljava/lang/String;)V", &[JValue::Object(&jpath)]) {
                Ok(o) => o,
                Err(_) => {
                    clear_exc(env);
                    return None;
                }
            };
            let avail = match env.call_method(&stat, "getAvailableBytes", "()J", &[]) {
                Ok(v) => match v.j() {
                    Ok(n) => n,
                    Err(_) => {
                        clear_exc(env);
                        return None;
                    }
                },
                Err(_) => {
                    clear_exc(env);
                    return None;
                }
            };
            u64::try_from(avail).ok()
        })
    }

    pub fn take_pending_share() -> Option<String> {
        with_env(|env, ctx| call_static_string(env, ctx, "takePendingShare"))
    }

    pub fn read_clipboard_text() -> Option<String> {
        with_env(|env, ctx| call_static_string(env, ctx, "readClipboardText"))
    }

    pub fn write_clipboard_text(text: &str) -> bool {
        with_env(|env, ctx| {
            let cls = load_app_class(env, ctx, "dev.prism.manager.MainActivity")?;
            let jtext = env.new_string(text).ok()?;
            let val = env
                .call_static_method(
                    cls,
                    "writeClipboardText",
                    "(Ljava/lang/String;)Z",
                    &[JValue::Object(&jtext)],
                )
                .ok()?
                .z()
                .ok()?;
            Some(val)
        })
        .unwrap_or(false)
    }
}
