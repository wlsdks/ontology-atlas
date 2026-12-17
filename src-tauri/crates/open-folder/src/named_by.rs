//! Who names whom: the notes that link to each note or name it in a relation, and the notes of
//! each tag.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use answer_format::utf16;
use answer_format::whitespace::trim;
use icu_normalizer::ComposingNormalizerBorrowed;

use crate::keyed_lists::KeyedLists;
use crate::message::KeyedSplice;
use crate::note::tail;
use crate::order;
use crate::rows::DocumentRow;
use crate::splices::RowKey;

/// The relation keys that hold a list of names; `domain` holds one.
const REFERENCE_LIST_KEYS: [&str; 7] = [
    "domains",
    "capabilities",
    "elements",
    "dependencies",
    "relates",
    "contains",
    "describes",
];

pub(crate) fn nfc(text: &str) -> std::borrow::Cow<'_, str> {
    if text.is_ascii() {
        return text.into();
    }
    ComposingNormalizerBorrowed::new_nfc().normalize(text)
}

/// The slugs a note's relations name, as written.
fn references(note: &DocumentRow) -> impl Iterator<Item = &str> {
    let frontmatter = &note.frontmatter;
    REFERENCE_LIST_KEYS
        .iter()
        .flat_map(|key| frontmatter.list(key).unwrap_or_default())
        .map(String::as_str)
        .chain(frontmatter.text("domain"))
        .map(trim)
        .filter(|reference| !reference.is_empty())
}

/// `reference` as a slug: NFC, without its `.md`.
fn slug_of(reference: &str) -> std::borrow::Cow<'_, str> {
    let has_extension = |text: &str| {
        text.len()
            .checked_sub(3)
            .and_then(|at| text.get(at..))
            .is_some_and(|end| end.eq_ignore_ascii_case(".md"))
    };
    let mut slug = nfc(reference);
    if has_extension(&slug) {
        match &mut slug {
            std::borrow::Cow::Borrowed(slug) => {
                *slug = slug.get(..slug.len() - 3).unwrap_or(slug);
            }
            std::borrow::Cow::Owned(slug) => slug.truncate(slug.len() - 3),
        }
    }
    slug
}

/// Every note by its slug and by the last part of it, which names it where no other note ends so.
#[derive(Debug, Default)]
struct Slugs {
    all: HashSet<Arc<str>>,
    by_tail: HashMap<Box<str>, Vec<Arc<str>>>,
}

impl Slugs {
    fn insert(&mut self, slug: &Arc<str>) {
        if self.all.insert(slug.clone()) {
            match self.by_tail.get_mut(tail(slug)) {
                Some(slugs) => slugs.push(slug.clone()),
                None => {
                    self.by_tail.insert(tail(slug).into(), vec![slug.clone()]);
                }
            }
        }
    }

    fn remove(&mut self, slug: &str) {
        if self.all.remove(slug)
            && let Some(slugs) = self.by_tail.get_mut(tail(slug))
        {
            slugs.retain(|held| **held != *slug);
            if slugs.is_empty() {
                self.by_tail.remove(tail(slug));
            }
        }
    }

    fn named(&self, reference: &str) -> Option<&Arc<str>> {
        let slug = slug_of(reference);
        self.all
            .get(&*slug)
            .or_else(|| match self.by_tail.get(tail(&slug)).map(Vec::as_slice) {
                Some([only]) => Some(only),
                _ => None,
            })
    }

    /// The slugs `note` names: what its body links to, whether a note is there or not, then what
    /// its relations name; each once, never itself through a relation.
    fn named_by(&self, note: &DocumentRow) -> Vec<Arc<str>> {
        let mut seen: HashSet<Arc<str>> = note.links_out.iter().cloned().collect();
        let mut targets = note.links_out.clone();
        for reference in references(note) {
            if let Some(target) = self.named(reference)
                && *target != note.slug
                && seen.insert(target.clone())
            {
                targets.push(target.clone());
            }
        }
        targets
    }
}

/// Backlinks and tags, with what finds the notes an edit may re-point.
#[derive(Debug, Default)]
pub(crate) struct NamedBy {
    slugs: Slugs,
    backlinks: KeyedLists<str>,
    tags: KeyedLists<str>,
}

/// One note of a batch, before and after it.
pub(crate) struct NoteEdit {
    pub before: Option<Arc<DocumentRow>>,
    pub after: Option<Arc<DocumentRow>>,
}

impl NoteEdit {
    fn slug(&self) -> Option<&Arc<str>> {
        self.after
            .as_ref()
            .or(self.before.as_ref())
            .map(|note| &note.slug)
    }

    fn names_differ(&self) -> bool {
        match (&self.before, &self.after) {
            (Some(before), Some(after)) => {
                before.links_out != after.links_out || !references(before).eq(references(after))
            }
            _ => true,
        }
    }
}

