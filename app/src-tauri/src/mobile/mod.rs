//! Mobile (Android) Tauri shell — the counterpart of the desktop shell in
//! `crate::desktop`, compiled exclusively on Android targets (see ANDROID_PORT.md,
//! obstacle map A1–A12 and the Step 5 log).
//!
//! It starts `prism_core::manager::Core` in the app's private data dir, forwards core
//! events to the webview and registers the core commands the React UI invokes. Desktop
//! shell features (tray, secondary windows, extension integration, updater, clipboard,
//! torrent session) are deliberately absent here.

pub mod commands;

use prism_core::manager::{Core, CoreOptions};
use tauri::{Emitter, Manager};

/// Milliseconds-since-boot style run id the UI keeps across window recreations (the
/// desktop shell derives it from the clock in the `app_run_id` command).
pub(crate) static APP_RUN_ID: std::sync::OnceLock<u64> = std::sync::OnceLock::new();

/// Initialize the run id before the shell starts (called from the mobile entry point).
pub(crate) fn init_run_id() {
    let _ = APP_RUN_ID.set(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(1),
    );
}

/// The mobile entry point body: build the app, start the core, open the main window.
pub fn run_shell() {
    let app = match tauri::Builder::<tauri::Wry>::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::bootstrap,
            commands::update_settings,
            commands::toggle_speed_limiter,
            commands::add_url,
            commands::get_capture,
            commands::confirm_capture,
            commands::cancel_capture,
            commands::reprobe_capture,
            commands::zip_contents,
            commands::extract_zip_file,
            commands::cancel_zip_file,
            commands::batch_from_pattern,
            commands::batch_from_text,
            commands::get_batch,
            commands::confirm_batch,
            commands::cancel_batch,
            commands::get_video,
            commands::open_video_url,
            commands::probe_video,
            commands::confirm_video,
            commands::video_file_exists,
            commands::cancel_video,
            commands::add_stream,
            commands::set_pinned,
            commands::statistics,
            commands::clear_statistics,
            commands::missing_files,
            commands::remove_old_finished,
            commands::start_items,
            commands::pause_items,
            commands::pause_all,
            commands::resume_all,
            commands::delete_items,
            commands::restore_items,
            commands::empty_trash,
            commands::remove_completed,
            commands::redownload,
            commands::update_item,
            commands::item_details,
            commands::open_item,
            commands::reveal_item,
            commands::extract_item,
            commands::open_path,
            commands::assign_to_queue,
            commands::move_to_folder,
            commands::move_in_queue,
            commands::upsert_queue,
            commands::delete_queue,
            commands::start_queue,
            commands::stop_queue,
            commands::next_schedule_runs,
            commands::cancel_post_action,
            commands::upsert_category,
            commands::delete_category,
            commands::grabber_projects,
            commands::start_grabber,
            commands::stop_grabber,
            commands::delete_grabber_project,
            commands::download_grabbed,
            commands::export_list,
            commands::import_list,
            commands::export_settings,
            commands::import_settings,
            commands::export_diagnostics,
            commands::hf_context,
            commands::hf_repo,
            commands::hf_search,
            commands::hf_present,
            commands::hf_add,
            commands::media_inspect,
            commands::media_plan,
            commands::media_start,
            commands::media_cancel,
            commands::media_jobs,
            commands::media_clear,
            commands::tool_status,
            commands::ensure_tools,
            commands::update_ytdlp,
            commands::integration_status,
            commands::repair_integration,
            commands::extension_dir,
            commands::extension_folder,
            commands::open_browser,
            commands::open_extension_store,
            commands::open_tools,
            commands::open_file,
            commands::reveal_path,
            commands::open_window,
            commands::open_details,
            commands::toggle_mini,
            commands::toggle_dropzone,
            commands::dispose_window,
            commands::show_main,
            commands::main_window_starts_visible,
            commands::app_run_id,
            commands::native_material,
            commands::set_ui_language,
            commands::remove_deleted_files,
            commands::check_update,
            commands::install_update,
            commands::play_sound,
            commands::read_sound_file,
            commands::clipboard_read,
            commands::clipboard_write,
            commands::set_autostart,
            commands::quit_app,
            commands::free_space,
            commands::data_dir,
            commands::take_pending_share,
        ])
        .build(tauri::generate_context!())
    {
        Ok(app) => app,
        Err(e) => {
            eprintln!("prism: failed to build the Tauri app: {e:?}");
            return;
        }
    };

    // Prism's per-user data lives in the app's private dir on Android; guarantee an absolute
    // path and configure the writable Android download directory before Core starts so
    // category subfolders (Programs, Video, …) are never created relative to '/'.
    let data_dir = app
        .path()
        .app_data_dir()
        .ok()
        .filter(|p| p.is_absolute())
        .unwrap_or_else(commands::android_files_dir);
    init_logging(&data_dir);

    let download_dir = commands::ensure_writable_download_dir(app.handle());
    // SAFETY: called once during single-threaded mobile shell startup before Core/spawn.
    unsafe {
        std::env::set_var(prism_core::paths::DOWNLOAD_DIR_ENV, &download_dir);
    }
    tracing::info!(
        "Rism {} starting (Android shell); default download dir = {}",
        prism_core::APP_VERSION,
        download_dir.display()
    );

    // The browser IPC server and the clipboard monitor are desktop features (A10, A5).
    let core = match tauri::async_runtime::block_on(Core::start(CoreOptions {
        data_dir: data_dir.clone(),
        ipc: false,
        clipboard: false,
    })) {
        Ok(core) => core,
        Err(e) => {
            tracing::error!("Prism failed to start: {e:#}");
            eprintln!("prism: core failed to start: {e:#}");
            return;
        }
    };
    app.manage(core.clone());
    spawn_event_forwarder(app.handle().clone(), core);

    // Single fullscreen activity window; the UI renders after `bootstrap` answers.
    if let Err(e) = tauri::WebviewWindowBuilder::new(
        &app,
        "main",
        tauri::WebviewUrl::App("index.html".into()),
    )
    .title("Rism")
    .build()
    {
        tracing::error!("could not create the main window: {e}");
    }

    app.run(|_app_handle, _event| {});
}

/// Forward `prism-core` events to every window on the `core` channel (the desktop
/// shell's tray/notification side effects are desktop-only; B1/B5 add mobile ones).
fn spawn_event_forwarder(app: tauri::AppHandle, core: Core) {
    let mut rx = core.subscribe();
    tauri::async_runtime::spawn(async move {
        loop {
            match rx.recv().await {
                Ok(event) => {
                    let _ = app.emit("core", &event);
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(n)) => {
                    // The webview missed events (a fast finish, most likely): it gets the
                    // whole list again instead of a hole in the stream.
                    tracing::warn!("the webview missed {n} events; sending the list again");
                    if let Some(state) = app.try_state::<Core>() {
                        let _ = app.emit(
                            "core",
                            &prism_core::events::CoreEvent::ItemsAdded(state.inner().bootstrap().items),
                        );
                    }
                    continue;
                }
                Err(_) => break,
            }
        }
    });
}

/// Log to `<data dir>/logs/prism-mobile.log` (logcat only shows stdout/stderr, which no
/// one reads in release); the file is what "Export diagnostics" will collect later.
fn init_logging(data_dir: &std::path::Path) {
    let file_writer = tracing_appender::rolling::daily(data_dir.join("logs"), "prism-mobile.log");
    let (writer, guard) = tracing_appender::non_blocking(file_writer);
    std::mem::forget(guard); // process-lifetime writer
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .with_writer(writer)
        .with_ansi(false)
        .try_init();
}
