//! A round's own look at the wiki: whether the pages it watches still match their sources and their
//! contract, from hashes taken for this pass and page texts read for it.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use answer_format::utf16;
use confined_files::VaultRoot;
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;
use wiki_pages::PageFacts;

use super::changes::count;
use super::page_checks::read_text;
use super::pages::LibraryPage;
use super::sources::{LibrarySource, SourceCompileState};

/// What a round watches.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RoundScope {
    /// Folders; none is the whole folder. A page counts when it or a source it cites is under one.
    pub paths: Vec<String>,
    /// Only sources no service wrote.
    pub own_documents_only: bool,
    /// The sources that carry a `source_url`.
    pub from_service: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct RoundCheck {
    /// Pages the round judged.
    pub checked: u32,
    pub stale_pages: Vec<Arc<str>>,
    /// The sources behind those pages, which a new draft is written from.
    pub stale_sources: Vec<Arc<str>>,
    /// The pages that do not keep the contract.
    pub off_template: Vec<Arc<str>>,
    /// Sources no page cites. Reported, never acted on by a round.
    pub not_compiled: u32,
}

/// Is `path` the folder or inside it? `wiki/releases` never holds `wiki/releases-old`.
fn is_under(path: &str, folder: &str) -> bool {
    let folder = folder.trim_end_matches('/');
    path.strip_prefix(folder)
        .is_some_and(|rest| folder.is_empty() || rest.is_empty() || rest.starts_with('/'))
}

/// The pages whose texts a round still has to read, taken so the Library need not be held for it.
#[derive(Debug)]
pub(super) struct PagesToRead {
    root: PathBuf,
    slugs: Vec<Arc<str>>,
    known: HashSet<String>,
}

impl PagesToRead {
    /// The pages that do not keep the contract. Reads every one of them.
    pub fn off_template(&self) -> Vec<Arc<str>> {
        let Ok(root) = VaultRoot::open(&self.root) else {
            return Vec::new();
        };
        let is_off = |slug: &&Arc<str>| {
            read_text(&root, slug).is_some_and(|text| {
                !PageFacts::read(&text)
                    .problems(Some(&self.known), None)
                    .is_empty()
            })
        };
        in_order(self.slugs.iter().filter(is_off).cloned())
    }
}

/// The check without `off_template`, which [`PagesToRead`] answers. O(sources + pages).
pub(super) fn round_check(
    root: &Path,
    sources: &[Arc<LibrarySource>],
    pages: &[LibraryPage],
    scope: &RoundScope,
) -> (RoundCheck, PagesToRead) {
    let from_service: HashSet<&str> = scope.from_service.iter().map(String::as_str).collect();
    let is_inside = |path: &str| scope.paths.iter().any(|folder| is_under(path, folder));
    let watched = sources.iter().filter(|source| {
        !(scope.own_documents_only && from_service.contains(&*source.path))
            && (scope.paths.is_empty() || is_inside(&source.path))
    });
    let mut pages_of_watched: HashSet<&str> = HashSet::new();
    let mut stale_pages = HashSet::new();
    let mut stale_sources = Vec::new();
    for source in watched {
        pages_of_watched.extend(source.review_pages.iter().map(|slug| &**slug));
        if source.state == SourceCompileState::Stale && !source.review_pages.is_empty() {
            stale_sources.push(Arc::clone(&source.path));
            stale_pages.extend(source.review_pages.iter().cloned());
        }
    }
    let watches_all = scope.paths.is_empty() && !scope.own_documents_only;
    let judged: Vec<&LibraryPage> = pages
        .iter()
        .filter(|page| !page.is_furniture)
        .filter(|page| {
            watches_all || pages_of_watched.contains(&*page.slug) || is_inside(&page.slug)
        })
        .collect();
    let known: HashSet<String> = sources
        .iter()
        .map(|source| source.path.to_string())
        .collect();
    let not_compiled = sources
        .iter()
        .filter(|source| source.state == SourceCompileState::NotCompiled && !source.is_blank);
    let check = RoundCheck {
        checked: count(judged.len()),
        stale_pages: in_order(stale_pages),
        stale_sources: in_order(stale_sources),
        off_template: Vec::new(),
        not_compiled: count(not_compiled.count()),
    };
    let to_read = PagesToRead {
        root: root.to_path_buf(),
        slugs: judged.iter().map(|page| Arc::clone(&page.slug)).collect(),
        known,
    };
    (check, to_read)
}

fn in_order(names: impl IntoIterator<Item = Arc<str>>) -> Vec<Arc<str>> {
    let mut names: Vec<_> = names.into_iter().collect();
    utf16::sort(&mut names);
    names
}

#[cfg(test)]
mod tests {
    use super::is_under;

    #[test]
    fn a_folder_holds_itself_and_what_is_inside_it() {
        assert!(is_under("wiki/releases", "wiki/releases/"));
        assert!(is_under("wiki/releases/one", "wiki/releases"));
        assert!(is_under("wiki/releases-old/one", ""));
        assert!(!is_under("wiki/releases-old/one", "wiki/releases"));
    }
}
