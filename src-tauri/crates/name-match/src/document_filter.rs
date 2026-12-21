//! The documents tree's filter: a document answers a query by one of its names (the palette's
//! rule, Hangul keyboard states included), its slug or its path. Names, slug and path are
//! prepared once per revision, so a keystroke prepares only the query.

use std::sync::Arc;

use crate::Stopped;
use crate::document_rank::RankedFields;
use crate::node_name::{NameQuery, NodeNames};
use crate::ontology_search::NODES_PER_CANCELLATION_CHECK;
use crate::splice::{Splice, spliced};
use crate::text::normalize_for_match;

/// One document as the tree filters it.
#[derive(Debug, Clone, Default)]
pub struct SearchDocument {
    pub slug: String,
    pub path: String,
    /// The title first, then every `display_<locale>` value in the order the document lists them.
    pub names: Vec<String>,
    /// The description, else the definition's first sentence, else empty; the palette ranks it.
    pub summary: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone)]
struct IndexedDocument {
    names: NodeNames,
    /// Normalised; the slug as written when normalising leaves it as it is.
    slug: Arc<str>,
    /// Normalised; the path as written when normalising leaves it as it is.
    path: Arc<str>,
    /// The path as written, which a caller reads the file by.
    file: Arc<str>,
    /// The slug as written, which the question desk orders and names claims by.
    written_slug: Arc<str>,
    ranked: RankedFields,
}

/// `written` normalised, sharing it when that changes nothing.
fn normalised(written: &Arc<str>) -> Arc<str> {
    let normal = normalize_for_match(written);
    if *normal == **written {
        Arc::clone(written)
    } else {
        normal.into()
    }
}

/// The documents with every name, slug and path normalised once.
#[derive(Debug, Clone, Default)]
pub struct DocumentIndex {
    documents: Vec<Arc<IndexedDocument>>,
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "passed to `map` or `map_err` as a function, which hands over its argument"
)]
fn prepared(document: SearchDocument) -> Arc<IndexedDocument> {
    let (title, others) = document
        .names
        .split_first()
        .map_or(("", &[][..]), |(title, others)| (title.as_str(), others));
    let written_slug: Arc<str> = document.slug.as_str().into();
    let file: Arc<str> = document.path.as_str().into();
    Arc::new(IndexedDocument {
        ranked: RankedFields::of(&document, &written_slug),
        names: NodeNames::new(title, None, others.iter().map(String::as_str)),
        slug: normalised(&written_slug),
        path: normalised(&file),
        file,
        written_slug,
    })
}

impl DocumentIndex {
    /// Reads the documents one at a time, so a caller that makes them as it goes never holds two
    /// copies.
    pub fn new(documents: impl IntoIterator<Item = SearchDocument>) -> Self {
        Self {
            documents: documents.into_iter().map(prepared).collect(),
        }
    }

    /// This index with the runs of `splices` replaced by `added`: only those are prepared, every
    /// other document is shared with this one.
    pub(crate) fn spliced(&self, splices: &[Splice], added: Vec<SearchDocument>) -> Self {
        let added = added.into_iter().map(prepared).collect();
        Self {
            documents: spliced(&self.documents, splices, added),
        }
    }

    /// Each document's title as written, trimmed; `None` for one without.
    pub(crate) fn titles(&self) -> impl Iterator<Item = Option<&str>> {
        self.documents.iter().map(|document| document.names.title())
    }

    /// The path of the document at `position`, as written.
    pub(crate) fn file(&self, position: usize) -> Option<&str> {
        self.documents.get(position).map(|document| &*document.file)
    }

    /// The slug and the title of the document at `position`, as written; a document without a
    /// title has an empty one.
    pub(crate) fn slug_and_title(&self, position: usize) -> Option<(&str, &str)> {
        self.documents.get(position).map(|document| {
            (
                &*document.written_slug,
                document.names.title().unwrap_or_default(),
            )
        })
    }

    /// What the palette ranks of each document, in list order.
    pub(crate) fn ranked_fields(&self) -> impl Iterator<Item = &RankedFields> {
        self.documents.iter().map(|document| &document.ranked)
    }

    pub fn len(&self) -> usize {
        self.documents.len()
    }

    pub fn is_empty(&self) -> bool {
        self.documents.is_empty()
    }

    /// Per document, in input order, whether it answers `query`; an empty query keeps every
    /// document, as the tree shows all of them. One pass, O(n * (k * |name| + |slug| + |path|) *
    /// |query|), asking `is_cancelled` before every [`NODES_PER_CANCELLATION_CHECK`] documents.
    pub fn matches_until(
        &self,
        query: &str,
        mut is_cancelled: impl FnMut() -> bool,
    ) -> Result<Vec<bool>, Stopped> {
        let query = NameQuery::new(query);
        let empty = query.normalized().is_empty();
        let mut matches = Vec::with_capacity(self.documents.len());
        for (position, document) in self.documents.iter().enumerate() {
            if position % NODES_PER_CANCELLATION_CHECK == 0 && is_cancelled() {
                return Err(Stopped);
            }
            matches.push(
                empty
                    || document.names.find(&query).is_some()
                    || query.is_in(&document.slug)
                    || query.is_in(&document.path),
            );
        }
        Ok(matches)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn document(slug: &str, names: &[&str]) -> SearchDocument {
        SearchDocument {
            slug: slug.into(),
            path: format!("{slug}.md"),
            names: names.iter().map(ToString::to_string).collect(),
            ..SearchDocument::default()
        }
    }

    #[test]
    fn a_document_answers_by_a_name_its_slug_or_its_path() {
        // "jumun" (order) is the Korean display name of the first document.
        let index = DocumentIndex::new([
            document(
                "capabilities/order-flow",
                &["Order flow", "\u{c8fc}\u{bb38}"],
            ),
            document("notes/billing", &["Billing"]),
        ]);
        let matched = |query: &str| index.matches_until(query, || false).unwrap();
        assert_eq!(matched("flow"), [true, false]);
        assert_eq!(matched("\u{c8fc}"), [true, false]);
        assert_eq!(matched("notes/"), [false, true]);
        assert_eq!(matched(".md"), [true, true]);
        assert_eq!(matched("  "), [true, true]);
        assert_eq!(matched("ledger"), [false, false]);
    }

    #[test]
    fn a_filter_asks_whether_it_is_wanted_every_1024_documents() {
        let documents: Vec<SearchDocument> = (0..2050)
            .map(|position| document(&format!("d/{position}"), &["Order"]))
            .collect();
        let index = DocumentIndex::new(documents);
        let mut asked = 0;
        assert!(
            index
                .matches_until("order", || {
                    asked += 1;
                    false
                })
                .is_ok()
        );
        assert_eq!(asked, 3);
        let mut asked = 0;
        let stopped = index.matches_until("order", || {
            asked += 1;
            asked == 3
        });
        assert_eq!(stopped, Err(Stopped));
    }
}
