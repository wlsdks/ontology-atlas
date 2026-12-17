//! The notes about one project, the surest first.

use std::cmp::{Ordering, Reverse};
use std::collections::HashSet;

use answer_format::utf16;
use answer_format::whitespace::is_whitespace;
use vault_document::frontmatter::{Frontmatter, Value};

use super::Document;
use crate::name_order::{NameOrder, place_all};

/// The project notes are looked for by.
#[derive(Debug, Clone)]
pub struct RelatedTo {
    /// Its slug and every other name links use for it, the slug first.
    pub names: Vec<String>,
    pub title: Option<String>,
}

/// Why a note is about the project, in the order they are told; each adds its own weight.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RelatedReason {
    /// Its frontmatter names the project.
    Frontmatter,
    /// It links to `project:<name>`.
    Link,
    /// Its opening names the project's address.
    Address,
    Title,
    Summary,
    Tag,
}

impl RelatedReason {
    fn weight(self) -> u32 {
        match self {
            Self::Frontmatter => 100,
            Self::Link => 60,
            Self::Address => 40,
            Self::Title => 25,
            Self::Summary => 10,
            Self::Tag => 15,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RelatedDocument {
    pub slug: Box<str>,
    pub score: u32,
    pub reasons: Vec<RelatedReason>,
}

/// Every note about one project, held so that a saved note is judged alone.
#[derive(Debug)]
pub struct RelatedDocuments {
    asked: Asked,
    names: NameOrder,
    found: Vec<RelatedDocument>,
}

/// The project's names as each rule compares them.
#[derive(Debug)]
struct Asked {
    lowered: Vec<String>,
    links: Vec<String>,
    addresses: Vec<String>,
    title: Option<String>,
}

impl RelatedDocuments {
    /// O(notes).
    pub fn new<'a, Text: AsRef<str> + 'a>(
        asked: &RelatedTo,
        names: NameOrder,
        documents: impl IntoIterator<Item = Document<'a, Text>>,
    ) -> Self {
        let each = |shape: fn(&String) -> String| asked.names.iter().map(shape).collect();
        let mut related = Self {
            asked: Asked {
                lowered: each(|name| name.to_lowercase()),
                links: each(|name| format!("project:{name}")),
                addresses: each(|name| format!("/project/{name}")),
                title: asked
                    .title
                    .as_ref()
                    .filter(|title| !title.is_empty())
                    .map(|title| title.to_lowercase()),
            },
            names,
            found: Vec::new(),
        };
        related.update([], documents);
        related
    }

    /// Follows a change: the slugs that left, and every note that arrived or was saved.
    /// O(changed + found).
    pub fn update<'a, 'b, Text: AsRef<str> + 'a>(
        &mut self,
        removed: impl IntoIterator<Item = &'b str>,
        saved: impl IntoIterator<Item = Document<'a, Text>>,
    ) {
        let mut changed: HashSet<&str> = removed.into_iter().collect();
        let mut arrived = Vec::new();
        let saved: Vec<Document<'a, Text>> = saved.into_iter().collect();
        let mut lowered = String::new();
        for document in &saved {
            changed.insert(document.slug);
            let reasons = self.asked.reasons(document, &mut lowered);
            if !reasons.is_empty() {
                arrived.push(RelatedDocument {
                    slug: document.slug.into(),
                    score: reasons.iter().map(|reason| reason.weight()).sum(),
                    reasons,
                });
            }
        }
        if !self.found.is_empty() {
            self.found.retain(|note| !changed.contains(&*note.slug));
        }
        let names = self.names;
        let compare = |left: &RelatedDocument, right: &RelatedDocument| -> Ordering {
            right
                .score
                .cmp(&left.score)
                .then_with(|| names.compare_total(&left.slug, &right.slug))
        };
        place_all(&mut self.found, arrived, compare, |found| {
            found.sort_by(|left, right| utf16::compare(&left.slug, &right.slug));
            found.sort_by_cached_key(|note| (Reverse(note.score), names.sort_key(&note.slug)));
        });
    }

    /// The surest notes first; the same score by slug.
    pub fn top(&self, count: usize) -> &[RelatedDocument] {
        self.found.get(..count).unwrap_or(&self.found)
    }
}

impl Asked {
    /// O(the note's links, tags and opening); `lowered` is kept between notes.
    fn reasons<Text: AsRef<str>>(
        &self,
        document: &Document<'_, Text>,
        lowered: &mut String,
    ) -> Vec<RelatedReason> {
        let is_named = |text: &str| self.lowered.iter().any(|name| is_lowered(name, text));
        let says = |text: &str, lowered: &mut String| {
            let title = self.title.as_deref();
            title.is_some_and(|title| holds_lowered(text, title, lowered))
        };
        let links = document.links_out;
        [
            (
                RelatedReason::Frontmatter,
                projects_of(document.frontmatter)
                    .iter()
                    .any(|name| is_named(name)),
            ),
            (
                RelatedReason::Link,
                links
                    .iter()
                    .any(|link| self.links.iter().any(|name| name == link.as_ref())),
            ),
            (
                RelatedReason::Address,
                self.addresses
                    .iter()
                    .any(|name| document.summary.contains(name)),
            ),
            (RelatedReason::Title, says(document.title, lowered)),
            (RelatedReason::Summary, says(document.summary, lowered)),
            (
                RelatedReason::Tag,
                document.tags.iter().any(|tag| is_named(tag.as_ref())),
            ),
        ]
        .into_iter()
        .filter_map(|(reason, holds)| holds.then_some(reason))
        .collect()
    }
}

/// Whether `text` in lower case is `lowered`.
fn is_lowered(lowered: &str, text: &str) -> bool {
    if text.is_ascii() {
        lowered.eq_ignore_ascii_case(text)
    } else {
        text.to_lowercase() == lowered
    }
}

/// Whether `text` in lower case holds `part`. `buffer` saves an allocation for each ASCII text.
fn holds_lowered(text: &str, part: &str, buffer: &mut String) -> bool {
    if text.is_ascii() {
        buffer.clear();
        buffer.push_str(text);
        buffer.make_ascii_lowercase();
        buffer.contains(part)
    } else {
        text.to_lowercase().contains(part)
    }
}

/// The projects a note says it belongs to: `projects:`, or `project:` when that key is absent.
fn projects_of(frontmatter: &Frontmatter) -> Vec<&str> {
    let stated = frontmatter
        .get("projects")
        .or_else(|| frontmatter.get("project"));
    match stated {
        Some(Value::List(names)) => names.iter().map(String::as_str).collect(),
        // As `split(/\s*,\s*/)` cuts it: around the commas, never at the ends of the text.
        Some(Value::Text(names)) => {
            let mut names: Vec<&str> = names.split(',').collect();
            let last = names.len().saturating_sub(1);
            for (at, name) in names.iter_mut().enumerate() {
                if at > 0 {
                    *name = name.trim_start_matches(is_whitespace);
                }
                if at < last {
                    *name = name.trim_end_matches(is_whitespace);
                }
            }
            names.retain(|name| !name.is_empty());
            names
        }
        _ => Vec::new(),
    }
}
