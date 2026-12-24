//! The words the page knows from the commands, until it asks through the act door alone.

use serde::{Serialize, Serializer};
use serde_json::Value;

use crate::work_status::operations::{FetchState, KeptReason};

#[expect(clippy::trivially_copy_pass_by_ref, reason = "serde hands it over so")]
pub(super) fn fetch_state<S: Serializer>(
    state: &FetchState,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.serialize_str(match state {
        FetchState::Fetched => "fetched",
        FetchState::Failed => "failed",
        FetchState::NoRemote => "noRemote",
    })
}

pub(super) fn kept_reason<S: Serializer>(
    reason: &KeptReason,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    let mut told = serde_json::to_value(reason).map_err(serde::ser::Error::custom)?;
    if let Some(Value::String(kind)) = told.get_mut("kind") {
        *kind = camel_case(kind);
    }
    told.serialize(serializer)
}

fn camel_case(kebab: &str) -> String {
    let mut words = kebab.split('-');
    let first = words.next().unwrap_or_default().to_string();
    words.fold(first, |said, word| {
        let (initial, rest) = word.split_at(word.len().min(1));
        said + &initial.to_ascii_uppercase() + rest
    })
}

#[cfg(test)]
mod tests {
    use super::super::plan::FetchOutcome;
    use super::super::{ItemView, KeptView};
    use super::*;

    #[test]
    fn the_commands_spell_a_reason_and_a_fetch_as_the_page_reads_them() {
        let told = |reason| {
            let item = ItemView {
                key: "branch:feat/x".into(),
                branch: None,
                sha: String::new(),
                worktree: None,
                last_commit_at: None,
            };
            serde_json::to_value(KeptView { item, reason }).unwrap()["reason"].take()
        };
        assert_eq!(
            told(KeptReason::NotInBase),
            serde_json::json!({ "kind": "notInBase" })
        );
        let paths = vec!["notes".to_string()];
        assert_eq!(
            told(KeptReason::Files { paths, more: 2 }),
            serde_json::json!({ "kind": "files", "paths": ["notes"], "more": 2 })
        );
        let state = FetchState::NoRemote;
        let fetch = serde_json::to_value(FetchOutcome { state, at: None }).unwrap();
        assert_eq!(fetch["state"], "noRemote");
    }
}