impl NamedBy {
    /// `notes` in the app's order, which every list of slugs keeps. O(links + relations).
    pub fn of(notes: &[Arc<DocumentRow>]) -> Self {
        let mut slugs = Slugs::default();
        for note in notes {
            slugs.insert(&note.slug);
        }
        let mut backlinks: indexmap::IndexMap<Arc<str>, Vec<Arc<str>>> = indexmap::IndexMap::new();
        let mut tags: indexmap::IndexMap<Arc<str>, Vec<Arc<str>>> = indexmap::IndexMap::new();
        for note in notes {
            for target in slugs.named_by(note) {
                backlinks.entry(target).or_default().push(note.slug.clone());
            }
            for tag in &note.tags {
                let tagged = tags.entry(tag.clone()).or_default();
                if tagged.last() != Some(&note.slug) {
                    tagged.push(note.slug.clone());
                }
            }
        }
        for tagged in tags.values_mut() {
            tagged.sort_unstable_by(|left, right| utf16::compare(left, right));
        }
        Self {
            slugs,
            backlinks: KeyedLists::of(backlinks),
            tags: KeyedLists::of(tags),
        }
    }

    /// `held` are the notes before the batch. O(edited links · log), plus one look at every
    /// relation when a note came or went: its name may be what another note's relation ends in.
    pub fn apply(&mut self, edits: &[NoteEdit], held: &[Arc<DocumentRow>]) {
        let edited: HashSet<&Arc<str>> = edits.iter().filter_map(NoteEdit::slug).collect();
        let moved_tails: HashSet<&str> = edits
            .iter()
            .filter(|edit| edit.before.is_none() || edit.after.is_none())
            .filter_map(NoteEdit::slug)
            .map(|slug| tail(slug))
            .collect();
        let repointed: Vec<&Arc<DocumentRow>> = if moved_tails.is_empty() {
            Vec::new()
        } else {
            held.iter()
                .filter(|note| {
                    references(note)
                        .any(|reference| moved_tails.contains(tail(&slug_of(reference))))
                        && !edited.contains(&note.slug)
                })
                .collect()
        };
        let renamed: Vec<&NoteEdit> = edits
            .iter()
            .filter(|edit| !moved_tails.is_empty() || edit.names_differ())
            .collect();

        let before = renamed.iter().filter_map(|edit| edit.before.as_ref());
        let was: Vec<(Arc<str>, Vec<Arc<str>>)> = before
            .chain(repointed.iter().copied())
            .map(|note| (note.slug.clone(), self.slugs.named_by(note)))
            .collect();
        for edit in edits {
            match (&edit.before, &edit.after) {
                (Some(before), None) => self.slugs.remove(&before.slug),
                (None, Some(after)) => self.slugs.insert(&after.slug),
                _ => {}
            }
        }
        let after = renamed.iter().filter_map(|edit| edit.after.as_ref());
        let now: Vec<(Arc<str>, Vec<Arc<str>>)> = after
            .chain(repointed.iter().copied())
            .map(|note| (note.slug.clone(), self.slugs.named_by(note)))
            .collect();
        relist(&mut self.backlinks, was, now, order::compare);

        let tags_of = |note: &Option<Arc<DocumentRow>>| {
            note.as_ref().map(|note| {
                let mut tags = note.tags.clone();
                tags.sort_unstable();
                tags.dedup();
                (note.slug.clone(), tags)
            })
        };
        let retagged = || {
            edits
                .iter()
                .filter(|edit| match (&edit.before, &edit.after) {
                    (Some(before), Some(after)) => before.tags != after.tags,
                    _ => true,
                })
        };
        let was = retagged()
            .filter_map(|edit| tags_of(&edit.before))
            .collect();
        let now = retagged().filter_map(|edit| tags_of(&edit.after)).collect();
        relist(&mut self.tags, was, now, utf16::compare);
    }

    pub fn take_changes(&mut self) -> (Vec<KeyedSplice<str>>, Vec<KeyedSplice<str>>) {
        (
            self.backlinks.take_changes(|slug| RowKey::Name(slug)),
            self.tags.take_changes(|slug| RowKey::Name(slug)),
        )
    }

    pub fn changes_from(&self, held: &Self) -> (Vec<KeyedSplice<str>>, Vec<KeyedSplice<str>>) {
        (
            self.backlinks
                .changes_from(&held.backlinks, |slug| RowKey::Name(slug)),
            self.tags
                .changes_from(&held.tags, |slug| RowKey::Name(slug)),
        )
    }
}

/// Moves each note from the lists it `was` in to the ones it is in `now`, each list named once per
/// note; every list stays sorted by `compare`.
fn relist(
    lists: &mut KeyedLists<str>,
    was: Vec<(Arc<str>, Vec<Arc<str>>)>,
    now: Vec<(Arc<str>, Vec<Arc<str>>)>,
    compare: impl Fn(&str, &str) -> std::cmp::Ordering,
) {
    #[derive(Default)]
    struct Moves {
        leave: HashSet<Arc<str>>,
        arrive: Vec<Arc<str>>,
    }
    let mut moves: indexmap::IndexMap<Arc<str>, Moves> = indexmap::IndexMap::new();
    for (note, keys) in was {
        for key in keys {
            moves.entry(key).or_default().leave.insert(note.clone());
        }
    }
    for (note, keys) in now {
        for key in keys {
            let moves = moves.entry(key).or_default();
            if !moves.leave.remove(&note) {
                moves.arrive.push(note.clone());
            }
        }
    }
    for (key, Moves { leave, arrive }) in moves {
        if leave.is_empty() && arrive.is_empty() {
            continue;
        }
        lists.edit(&key, |rows| {
            rows.retain(|row| !leave.contains(row));
            for note in arrive {
                let at = rows.partition_point(|row| compare(row, &note).is_lt());
                rows.insert(at, note);
            }
        });
    }
}
