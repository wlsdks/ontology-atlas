//! Which document a reference names: the one rule by which the graph's edges, the names a query
//! is given, validation, backlinks and the names an agent types all read a reference. A
//! reference is trimmed and put in NFC, then it is, in this order: a full slug; the `slug:` a
//! document declares; an ending of a slug after a `/`, its last segment or a longer one. The first
//! of these that any document answers to decides. When it names several documents the reference
//! is ambiguous: it names none of them, though it may be a referrer of each.

use std::borrow::Cow;
use std::collections::HashMap;

use answer_format::whitespace::trim;
use icu_normalizer::ComposingNormalizerBorrowed;

use crate::loaded_document::LoadedDocument;
use crate::slug_list::SlugList;

/// The slug a reference is looked up as: slugs come from the file walk in NFC, so a reference typed
/// in another form names the same document.
pub fn nfc(text: &str) -> Cow<'_, str> {
    if text.is_ascii() {
        return Cow::Borrowed(text);
    }
    ComposingNormalizerBorrowed::new_nfc().normalize(text)
}

/// The last segment of a slug.
pub fn tail_of(slug: &str) -> &str {
    slug.rsplit('/').next().unwrap_or(slug)
}

/// The folders a repository keeps its own code in.
const CODE_FOLDERS: [&str; 7] = [
    "src/", "mcp/", "cli/", "app/", "tests/", "scripts/", ".claude/",
];

/// The folders of a map: what starts so is a slug.
pub const ONTOLOGY_SLUG_PREFIXES: [&str; 4] =
    ["capabilities/", "domains/", "elements/", "documents/"];

/// Whether an entry under `elements:` that names no document is a path to code, so that it is no
/// reference that leads nowhere.
pub fn is_code_path(entry: &str) -> bool {
    let starts_in = |folders: &[&str]| folders.iter().any(|folder| entry.starts_with(folder));
    let has_extension = || {
        entry.rsplit_once('.').is_some_and(|(_, extension)| {
            !extension.is_empty() && extension.bytes().all(|byte| byte.is_ascii_alphanumeric())
        })
    };
    !starts_in(&ONTOLOGY_SLUG_PREFIXES)
        && (starts_in(&CODE_FOLDERS)
            || has_extension()
            || (entry.contains('.') && entry.contains('/')))
}

/// Which of a document's names a reference matched.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MatchedBy {
    Slug,
    DeclaredSlug,
    /// The end of a slug after a `/`: its last segment or a longer ending.
    Ending,
}

/// What a reference names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Resolution<'i, T> {
    Named(T, MatchedBy),
    /// Every document the name it matched first belongs to, in the order they were indexed.
    Ambiguous(&'i [T], MatchedBy),
    Unnamed,
}

/// The names one document answers to, and what a reference to it resolves to.
pub struct Names<'a, T> {
    pub slug: Cow<'a, str>,
    /// The `slug:` it declares, as written.
    pub declared: Option<Cow<'a, str>>,
    pub target: T,
}

/// A declared name as it is looked up: trimmed and in NFC.
fn normalized(name: Cow<'_, str>) -> Cow<'_, str> {
    match name {
        Cow::Borrowed(name) => nfc(trim(name)),
        Cow::Owned(name) => Cow::Owned(nfc(trim(&name)).into_owned()),
    }
}

/// The endings of `slug` that follow a `/`, the longest first.
fn endings<'a>(slug: &Cow<'a, str>) -> Vec<Cow<'a, str>> {
    let starts = |text: &str| -> Vec<usize> {
        text.match_indices('/')
            .map(|(position, _)| position + 1)
            .filter(|start| *start < text.len())
            .collect()
    };
    match slug {
        Cow::Borrowed(text) => starts(text)
            .into_iter()
            .filter_map(|start| text.get(start..))
            .map(Cow::Borrowed)
            .collect(),
        Cow::Owned(text) => starts(text)
            .into_iter()
            .filter_map(|start| text.get(start..))
            .map(|ending| Cow::Owned(ending.to_string()))
            .collect(),
    }
}

fn add<'a, T: Copy>(map: &mut HashMap<Cow<'a, str>, SlugList<T>>, name: Cow<'a, str>, target: T) {
    match map.get_mut(name.as_ref()) {
        Some(targets) => targets.push(target),
        None => {
            map.insert(name, SlugList::One(target));
        }
    }
}

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
/// The documents of a vault by every name a reference may give them. `T` is what a name
/// resolves to: a slug, or a node of a compiled graph, which owns its names.
#[derive(Debug)]
pub struct ReferenceIndex<'a, T = &'a str> {
    by_slug: HashMap<Cow<'a, str>, T>,
    /// The documents declaring each `slug:`. One that is a slug is never asked for here: the slug
    /// answers first.
    by_declared_slug: HashMap<Cow<'a, str>, SlugList<T>>,
    by_ending: HashMap<Cow<'a, str>, SlugList<T>>,
}

impl<'a, T: Copy> ReferenceIndex<'a, T> {
    pub fn of_names(names: impl IntoIterator<Item = Names<'a, T>>) -> Self {
        let names = names.into_iter();
        let capacity = names.size_hint().0;
        let mut by_slug = HashMap::with_capacity(capacity);
        let mut by_declared_slug = HashMap::new();
        let mut by_ending = HashMap::with_capacity(capacity);
        for Names {
            slug,
            declared,
            target,
        } in names
        {
            for ending in endings(&slug) {
                add(&mut by_ending, ending, target);
            }
            if let Some(declared) = declared.map(normalized).filter(|name| !name.is_empty()) {
                add(&mut by_declared_slug, declared, target);
            }
            by_slug.entry(slug).or_insert(target);
        }
        Self {
            by_slug,
            by_declared_slug,
            by_ending,
        }
    }

