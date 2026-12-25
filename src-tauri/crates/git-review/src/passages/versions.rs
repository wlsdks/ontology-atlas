//! The two texts of each changed document, read in one batch however many documents there are.

use std::path::Path;

use hardened_git::{BlobAt, CommitId, RepoPath};

use super::super::document::withheld::is_secret_name;
use super::super::runner::hardened_repository;
use atlas_contract::coded_error::coded;

/// A longer version is named and not compared: 512 KB of English is some 80,000 words.
pub(crate) const MAX_DOCUMENT_BYTES: u64 = 512 * 1024;
/// What one read may hold of all versions together, under `hardened-git`'s 64 MiB for a batch.
pub(super) const MAX_READ_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Text {
    Read(String),
    /// Its name, before or after a rename, says it holds a secret; it was not read.
    SecretName,
    /// No Markdown document: another kind of file, a link, or a folder with its own repository.
    NotDocument,
    /// Past [`MAX_DOCUMENT_BYTES`], or past what one read may hold.
    TooLarge,
    /// Not UTF-8, refused by the disk, or not on this computer (a partial clone).
    Unreadable,
}

impl Text {
    pub(super) fn from_bytes(bytes: Vec<u8>) -> Self {
        String::from_utf8(bytes).map_or(Self::Unreadable, Self::Read)
    }

    pub(crate) fn as_read(&self) -> Option<&str> {
        match self {
            Self::Read(text) => Some(text),
            _ => None,
        }
    }
}

pub(crate) fn is_document(path: &str) -> bool {
    Path::new(path)
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("md"))
}

/// One path at one commit. `is_withheld` when that commit's change says so; a secret name needs no
/// word from its caller.
pub(crate) struct Wanted<'a> {
    pub(crate) commit: &'a str,
    pub(crate) path: &'a str,
    pub(crate) is_withheld: bool,
}

/// Each path as it is at its commit, in the order asked, a withheld one unread. Two Git runs for
/// any number of them.
pub(crate) fn texts_at(repo_root: &Path, wanted: &[Wanted<'_>]) -> Result<Vec<Text>, String> {
    let failed = |error| coded("git-command-failed", error);
    let mut texts = vec![Text::NotDocument; wanted.len()];
    let (mut asked, mut blobs) = (Vec::new(), Vec::new());
    for (at, wanted) in wanted.iter().enumerate() {
        let (commit, path) = (wanted.commit, wanted.path);
        let is_secret = wanted.is_withheld || is_secret_name(path);
        if let Some(slot) = texts.get_mut(at).filter(|_| is_secret) {
            *slot = Text::SecretName;
        }
        if is_secret || !is_document(path) {
            continue;
        }
        if let Some(slot) = texts.get_mut(at) {
            *slot = Text::Unreadable;
        }
        let place = CommitId::new(commit).zip(RepoPath::from_parts(path.split('/')));
        if let Some((commit, path)) = place {
            asked.push(at);
            blobs.push(BlobAt { commit, path });
        }
    }

    let repository = hardened_repository(repo_root);
    let sizes = repository.blob_sizes(&blobs).map_err(failed)?;
    let mut held = 0;
    let (mut readable, mut readable_blobs) = (Vec::new(), Vec::new());
    for ((at, blob), size) in asked.into_iter().zip(blobs).zip(sizes) {
        let Some(size) = size else {
            continue;
        };
        if size <= MAX_DOCUMENT_BYTES && held + size <= MAX_READ_BYTES {
            held += size;
            readable.push(at);
            readable_blobs.push(blob);
        } else if let Some(slot) = texts.get_mut(at) {
            *slot = Text::TooLarge;
        }
    }
    let contents = repository.blobs(&readable_blobs).map_err(failed)?;
    for (at, content) in readable.into_iter().zip(contents) {
        if let (Some(slot), Some(bytes)) = (texts.get_mut(at), content) {
            *slot = Text::from_bytes(bytes);
        }
    }
    Ok(texts)
}
