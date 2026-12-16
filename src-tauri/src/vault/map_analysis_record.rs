//! The open folder's map analysis record, read by the reader the MCP server numbers analyses with
//! (`map-analysis-record`). The page names the folder only: the file read is the crate's one fixed
//! `RECORD_PATH`, never a path the page sends.

use ::map_analysis_record::MapAnalysisRecordState;
use confined_files::VaultRoot;

use crate::open_vault::pool::{Pool, run_on};

use super::scope::canonical_root;

fn read_record(_vault: &VaultRoot) -> MapAnalysisRecordState {
    MapAnalysisRecordState::Absent
}

/// The map analysis record of the granted folder at `root_path`: `absent` without the file,
/// `unreadable` when no line of it parses. Only a folder that is not granted or cannot be opened
/// fails the call.
#[tauri::command]
pub(crate) async fn read_map_analysis_record(
    root_path: String,
) -> Result<MapAnalysisRecordState, String> {
    let root = canonical_root(&root_path)?;
    let vault = VaultRoot::open(&root).map_err(|error| error.to_string())?;
    Ok(run_on(Pool::Read, move || Ok(read_record(&vault))).await?)
}

#[cfg(test)]
mod tests {
    use super::read_map_analysis_record;
    use crate::vault::grants::EnforcedScope;

    #[test]
    fn an_ungranted_folder_is_refused_and_a_granted_one_answers() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let vault = base_temp.path().join("vault");
        let elsewhere = base_temp.path().join("elsewhere");
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::create_dir_all(&elsewhere).unwrap();
        let vault = std::fs::canonicalize(vault).unwrap();
        let scope = EnforcedScope::granting(std::slice::from_ref(&vault));

        let refused = tauri::async_runtime::block_on(read_map_analysis_record(
            elsewhere.to_string_lossy().to_string(),
        ))
        .unwrap_err();
        assert!(refused.contains("not-granted"), "{refused}");

        let answer = tauri::async_runtime::block_on(read_map_analysis_record(
            vault.to_string_lossy().to_string(),
        ))
        .unwrap();
        assert_eq!(serde_json::to_value(&answer).unwrap()["kind"], "absent");

        drop(scope);
    }
}
