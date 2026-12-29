//! Horecawaarheid desktop-app (Tauri v2).
//!
//! Het refresh token (hwr_...) staat in de keychain van het besturingssysteem:
//! - Windows: Credential Manager (windows-native-keyring-store)
//! - macOS:   Keychain          (apple-native-keyring-store)
//!
//! De frontend roept alleen deze drie commands aan (src/auth/secureStorage.ts),
//! plus save_export voor het opslaan van een export (src/native/saveExport.ts)
//! en recognize_text voor tekstherkenning op het toestel (src/native/textRecognition.ts).
//! Foutmeldingen bevatten nooit het token.

mod save_export;
mod text_recognition;
mod token_store;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Alleen om links naar horecawaarheid.nl in de browser te openen
        // (scope in capabilities/default.json).
        .plugin(tauri_plugin_opener::init())
        // Alleen voor het opslaan-venster van save_export. De JS-commands van
        // de plugin hebben geen permissie in capabilities/default.json.
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            token_store::refresh_token_get,
            token_store::refresh_token_set,
            token_store::refresh_token_clear,
            save_export::save_export,
            text_recognition::recognize_text,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
