//! The documents palette's ranking: every word of the query must stand in a document's title,
//! display names, summary, slug, tags or, for the few documents whose file the caller read, its
//! first paragraph or body. Tiers: title 20 to 100, slug 25, summary or first paragraph 2 to 20,
//! each tag 15, body phrase 10 to 16, a body word about 1; the score is the first word's. Equal
//! scores keep the folder's order. Offsets are UTF-16 code units, as the screen slices text.

mod excerpt;
mod phrase;

use std::collections::BTreeMap;
use std::sync::Arc;

use answer_format::number::of_count;
use answer_format::{utf16, whitespace};

use crate::Stopped;
use crate::document_filter::{DocumentIndex, SearchDocument};
use crate::ontology_search::NODES_PER_CANCELLATION_CHECK;
use phrase::Phrase;

pub use excerpt::strip_frontmatter_block;

/// Characters of body text kept on each side of a match in its snippet, in UTF-16 units.
const SNIPPET_CONTEXT: usize = 60;
/// A body is ranked within this many UTF-16 units of its start; past it every match scores alike.
const BODY_SCALE: f64 = 10_000.0;

/// A document's ranked fields in JavaScript's lower case, made once per revision.
#[derive(Debug, Clone, Default)]
pub(crate) struct RankedFields {
    /// In lower case, one after another: the title, the summary, every display name, every tag.
    text: Box<str>,
    /// Where each part of `text` ends.
    ends: Box<[u32]>,
    display_count: usize,
    /// In lower case: the slug as written when that is already lower case.
    slug: Arc<str>,
}

impl RankedFields {
    /// `slug` is the document's slug as written, shared when its lower case is the same.
    pub(crate) fn of(document: &SearchDocument, slug: &Arc<str>) -> Self {
        let (title, display) = document
            .names
            .split_first()
            .map_or(("", &[][..]), |(title, display)| (title.as_str(), display));
        let mut text = String::new();
        let mut ends = Vec::with_capacity(2 + display.len() + document.tags.len());
        let parts = [title, &document.summary]
            .into_iter()
            .chain(display.iter().map(String::as_str))
            .chain(document.tags.iter().map(String::as_str));
        for part in parts {
            text.push_str(&part.to_lowercase());
            ends.push(u32::try_from(text.len()).unwrap_or(u32::MAX));
        }
        let lower_slug = slug.to_lowercase();
        Self {
            text: text.into_boxed_str(),
            ends: ends.into_boxed_slice(),
            display_count: display.len(),
            slug: if *lower_slug == **slug {
                Arc::clone(slug)
            } else {
                lower_slug.into()
            },
        }
    }

    fn part(&self, at: usize) -> &str {
        let start = at
            .checked_sub(1)
            .and_then(|before| self.ends.get(before))
            .map_or(0, |&end| end as usize);
        let end = self.ends.get(at).map_or(start, |&end| end as usize);
        self.text.get(start..end).unwrap_or_default()
    }

    fn title(&self) -> &str {
        self.part(0)
    }

    fn summary(&self) -> &str {
        self.part(1)
    }

    fn display(&self) -> impl Iterator<Item = &str> {
        (2..2 + self.display_count).map(|at| self.part(at))
    }

    fn tags(&self) -> impl Iterator<Item = &str> {
        (2 + self.display_count..self.ends.len()).map(|at| self.part(at))
    }
}

/// The text of one document the caller read, as the palette ranks it: what the snippet is cut
/// from, its lower case, and its first paragraph's lower case.
#[derive(Debug, Clone)]
pub struct DocumentBody {
    raw: String,
    lower: String,
    excerpt: String,
}

impl DocumentBody {
    /// A note's text without its frontmatter. O(text).
    pub fn of_note(file_text: &str) -> Self {
        Self::new(strip_frontmatter_block(file_text).to_string())
    }

    /// Text already without its frontmatter.
    pub fn of_body(body: &str) -> Self {
        Self::new(body.to_string())
    }

    /// A file an index found for `query`: its body when every word of the query is there, else the
    /// whole file, so a word only the frontmatter holds still shows its line. O(text).
    pub fn of_hit(file_text: &str, query: &str) -> Self {
        let body = Self::of_note(file_text);
        let lower_query = query.to_lowercase();
        let in_body = lower_query
            .split(whitespace::is_whitespace)
            .filter(|word| !word.is_empty())
            .all(|word| body.lower.contains(word));
        if in_body {
            body
        } else {
            Self::new(file_text.to_string())
        }
    }

