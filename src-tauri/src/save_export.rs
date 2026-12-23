//! Een exportbestand opslaan via het opslaan-venster van het systeem.
//!
//! De frontend stuurt de bytes als ruwe body en de voorgestelde naam in de
//! header X-Export-Filename (URL-gecodeerd). De gebruiker kiest zelf de map;
//! de frontend krijgt geen bestandssysteemrecht en ziet het gekozen pad niet.
//! Geeft true als het bestand is opgeslagen, false als de gebruiker annuleert.

use std::path::Path;

use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::DialogExt;

/// Ruim boven een normale export; weert onbedoeld grote bodies.
const MAX_EXPORT_BYTES: usize = 50 * 1024 * 1024;
const MAX_NAME_LEN: usize = 120;
const FALLBACK_NAME: &str = "horecawaarheid-export";

/// Alleen een bestandsnaam: geen map, geen stuurtekens of tekens die Windows weigert.
pub fn safe_filename(raw: &str) -> String {
    let base = Path::new(raw.trim())
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("");
    let base = base.rsplit(['\\', '/']).next().unwrap_or("");
    let cleaned: String = base
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
        .take(MAX_NAME_LEN)
        .collect();
    let cleaned = cleaned.trim().trim_start_matches('.').to_string();
    if cleaned.is_empty() {
        FALLBACK_NAME.to_string()
    } else {
        cleaned
    }
}

/// Decodeert %XX (UTF-8); bij een ongeldige codering de ruwe tekst.
fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
            if let Ok(byte) = u8::from_str_radix(hex, 16) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| value.to_string())
}

/// Filter voor het opslaan-venster op basis van de extensie.
fn filter_for(name: &str) -> Option<(&'static str, &'static str)> {
    let ext = Path::new(name).extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "pdf" => Some(("PDF", "pdf")),
        "xlsx" => Some(("Excel", "xlsx")),
        "xls" => Some(("Excel", "xls")),
        "csv" => Some(("CSV", "csv")),
        "json" => Some(("JSON", "json")),
        _ => None,
    }
}

#[tauri::command]
pub async fn save_export<R: Runtime>(app: AppHandle<R>, request: Request<'_>) -> Result<bool, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Ongeldige export.".into());
    };
    if bytes.is_empty() || bytes.len() > MAX_EXPORT_BYTES {
        return Err("Ongeldige export.".into());
    }
    let name = request
        .headers()
        .get("x-export-filename")
        .and_then(|value| value.to_str().ok())
        .map(percent_decode)
        .map(|name| safe_filename(&name))
        .unwrap_or_else(|| FALLBACK_NAME.to_string());
    let bytes = bytes.clone();

    // Het venster blokkeert; niet op de hoofdthread wachten.
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = app.dialog().file().set_title("Export opslaan").set_file_name(&name);
        if let Some((label, ext)) = filter_for(&name) {
            dialog = dialog.add_filter(label, &[ext]);
        }
        let Some(chosen) = dialog.blocking_save_file() else {
            return Ok(false);
        };
        let path = chosen
            .into_path()
            .map_err(|_| "Deze locatie wordt niet ondersteund.".to_string())?;
        std::fs::write(&path, &bytes).map_err(|_| "Het bestand kon niet worden opgeslagen.".to_string())?;
        Ok(true)
    })
    .await
    .map_err(|_| "Het bestand kon niet worden opgeslagen.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alleen_een_bestandsnaam() {
        assert_eq!(safe_filename("rapport.pdf"), "rapport.pdf");
        assert_eq!(safe_filename("../../etc/passwd"), "passwd");
        assert_eq!(safe_filename("C:\\Windows\\evil.pdf"), "evil.pdf");
        assert_eq!(safe_filename("a<b>:c\"d|e?f*.csv"), "abcdef.csv");
        assert_eq!(safe_filename("..\u{0}.."), FALLBACK_NAME);
        assert_eq!(safe_filename(""), FALLBACK_NAME);
        assert_eq!(safe_filename(".verborgen"), "verborgen");
        assert_eq!(safe_filename(&"x".repeat(500)).len(), MAX_NAME_LEN);
    }

    #[test]
    fn decodeert_de_header() {
        assert_eq!(percent_decode("export%20maart%20%E2%80%93%202026.pdf"), "export maart – 2026.pdf");
        assert_eq!(percent_decode("100%.pdf"), "100%.pdf");
        assert_eq!(percent_decode("%zz.pdf"), "%zz.pdf");
    }

    #[test]
    fn filter_per_formaat() {
        assert_eq!(filter_for("a.PDF"), Some(("PDF", "pdf")));
        assert_eq!(filter_for("a.xls"), Some(("Excel", "xls")));
        assert_eq!(filter_for("a.xlsx"), Some(("Excel", "xlsx")));
        assert_eq!(filter_for("a"), None);
    }
}
