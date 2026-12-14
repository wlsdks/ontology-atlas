//! Which document a name from an agent means: a slug exactly as typed, then the disk's spelling of
//! the name, then the rule of [`ReferenceIndex`]; and, when it means none, the slugs it may have
//! meant. A name that means two documents is refused rather than guessed.

use answer_format::whitespace::trim;
use confined_files::VaultRoot;

use crate::frontmatter::Value;
use crate::loaded_document::LoadedDocument;
use crate::read_hints::Reference;
use crate::reference_index::{tail_of, MatchedBy, ReferenceIndex, Resolution};

/// A name that means more than one document, in the words an agent reads.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub struct AmbiguousName(pub String);

impl ReferenceIndex<'_> {
    /// The slug a name an agent typed means, or `None` when it means no document. The answer is
    /// the name the file is then opened by, so the disk's own spelling of the name answers before
    /// the rule every reference follows, and only a slug spelled exactly as typed answers before
    /// that. The rule puts a name in NFC while the disk may hold the file decomposed: a disk that
    /// tells the two forms apart (Linux, NTFS) opens no file at the composed slug. A disk that
    /// ignores case opens a wrong-case name while every match downstream is case-sensitive.
    pub fn resolve_typed(
        &self,
        root: &VaultRoot,
        name: &str,
    ) -> Result<Option<String>, AmbiguousName> {
        self.resolve_typed_as(root, name, |slug| slug)
    }
}

impl<T: Copy> ReferenceIndex<'_, T> {
    /// [`ReferenceIndex::resolve_typed`] for an index whose targets `slug_of` names.
    pub fn resolve_typed_as<'s>(
        &self,
        root: &VaultRoot,
        name: &str,
        slug_of: impl Fn(T) -> &'s str,
    ) -> Result<Option<String>, AmbiguousName> {
        if trim(name).is_empty() {
            return Ok(None);
        }
        if self.has_slug(name) {
            return Ok(Some(name.to_string()));
        }
        if let Some(on_disk) = root.canonical_disk_slug(name) {
            return Ok(Some(on_disk));
        }
        match self.lookup(name) {
            Resolution::Named(target, _) => Ok(Some(slug_of(target).to_string())),
            Resolution::Ambiguous(targets, by) => {
                let rule = match by {
                    MatchedBy::DeclaredSlug => "frontmatter slug alias",
                    MatchedBy::Slug | MatchedBy::Ending => "tail slug alias",
                };
                let slugs: Vec<&str> = targets.iter().map(|&target| slug_of(target)).collect();
                Err(AmbiguousName(format!(
                    "Ambiguous {rule} \"{name}\" matches: {}. Use an exact vault-relative slug.",
                    slugs.join(", ")
                )))
            }
            Resolution::Unnamed => Ok(None),
        }
    }
}

/// The slug of the document that holds `uid`, as its own or as one it absorbed by a merge.
pub fn resolve_uid<'a>(
    documents: &'a [LoadedDocument],
    uid: &str,
) -> Result<Option<&'a str>, AmbiguousName> {
    if trim(uid).is_empty() {
        return Ok(None);
    }
    let primary: Vec<&str> = documents
        .iter()
        .filter(|document| document.frontmatter().text("uid") == Some(uid))
        .map(LoadedDocument::slug)
        .collect();
    match primary.as_slice() {
        [only] => return Ok(Some(only)),
        [] => {}
        several => {
            return Err(AmbiguousName(format!(
                "Ambiguous permanent uid \"{uid}\" matches: {}. Run validate_vault and repair duplicate-uid errors before reading by uid.",
                several.join(", ")
            )))
        }
    }
    let merged: Vec<&str> = documents
        .iter()
        .filter(|document| {
            document
                .frontmatter()
                .get("merged_uids")
                .and_then(Value::as_list)
                .is_some_and(|uids| uids.iter().any(|candidate| candidate == uid))
        })
        .map(LoadedDocument::slug)
        .collect();
    match merged.as_slice() {
        [] => Ok(None),
        [only] => Ok(Some(only)),
        several => Err(AmbiguousName(format!(
            "Ambiguous merged uid \"{uid}\" matches: {}. Run validate_vault and repair merged uid ownership before reading by uid.",
            several.join(", ")
        ))),
    }
}

/// The documents whose relation keys name `reference` exactly and that are not the document of that
/// slug, each with the first key that does, listed by slug. A name the vault references without a
/// file of its own shows on the map; this says who wrote it.
pub fn find_graph_references(documents: &[LoadedDocument], reference: &str) -> Vec<Reference> {
    let target = trim(reference);
    if target.is_empty() {
        return Vec::new();
    }
    let mut hits: Vec<Reference> = documents
        .iter()
        .filter(|document| document.slug() != target)
        .filter_map(|document| {
            crate::relations::neighbor_refs(document.frontmatter())
                .into_iter()
                .find(|neighbor| neighbor.reference == target)
                .map(|neighbor| Reference {
                    slug: document.slug().to_string(),
                    via: neighbor.key,
                })
        })
        .collect();
    hits.sort_by(|left, right| answer_format::collation::compare_text(&left.slug, &right.slug));
    hits
}

/// Up to `limit` slugs near `missing`, for a not-found answer: the same last segment first, then a
/// slug containing the name or contained in it (a slug that starts with the name contains it). No
/// edit distance: on a large vault it is slow and noisy, and the aim is "these exist", not "did you
/// mean".
pub fn suggest_similar_slugs(
    documents: &[LoadedDocument],
    missing: &str,
    limit: usize,
) -> Vec<String> {
    if missing.is_empty() {
        return Vec::new();
    }
    let tail = tail_of(missing);
    let tail = if tail.is_empty() { missing } else { tail };
    let lower_tail = tail.to_lowercase();
    let lower_missing = missing.to_lowercase();
    let (mut same_tail, mut containing): (Vec<&str>, Vec<&str>) = (Vec::new(), Vec::new());
    for document in documents {
        let slug = document.slug();
        if slug == missing {
            continue;
        }
        let candidate_tail = {
            let tail = tail_of(slug);
            if tail.is_empty() {
                slug
            } else {
                tail
            }
        }
        .to_lowercase();
        let lower_slug = slug.to_lowercase();
        if candidate_tail == lower_tail {
            same_tail.push(slug);
        } else if candidate_tail.contains(&lower_tail)
            || lower_tail.contains(&candidate_tail)
            || lower_slug.contains(&lower_missing)
        {
            containing.push(slug);
        }
    }
    same_tail
        .into_iter()
        .chain(containing)
        .take(limit)
        .map(str::to_string)
        .collect()
}
