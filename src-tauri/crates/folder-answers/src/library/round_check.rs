//! A round's own look at the wiki: whether the pages it watches still match their sources, from
//! hashes taken for this pass.

use std::collections::HashSet;
use std::sync::Arc;

use answer_format::utf16;
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

use super::ANSWERS;
use super::changes::count;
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
    /// Sources no page cites. Reported, never acted on by a round.
    pub not_compiled: u32,
}

/// Is `path` the folder or inside it? `wiki/releases` never holds `wiki/releases-old`.
fn is_under(path: &str, folder: &str) -> bool {
    let folder = folder.trim_end_matches('/');
    path.strip_prefix(folder)
        .is_some_and(|rest| folder.is_empty() || rest.is_empty() || rest.starts_with('/'))
}

/// O(sources + pages and what they cite). A page in a chosen folder is judged by every source it
/// cites; any other page only by the sources the round watches.
pub(super) fn round_check(
    sources: &[Arc<LibrarySource>],
    pages: &[LibraryPage],
    scope: &RoundScope,
) -> RoundCheck {
    let from_service: HashSet<&str> = scope.from_service.iter().map(String::as_str).collect();
    let is_inside = |path: &str| {
        scope.paths.is_empty() || scope.paths.iter().any(|folder| is_under(path, folder))
    };
    let is_judging = |path: &str| !(scope.own_documents_only && from_service.contains(path));
    let mut stale_pages = HashSet::new();
    let mut stale_sources = Vec::new();
    for source in sources.iter().filter(|source| is_judging(&source.path)) {
        let watches_source = is_inside(&source.path);
        let mut stale = source
            .review_pages
            .iter()
            .filter(|slug| watches_source || is_inside(slug))
            .peekable();
        if stale.peek().is_some() {
            stale_sources.push(Arc::clone(&source.path));
            stale_pages.extend(stale.cloned());
        }
    }
    // A saved answer is reviewed on its own, so no round judges one.
    let judged = pages.iter().filter(|page| {
        let mut cited = page.source_paths.iter().filter(|path| is_judging(path));
        let counts = if is_inside(&page.slug) {
            !scope.own_documents_only || cited.next().is_some()
        } else {
            cited.any(|path| is_inside(path))
        };
        counts && !page.is_furniture && !page.slug.starts_with(ANSWERS)
    });
    let not_compiled = sources
        .iter()
        .filter(|source| source.state == SourceCompileState::NotCompiled && !source.is_blank);
    RoundCheck {
        checked: count(judged.count()),
        stale_pages: in_order(stale_pages),
        stale_sources: in_order(stale_sources),
        not_compiled: count(not_compiled.count()),
    }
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