    /// What `reference` names.
    pub fn lookup(&self, reference: &str) -> Resolution<'_, T> {
        let name = nfc(trim(reference));
        if name.is_empty() {
            return Resolution::Unnamed;
        }
        if let Some(target) = self.by_slug.get(name.as_ref()) {
            return Resolution::Named(*target, MatchedBy::Slug);
        }
        for (names, by) in [
            (&self.by_declared_slug, MatchedBy::DeclaredSlug),
            (&self.by_ending, MatchedBy::Ending),
        ] {
            match names.get(name.as_ref()).map(SlugList::as_slice) {
                Some([only]) => return Resolution::Named(*only, by),
                Some(several) => return Resolution::Ambiguous(several, by),
                None => {}
            }
        }
        Resolution::Unnamed
    }

    /// The one document `reference` names, or `None` when it names none or several.
    pub fn resolve(&self, reference: &str) -> Option<T> {
        match self.lookup(reference) {
            Resolution::Named(target, _) => Some(target),
            _ => None,
        }
    }

    /// Every document `reference` may name: the one it names, or each it is ambiguous between.
    pub fn candidates(&self, reference: &str) -> Vec<T> {
        match self.lookup(reference) {
            Resolution::Named(target, _) => vec![target],
            Resolution::Ambiguous(targets, _) => targets.to_vec(),
            Resolution::Unnamed => Vec::new(),
        }
    }

    /// Whether two references may name one document. Two spellings of a name no document has are the
    /// same only when they are written the same.
    pub fn may_name_the_same(&self, left: &str, right: &str) -> bool
    where
        T: PartialEq,
    {
        left == right || {
            let named = self.candidates(right);
            self.candidates(left)
                .iter()
                .any(|target| named.contains(target))
        }
    }

    /// Whether `reference` names any document, alone or with others.
    pub fn resolves(&self, reference: &str) -> bool {
        !matches!(self.lookup(reference), Resolution::Unnamed)
    }

    /// Whether `slug` is the slug of a document, exactly.
    pub fn has_slug(&self, slug: &str) -> bool {
        self.by_slug.contains_key(slug)
    }
}

impl<'a> ReferenceIndex<'a> {
    pub fn new(documents: &'a [LoadedDocument]) -> Self {
        Self::of_documents(documents)
    }

    pub fn of_documents(documents: impl IntoIterator<Item = &'a LoadedDocument>) -> Self {
        Self::of_names(documents.into_iter().map(|document| Names {
            slug: Cow::Borrowed(document.slug()),
            declared: document.frontmatter().text("slug").map(Cow::Borrowed),
            target: document.slug(),
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn index<'a>(documents: &[(&'a str, Option<&'a str>)]) -> ReferenceIndex<'a> {
        ReferenceIndex::of_names(documents.iter().map(|(slug, declared)| Names {
            slug: Cow::Borrowed(*slug),
            declared: declared.map(Cow::Borrowed),
            target: *slug,
        }))
    }

    #[test]
    fn a_code_path_lies_in_a_code_folder_or_reads_as_a_file_and_never_as_a_slug() {
        for path in [
            "app/page",
            ".claude/rules",
            "lib/pay.ts",
            "lib/pay.rs#charge",
            "pay.ts",
            "packages/v1.2/pay",
        ] {
            assert!(is_code_path(path), "{path}");
        }
        for name in [
            "pay",
            "shop/store",
            "elements/store",
            "elements/node.js-runtime",
            "elements/node.js",
            "release 1.2 notes",
            "pay.",
        ] {
            assert!(!is_code_path(name), "{name}");
        }
    }

    #[test]
    fn a_slug_answers_before_a_declared_slug_and_a_declared_slug_before_an_ending() {
        let names = index(&[
            ("login", None),
            ("capabilities/login", Some("auth")),
            ("capabilities/auth", None),
            ("domains/auth/session", None),
        ]);
        assert_eq!(
            names.lookup("login"),
            Resolution::Named("login", MatchedBy::Slug)
        );
        assert_eq!(
            names.lookup(" auth "),
            Resolution::Named("capabilities/login", MatchedBy::DeclaredSlug)
        );
        assert_eq!(
            names.lookup("auth/session"),
            Resolution::Named("domains/auth/session", MatchedBy::Ending)
        );
        assert_eq!(
            names.lookup("session"),
            Resolution::Named("domains/auth/session", MatchedBy::Ending)
        );
    }

    #[test]
    fn a_name_two_documents_share_is_ambiguous_at_the_first_rule_it_matches() {
        let names = index(&[
            ("capabilities/pay", Some("money")),
            ("domains/pay", Some("money")),
        ]);
        assert_eq!(
            names.lookup("pay"),
            Resolution::Ambiguous(&["capabilities/pay", "domains/pay"], MatchedBy::Ending)
        );
        assert_eq!(names.resolve("money"), None);
        assert_eq!(names.candidates("money").len(), 2);
        assert!(names.resolves("money"));
    }

    #[test]
    fn a_decomposed_reference_names_the_composed_slug() {
        let names = index(&[("capabilities/\u{c9}clair", None)]);
        assert_eq!(
            names.resolve("capabilities/E\u{301}clair"),
            Some("capabilities/\u{c9}clair")
        );
    }
}
