//! What the open folder's concept documents hold for a person to decide: For you's vault rows
//! (`vault_document::for_you_rows`) and the rail's count of them, walked on the folder's read pool.

use crate::open_vault::pool::{Pool, run_on};

use super::scope::canonical_root;

/// The reserved documents and open questions of the granted folder at `root_path`, each concept
/// named in `locale`. A document that cannot be read adds no row; only a folder that is not granted
/// or cannot be opened fails the call. The documents named in `answered` are described though they
/// have no row any more; a name that is no listed concept is left out.
#[tauri::command]
pub(crate) async fn for_you_rows(
    root_path: String,
    locale: String,
    answered: Option<Vec<String>>,
) -> Result<vault_document::ForYouRows, String> {
    let root = canonical_root(&root_path)?;
    let vault = confined_files::VaultRoot::open(&root).map_err(|error| error.to_string())?;
    Ok(run_on(Pool::Read, move || {
        Ok(vault_document::for_you_rows(
            &vault,
            &locale,
            &answered.unwrap_or_default(),
        ))
    })
    .await?)
}

/// How many rows `for_you_rows` lists for the granted folder at `root_path`; refused as it is.
#[tauri::command]
pub(crate) async fn for_you_row_count(root_path: String) -> Result<usize, String> {
    let root = canonical_root(&root_path)?;
    let vault = confined_files::VaultRoot::open(&root).map_err(|error| error.to_string())?;
    Ok(run_on(Pool::Read, move || {
        Ok(vault_document::for_you_row_count(&vault))
    })
    .await?)
}

#[cfg(test)]
mod tests {
    use super::{for_you_row_count, for_you_rows};
    use crate::vault::grants::EnforcedScope;

    #[test]
    fn an_ungranted_folder_is_refused_and_a_granted_one_answers() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-for-you");
        let vault = base.join("vault");
        let elsewhere = base.join("elsewhere");
        std::fs::create_dir_all(vault.join("domains")).unwrap();
        std::fs::create_dir_all(&elsewhere).unwrap();
        std::fs::write(
            vault.join("domains/shop.md"),
            "---\nkind: domain\n---\n## Uncertainty\n- Should returns close the order?\n",
        )
        .unwrap();
        let vault = crate::verbatim::canonicalize(vault).unwrap();
        let scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        let elsewhere = elsewhere.to_string_lossy().to_string();
        let vault = vault.to_string_lossy().to_string();

        let refused =
            tauri::async_runtime::block_on(for_you_rows(elsewhere.clone(), "en".to_string(), None))
                .unwrap_err();
        assert!(refused.contains("not-granted"), "{refused}");
        let refused = tauri::async_runtime::block_on(for_you_row_count(elsewhere)).unwrap_err();
        assert!(refused.contains("not-granted"), "{refused}");

        let rows =
            tauri::async_runtime::block_on(for_you_rows(vault.clone(), "en".to_string(), None))
                .unwrap();
        let json = serde_json::to_value(&rows).unwrap();
        assert_eq!(json["questions"][0]["slug"], "domains/shop");
        assert_eq!(json["kept"], serde_json::json!([]));

        std::fs::write(
            std::path::Path::new(&vault).join("domains/shop.md"),
            "---\nkind: domain\n---\nReturns close the order.\n",
        )
        .unwrap();
        let answered = vec!["domains/shop".to_string(), "../elsewhere/x".to_string()];
        let rows = tauri::async_runtime::block_on(for_you_rows(
            vault.clone(),
            "en".to_string(),
            Some(answered),
        ))
        .unwrap();
        let json = serde_json::to_value(&rows).unwrap();
        assert_eq!(json["questions"], serde_json::json!([]));
        assert_eq!(
            json["documents"][0]["definition"],
            "Returns close the order."
        );
        assert_eq!(json["documents"][1], serde_json::Value::Null);
        assert_eq!(
            tauri::async_runtime::block_on(for_you_row_count(vault)).unwrap(),
            0
        );

        drop(scope);
    }
}
