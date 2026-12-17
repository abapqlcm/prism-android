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
        return Err("Download folder must be an absolute path.".into());
    }
    if std::fs::create_dir_all(dir).is_ok() {
        return Ok(dir.to_path_buf());
    }
    // Android 11+ scoped storage: /storage/emulated/0/Download may not be mkdir-able directly until
    // All Files Access is granted; the engine then stages in app storage and publishes via MediaStore.
    #[cfg(target_os = "android")]
    {
        let norm = dir.to_string_lossy().trim_end_matches(['/', '\\']).to_string();
        if norm.ends_with("/Download/Rism") || norm.contains("/Download/Rism/") {
            return Ok(dir.to_path_buf());
        }
    }
    Err("Could not access this download folder. Allow storage access, or keep Download/Rism.".into())
}

/// Resolves a guaranteed-writable absolute default download directory on Android and creates it.
pub(crate) fn ensure_writable_download_dir(app: &AppHandle) -> PathBuf {
    #[cfg(target_os = "android")]
    {
        let _ = app;
        let resolved = android_jni::resolve_default_download_dir();
        let p = PathBuf::from(&resolved);
        if p.is_absolute() && p.to_string_lossy().contains("/Download/Rism") {
            let _ = std::fs::create_dir_all(&p);
            p
        } else {
            PathBuf::from("/storage/emulated/0/Download/Rism")
        }
    }
    #[cfg(not(target_os = "android"))]
    {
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
}

/// `true` when `dir` is writable on disk right now (direct file access, not MediaStore-only).
pub(crate) fn is_download_dir_directly_writable(dir: &std::path::Path) -> bool {
    #[cfg(target_os = "android")]
    {
        if dir.as_os_str().is_empty() || !dir.is_absolute() {
            return false;
        }
        let norm = dir.to_string_lossy().trim_end_matches(['/', '\\']).to_string();
        if norm.ends_with("/Download/Rism") || norm.contains("/Download/Rism/") {
            return android_jni::is_direct_download_writable();
        }
    }
    std::fs::create_dir_all(dir).is_ok()
}

/// Single canonical download root: /storage/emulated/0/Download/Rism. Migrates older relative,
/// Documents/Rism, or split app-external paths, and pre-creates category subfolders when writable.
fn ensure_core_download_dir(core: &Core) {
    let current = core.settings().downloads.default_dir;
    let current_str = current.to_string_lossy();
    let norm = current_str.trim_end_matches(['/', '\\']);
    let stale = norm.ends_with("/Documents/Rism")
        || norm.ends_with("/Documents/Prism")
        || norm.ends_with("/Download/Prism")
        || norm.ends_with("/files/Download")
        || norm.ends_with("/files/Downloads")
        || norm.ends_with("/files/Rism");
    let needs_fix = !current.is_absolute() || stale;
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
    let base = core.settings().downloads.default_dir;
    if is_download_dir_directly_writable(&base) {
        for cat in &core.bootstrap().categories {
            if cat.id != "other" {
                let _ = std::fs::create_dir_all(base.join(&cat.name));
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
        return PathBuf::from("/storage/emulated/0/Download/Rism");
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
        let stale_suffix = ["/Documents/Rism", "/Documents/Prism", "/Download/Prism", "/files/Rism", "/files/Download"]
            .into_iter()
            .find(|s| norm.ends_with(s));
        if let Some(suffix) = stale_suffix {
            if let Some(prefix) = norm.strip_suffix(suffix) {
                decision.save_dir = Some(PathBuf::from(format!("{prefix}/Download/Rism")));
            }
        } else if norm.contains("/Android/data/") {
            decision.save_dir = Some(PathBuf::from("/storage/emulated/0/Download/Rism"));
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

/// Opens a completed file with a FileProvider `content://` URI and the right MIME type through
/// the app's own JNI bridge (tauri-plugin-opener cannot deserialize a string on Android).
#[tauri::command]
pub async fn open_item(core: State<'_, Core>, id: String) -> CmdResult<()> {
    let item = core.item(&id).ok_or("unknown item")?;
    open_path_native(&item.path()).await
}

#[tauri::command]
pub async fn reveal_item(core: State<'_, Core>, id: String) -> CmdResult<()> {
    let item = core.item(&id).ok_or("unknown item")?;
    std::fs::create_dir_all(&item.save_dir).ok();
    open_folder_native(&item.save_dir).await
}

#[tauri::command]
pub async fn extract_item(core: State<'_, Core>, id: String) -> CmdResult<()> {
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
    open_folder_native(&dir).await
}

#[tauri::command]
pub async fn open_path(path: PathBuf) -> CmdResult<()> {
    if !path.exists() {
        std::fs::create_dir_all(&path).map_err(err)?;
    }
    if path.is_dir() {
        open_folder_native(&path).await
    } else {
        open_path_native(&path).await
    }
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
pub async fn open_file(path: PathBuf) -> CmdResult<()> {
    if !path.is_file() {
        return Err("not_found".into());
    }
    open_path_native(&path).await
}

/// Show a file in its folder; Android has no file manager reveal, so open the parent.
#[tauri::command]
pub async fn reveal_path(path: PathBuf) -> CmdResult<()> {
    let dir = if path.is_dir() {
        path
    } else {
        path.parent()
            .filter(|d| d.is_dir())
            .ok_or("not_found")?
            .to_path_buf()
    };
    open_folder_native(&dir).await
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

// ----- Android native file open, MediaStore publish, permissions, haptics & foreground service --

fn mime_for_path(path: &std::path::Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "apk" => "application/vnd.android.package-archive",
        "pdf" => "application/pdf",
        "mp4" | "m4v" => "video/mp4",
        "mkv" => "video/x-matroska",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "avi" => "video/x-msvideo",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "flac" => "audio/flac",
        "wav" => "audio/wav",
        "ogg" | "opus" => "audio/ogg",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "txt" | "md" | "log" => "text/plain",
        "json" => "application/json",
        "html" | "htm" => "text/html",
        "zip" => "application/zip",
        "rar" => "application/vnd.rar",
        "7z" => "application/x-7z-compressed",
        "tar" => "application/x-tar",
        "gz" => "application/gzip",
        "epub" => "application/epub+zip",
        _ => "*/*",
    }
}

async fn open_path_native(path: &std::path::Path) -> CmdResult<()> {
    #[cfg(target_os = "android")]
    {
        let path_str = path.to_string_lossy().to_string();
        let mime = mime_for_path(path).to_string();
        let status = tauri::async_runtime::spawn_blocking(move || {
            android_jni::open_file(&path_str, &mime)
        })
        .await
        .unwrap_or_else(|_| "error".to_string());
        match status.as_str() {
            "ok" => Ok(()),
            "needs_install_permission" => Err("needs_install_permission".into()),
            "not_found" => Err("not_found".into()),
            "no_app" => Err("no_app".into()),
            _ => Err("open_failed".into()),
        }
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = path;
        Err("open_failed".into())
    }
}

async fn open_folder_native(dir: &std::path::Path) -> CmdResult<()> {
    #[cfg(target_os = "android")]
    {
        let dir_str = dir.to_string_lossy().to_string();
        let status = tauri::async_runtime::spawn_blocking(move || {
            android_jni::open_folder(&dir_str)
        })
        .await
        .unwrap_or_else(|_| "error".to_string());
        match status.as_str() {
            "ok" => Ok(()),
            "no_app" => Err("no_app".into()),
            _ => Err("open_failed".into()),
        }
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = dir;
        Err("open_failed".into())
    }
}

fn category_folder_name(core: &Core, category_id: &str) -> String {
    if category_id.is_empty() || category_id == "other" {
        return String::new();
    }
    core.bootstrap()
        .categories
        .into_iter()
        .find(|c| c.id == category_id)
        .map(|c| c.name)
        .unwrap_or_else(|| category_id.to_string())
}

fn format_speed_compact(bps: u64) -> String {
    if bps == 0 {
        return String::new();
    }
    const UNITS: [&str; 5] = ["B/s", "KB/s", "MB/s", "GB/s", "TB/s"];
    let mut v = bps as f64;
    let mut idx = 0usize;
    while v >= 1024.0 && idx + 1 < UNITS.len() {
        v /= 1024.0;
        idx += 1;
    }
    if idx == 0 {
        format!("{} {}", v.round() as u64, UNITS[0])
    } else if v >= 100.0 {
        format!("{:.0} {}", v, UNITS[idx])
    } else {
        format!("{:.1} {}", v, UNITS[idx])
    }
}

fn format_eta_compact(secs: u64) -> String {
    if secs == 0 {
        return String::new();
    }
    if secs < 60 {
        format!("{secs}s")
    } else if secs < 3600 {
        format!("{}m {:02}s", secs / 60, secs % 60)
    } else {
        format!("{}h {:02}m", secs / 3600, (secs % 3600) / 60)
    }
}

/// Publishes a staged completed file into public /storage/emulated/0/Download/Rism/<Category>/
/// (direct or MediaStore Downloads) when scoped storage prevented writing there directly.
#[tauri::command]
pub async fn publish_completed_file(
    core: State<'_, Core>,
    path: PathBuf,
    file_name: String,
    category: String,
) -> CmdResult<Option<PathBuf>> {
    #[cfg(target_os = "android")]
    {
        if path.is_file() {
            if is_download_dir_directly_writable(&path) {
                return Ok(None);
            }
        }
        let cat_dir = category_folder_name(&core, &category);
        let src = path.to_string_lossy().to_string();
        let mime = mime_for_path(&path).to_string();
        let published = tauri::async_runtime::spawn_blocking(move || {
            android_jni::publish_to_downloads(&src, &file_name, &cat_dir, &mime)
        })
        .await
        .ok()
        .filter(|p| !p.is_empty() && PathBuf::from(p) != path)
        .map(PathBuf::from);
        Ok(published)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (core, path, file_name, category);
        Ok(None)
    }
}

#[tauri::command]
pub async fn get_permission_states() -> CmdResult<serde_json::Value> {
    #[cfg(target_os = "android")]
    {
        let raw = tauri::async_runtime::spawn_blocking(android_jni::get_permission_states)
            .await
            .unwrap_or_else(|_| "{}".to_string());
        Ok(serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({})))
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(serde_json::json!({
            "sdkInt": 35,
            "notifications": true,
            "storage": true,
            "installPackages": true,
            "storageMode": "saf",
            "downloadDir": "/storage/emulated/0/Download/Rism"
        }))
    }
}

#[tauri::command]
pub async fn request_android_permission(permission: String) -> CmdResult<bool> {
    #[cfg(target_os = "android")]
    {
        let granted = tauri::async_runtime::spawn_blocking(move || {
            android_jni::request_permission(&permission)
        })
        .await
        .unwrap_or(false);
        Ok(granted)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = permission;
        Ok(true)
    }
}

#[tauri::command]
pub async fn open_app_settings() -> CmdResult<()> {
    #[cfg(target_os = "android")]
    {
        let _ = tauri::async_runtime::spawn_blocking(android_jni::open_app_settings).await;
    }
    Ok(())
}

/// Opens Android's Storage Access Framework folder picker (OpenDocumentTree) so the user can
/// choose a download folder without ever triggering an APK-installer chooser.
#[tauri::command]
pub async fn pick_download_folder() -> CmdResult<Option<String>> {
    #[cfg(target_os = "android")]
    {
        let picked = tauri::async_runtime::spawn_blocking(android_jni::pick_download_folder)
            .await
            .ok()
            .flatten();
        Ok(picked)
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(None)
    }
}

#[tauri::command]
pub async fn vibrate_haptic(style: String) -> CmdResult<()> {
    #[cfg(target_os = "android")]
    {
        let _ = tauri::async_runtime::spawn_blocking(move || android_jni::vibrate_haptic(&style)).await;
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = style;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceSyncArgs {
    pub active: bool,
    pub item_id: Option<String>,
    pub file_name: Option<String>,
    pub percent: Option<i32>,
    pub speed_bps: Option<u64>,
    pub eta_secs: Option<u64>,
    pub status: Option<String>,
    pub count: Option<u32>,
}

#[tauri::command]
pub async fn sync_download_service(args: ServiceSyncArgs) -> CmdResult<()> {
    #[cfg(target_os = "android")]
    {
        if args.active {
            let payload = serde_json::json!({
                "id": args.item_id.unwrap_or_default(),
                "fileName": args.file_name.unwrap_or_else(|| "Downloading…".into()),
                "percent": args.percent.unwrap_or(-1),
                "speed": args.speed_bps.map(format_speed_compact).unwrap_or_default(),
                "eta": args.eta_secs.map(format_eta_compact).unwrap_or_default(),
                "status": args.status.unwrap_or_else(|| "Downloading".into()),
                "count": args.count.unwrap_or(1),
            })
            .to_string();
            let _ = tauri::async_runtime::spawn_blocking(move || {
                android_jni::sync_download_service(true, &payload, false)
            })
            .await;
        } else {
            let _ = tauri::async_runtime::spawn_blocking(|| {
                android_jni::sync_download_service(false, "", false)
            })
            .await;
        }
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = args;
    }
    Ok(())
}

/// Posts a high-priority completion/failure notification that opens the downloaded file on tap.
pub(crate) fn notify_download_finished(
    id: &str,
    path: &std::path::Path,
    file_name: &str,
    size_bytes: u64,
    folder_label: &str,
    failed: bool,
) {
    #[cfg(target_os = "android")]
    {
        let payload = serde_json::json!({
            "id": id,
            "path": path.to_string_lossy(),
            "fileName": file_name,
            "size": if size_bytes > 0 { format_speed_compact(size_bytes).replace("/s", "") } else { String::new() },
            "folder": folder_label,
            "failed": failed,
        })
        .to_string();
        tauri::async_runtime::spawn_blocking(move || {
            android_jni::notify_download_complete(&payload);
        });
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (id, path, file_name, size_bytes, folder_label, failed);
    }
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

/// Re-exported command entrypoints with #[tauri::command] directly on them for generate_handler!.
#[tauri::command]
pub async fn mobile_publish_completed_file(
    core: State<'_, Core>,
    path: PathBuf,
    file_name: String,
    category: String,
) -> CmdResult<Option<PathBuf>> {
    publish_completed_file(core, path, file_name, category).await
}

#[tauri::command]
pub async fn mobile_get_permission_states() -> CmdResult<serde_json::Value> {
    get_permission_states().await
}

#[tauri::command]
pub async fn mobile_request_android_permission(permission: String) -> CmdResult<bool> {
    request_android_permission(permission).await
}

#[tauri::command]
pub async fn mobile_open_app_settings() -> CmdResult<()> {
    open_app_settings().await
}

#[tauri::command]
pub async fn mobile_pick_download_folder() -> CmdResult<Option<String>> {
    pick_download_folder().await
}

#[tauri::command]
pub async fn mobile_vibrate_haptic(style: String) -> CmdResult<()> {
    vibrate_haptic(style).await
}

#[tauri::command]
pub async fn mobile_sync_download_service(args: ServiceSyncArgs) -> CmdResult<()> {
    sync_download_service(args).await
}

pub(crate) fn mobile_notify_download_finished(
    id: &str,
    path: &std::path::Path,
    file_name: &str,
    size_bytes: u64,
    folder_label: &str,
    failed: bool,
) {
    notify_download_finished(id, path, file_name, size_bytes, folder_label, failed);
}

#[cfg(target_os = "android")]
mod android_jni {
    use std::sync::atomic::{AtomicBool, Ordering};

    static FG_SERVICE_ACTIVE: AtomicBool = AtomicBool::new(false);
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
        let cls = load_app_class(env, ctx, "app.rism.manager.MainActivity").or_else(|| {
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
            let cls = load_app_class(env, ctx, "app.rism.manager.MainActivity")?;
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

    fn call_static_string_with_str(
        env: &mut jni::JNIEnv<'_>,
        ctx: &JObject<'_>,
        method: &str,
        sig: &str,
        arg: &str,
    ) -> Option<String> {
        let cls = load_app_class(env, ctx, "app.rism.manager.MainActivity")?;
        let jarg = env.new_string(arg).ok()?;
        let val = env
            .call_static_method(cls, method, sig, &[JValue::Object(&jarg)])
            .ok()?;
        let obj = val.l().ok()?;
        if obj.is_null() {
            return None;
        }
        let jstr = JString::from(obj);
        env.get_string(&jstr).ok().map(|s| s.to_string_lossy().to_string())
    }

    fn call_static_string_with_strings(
        env: &mut jni::JNIEnv<'_>,
        ctx: &JObject<'_>,
        method: &str,
        args: &[&str],
    ) -> Option<String> {
        let cls = load_app_class(env, ctx, "app.rism.manager.MainActivity")?;
        let mut jstrings = Vec::with_capacity(args.len());
        for a in args {
            jstrings.push(env.new_string(*a).ok()?);
        }
        let vals: Vec<JValue<'_, '_>> = jstrings.iter().map(|s| JValue::Object(s)).collect();
        let val = env.call_static_method(cls, method, "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;", &vals).ok()?;
        let obj = val.l().ok()?;
        if obj.is_null() {
            return None;
        }
        let jstr = JString::from(obj);
        env.get_string(&jstr).ok().map(|s| s.to_string_lossy().to_string())
    }

    pub fn is_direct_download_writable() -> bool {
        with_env(|env, ctx| {
            let cls = load_app_class(env, ctx, "app.rism.manager.MainActivity")?;
            env.call_static_method(cls, "isDirectDownloadWritable", "()Z", &[]).ok()?.z().ok()
        })
        .unwrap_or(false)
    }

    pub fn publish_to_downloads(staging_path: &str, file_name: &str, category: &str, mime: &str) -> String {
        with_env(|env, ctx| {
            call_static_string_with_strings(env, ctx, "publishToDownloads", &[staging_path, file_name, category, mime])
        })
        .unwrap_or_else(|| staging_path.to_string())
    }

    pub fn open_file(path: &str, mime: &str) -> String {
        with_env(|env, ctx| {
            let cls = load_app_class(env, ctx, "app.rism.manager.MainActivity")?;
            let jpath = env.new_string(path).ok()?;
            let jmime = env.new_string(mime).ok()?;
            let val = env
                .call_static_method(
                    cls,
                    "openFile",
                    "(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
                    &[JValue::Object(&jpath), JValue::Object(&jmime)],
                )
                .ok()?;
            let obj = val.l().ok()?;
            if obj.is_null() {
                return None;
            }
            let jstr = JString::from(obj);
            env.get_string(&jstr).ok().map(|s| s.to_string_lossy().to_string())
        })
        .unwrap_or_else(|| "error".to_string())
    }

    pub fn open_folder(path: &str) -> String {
        with_env(|env, ctx| call_static_string_with_str(env, ctx, "openFolder", "(Ljava/lang/String;)Ljava/lang/String;", path))
            .unwrap_or_else(|| "error".to_string())
    }

    pub fn get_permission_states() -> String {
        with_env(|env, ctx| call_static_string(env, ctx, "getPermissionStates"))
            .unwrap_or_else(|| "{}".to_string())
    }

    pub fn request_permission(perm: &str) -> bool {
        with_env(|env, ctx| {
            let cls = load_app_class(env, ctx, "app.rism.manager.MainActivity")?;
            let jperm = env.new_string(perm).ok()?;
            env.call_static_method(cls, "requestPermission", "(Ljava/lang/String;)Z", &[JValue::Object(&jperm)])
                .ok()?
                .z()
                .ok()
        })
        .unwrap_or(false)
    }

    pub fn open_app_settings() -> bool {
        with_env(|env, ctx| {
            let cls = load_app_class(env, ctx, "app.rism.manager.MainActivity")?;
            env.call_static_method(cls, "openAppSettings", "()Z", &[]).ok()?.z().ok()
        })
        .unwrap_or(false)
    }

    pub fn pick_download_folder() -> Option<String> {
        with_env(|env, ctx| {
            call_static_string_with_str(
                env,
                ctx,
                "pickDownloadFolder",
                "(Ljava/lang/String;)Ljava/lang/String;",
                "",
            )
        })
        .filter(|s| !s.is_empty())
    }

    pub fn vibrate_haptic(style: &str) -> bool {
        with_env(|env, ctx| {
            let cls = load_app_class(env, ctx, "app.rism.manager.MainActivity")?;
            let jstyle = env.new_string(style).ok()?;
            env.call_static_method(cls, "vibrateHaptic", "(Ljava/lang/String;)Z", &[JValue::Object(&jstyle)])
                .ok()?
                .z()
                .ok()
        })
        .unwrap_or(false)
    }

    pub fn sync_download_service(active: bool, payload_json: &str, force_start: bool) -> bool {
        with_env(|env, ctx| {
            let cls = load_app_class(env, ctx, "app.rism.manager.MainActivity")?;
            if !active {
                FG_SERVICE_ACTIVE.store(false, Ordering::Release);
                return env.call_static_method(cls, "stopDownloadService", "()Z", &[]).ok()?.z().ok();
            }
            let jpayload = env.new_string(payload_json).ok()?;
            let method = if force_start || !FG_SERVICE_ACTIVE.swap(true, Ordering::AcqRel) {
                "startDownloadService"
            } else {
                "updateDownloadService"
            };
            let ok = env
                .call_static_method(cls, method, "(Ljava/lang/String;)Z", &[JValue::Object(&jpayload)])
                .ok()?
                .z()
                .ok()?;
            if !ok {
                FG_SERVICE_ACTIVE.store(false, Ordering::Release);
            }
            Some(ok)
        })
        .unwrap_or(false)
    }

    pub fn notify_download_complete(payload_json: &str) -> bool {
        with_env(|env, ctx| {
            let cls = load_app_class(env, ctx, "app.rism.manager.MainActivity")?;
            let jpayload = env.new_string(payload_json).ok()?;
            env.call_static_method(cls, "notifyDownloadComplete", "(Ljava/lang/String;)Z", &[JValue::Object(&jpayload)])
                .ok()?
                .z()
                .ok()
        })
        .unwrap_or(false)
    }
}
