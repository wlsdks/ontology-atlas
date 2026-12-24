//! The documents a check leaves out: the ones whose `uid` does not tell them apart from the rest.
//! The MCP program refuses a whole folder that holds one, and rightly, since it writes; a check
//! only reads. So it is run on a private copy without those documents, and its answer names each.

use super::rpc::InputNamespace;
use super::scope::collect_markdown;
use crate::vault::read::read_text_without_links;
use confined_files::VaultRoot;
use ontology_graph::{IdentityFault, compile};
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use vault_document::{DocumentCache, LoadedDocument, LoadedVault};

/// One document left out, and the first fault it was left out for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(super) struct LeftOut {
    pub slug: String,
    pub reason: &'static str,
}

/// The folder the reader is started on: the vault itself, or the copy without what was left out.
pub(super) struct CheckedVault<'a> {
    vault: &'a Path,
    copy: Option<ReadableCopy>,
    left_out: Vec<LeftOut>,
    documents: Vec<LoadedDocument>,
}

impl<'a> CheckedVault<'a> {
    pub(super) fn of(vault: &'a Path) -> Result<Self, String> {
        let (documents, left_out) = without_identity(vault)?;
        let copy = if left_out.is_empty() {
            None
        } else {
            Some(ReadableCopy::without(vault, &left_out)?)
        };
        Ok(Self {
            vault,
            copy,
            left_out,
            documents,
        })
    }

    pub(super) fn folder(&self) -> &Path {
        self.copy
            .as_ref()
            .map_or(self.vault, |copy| copy.0.path.as_path())
    }

    pub(super) fn left_out(&self) -> &[LeftOut] {
        &self.left_out
    }

    /// The document `slug` names among those checked, as its own file has it.
    pub(super) fn document(&self, slug: &str) -> Option<&LoadedDocument> {
        self.documents.iter().find(|read| read.slug() == slug)
    }
}

/// The documents to check, and every one the compile would refuse the folder for, by slug. Leaving one out can only bring
/// up a fault it hid, so the rest is judged again until none is left; each round drops a document.
fn without_identity(vault: &Path) -> Result<(Vec<LoadedDocument>, Vec<LeftOut>), String> {
    let root = VaultRoot::open(vault).map_err(|_| "vault_unavailable")?;
    let loaded =
        LoadedVault::load(&root, &DocumentCache::new()).map_err(|_| "vault_unavailable")?;
    let mut documents = loaded.documents().to_vec();
    let mut left_out: BTreeMap<String, &'static str> = BTreeMap::new();
    while let Err(error) = compile(&documents) {
        for fault in error.faults() {
            for slug in in_fault(fault) {
                left_out.entry(slug.clone()).or_insert_with(|| fault.code());
            }
        }
        let before = documents.len();
        documents.retain(|document| !left_out.contains_key(document.slug()));
        if documents.len() == before {
            return Err("reader_refused".into());
        }
    }
    let left_out = left_out
        .into_iter()
        .map(|(slug, reason)| LeftOut { slug, reason })
        .collect();
    Ok((documents, left_out))
}

/// The documents a fault is in. Two that share a `uid` both are: nothing says which one it names.
fn in_fault(fault: &IdentityFault) -> &[String] {
    match fault {
        IdentityFault::MissingUid { slug }
        | IdentityFault::InvalidUid { slug }
        | IdentityFault::InvalidMergedUids { slug }
        | IdentityFault::InvalidMergedUid { slug } => std::slice::from_ref(slug),
        IdentityFault::DuplicateUid { slugs }
        | IdentityFault::DuplicateMergedUid { slugs }
        | IdentityFault::PrimaryMergedUidCollision {
            merged_slugs: slugs,
        } => slugs,
    }
}

/// The vault's Markdown in a folder of this process alone, removed when the check ends.
struct ReadableCopy(InputNamespace);

impl ReadableCopy {
    fn without(vault: &Path, left_out: &[LeftOut]) -> Result<Self, String> {
        let copy = Self(InputNamespace::new()?);
        let mut files = Vec::new();
        collect_markdown(vault, vault, 0, &mut files)?;
        for file in files {
            if left_out
                .iter()
                .any(|document| Path::new(&format!("{}.md", document.slug)) == file)
            {
                continue;
            }
            copy.put(&file, &read_text_without_links(vault, &file)?)?;
        }
        Ok(copy)
    }

    fn put(&self, file: &PathBuf, text: &str) -> Result<(), String> {
        let at = self.0.path.join(file);
        if let Some(folder) = at.parent() {
            fs::create_dir_all(folder).map_err(|_| "reader_unavailable")?;
        }
        let mut copied = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(at)
            .map_err(|_| "reader_unavailable")?;
        copied
            .write_all(text.as_bytes())
            .map_err(|_| "reader_unavailable".into())
    }
}

impl Drop for ReadableCopy {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0.path);
    }
}
