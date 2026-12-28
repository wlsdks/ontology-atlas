//! What a person reads beside a document that asks them something: the concepts its question names,
//! then the documents it is tied to, each with the words that say why.

use std::sync::Arc;

use name_match::normalize_for_match;
use open_folder::DocumentRow;
use serde::Serialize;
use vault_document::{
    concept_name_in, dependency_refs, lead_paragraph, recorded_titles, relation_note_for,
};

use super::note_text::NoteReader;

/// The most concepts of the question, and the most tied documents, one answer lists.
const NAMED_MAX: usize = 2;
const LINKED_MAX: usize = 3;
/// A shorter name stands inside too many other words.
const NAME_LETTERS_MIN: usize = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum BesideTie {
    /// The question names it.
    Named,
    /// The domain the document is in.
    Domain,
    /// The document depends on it.
    DependsOn,
    /// It depends on the document.
    DependedOn,
}

/// One document beside the question.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
pub struct BesideNote {
    pub slug: String,
    /// What the map calls it in the reader's language.
    pub name: String,
    pub kind: String,
    pub tie: BesideTie,
    /// The name of its own domain, for a concept the question names.
    pub domain: Option<String>,
    /// What it is, or why the two are tied; empty when neither is written.
    pub text: String,
}

struct Folder<'n> {
    notes: &'n [Arc<DocumentRow>],
    locale: &'n str,
}

impl<'n> Folder<'n> {
    fn name(&self, note: &DocumentRow) -> String {
        concept_name_in(&note.frontmatter, self.locale).unwrap_or_else(|| note.title.to_string())
    }

    /// The note a reference names: its slug, else the one concept whose slug ends in it.
    fn named(&self, reference: &str) -> Option<&'n DocumentRow> {
        let exact = self.notes.iter().find(|note| &*note.slug == reference);
        if exact.is_some() || reference.contains('/') {
            return exact.map(Arc::as_ref);
        }
        let mut ending = self.notes.iter().filter(|note| {
            kind_of(note).is_some() && note.slug.rsplit('/').next() == Some(reference)
        });
        ending
            .next()
            .filter(|_| ending.next().is_none())
            .map(Arc::as_ref)
    }

    fn domain_of(&self, note: &DocumentRow) -> Option<&'n DocumentRow> {
        let reference = note.frontmatter.text("domain")?;
        self.named(reference)
            .or_else(|| self.named(&format!("domains/{reference}")))
    }
}

fn kind_of(note: &DocumentRow) -> Option<&str> {
    note.frontmatter
        .text("kind")
        .filter(|kind| !kind.is_empty())
}

/// Where `name` stands in `text` as a word of its own: a Latin letter or a digit beside a Latin
/// edge makes it part of another word, while a Korean or Japanese particle follows a name directly.
fn stands_at<'t>(text: &'t str, name: &str) -> impl Iterator<Item = usize> + use<'t> {
    let length = name.len();
    let opens_in_latin = name.starts_with(|character: char| character.is_ascii_alphanumeric());
    let ends_in_latin = name.ends_with(|character: char| character.is_ascii_alphanumeric());
    let found: Vec<usize> = text.match_indices(name).map(|(at, _)| at).collect();
    let is_latin =
        |character: Option<char>| character.is_some_and(|one| one.is_ascii_alphanumeric());
    found.into_iter().filter(move |&at| {
        let before = text.get(..at).and_then(|head| head.chars().next_back());
        let after = text.get(at + length..).and_then(|tail| tail.chars().next());
        !(opens_in_latin && is_latin(before) || ends_in_latin && is_latin(after))
    })
}

