//! Keychain entries for MCP connector tokens, apart from the frozen provider list
//! in `model_calls::secrets`. The page names a token by its reference and never reads its value.

use serde::Serialize;

use atlas_contract::coded_error::coded;
use command_pool::run_blocking;
use model_calls::secrets::{CLEAR_FAILED, Step, StoredKey, is_cleared, keyring_failure};

/// Distinct from the provider service so this group can be deleted alone.
const SERVICE: &str = "Ontology Atlas Connectors";

/// `connector:<record id>:<VARIABLE>`, shape only; the page checks ownership (`ownsSecretRef`).
pub(crate) fn validate_secret_ref(reference: &str) -> Result<&str, String> {
    let mut parts = reference.split(':');
    let ok = matches!(parts.next(), Some("connector"))
        && parts
            .next()
            .is_some_and(|id| !id.is_empty() && id.len() <= 64 && id.chars().all(is_id_char))
        && parts.next().is_some_and(|name| {
            !name.is_empty() && name.len() <= 128 && name.chars().all(is_name_char)
        })
        && parts.next().is_none();
    if ok {
        Ok(reference)
    } else {
        Err(coded("connector-secret-ref-invalid", ""))
    }
}

fn is_id_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '-' || ch == '_'
}

fn is_name_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.'
}

fn entry(reference: &str) -> Result<StoredKey<'_>, String> {
    Ok(StoredKey::new(SERVICE, validate_secret_ref(reference)?))
}

