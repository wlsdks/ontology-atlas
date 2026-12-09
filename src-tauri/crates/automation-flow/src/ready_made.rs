//! The ready-made automations a folder starts from: the six of an organization folder, kept in the
//! organization template in English and in Korean and built into the app, so a folder that holds
//! none can add one by name. A codebase folder has none yet.

use crate::folder::{Answer, ListedAutomation, AUTOMATIONS_DIR};
use crate::values::FolderKind;

/// The language a ready-made automation's words are written in. Its blocks and lines are the same
/// in every language.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReadyMadeLanguage {
    English,
    Korean,
}

impl ReadyMadeLanguage {
    /// The language for the app's locale: Korean has its own files, every other locale reads the
    /// English ones.
    pub fn of_locale(locale: &str) -> Self {
        if locale == "ko" {
            Self::Korean
        } else {
            Self::English
        }
    }
}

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

/// The same six in Korean, in the same order.
const ORGANIZATION_KOREAN: [(&str, &str); 6] = [
    (
        "after-a-meeting",
        include_str!("../../../../templates/organization/ko/automations/after-a-meeting.md"),
    ),
    (
        "weekly-note",
        include_str!("../../../../templates/organization/ko/automations/weekly-note.md"),
    ),
    (
        "promise-follow-up",
        include_str!("../../../../templates/organization/ko/automations/promise-follow-up.md"),
    ),
    (
        "scope-answer-no",
        include_str!("../../../../templates/organization/ko/automations/scope-answer-no.md"),
    ),
    (
        "product-team-note",
        include_str!("../../../../templates/organization/ko/automations/product-team-note.md"),
    ),
    (
        "handover",
        include_str!("../../../../templates/organization/ko/automations/handover.md"),
    ),
];

fn of_kind(
    kind: FolderKind,
    language: ReadyMadeLanguage,
) -> &'static [(&'static str, &'static str)] {
    match (kind, language) {
        (FolderKind::Organization, ReadyMadeLanguage::English) => &ORGANIZATION,
        (FolderKind::Organization, ReadyMadeLanguage::Korean) => &ORGANIZATION_KOREAN,
        (FolderKind::Codebase, _) => &[],
    }
}

/// The ready-made automations of a folder of `kind` in `language`, each judged as if it were the
/// folder's own `automations/<name>.md`, the one that fits a new folder first.
pub fn ready_made(kind: FolderKind, language: ReadyMadeLanguage) -> Vec<ListedAutomation> {
    of_kind(kind, language)
        .iter()
        .map(|(name, text)| ListedAutomation {
            path: format!("{AUTOMATIONS_DIR}/{name}.md"),
            name: (*name).to_string(),
            answer: Answer::of(text.as_bytes().to_vec(), kind),
        })
        .collect()
}

/// The file text of the ready-made automation `name` of a folder of `kind` in `language`, as the
/// template holds it; `None` for a name that is none of them.
pub fn ready_made_text(
    kind: FolderKind,
    language: ReadyMadeLanguage,
    name: &str,
) -> Option<&'static str> {
    of_kind(kind, language)
        .iter()
        .find(|(held, _)| *held == name)
        .map(|(_, text)| *text)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LANGUAGES: [ReadyMadeLanguage; 2] =
        [ReadyMadeLanguage::English, ReadyMadeLanguage::Korean];

    #[test]
    fn an_organization_folder_has_six_ready_made_automations_each_judged_in_each_language() {
        for language in LANGUAGES {
            let listed = ready_made(FolderKind::Organization, language);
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
                    "{language:?} {}: {:?}",
                    automation.name,
                    automation.answer
                );
            }
        }
    }

    #[test]
    fn only_the_korean_locale_reads_the_korean_files() {
        assert_eq!(
            ReadyMadeLanguage::of_locale("ko"),
            ReadyMadeLanguage::Korean
        );
        for locale in ["en", "ja", "zh", "", "KO", "ko-KR"] {
            assert_eq!(
                ReadyMadeLanguage::of_locale(locale),
                ReadyMadeLanguage::English,
                "{locale}"
            );
        }
        assert_ne!(
            ready_made_text(
                FolderKind::Organization,
                ReadyMadeLanguage::Korean,
                "handover"
            ),
            ready_made_text(
                FolderKind::Organization,
                ReadyMadeLanguage::English,
                "handover"
            )
        );
    }

    #[test]
    fn a_codebase_folder_has_none_yet() {
        for language in LANGUAGES {
            assert!(ready_made(FolderKind::Codebase, language).is_empty());
            assert_eq!(
                ready_made_text(FolderKind::Codebase, language, "after-a-meeting"),
                None
            );
        }
    }

    #[test]
    fn a_name_outside_the_six_has_no_text() {
        for language in LANGUAGES {
            assert!(ready_made_text(FolderKind::Organization, language, "handover").is_some());
            for name in [
                "",
                "handover.md",
                "../handover",
                "ko/handover",
                "automations/handover",
                "Handover",
            ] {
                assert_eq!(
                    ready_made_text(FolderKind::Organization, language, name),
                    None,
                    "{name}"
                );
            }
        }
    }
}
