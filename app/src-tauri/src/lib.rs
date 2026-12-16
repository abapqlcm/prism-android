//! Prism mobile shell (Tauri 2 on Android).
//!
//! The desktop shell lives in main.rs and is untouched. This lib target is the
//! minimal mobile entry point so the Tauri Android Gradle build can link a
//! cdylib. Features are ported incrementally in later sessions; see
//! ANDROID_PORT.md at the repository root.

#[cfg(target_os = "android")]
#[tauri::mobile_entry_point]
pub fn run() {
  // Minimal skeleton: no desktop features are wired on Android yet.
  std::thread::spawn(move || {
    let _ = tauri::Builder::<tauri::Wry>::default()
      .run(tauri::generate_context!());
  });
}

#[cfg(not(target_os = "android"))]
pub fn run() {
  // Desktop keeps its own entry point in main.rs; the lib target is inert there.
}
