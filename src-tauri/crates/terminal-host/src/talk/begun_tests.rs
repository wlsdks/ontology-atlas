use std::fs;

use agent_programs::{ClaudeCode, Codex};
use serde_json::{Value, json};

use super::*;

/// 2026-01-02T10:00:00Z.
const TEN: i64 = 1_767_348_000_000;

struct Kept(tempfile::TempDir);

impl Kept {
    fn new() -> Self {
        Self(tempfile::tempdir().unwrap())
    }

    /// As `codex` keeps one that began at `at` of 2026-01-02.
    fn keeps(&self, number: u32, at: &str, folder: &str, beside: &Value) -> String {
        let id = format!("0199a2f3-0000-7000-8000-{number:012}");
        let mut meta = json!({
            "id": id, "session_id": id, "timestamp": format!("2026-01-02T{at}.000Z"),
            "cwd": self.0.path().join(folder), "originator": "codex_cli_rs", "cli_version": "0.180.0",
            "source": "cli", "base_instructions": { "text": "x".repeat(60_000) },
        });
        let fields = meta.as_object_mut().unwrap();
        fields.extend(beside.as_object().unwrap().clone());
        let line = json!({
            "timestamp": format!("2026-01-02T{at}.000Z"), "type": "session_meta", "payload": meta,
        });
        let day = self.0.path().join(".codex/sessions/2026/01/02");
        fs::create_dir_all(&day).unwrap();
        let name = format!("rollout-2026-01-02T{}-{id}.jsonl", at.replace(':', "-"));
        fs::write(day.join(name), format!("{line}\nno line\n")).unwrap();
        id
    }

    fn first(&self, folder: &str, since: i64) -> Option<String> {
        let folder = self.0.path().join(folder);
        fs::create_dir_all(&folder).unwrap();
        let found = first_begun_in(&Codex, self.0.path(), &folder, since)?;
        assert!(found.file.unwrap().ends_with(format!(
            "rollout-2026-01-02T{}.jsonl",
            fs::read_dir(self.0.path().join(".codex/sessions/2026/01/02"))
                .unwrap()
                .map(|one| one.unwrap().file_name().into_string().unwrap())
                .find(|one| one.contains(found.name.as_str()))
                .unwrap()
                .trim_start_matches("rollout-2026-01-02T")
                .trim_end_matches(".jsonl")
        )));
        Some(found.name.as_str().to_owned())
    }
}

#[test]
fn it_is_the_first_that_a_person_began_in_the_folder_after_the_task() {
    let kept = Kept::new();
    fs::create_dir_all(kept.0.path().join("other")).unwrap();
    kept.keeps(1, "09:59:00", "task", &json!({}));
    kept.keeps(2, "10:00:01", "other", &json!({}));
    let parent = json!({ "parent_thread_id": "0199a2f3-0000-7000-8000-000000000001" });
    kept.keeps(3, "10:00:02", "task", &parent);
    kept.keeps(4, "10:00:03", "task", &json!({ "source": "exec" }));
    let of_the_task = kept.keeps(5, "10:00:04", "task", &json!({}));
    kept.keeps(6, "10:30:00", "task", &json!({}));
    assert_eq!(kept.first("task", TEN), Some(of_the_task));
    assert_eq!(kept.first("nobody", TEN), None);
}

/// As it stands for a person who keeps their conversations on another disk.
#[cfg(unix)]
#[test]
fn a_linked_folder_is_named_as_codex_names_it() {
    let kept = Kept::new();
    let id = kept.keeps(1, "10:00:01", "task", &json!({}));
    let days = kept.0.path().join(".codex/sessions");
    let elsewhere = kept.0.path().join("disk");
    fs::rename(&days, &elsewhere).unwrap();
    std::os::unix::fs::symlink(&elsewhere, &days).unwrap();
    let folder = kept.0.path().join("task");
    fs::create_dir_all(&folder).unwrap();
    let found = first_begun_in(&Codex, kept.0.path(), &folder, TEN).unwrap();
    assert_eq!(found.name.as_str(), id);
    assert!(found.file.unwrap().starts_with(&days));
}

#[test]
fn nothing_is_looked_for_where_nothing_is_kept_or_atlas_named_it() {
    let kept = Kept::new();
    assert_eq!(kept.first("task", TEN), None);
    kept.keeps(1, "10:00:01", "task", &json!({}));
    let folder = kept.0.path().join("task");
    assert_eq!(
        first_begun_in(&ClaudeCode, kept.0.path(), &folder, TEN),
        None
    );
    assert!(kept.first("task", TEN).is_some());
}
