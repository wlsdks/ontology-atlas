//! The three commands that save, tell of and erase a model's key. The key store itself is
//! `model_calls::secrets`'.

use crate::blocking::run_blocking;
pub(crate) use model_calls::secrets::{
    CLEAR_FAILED, Step, StoreFailure, StoredKey, is_cleared, key_read_error, keyring_failure,
    read_secret, store_failure, store_failure_error,
};
#[cfg(test)]
pub(crate) use model_calls::secrets::{KEPT_ON_DELETE, SERVICE, test_key_store};
use model_calls::secrets::{
    SecretStatus, secret_clear_blocking, secret_set_blocking, secret_status_blocking,
};

// A release whose keys go to the store in memory would lose each of them as it quits.
#[cfg(not(any(test, debug_assertions)))]
const _: () = assert!(!model_calls::secrets::KEYS_STAND_IN);

/// Ends a start of the app that a build for tests left behind (`cargo build --all-targets`): it would
/// say that a key is saved, and lose it on quitting.
pub(crate) fn refuse_a_store_in_memory() {
    let is_in_memory = model_calls::secrets::KEYS_STAND_IN;
    assert!(
        !is_in_memory,
        "this build is for tests and keeps no keys: start the app with `pnpm desktop:dev`"
    );
}

/// An empty key is rejected; erasing goes through `secret_clear`.
/// Async: a Keychain prompt waits on the person and must not freeze the window.
#[tauri::command]
pub async fn secret_set(provider: String, secret: String) -> Result<SecretStatus, String> {
    run_blocking(move || secret_set_blocking(provider, secret)).await
}

#[tauri::command(async)]
pub fn secret_status(provider: String) -> Result<SecretStatus, String> {
    crate::blocking::in_place(|| secret_status_blocking(provider))
}

/// Absent counts as success, but any other failure is reported.
#[tauri::command]
pub async fn secret_clear(provider: String) -> Result<SecretStatus, String> {
    run_blocking(move || secret_clear_blocking(provider)).await
}

/// What each command in `source` answers the page with, spaces left out. Both key files keep one
/// answer, a status that cannot hold a key, and a test of each reads its own file through this. A
/// command is every function under Tauri's attribute, however its path is spelled, with or without
/// arguments of its own.
#[cfg(test)]
pub(crate) fn command_answers(source: &str) -> Vec<String> {
    source
        .split_inclusive('\n')
        .scan(0usize, |offset, line| {
            let start = *offset;
            *offset += line.len();
            Some((start, line))
        })
        .filter(|(_, line)| {
            ["#[tauri::command", "#[::tauri::command", "#[command"]
                .iter()
                .any(|attribute| line.trim_start().starts_with(attribute))
        })
        .map(|(start, _)| {
            let signature = source[start..].split_once('{').expect("a command's body").0;
            let answer = signature.rsplit_once("->").map_or("", |(_, answer)| answer);
            answer.split_whitespace().collect()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// It builds the store and touches no key.
    #[test]
    fn the_app_s_tests_reach_only_the_store_in_memory() {
        const { assert!(model_calls::secrets::KEYS_STAND_IN) };
        assert!(test_key_store().as_any().is::<keyring_core::mock::Store>());
    }

    /// Tauri runs a sync `async` command's body on a runtime worker; a key read there must
    /// return, never panic, or Agents › Models never finishes loading.
    #[test]
    fn reading_a_key_on_a_runtime_worker_never_panics() {
        let read = tauri::async_runtime::spawn(async {
            let status = secret_status("anthropic".into()).map(|_| ());
            let secret = read_secret("anthropic").map(|secret| secret.len());
            (status, secret)
        });
        let joined = tauri::async_runtime::block_on(read);
        assert!(joined.is_ok(), "a key read panicked on a runtime worker");
    }

    #[test]
    fn empty_secret_is_rejected_so_saving_cannot_silently_erase() {
        for empty in ["   ", ""] {
            let saved =
                tauri::async_runtime::block_on(secret_set("anthropic".into(), empty.into()));
            assert_eq!(saved.unwrap_err(), "secret-empty");
        }
    }

    #[test]
    fn there_is_no_command_that_returns_the_whole_secret() {
        assert_eq!(
            command_answers(include_str!("secrets.rs")),
            ["Result<SecretStatus,String>"; 3],
            "set, status and clear answer with a status alone"
        );
    }
}