/// Duplicated from `model_calls::secrets` so neither module can silently widen the other.
fn tail4(secret: &str) -> String {
    let skip = secret.chars().count().saturating_sub(4);
    secret.chars().skip(skip).collect()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorSecretStatus {
    secret_ref: String,
    stored: bool,
    /// No command returns the whole value.
    last4: Option<String>,
}

/// Async: a Keychain prompt waits on the person and must not freeze the window. The
/// bodies stay inline so each command names its return type once.
#[tauri::command]
pub async fn connector_secret_set(
    secret_ref: String,
    secret: String,
) -> Result<ConnectorSecretStatus, String> {
    run_blocking(move || {
        let trimmed = secret.trim();
        if trimmed.is_empty() {
            return Err(coded("secret-empty", ""));
        }
        validate_secret_ref(&secret_ref)?;
        entry(&secret_ref)?
            .set_password(trimmed)
            .map_err(|err| keyring_failure("keychain-write-failed", &err))?;
        Ok(ConnectorSecretStatus {
            secret_ref,
            stored: true,
            last4: Some(tail4(trimmed)),
        })
    })
    .await
}

/// The screen checks this before switching a connector on.
#[tauri::command]
pub async fn connector_secret_status(secret_ref: String) -> Result<ConnectorSecretStatus, String> {
    run_blocking(move || {
        validate_secret_ref(&secret_ref)?;
        match entry(&secret_ref)?.get_password() {
            Ok(secret) => Ok(ConnectorSecretStatus {
                secret_ref,
                stored: true,
                last4: Some(tail4(&secret)),
            }),
            // A locked keychain reads as absent, as in `model_calls::secrets`.
            Err(_) => Ok(ConnectorSecretStatus {
                secret_ref,
                stored: false,
                last4: None,
            }),
        }
    })
    .await
}

/// Absence is success; a failed delete is reported, or someone hands on a machine
/// believing the token is gone. With `only`, a token that is another one stays and is told as stored.
#[tauri::command]
pub async fn connector_secret_delete(
    secret_ref: String,
    only: Option<String>,
) -> Result<ConnectorSecretStatus, String> {
    run_blocking(move || {
        validate_secret_ref(&secret_ref)?;
        let handle = entry(&secret_ref)?;
        if let Some(only) = only {
            match handle.get_password() {
                Ok(held) if held != only.trim() => {
                    return Ok(ConnectorSecretStatus {
                        secret_ref,
                        stored: true,
                        last4: Some(tail4(&held)),
                    });
                }
                Ok(_) | Err(keyring_core::Error::NoEntry) => {}
                Err(_) => return Err(coded(CLEAR_FAILED, "")),
            }
        }
        let deleted = match handle.delete_credential() {
            Ok(()) => Step::Done,
            Err(keyring_core::Error::NoEntry) => Step::Missing,
            Err(_) => Step::Failed,
        };
        let readback = if deleted == Step::Done {
            match handle.get_password() {
                Ok(_) => Step::Done,
                Err(keyring_core::Error::NoEntry) => Step::Missing,
                Err(_) => Step::Failed,
            }
        } else {
            Step::Failed
        };
        if is_cleared(deleted, readback) {
            Ok(ConnectorSecretStatus {
                secret_ref,
                stored: false,
                last4: None,
            })
        } else {
            Err(coded(CLEAR_FAILED, ""))
        }
    })
    .await
}

/// The token of a connector for the program the person's agent starts with it. `None` where the keychain has none
/// under this name, or does not give it.
pub fn stored_token(reference: &str) -> Option<String> {
    entry(reference).ok()?.get_password().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The next thing asked of this token's entry is refused, once, as by a locked store.
    fn fail_next(reference: &str) {
        let entry = keyring_core::Entry::new_in_store(
            &model_calls::secrets::test_key_store(),
            SERVICE,
            reference,
        )
        .unwrap();
        let mock: &keyring_core::mock::Cred = entry.as_any().downcast_ref().unwrap();
        mock.set_error(keyring_core::Error::NoStorageAccess("locked".into()));
    }

    #[test]
    fn a_reference_must_look_like_one() {
        assert!(validate_secret_ref("connector:c1:NOTION_TOKEN").is_ok());
        assert!(validate_secret_ref("connector:9f2a-4b:X.Y_Z-1").is_ok());
        for bad in [
            "",
            "connector",
            "connector:c1",
            "connector:c1:A:B",
            "provider:anthropic",
            "connector::NAME",
            "connector:c1:",
            "connector:c 1:NAME",
            "connector:c1:NA ME",
            "Connector:c1:NAME",
        ] {
            assert!(validate_secret_ref(bad).is_err(), "should reject {bad:?}");
        }
    }

    #[test]
    fn there_is_no_command_that_returns_the_whole_secret() {
        assert_eq!(
            model_calls::secrets::command_answers(include_str!("secrets.rs")),
            ["Result<ConnectorSecretStatus,String>"; 3],
            "set, status and delete answer with a status alone"
        );
    }

    #[test]
    fn the_resolver_never_prints_a_value() {
        let body = include_str!("secrets.rs")
            .split("#[cfg(test)]")
            .next()
            .unwrap()
            .to_string();
        for printer in ["print", "log::", "dbg!"] {
            assert!(
                !body.contains(printer),
                "no value may be printed: {printer}"
            );
        }
    }

    #[test]
    fn tail4_never_leaks_more_than_four_characters() {
        assert_eq!(tail4("ntn_secret_abcdefgh"), "efgh");
        assert_eq!(tail4("abc"), "abc");
        assert_eq!(tail4(""), "");
        assert_eq!(tail4("🔑🔒🔓🔐🗝"), "🔒🔓🔐🗝");
    }

    const TOKEN: &str = "ntn_secret_live";

    /// What the page is told of `TOKEN`: whether it is stored, and its last four characters. The
    /// token itself is in no field of the answer.
    fn told(
        answer: impl Future<Output = Result<ConnectorSecretStatus, String>>,
    ) -> Result<(bool, Option<String>), String> {
        let status = tauri::async_runtime::block_on(answer)?;
        let sent = serde_json::to_string(&status).unwrap();
        assert!(!sent.contains(TOKEN), "the page got the whole token");
        Ok((status.stored, status.last4))
    }

    #[test]
    fn a_token_is_stored_checked_and_deleted_through_its_commands() {
        let reference = || String::from("connector:c-whole-life:NOTION_TOKEN");
        let stored = || {
            entry("connector:c-whole-life:NOTION_TOKEN")
                .unwrap()
                .get_password()
        };
        assert_eq!(
            told(connector_secret_status(reference())),
            Ok((false, None))
        );

        let kept = Ok((true, Some("live".to_string())));
        let typed = format!(" {TOKEN}\n");
        assert_eq!(told(connector_secret_set(reference(), typed)), kept);
        assert_eq!(stored().unwrap(), TOKEN);
        assert_eq!(told(connector_secret_status(reference())), kept);

        assert_eq!(
            told(connector_secret_delete(reference(), None)),
            Ok((false, None))
        );
        assert!(matches!(stored(), Err(keyring_core::Error::NoEntry)));
        // The screen deletes tokens before the row, so one that is already gone is no error.
        assert_eq!(
            told(connector_secret_delete(reference(), None)),
            Ok((false, None))
        );
    }

    #[test]
    fn a_token_is_deleted_only_while_it_is_the_one_meant() {
        let reference = || String::from("connector:c-only:NOTION_TOKEN");
        told(connector_secret_set(reference(), TOKEN.into())).unwrap();
        let other = Some("another one".to_string());
        assert!(told(connector_secret_delete(reference(), other)).unwrap().0);
        assert!(told(connector_secret_status(reference())).unwrap().0);
        let same = Some(format!(" {TOKEN}\n"));
        assert!(!told(connector_secret_delete(reference(), same)).unwrap().0);
        assert!(!told(connector_secret_status(reference())).unwrap().0);
    }

    /// The store says the token is gone and still gives it back. Someone who hands the machine on
    /// must not be told that it is.
    #[test]
    fn a_token_that_still_reads_after_its_delete_is_not_told_as_gone() {
        let reference = || String::from("connector:c-kept:NOTION_TOKEN");
        told(connector_secret_set(reference(), TOKEN.into())).unwrap();
        model_calls::secrets::KEPT_ON_DELETE
            .lock()
            .unwrap()
            .push(reference());
        assert_eq!(
            told(connector_secret_delete(reference(), None)),
            Err(CLEAR_FAILED.to_string())
        );
    }

    #[test]
    fn a_delete_the_store_refuses_is_reported_and_the_token_is_still_there() {
        let reference = || String::from("connector:c-refused:NOTION_TOKEN");
        told(connector_secret_set(reference(), TOKEN.into())).unwrap();
        fail_next(&reference());
        assert_eq!(
            told(connector_secret_delete(reference(), None)),
            Err(CLEAR_FAILED.to_string())
        );
        assert_eq!(
            told(connector_secret_status(reference())),
            Ok((true, Some("live".to_string())))
        );
        told(connector_secret_delete(reference(), None)).unwrap();
    }

    #[test]
    fn the_connector_keychain_is_separate_from_the_byok_one() {
        // A shared service would let a connector reference address a provider key and pile
        // both groups into one entry list nobody can safely clear; a renamed one orphans the
        // tokens already stored under it.
        assert_eq!(SERVICE, "Ontology Atlas Connectors");
        assert_eq!(model_calls::secrets::SERVICE, "Ontology Atlas");
        assert_ne!(SERVICE, model_calls::secrets::SERVICE);
    }
}