    fn new(raw: String) -> Self {
        let lower = raw.to_lowercase();
        let excerpt = excerpt::build_excerpt(strip_frontmatter_block(&raw)).to_lowercase();
        Self {
            raw,
            lower,
            excerpt,
        }
    }

    /// The text a snippet is cut from.
    pub fn text(&self) -> &str {
        &self.raw
    }

    /// The lower case the matches are found in.
    pub fn lower(&self) -> &str {
        &self.lower
    }
}

/// A matched run, `start..end` in UTF-16 units.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Mark {
    pub start: usize,
    pub end: usize,
}

/// One line of body text around a match, and where the match stands in it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BodySnippet {
    pub text: String,
    pub mark: Mark,
}

/// One ranked document.
#[derive(Debug, Clone, PartialEq)]
pub struct DocumentMatch {
    /// The document's position in the list.
    pub position: usize,
    pub score: f64,
    /// The first word in the lower-cased title.
    pub title: Option<Mark>,
    /// The first word in the lower-cased summary.
    pub summary: Option<Mark>,
    pub body: Option<BodySnippet>,
}

/// Where the heading mark that opens the line at `at` ends: its `#`s and the space after them.
fn heading_mark_end(units: &[u16], at: usize) -> usize {
    let count = units
        .get(at..)
        .unwrap_or_default()
        .iter()
        .take_while(|unit| **unit == 0x23)
        .count();
    let end = at + count;
    if count > 0 && matches!(units.get(end), Some(0x20 | 0x09)) {
        end + 1
    } else {
        at
    }
}

/// `text` around `start..start + length` (UTF-16 units of `body`): `context` units each side, line
/// breaks and tabs as spaces, the `#`s of a heading left out unless they are what matched, an
/// ellipsis where it was cut. O(|body|).
pub fn body_snippet(body: &str, start: usize, length: usize, context: usize) -> BodySnippet {
    let units: Vec<u16> = body.encode_utf16().collect();
    let window_start = start.saturating_sub(context);
    let window_end = units.len().min(start + length + context);
    let mut window: Vec<u16> = Vec::with_capacity(window_end.saturating_sub(window_start));
    let mut before_match = 0;
    let line_start = units
        .get(..window_start)
        .unwrap_or_default()
        .iter()
        .rposition(|&unit| unit == 0x0a)
        .map_or(0, |at| at + 1);
    // Marks that were searched for are part of what is shown.
    let hidden_until = |line: usize| {
        let end = heading_mark_end(&units, line);
        if line < start + length && start < end {
            line
        } else {
            end
        }
    };
    let mut mark_end = hidden_until(line_start);
    for (offset, &unit) in units
        .get(window_start..window_end.max(window_start))
        .unwrap_or_default()
        .iter()
        .enumerate()
    {
        let at = window_start + offset;
        if at >= mark_end {
            window.push(if matches!(unit, 0x0a | 0x0d | 0x09) {
                0x20
            } else {
                unit
            });
            before_match += usize::from(at < start);
        }
        if unit == 0x0a {
            mark_end = hidden_until(at + 1);
        }
    }
    let prefix = if window_start > 0 { "…" } else { "" };
    let suffix = if window_end < units.len() { "…" } else { "" };
    let mark_start = utf16::len(prefix) + before_match;
    BodySnippet {
        text: format!("{prefix}{}{suffix}", String::from_utf16_lossy(&window)),
        mark: Mark {
            start: mark_start,
            end: mark_start + length,
        },
    }
}

/// The UTF-16 index of the first `needle` in `text`, as `indexOf`.
fn index_of(text: &str, needle: &str) -> Option<usize> {
    text.find(needle).map(|at| utf16::len(&text[..at]))
}

fn body_word_score(index: usize) -> f64 {
    1.0 + (0.9 - of_count(index) / BODY_SCALE).max(0.0)
}

fn body_phrase_score(index: usize) -> f64 {
    10.0 + (6.0 - of_count(index) / BODY_SCALE).max(0.0)
}

/// What one query asks of every document, prepared once.
struct Query<'a> {
    words: Vec<&'a str>,
    phrase: Option<Phrase>,
}

impl<'a> Query<'a> {
    fn new(lower: &'a str) -> Option<Self> {
        let words: Vec<&str> = lower
            .split(whitespace::is_whitespace)
            .filter(|word| !word.is_empty())
            .collect();
        if words.is_empty() {
            return None;
        }
        let phrase = (words.len() > 1).then(|| Phrase::new(&words)).flatten();
        Some(Self { words, phrase })
    }

