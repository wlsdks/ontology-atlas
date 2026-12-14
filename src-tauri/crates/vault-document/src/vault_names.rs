//! The vault's names as one owned index, made once per read of the vault so a session can keep it
//! between calls: which document a typed name or a reference means, and which documents claim one
//! `slug:` or identity twice.

use std::borrow::Cow;
use std::sync::OnceLock;

use confined_files::VaultRoot;

use crate::loaded_document::LoadedDocument;
use crate::reference_index::{Names, ReferenceIndex};
use crate::slug_resolution::AmbiguousName;
use crate::vault_issues::{DuplicateClaims, VaultIssues};

/// The names of one read of the vault. Every method takes the documents it was made from.
#[derive(Debug)]
pub struct VaultNames {
    /// Each document's names, copied so the index outlives the reads, answering with its place.
    index: ReferenceIndex<'static, usize>,
    documents: usize,
    /// Made by the first question that needs them.
    duplicates: OnceLock<DuplicateClaims>,
}

impl VaultNames {
    pub fn new(documents: &[LoadedDocument]) -> Self {
        let index =
            ReferenceIndex::of_names(documents.iter().enumerate().map(|(place, document)| {
                Names {
                    slug: Cow::Owned(document.slug().to_string()),
                    declared: document
                        .frontmatter()
                        .text("slug")
                        .map(|declared| Cow::Owned(declared.to_string())),
                    target: place,
                }
            }));
        Self {
            index,
            documents: documents.len(),
            duplicates: OnceLock::new(),
        }
    }

    pub(crate) fn index(&self, documents: &[LoadedDocument]) -> &ReferenceIndex<'static, usize> {
        debug_assert_eq!(
            documents.len(),
            self.documents,
            "the reads the names were made from"
        );
        &self.index
    }

    /// [`ReferenceIndex::resolve_typed`] over these names.
    pub fn resolve_typed(
        &self,
        root: &VaultRoot,
        documents: &[LoadedDocument],
        name: &str,
    ) -> Result<Option<String>, AmbiguousName> {
        self.index(documents).resolve_typed_as(root, name, |place| {
            documents.get(place).map_or("", LoadedDocument::slug)
        })
    }

    /// [`VaultIssues::about`] the documents of `slugs`.
    pub fn issues_about(&self, documents: &[LoadedDocument], slugs: &[&str]) -> VaultIssues {
        let duplicates = self
            .duplicates
            .get_or_init(|| DuplicateClaims::of(documents));
        VaultIssues::about(documents, self.index(documents), slugs, duplicates)
    }
}