/// The capabilities and elements `question` names, in its order: where one name holds another, the
/// longer is meant. O(notes x the question's bytes).
fn named_in<'n>(folder: &Folder<'n>, question: &str, about: &str) -> Vec<&'n DocumentRow> {
    let question = normalize_for_match(question);
    let mut candidates: Vec<(String, &DocumentRow)> = folder
        .notes
        .iter()
        .filter(|note| {
            &*note.slug != about && matches!(kind_of(note), Some("capability" | "element"))
        })
        .map(|note| (normalize_for_match(&folder.name(note)), note.as_ref()))
        .filter(|(name, _)| name.chars().count() >= NAME_LETTERS_MIN && question.contains(name))
        .collect();
    candidates.sort_by(|(left, a), (right, b)| {
        right
            .len()
            .cmp(&left.len())
            .then_with(|| a.slug.cmp(&b.slug))
    });
    let mut taken: Vec<(usize, usize, &DocumentRow)> = Vec::new();
    for (name, note) in candidates {
        let free = stands_at(&question, &name).find(|&at| {
            taken
                .iter()
                .all(|&(start, end, _)| at + name.len() <= start || end <= at)
        });
        if let Some(at) = free {
            taken.push((at, at + name.len(), note));
        }
    }
    taken.sort_by_key(|&(at, ..)| at);
    taken
        .into_iter()
        .take(NAMED_MAX)
        .map(|(.., note)| note)
        .collect()
}

/// What a domain says past its definition: its second paragraph, else its first.
fn domain_text(note: &DocumentRow, reader: &NoteReader) -> String {
    let second = reader.document(&note.path).and_then(|document| {
        let body = document.body();
        let first = lead_paragraph(&body, &recorded_titles(document.frontmatter()))?;
        let rest: Vec<&str> = body.split('\n').skip(first.lines.end).collect();
        lead_paragraph(&rest.join("\n"), &[])
            .map(|lead| lead.text)
            .filter(|text| !text.is_empty())
    });
    second.unwrap_or_else(|| meaning_of(note))
}

fn meaning_of(note: &DocumentRow) -> String {
    [&note.description, &note.definition_preview]
        .into_iter()
        .flatten()
        .find(|text| !text.is_empty())
        .map_or_default(ToString::to_string)
}

/// Whether `note` says it depends on `about`, with the reason it gives.
fn reason_to(folder: &Folder<'_>, note: &DocumentRow, about: &str) -> Option<String> {
    dependency_refs(&note.frontmatter)
        .into_iter()
        .filter(|reference| {
            folder
                .named(reference)
                .is_some_and(|other| &*other.slug == about)
        })
        .find_map(|reference| relation_note_for(&note.frontmatter, reference, Some(about)))
}

/// The concepts of `question`, then the documents tied to `about`. One file is read: its domain's.
pub(super) fn beside(
    notes: &[Arc<DocumentRow>],
    about: &DocumentRow,
    question: &str,
    locale: &str,
    reader: &NoteReader,
) -> Vec<BesideNote> {
    let folder = Folder { notes, locale };
    let told = |note: &DocumentRow, tie: BesideTie, text: String| BesideNote {
        slug: note.slug.to_string(),
        name: folder.name(note),
        kind: kind_of(note).unwrap_or_default().to_string(),
        tie,
        domain: (tie == BesideTie::Named)
            .then(|| folder.domain_of(note).map(|domain| folder.name(domain)))
            .flatten(),
        text,
    };
    let mut listed: Vec<BesideNote> = named_in(&folder, question, &about.slug)
        .into_iter()
        .map(|note| told(note, BesideTie::Named, meaning_of(note)))
        .collect();
    let mut linked: Vec<BesideNote> = Vec::new();
    if let Some(domain) = folder.domain_of(about) {
        linked.push(told(domain, BesideTie::Domain, domain_text(domain, reader)));
    }
    let needs = dependency_refs(&about.frontmatter)
        .into_iter()
        .filter_map(|reference| {
            let other = folder.named(reference)?;
            let why = relation_note_for(&about.frontmatter, reference, Some(&other.slug))?;
            Some(told(other, BesideTie::DependsOn, why))
        });
    let needed_by = notes
        .iter()
        .filter(|note| note.slug != about.slug && kind_of(note).is_some())
        .filter_map(|note| {
            Some(told(
                note,
                BesideTie::DependedOn,
                reason_to(&folder, note, &about.slug)?,
            ))
        });
    for note in needs.chain(needed_by) {
        if linked.len() == LINKED_MAX {
            break;
        }
        if listed
            .iter()
            .chain(&linked)
            .all(|other| other.slug != note.slug)
        {
            linked.push(note);
        }
    }
    listed.append(&mut linked);
    listed
}
