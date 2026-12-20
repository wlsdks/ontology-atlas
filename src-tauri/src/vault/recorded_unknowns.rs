//! What the open folder's concept documents record that they do not know: the Unknowns screen's
//! rows (`vault_document::recorded_unknowns`) and the rail's counts of them
//! (`vault_document::recorded_unknown_counts`), each walked on the folder's read pool.

use crate::open_vault::pool::{Pool, run_on};

use super::scope::canonical_root;

/// Every unknown of the granted folder at `root_path`. A document that cannot be read is
/// counted in the answer; only a folder that is not granted or cannot be opened fails the call.
#[tauri::command]
pub(crate) async fn recorded_unknowns(
    root_path: String,
) -> Result<vault_document::RecordedUnknowns, String> {
    let root = canonical_root(&root_path)?;
    let vault = confined_files::VaultRoot::open(&root).map_err(|error| error.to_string())?;
    Ok(run_on(Pool::Read, move || {
        Ok(vault_document::recorded_unknowns(&vault))
    })
    .await?)
}

/// `recorded_unknowns` of notes the page holds as text, each beside its slug: the bundled example,
/// which has no folder.
#[tauri::command(async)]
pub(crate) fn recorded_unknowns_in_texts(
    notes: Vec<(String, String)>,
) -> vault_document::RecordedUnknowns {
    vault_document::recorded_unknowns_in(notes)
}

/// How many unknowns of each figure the granted folder at `root_path` records, without their
/// text; refused as `recorded_unknowns` is.
#[tauri::command]
pub(crate) async fn recorded_unknown_counts(
    root_path: String,
) -> Result<vault_document::RecordedUnknownCounts, String> {
    let root = canonical_root(&root_path)?;
    let vault = confined_files::VaultRoot::open(&root).map_err(|error| error.to_string())?;
    Ok(run_on(Pool::Read, move || {
        Ok(vault_document::recorded_unknown_counts(&vault))
    })
    .await?)
}

#[cfg(test)]
mod tests {
    use super::{recorded_unknown_counts, recorded_unknowns};
    use crate::vault::grants::EnforcedScope;

    #[test]
    fn an_ungranted_folder_is_refused_and_a_granted_one_answers() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-unknowns");
        let vault = base.join("vault");
        let elsewhere = base.join("elsewhere");
        std::fs::create_dir_all(vault.join("domains")).unwrap();
        std::fs::create_dir_all(&elsewhere).unwrap();
        std::fs::write(
            vault.join("domains/shop.md"),
            "---\nkind: domain\n---\n## Uncertainty\n- [ ] Run the import.\n",
        )
        .unwrap();
        let vault = crate::verbatim::canonicalize(vault).unwrap();
        let scope = EnforcedScope::granting(std::slice::from_ref(&vault));

        let refused = tauri::async_runtime::block_on(recorded_unknowns(
            elsewhere.to_string_lossy().to_string(),
        ))
        .unwrap_err();
        assert!(refused.contains("not-granted"), "{refused}");

        let answer =
            tauri::async_runtime::block_on(recorded_unknowns(vault.to_string_lossy().to_string()))
                .unwrap();
        let json = serde_json::to_value(&answer).unwrap();
        assert_eq!(json["documentsRead"], 1);
        assert_eq!(json["rows"][0]["slug"], "domains/shop");
        assert_eq!(json["rows"][0]["state"], "needsRun");

        let refused = tauri::async_runtime::block_on(recorded_unknown_counts(
            elsewhere.to_string_lossy().to_string(),
        ))
        .unwrap_err();
        assert!(refused.contains("not-granted"), "{refused}");
        let counts = tauri::async_runtime::block_on(recorded_unknown_counts(
            vault.to_string_lossy().to_string(),
        ))
        .unwrap();
        let json = serde_json::to_value(&counts).unwrap();
        assert_eq!(json["needsRun"], 1);
        assert_eq!(json["documentsRead"], 1);

        drop(scope);
    }
}
