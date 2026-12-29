//! The dated answers the folder's concept documents hold (`document_answers`), newest first: what
//! Needs you shows of what was settled when nothing waits. An answer beneath a question its
//! document still asks settled nothing and is left out. The files are the Unknowns reader's walk.

use std::collections::HashMap;

use confined_files::{ConfinedPath, VaultRoot, utf16_order};
use serde::Serialize;

use crate::document::Document;
use crate::document_answers::{answers_of, may_hold_answers};
use crate::for_you::{ConceptLabel, HeldDocuments};
use crate::recorded_unknowns::{DocumentUnknowns, WIKI_FOLDER, concept_files, walk_concepts};

/// How many settled answers one read lists.
pub const SETTLED_ANSWERS_MAX: usize = 8;

/// One answer a document holds, with what the map calls the document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SettledAnswer {
    /// The document's slug, `/` separated on every system.
    pub slug: String,
    /// The 1-based line of the file the answer starts on.
    pub line: usize,
    /// The passage on one line as it reads, without its dated mark.
    pub text: String,
    /// `(a person's answer, YYYY-MM-DD)`, as the request spells it.
    pub stamp: String,
    /// `YYYY-MM-DD`.
    pub date: String,
    #[serde(flatten)]
    pub concept: ConceptLabel,
}

fn settled_in(slug: &str, document: &Document) -> Vec<SettledAnswer> {
    answers_of(document)
        .map_or_default(|answers| answers.passages)
        .into_iter()
        .filter(|passage| passage.under.is_none() && !passage.text.is_empty())
        .filter_map(|passage| {
            let date = passage.stamp.rsplit(' ').next()?.trim_end_matches(')');
            Some(SettledAnswer {
                slug: slug.to_string(),
                line: passage.line,
                date: date.to_string(),
                text: passage.words(),
                stamp: passage.stamp,
                concept: ConceptLabel::default(),
            })
        })
        .collect()
}

/// The newest [`SETTLED_ANSWERS_MAX`] of `found`, those of one day by slug and line, each named in
/// `locale` from the document `read` gives.
fn newest(
    mut found: Vec<SettledAnswer>,
    locale: &str,
    read: impl Fn(&str) -> Option<Document>,
) -> Vec<SettledAnswer> {
    found.sort_by(|left, right| {
        right
            .date
            .cmp(&left.date)
            .then_with(|| utf16_order(&left.slug, &right.slug))
            .then(left.line.cmp(&right.line))
    });
    found.truncate(SETTLED_ANSWERS_MAX);
    let mut documents = HeldDocuments::reading(read);
    for answer in &mut found {
        answer.concept = documents.label(&answer.slug, locale);
    }
    found
}

/// The newest settled answers of every concept document of the vault at `root`. A file that cannot
/// be read adds none.
pub fn settled_answers(root: &VaultRoot, locale: &str) -> Vec<SettledAnswer> {
    let listing = root.markdown_listing();
    let found = walk_concepts(root, &listing, |slug, bytes| {
        if may_hold_answers(&bytes) {
            DocumentUnknowns::Concept(settled_in(slug, &Document::from_bytes(bytes)))
        } else {
            DocumentUnknowns::NotAConcept
        }
    })
    .into_iter()
    .filter_map(|document| match document {
        DocumentUnknowns::Concept(answers) => Some(answers),
        _ => None,
    })
    .flatten()
    .collect();
    let listed: HashMap<String, &ConfinedPath> = concept_files(root, &listing)
        .into_iter()
        .map(|(file, slug)| (slug, file))
        .collect();
    newest(found, locale, |slug| {
        let snapshot = listed.get(slug)?.read_snapshot().ok()??;
        Some(Document::from_bytes(snapshot.bytes))
    })
}

/// `settled_answers` of notes a caller holds as text, each beside its slug.
pub fn settled_answers_in(notes: &[(String, String)], locale: &str) -> Vec<SettledAnswer> {
    let found = notes
        .iter()
        .filter(|(slug, _)| !slug.starts_with(WIKI_FOLDER))
        .flat_map(|(slug, text)| settled_in(slug, &Document::from_text(text)))
        .collect();
    let texts: HashMap<&str, &str> = notes
        .iter()
        .map(|(slug, text)| (slug.as_str(), text.as_str()))
        .collect();
    newest(found, locale, |slug| {
        texts.get(slug).map(|text| Document::from_text(text))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(slug: &str, body: &str) -> (String, String) {
        let text = format!(
            "---\nkind: capability\ntitle: Refund\ndisplay_ko: 환불\ndomain: domains/support\n---\n{body}"
        );
        (slug.to_string(), text)
    }

    #[test]
    fn the_newest_answers_lead_and_one_beneath_an_open_question_is_no_settled_one() {
        let domain = "---\nkind: domain\ntitle: Support\ndisplay_ko: 고객지원\n---\n# Support\n";
        let notes = [
            note(
                "capabilities/b",
                "# B\n\nOld. (a person's answer, 2026-12-01)\n",
            ),
            note(
                "capabilities/a",
                "# A\n\nNew. (a person's answer, 2026-12-27)\n\n## Uncertainty\n\n- Still open?\n  Maybe. (a person's answer, 2026-12-28)\n",
            ),
            ("domains/support".to_string(), domain.to_string()),
            note("wiki/c", "No. (a person's answer, 2026-12-28)\n"),
        ];
        let settled = settled_answers_in(&notes, "ko");
        let told: Vec<_> = settled
            .iter()
            .map(|one| (one.slug.as_str(), one.text.as_str(), one.date.as_str()))
            .collect();
        assert_eq!(
            told,
            [
                ("capabilities/a", "New.", "2026-12-27"),
                ("capabilities/b", "Old.", "2026-12-01")
            ]
        );
        let first = settled.first().expect("one");
        assert_eq!(first.concept.name.as_deref(), Some("환불"));
        assert_eq!(first.concept.domain.as_deref(), Some("고객지원"));
    }

    #[test]
    fn no_more_than_the_screen_lists_are_told() {
        let notes: Vec<_> = (0..20)
            .map(|at| {
                note(
                    &format!("capabilities/{at}"),
                    "Yes. (a person's answer, 2026-12-01)\n",
                )
            })
            .collect();
        assert_eq!(settled_answers_in(&notes, "en").len(), SETTLED_ANSWERS_MAX);
    }
}
