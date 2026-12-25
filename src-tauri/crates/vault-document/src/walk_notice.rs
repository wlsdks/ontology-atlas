//! `vaultWalk`: what the one vault walk left out, carried in an answer's whole-vault counts
//! (`list_concepts` `census`, `validate_vault` `summary`) so an agent is told of notes it was not
//! given instead of reading their absence as none. Absent when the walk read every note.

use confined_files::{VAULT_WALK_MAX_DEPTH, VAULT_WALK_MAX_ENTRIES, WalkNotice, WalkPartial};
use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct VaultWalk {
    #[serde(flatten)]
    pub notice: WalkNotice,
    pub hint: String,
}

/// The `vaultWalk` of an answer, or `None` when the walk lost nothing.
pub fn vault_walk(notice: &WalkNotice) -> Option<VaultWalk> {
    if notice.is_empty() {
        return None;
    }
    let mut parts = Vec::new();
    match notice.partial {
        Some(WalkPartial::Depth) => parts.push(format!(
            "folders more than {VAULT_WALK_MAX_DEPTH} below the root were not entered"
        )),
        Some(WalkPartial::Entries) => parts.push(format!(
            "the walk stopped after {VAULT_WALK_MAX_ENTRIES} files"
        )),
        None => {}
    }
    if notice.met_unreadable_folder {
        parts.push("a folder could not be read".to_string());
    }
    if !notice.skipped_folders_with_notes.is_empty() {
        parts.push(format!(
            "the build output folders {} hold .md files the walk skips",
            notice.skipped_folders_with_notes.join(", ")
        ));
    }
    Some(VaultWalk {
        notice: notice.clone(),
        hint: format!(
            "Not every note of the folder was read: {}. Those files are in no answer; tell the person before concluding a note is missing.",
            parts.join("; ")
        ),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_walk_that_lost_nothing_says_nothing_and_one_that_did_names_what() {
        assert_eq!(vault_walk(&WalkNotice::default()), None);
        let walk = vault_walk(&WalkNotice {
            partial: Some(WalkPartial::Depth),
            skipped_folders_with_notes: vec!["build".into()],
            met_unreadable_folder: false,
        })
        .expect("a notice");
        let text = serde_json::to_value(&walk).expect("json");
        assert_eq!(text["partial"], "depth");
        assert_eq!(text["skippedFoldersWithNotes"][0], "build");
        assert!(walk.hint.contains("12 below the root"), "{}", walk.hint);
        assert!(walk.hint.contains("build"), "{}", walk.hint);
        let unread = vault_walk(&WalkNotice {
            met_unreadable_folder: true,
            ..WalkNotice::default()
        })
        .expect("a notice");
        assert!(unread.hint.contains("could not be read"), "{}", unread.hint);
    }
}
