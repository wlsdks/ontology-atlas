//! What one concept document of the open folder still asks and which of its passages carry a
//! person's dated answer (`vault_document::document_answers`), read on the folder's read pool
//! before and after an agent records an answer.

use crate::open_vault::pool::{Pool, run_on};

use super::scope::canonical_root;

/// The questions and dated answers of the document `slug` in the granted folder at `root_path`.
/// `null` for a slug `recorded_unknowns` would not read; only a folder that is not granted or
/// cannot be opened fails the call.
#[tauri::command]
pub(crate) async fn document_answers(
    root_path: String,
    slug: String,
) -> Result<Option<vault_document::DocumentAnswers>, String> {
    let root = canonical_root(&root_path)?;
    let vault = confined_files::VaultRoot::open(&root).map_err(|error| error.to_string())?;
    Ok(run_on(Pool::Read, move || {
        Ok(vault_document::document_answers(&vault, &slug))
    })
    .await?)
}

#[cfg(test)]
mod tests {
    use super::document_answers;
    use crate::vault::grants::EnforcedScope;

    #[test]
    fn an_ungranted_folder_is_refused_and_a_granted_one_answers_only_for_its_own_documents() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-answers");
        let vault = base.join("vault");
        let elsewhere = base.join("elsewhere");
        std::fs::create_dir_all(vault.join("domains")).unwrap();
        std::fs::create_dir_all(&elsewhere).unwrap();
        let text = "---\nkind: domain\n---\n## Uncertainty\n- Who approves?\n  The shop. (a person's answer, 2026-12-22)\n";
        for file in [
            vault.join("domains/shop.md"),
            vault.join(".hidden.md"),
            elsewhere.join("secret.md"),
        ] {
            std::fs::write(file, text).unwrap();
        }
        let vault = crate::verbatim::canonicalize(vault).unwrap();
        let scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        let read = |root: &std::path::Path, slug: &str| {
            tauri::async_runtime::block_on(document_answers(
                root.to_string_lossy().to_string(),
                slug.to_string(),
            ))
        };

        let refused = read(&elsewhere, "secret").unwrap_err();
        assert!(refused.contains("not-granted"), "{refused}");
        for slug in ["../elsewhere/secret", ".hidden", "domains/gone"] {
            assert_eq!(read(&vault, slug).unwrap(), None, "{slug}");
        }
        let json = serde_json::to_value(read(&vault, "domains/shop").unwrap()).unwrap();
        assert_eq!(json["questions"][0]["statement"], "Who approves?");
        assert_eq!(json["passages"][0]["text"], "The shop.");
        assert_eq!(json["passages"][0]["under"], "Who approves?");

        drop(scope);
    }
}
