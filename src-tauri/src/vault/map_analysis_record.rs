//! The open folder's map analysis record, read by the reader the MCP server numbers analyses with
//! (`map-analysis-record`). The page names the folder only: the file read is the crate's one fixed
//! `RECORD_FILE`, never a path the page sends.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use ::map_analysis_record::{
    MapAnalysisRecordState, MapAnalysisShare, READ_MAX_BYTES, RECORD_FILE, WidestShare,
    widest_share,
};
use confined_files::{SidecarError, VaultRoot, VaultSidecar};

use crate::open_vault::pool::{Pool, run_on};

use super::scope::canonical_root;

/// Reads of a record an agent keeps appending to: one that changed while it was read is read again.
const READ_ATTEMPTS: usize = 3;

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX)
        })
}

/// The record's last [`READ_MAX_BYTES`] from a whole line, through the checks every sidecar read
/// takes (a real `.ontology-atlas` folder inside the vault, a plain file, no link followed).
#[expect(
    clippy::disallowed_methods,
    reason = "the vault was granted where its command began"
)]
fn read_record(vault: &VaultRoot, now_ms: i64) -> MapAnalysisRecordState {
    let sidecar = VaultSidecar::of_real_path(vault.path().to_path_buf());
    let mut attempt = 1;
    loop {
        match sidecar.read_tail(RECORD_FILE, READ_MAX_BYTES) {
            Ok(tail) => {
                return MapAnalysisRecordState::from_text(
                    tail.as_ref().map(|tail| tail.text.as_str()),
                    now_ms,
                );
            }
            Err(SidecarError::Changed(_)) if attempt < READ_ATTEMPTS => attempt += 1,
            Err(_) => return MapAnalysisRecordState::Unreadable,
        }
    }
}

/// The map analysis record of the granted folder at `root_path`: `absent` without the file,
/// `unreadable` when no line of it parses or it cannot be read. Only a folder that is not granted
/// or cannot be opened fails the call.
#[tauri::command]
pub(crate) async fn read_map_analysis_record(
    root_path: String,
) -> Result<MapAnalysisRecordState, String> {
    let root = canonical_root(&root_path)?;
    let vault = VaultRoot::open(&root).map_err(|error| error.to_string())?;
    Ok(run_on(Pool::Read, move || Ok(read_record(&vault, now_ms()))).await?)
}

/// The project line with the most abilities off the map and its share, of the counts the page read
/// in the notes of the open folder's projects. O(projects).
#[tauri::command]
pub(crate) fn widest_mapped_share(lines: Vec<Option<MapAnalysisShare>>) -> Option<WidestShare> {
    widest_share(&lines)
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;
    use crate::vault::grants::EnforcedScope;
    use serde_json::Value;

    /// 2026-09-21T14:13:20.000Z.
    const NOW_MS: i64 = 1_790_000_000_000;

    fn line(analysis: &str, at: &str) -> String {
        format!(
            r#"{{"v":1,"analysis":"{analysis}","number":4,"session":"s1","origin":"press","startedAt":"2026-09-21T13:00:00.000Z","at":"{at}","agent":"claude-code","sourceCommit":null,"sourceDirty":null,"abilities":{{"total":40,"offMap":15}},"areas":null,"concepts":{{"added":3,"changed":1,"removed":0}}}}"#
        )
    }

    fn state_of(vault: &Path) -> Value {
        serde_json::to_value(read_record(&VaultRoot::open(vault).unwrap(), NOW_MS)).unwrap()
    }

    #[test]
    fn an_ungranted_folder_is_refused_and_a_granted_one_answers() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let vault = base_temp.path().join("vault");
        let elsewhere = base_temp.path().join("elsewhere");
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::create_dir_all(&elsewhere).unwrap();
        let vault = crate::verbatim::canonicalize(vault).unwrap();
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

    #[test]
    fn the_record_reads_as_its_analyses_or_unreadable_when_no_line_parses() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let vault = crate::verbatim::canonicalize(folder.path()).unwrap();
        std::fs::create_dir_all(vault.join(".ontology-atlas")).unwrap();
        let record = vault.join(".ontology-atlas/map-analysis.jsonl");

        std::fs::write(&record, "{\"v\":1,\"analysis\":\n").unwrap();
        assert_eq!(
            state_of(&vault),
            serde_json::json!({ "kind": "unreadable" })
        );

        std::fs::write(
            &record,
            format!("{}\n", line("a1", "2026-09-21T14:00:00.000Z")),
        )
        .unwrap();
        let state = state_of(&vault);
        assert_eq!(state["kind"], "read");
        assert_eq!(state["readAtMs"], NOW_MS);
        assert_eq!(
            state["analyses"],
            serde_json::json!([{
                "id": "a1",
                "number": 4,
                "origin": "press",
                "startedAt": "2026-09-21T13:00:00.000Z",
                "at": "2026-09-21T14:00:00.000Z",
                "agent": "claude-code",
                "sourceCommit": null,
                "sourceDirty": null,
                "abilities": { "total": 40, "offMap": 15 },
                "share": { "mapped": 25, "total": 40, "percent": 63 },
                "areas": null,
                "concepts": { "added": 3, "changed": 1, "removed": 0 },
                "sessions": 1
            }])
        );
    }

    #[test]
    fn a_record_past_the_bound_is_read_from_its_last_whole_lines() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let vault = crate::verbatim::canonicalize(folder.path()).unwrap();
        std::fs::create_dir_all(vault.join(".ontology-atlas")).unwrap();
        let old = line("old", "2026-09-20T14:00:00.000Z");
        let mut text = format!("{}\n", line("first", "2026-09-19T14:00:00.000Z"));
        while text.len() as u64 <= super::READ_MAX_BYTES {
            text.push_str(&old);
            text.push('\n');
        }
        text.push_str(&line("new", "2026-09-21T14:00:00.000Z"));
        text.push('\n');
        std::fs::write(vault.join(".ontology-atlas/map-analysis.jsonl"), text).unwrap();

        let state = state_of(&vault);
        let ids: Vec<&str> = state["analyses"]
            .as_array()
            .unwrap()
            .iter()
            .map(|analysis| analysis["id"].as_str().unwrap())
            .collect();
        assert_eq!(ids, ["old", "new"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_record_that_is_a_link_is_not_followed() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let vault = crate::verbatim::canonicalize(folder.path())
            .unwrap()
            .join("vault");
        std::fs::create_dir_all(vault.join(".ontology-atlas")).unwrap();
        let outside = folder.path().join("outside.jsonl");
        std::fs::write(
            &outside,
            format!("{}\n", line("a1", "2026-09-21T14:00:00.000Z")),
        )
        .unwrap();
        std::os::unix::fs::symlink(&outside, vault.join(".ontology-atlas/map-analysis.jsonl"))
            .unwrap();
        assert_eq!(
            state_of(&vault),
            serde_json::json!({ "kind": "unreadable" })
        );
    }
}
