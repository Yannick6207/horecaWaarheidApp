fn main() {
    // Eigen commands krijgen elk een permissie (allow-refresh-token-get, ...).
    // Alleen wat in capabilities/default.json staat, mag de frontend aanroepen.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "refresh_token_get",
            "refresh_token_set",
            "refresh_token_clear",
            "save_export",
            "recognize_text",
        ]),
    ))
    .expect("failed to run tauri-build");
}
