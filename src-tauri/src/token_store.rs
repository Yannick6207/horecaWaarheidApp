use std::sync::LazyLock;

use keyring_core::{Entry, Error};

/// Service- en accountnaam van het item in de keychain.
const SERVICE: &str = "nl.horecawaarheid.desktop";
const ACCOUNT: &str = "refresh_token";

/// Ruim boven de lengte van een echt token; weert rommel.
const MAX_TOKEN_LEN: usize = 512;

/// Eén keer de native store als standaard instellen.
static STORE_READY: LazyLock<Result<(), String>> = LazyLock::new(|| {
    #[cfg(target_os = "windows")]
    let store = windows_native_keyring_store::Store::new();
    #[cfg(target_os = "macos")]
    let store = apple_native_keyring_store::keychain::Store::new();
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let store: keyring_core::Result<std::sync::Arc<keyring_core::CredentialStore>> =
        Err(Error::NoDefaultStore);

    match store {
        Ok(store) => {
            keyring_core::set_default_store(store);
            Ok(())
        }
        Err(_) => Err("Veilige opslag is op dit systeem niet beschikbaar.".into()),
    }
});

fn entry() -> Result<Entry, String> {
    entry_for(ACCOUNT)
}

fn entry_for(account: &str) -> Result<Entry, String> {
    STORE_READY.clone()?;
    // Windows: persistentie "Local", zodat het token niet meegaat met een
    // zwervend (roaming) domeinprofiel. Standaard zou dat "Enterprise" zijn.
    #[cfg(target_os = "windows")]
    let entry = Entry::new_with_modifiers(
        SERVICE,
        account,
        &std::collections::HashMap::from([("persistence", "Local")]),
    );
    #[cfg(not(target_os = "windows"))]
    let entry = Entry::new(SERVICE, account);
    entry.map_err(|_| "Veilige opslag is niet beschikbaar.".to_string())
}

#[tauri::command]
pub fn refresh_token_get() -> Result<Option<String>, String> {
    match entry()?.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(Error::NoEntry) => Ok(None),
        Err(_) => Err("Veilige opslag kon niet gelezen worden.".into()),
    }
}

#[tauri::command]
pub fn refresh_token_set(token: String) -> Result<(), String> {
    if !token.starts_with("hwr_") || token.len() > MAX_TOKEN_LEN {
        return Err("Ongeldig refresh token.".into());
    }
    entry()?
        .set_password(&token)
        .map_err(|_| "Veilige opslag kon niet beschreven worden.".to_string())
}

#[tauri::command]
pub fn refresh_token_clear() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(_) => Err("Veilige opslag kon niet gewist worden.".into()),
    }
}

#[cfg(all(test, any(target_os = "windows", target_os = "macos")))]
mod tests {
    use super::*;

    /// Schrijft, leest en wist een apart testitem in de echte keychain.
    #[test]
    fn keychain_roundtrip() {
        let entry = entry_for("refresh_token_test").expect("store");
        let _ = entry.delete_credential();
        assert!(matches!(entry.get_password(), Err(Error::NoEntry)));
        entry.set_password("hwr_test").expect("set");
        assert_eq!(entry.get_password().expect("get"), "hwr_test");
        #[cfg(target_os = "windows")]
        assert_eq!(entry.get_attributes().expect("attrs")["persistence"], "Local");
        entry.delete_credential().expect("delete");
        assert!(matches!(entry.get_password(), Err(Error::NoEntry)));
    }

    #[test]
    fn weigert_ongeldige_tokens() {
        assert!(refresh_token_set("geen_token".into()).is_err());
        assert!(refresh_token_set(format!("hwr_{}", "x".repeat(MAX_TOKEN_LEN))).is_err());
    }
}
