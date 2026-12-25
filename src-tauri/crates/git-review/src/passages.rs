//! How many words each commit changed in its documents, against its first parent.

use std::collections::BTreeSet;
use std::path::Path;

use vault_document::{Document, first_heading};

mod blocks;
mod document_change;
mod renames;
mod sequence;
pub(super) mod versions;
pub(super) mod words;

use document_change::changed_words;
use renames::renamed_pairs;
use versions::{Text, Wanted, is_document, texts_at};
use words::WordCounts;

#[cfg(test)]
mod tests;

/// One changed file with its two texts; `None` where it is not there.
#[derive(Default)]
pub(super) struct Versions {
    path: String,
    old: Option<Text>,
    new: Option<Text>,
}

/// Why a file's two texts are not compared.
enum NotCompared {
    NoDocument,
    /// A secret name, too large, or not readable.
    Unread,
}

/// A commit's files as [`log_records`] lists them, status and path.
pub(super) struct CommitEntries<'a> {
    pub(super) hash: &'a str,
    pub(super) first_parent: Option<&'a str>,
    pub(super) entries: Vec<(char, &'a str)>,
    /// Names whose text this commit's change withholds.
    pub(super) withheld: &'a BTreeSet<String>,
}

/// The files of each commit with both texts, all read in one batch, the withheld ones unread.
pub(super) fn commit_versions(
    repo_root: &Path,
    commits: &[CommitEntries<'_>],
) -> Result<Vec<Vec<Versions>>, String> {
    let mut wanted = Vec::new();
    for commit in commits {
        for &(status, path) in &commit.entries {
            let at = |commit_id| Wanted {
                commit: commit_id,
                path,
                is_withheld: commit.withheld.contains(path),
            };
            if let Some(parent) = commit.first_parent.filter(|_| status != 'A') {
                wanted.push(at(parent));
            }
            if status != 'D' {
                wanted.push(at(commit.hash));
            }
        }
    }
    let mut texts = texts_at(repo_root, &wanted)?.into_iter();
    Ok(commits
        .iter()
        .map(|commit| {
            let mut versions = Vec::with_capacity(commit.entries.len());
            for &(status, path) in &commit.entries {
                let has_old = commit.first_parent.is_some() && status != 'A';
                versions.push(Versions {
                    path: path.to_string(),
                    old: has_old.then(|| texts.next()).flatten(),
                    new: (status != 'D').then(|| texts.next()).flatten(),
                });
            }
            joined_renames(versions)
        })
        .collect())
}

/// A document that went and the one it became, as one under its new name.
fn joined_renames(mut versions: Vec<Versions>) -> Vec<Versions> {
    let mut gone = Vec::new();
    let mut new = Vec::new();
    for (at, version) in versions.iter().enumerate() {
        match (&version.old, &version.new) {
            (Some(Text::Read(text)), None) => gone.push((at, text.as_str())),
            (None, Some(Text::Read(text))) => new.push((at, text.as_str())),
            _ => {}
        }
    }
    let pairs = renamed_pairs(&gone, &new);
    for &(gone_at, new_at) in &pairs {
        let Some(gone) = versions.get_mut(gone_at).map(std::mem::take) else {
            continue;
        };
        if let Some(renamed) = versions.get_mut(new_at) {
            renamed.old = gone.old;
        }
    }
    versions.retain(|version| !version.path.is_empty());
    versions
}

/// The words of one commit's documents, or `None` when one of them could not be compared: a bar
/// that leaves a document out would be read as a small change. A withheld file that is no document
/// has no words to leave out.
pub(super) fn words_of(versions: &[Versions]) -> Option<WordCounts> {
    let mut words = WordCounts::default();
    for version in versions {
        match version.compared() {
            Ok((old, new)) => words.add(changed_words(old, new)),
            Err(_) if !is_document(&version.path) => {}
            Err(NotCompared::NoDocument) => {}
            Err(NotCompared::Unread) => return None,
        }
    }
    Some(words)
}

impl Versions {
    /// Both texts, or why they are not compared.
    fn compared(&self) -> Result<(Option<&str>, Option<&str>), NotCompared> {
        let mut refused = None;
        for side in [&self.old, &self.new] {
            match side {
                None | Some(Text::Read(_)) => {}
                Some(Text::SecretName) => return Err(NotCompared::Unread),
                Some(Text::NotDocument) => refused = Some(NotCompared::NoDocument),
                Some(Text::TooLarge) => refused = Some(NotCompared::Unread),
                Some(Text::Unreadable) => refused = refused.or(Some(NotCompared::Unread)),
            }
        }
        match refused {
            Some(refused) => Err(refused),
            None => Ok((
                self.old.as_ref().and_then(Text::as_read),
                self.new.as_ref().and_then(Text::as_read),
            )),
        }
    }
}

pub(super) type DeclaredNames = (Option<String>, Option<String>, Option<String>);

/// `kind`, `slug` and title as `text` gives them.
pub(super) fn declared_names(text: &str) -> DeclaredNames {
    let document = Document::from_text(text);
    let declared = |key: &str| {
        document
            .frontmatter()
            .text(key)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
    };
    let title = declared("title").or_else(|| first_heading(&document.body()).map(str::to_string));
    (declared("kind"), declared("slug"), title)
}
