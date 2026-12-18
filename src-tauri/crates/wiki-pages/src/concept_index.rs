//! Which concept a `describes:` entry names. Built once per folder so each entry is one lookup. An
//! entry resolves by the rule every reference follows ([`ReferenceIndex`]: full slug, then a
//! frontmatter `slug:` alias, then a unique tail or path suffix), over every document so a tail
//! shared with a wiki page is ambiguous there too; only a `kind:` node outside `wiki/` and `sources/` that is not the vault
//! README is a concept. Slugs, aliases and entries are compared composed (NFC): macOS hands Hangul
//! file names over decomposed while frontmatter is typed composed.

use std::borrow::Cow;

use answer_format::whitespace::trim;
use vault_document::{Names, ReferenceIndex, Resolution};

use crate::wiki_template::{WIKI_DIR, WIKI_SOURCES_DIR};

/// One document of the folder, wiki pages included.
#[derive(Clone, Copy)]
pub struct ConceptEntry<'a> {
    /// Vault-relative, without `.md`.
    pub slug: &'a str,
    pub kind: Option<&'a str>,
    /// The document's own frontmatter `slug:`.
    pub alias: Option<&'a str>,
}

/// What an entry names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Named<'a> {
    /// A `kind:` node, by its slug: the entry is fine.
    Concept(&'a str),
    /// A document that is not a concept: a wiki page or the vault README.
    NotAConcept,
    Missing,
    /// The name it matched first names more than one document.
    Ambiguous,
}

/// The documents of a folder by every name a reference may give them, each with whether it is a
/// concept.
pub struct ConceptIndex<'a> {
    names: ReferenceIndex<'a, (&'a str, bool)>,
}

fn is_concept(slug: &str, kind: Option<&str>) -> bool {
    let kind = trim(kind.unwrap_or_default());
    if kind.is_empty() || kind == "vault-readme" {
        return false;
    }
    !slug.starts_with(&format!("{WIKI_DIR}/")) && !slug.starts_with(&format!("{WIKI_SOURCES_DIR}/"))
}

impl<'a> ConceptIndex<'a> {
    pub fn new(entries: impl IntoIterator<Item = ConceptEntry<'a>>) -> Self {
        Self {
            names: ReferenceIndex::of_names(entries.into_iter().map(|entry| Names {
                slug: Cow::Borrowed(entry.slug),
                declared: entry.alias.map(Cow::Borrowed),
                target: (entry.slug, is_concept(entry.slug, entry.kind)),
            })),
        }
    }

    pub fn resolve(&self, reference: &str) -> Named<'a> {
        match self.names.lookup(reference) {
            Resolution::Named((slug, true), _) => Named::Concept(slug),
            Resolution::Named((_, false), _) => Named::NotAConcept,
            Resolution::Ambiguous(..) => Named::Ambiguous,
            Resolution::Unnamed => Named::Missing,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn index() -> ConceptIndex<'static> {
        ConceptIndex::new([
            ConceptEntry {
                slug: "capabilities/a",
                kind: Some("capability"),
                alias: Some("alpha"),
            },
            ConceptEntry {
                slug: "domains/a",
                kind: Some("domain"),
                alias: None,
            },
            ConceptEntry {
                slug: "wiki/plan",
                kind: None,
                alias: None,
            },
            ConceptEntry {
                slug: "capabilities/only",
                kind: Some("capability"),
                alias: None,
            },
        ])
    }

    #[test]
    fn a_full_slug_an_alias_and_a_unique_tail_name_a_concept() {
        let index = index();
        let a = Named::Concept("capabilities/a");
        assert_eq!(index.resolve("capabilities/a"), a);
        assert_eq!(index.resolve("alpha"), a);
        assert_eq!(index.resolve("only"), Named::Concept("capabilities/only"));
    }

    #[test]
    fn a_tail_two_documents_share_is_ambiguous_and_a_wiki_page_is_no_concept() {
        let index = index();
        assert_eq!(index.resolve("a"), Named::Ambiguous);
        assert_eq!(index.resolve("wiki/plan"), Named::NotAConcept);
        assert_eq!(index.resolve("nothing"), Named::Missing);
        assert_eq!(index.resolve("  "), Named::Missing);
    }
}