    fn first(&self) -> &'a str {
        self.words.first().copied().unwrap_or_default()
    }
}

fn holds(fields: &RankedFields, body: Option<&DocumentBody>, word: &str) -> bool {
    fields.title().contains(word)
        || fields.display().any(|name| name.contains(word))
        || fields.summary().contains(word)
        || body.is_some_and(|body| body.excerpt.contains(word))
        || fields.slug.contains(word)
        || fields.tags().any(|tag| tag.contains(word))
        || body.is_some_and(|body| body.lower.contains(word))
}

/// Where the body matches: the whole phrase, else the first word; `(start, length, is phrase)`.
fn body_match(query: &Query<'_>, body: &DocumentBody) -> Option<(usize, usize, bool)> {
    if let Some(phrase) = &query.phrase {
        let units: Vec<u16> = body.raw.encode_utf16().collect();
        if let Some((start, length)) = phrase.find(&units) {
            return Some((start, length, true));
        }
    }
    let first = query.first();
    index_of(&body.lower, first).map(|start| (start, utf16::len(first), false))
}

fn ranked(
    position: usize,
    fields: &RankedFields,
    body: Option<&DocumentBody>,
    query: &Query<'_>,
) -> Option<DocumentMatch> {
    if !query.words.iter().all(|word| holds(fields, body, word)) {
        return None;
    }
    let first = query.first();
    let first_length = utf16::len(first);
    let title = index_of(fields.title(), first);
    let summary = index_of(fields.summary(), first);
    let excerpt = body.and_then(|body| index_of(&body.excerpt, first));
    let lead = match (summary, excerpt) {
        (None, excerpt) => excerpt,
        (Some(summary), Some(excerpt)) if excerpt < summary => Some(excerpt),
        (summary, _) => summary,
    };
    let in_body = body.and_then(|body| body_match(query, body).map(|found| (body, found)));
    let mut score = 0.0;
    if let Some(index) = title {
        score += 100.0 - of_count(index.min(80));
    }
    if let Some(index) = lead {
        score += 20.0 - of_count(index.min(18));
    }
    if fields.slug.contains(first) {
        score += 25.0;
    }
    score += 15.0 * of_count(fields.tags().filter(|tag| tag.contains(first)).count());
    if let Some((_, (start, _, is_phrase))) = in_body {
        score += if is_phrase {
            body_phrase_score(start)
        } else {
            body_word_score(start)
        };
    }
    let mark = |start: usize| Mark {
        start,
        end: start + first_length,
    };
    Some(DocumentMatch {
        position,
        score,
        title: title.map(mark),
        summary: summary.map(mark),
        body: in_body.map(|(body, (start, length, _))| {
            body_snippet(&body.raw, start, length, SNIPPET_CONTEXT)
        }),
    })
}

impl DocumentIndex {
    /// The best `limit` documents for `query` among those `kept` lets through, best first; `bodies`
    /// holds the text of the few the caller read, by position. O(n * w * |fields|) for n documents
    /// and w words, plus O(|body| * |query|) for each body, then O(m log m) over m matches;
    /// `is_cancelled` is asked before every [`NODES_PER_CANCELLATION_CHECK`] documents.
    pub fn rank_until(
        &self,
        query: &str,
        limit: usize,
        kept: impl Fn(usize) -> bool,
        bodies: &BTreeMap<usize, DocumentBody>,
        mut is_cancelled: impl FnMut() -> bool,
    ) -> Result<Vec<DocumentMatch>, Stopped> {
        let lower = whitespace::trim(query).to_lowercase();
        let Some(query) = Query::new(&lower) else {
            return if is_cancelled() {
                Err(Stopped)
            } else {
                Ok(Vec::new())
            };
        };
        let mut found = Vec::new();
        for (position, fields) in self.ranked_fields().enumerate() {
            if position % NODES_PER_CANCELLATION_CHECK == 0 && is_cancelled() {
                return Err(Stopped);
            }
            if !kept(position) {
                continue;
            }
            found.extend(ranked(position, fields, bodies.get(&position), &query));
        }
        found.sort_by(|a, b| {
            b.score
                .total_cmp(&a.score)
                .then_with(|| a.position.cmp(&b.position))
        });
        found.truncate(limit);
        Ok(found)
    }
}

#[cfg(test)]
mod tests;
