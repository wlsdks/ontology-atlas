//! The ready-made automations a folder starts from: the six of an organization folder, kept in the
//! organization template and built into the app, so a folder that holds none can add one by name.
//! A codebase folder has none yet.

use crate::folder::{Answer, ListedAutomation, AUTOMATIONS_DIR};
use crate::values::FolderKind;

/// The organization folder's ready-made automations by name, the one that fits a folder with no
/// automation yet first: minutes are what an organization folder receives most.
const ORGANIZATION: [(&str, &str); 6] = [
    (
        "after-a-meeting",
        include_str!("../../../../templates/organization/automations/after-a-meeting.md"),
    ),
    (
        "weekly-note",
        include_str!("../../../../templates/organization/automations/weekly-note.md"),
    ),
    (
        "promise-follow-up",
        include_str!("../../../../templates/organization/automations/promise-follow-up.md"),
    ),
    (
        "scope-answer-no",
        include_str!("../../../../templates/organization/automations/scope-answer-no.md"),
    ),
    (
        "product-team-note",
        include_str!("../../../../templates/organization/automations/product-team-note.md"),
    ),
    (
        "handover",
        include_str!("../../../../templates/organization/automations/handover.md"),
    ),
];

fn of_kind(kind: FolderKind) -> &'static [(&'static str, &'static str)] {
    match kind {
        FolderKind::Organization => &ORGANIZATION,
        FolderKind::Codebase => &[],
    }
}

/// The ready-made automations of a folder of `kind`, each judged as if it were the folder's own
/// `automations/<name>.md`, the one that fits a new folder first.
pub fn ready_made(kind: FolderKind) -> Vec<ListedAutomation> {
    of_kind(kind)
        .iter()
        .map(|(name, text)| ListedAutomation {
            path: format!("{AUTOMATIONS_DIR}/{name}.md"),
            name: (*name).to_string(),
            answer: Answer::of(text.as_bytes().to_vec(), kind),
        })
        .collect()
}

/// The file text of the ready-made automation `name` of a folder of `kind`, as the template holds
/// it; `None` for a name that is none of them.
pub fn ready_made_text(kind: FolderKind, name: &str) -> Option<&'static str> {
    of_kind(kind)
        .iter()
        .find(|(held, _)| *held == name)
        .map(|(_, text)| *text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_organization_folder_has_six_ready_made_automations_each_judged() {
        let listed = ready_made(FolderKind::Organization);
        assert_eq!(listed.len(), 6);
        assert_eq!(
            listed.first().map(|first| first.name.as_str()),
            Some("after-a-meeting")
        );
        for automation in &listed {
            assert_eq!(
                automation.path,
                format!("automations/{}.md", automation.name)
            );
            assert!(
                matches!(automation.answer, Answer::Judged { .. }),
                "{}: {:?}",
                automation.name,
                automation.answer
            );
        }
    }

    #[test]
    fn a_codebase_folder_has_none_yet() {
        assert!(ready_made(FolderKind::Codebase).is_empty());
        assert_eq!(
            ready_made_text(FolderKind::Codebase, "after-a-meeting"),
            None
        );
    }

    #[test]
    fn a_name_outside_the_six_has_no_text() {
        assert!(ready_made_text(FolderKind::Organization, "handover").is_some());
        for name in [
            "",
            "handover.md",
            "../handover",
            "automations/handover",
            "Handover",
        ] {
            assert_eq!(
                ready_made_text(FolderKind::Organization, name),
                None,
                "{name}"
            );
        }
    }
}
