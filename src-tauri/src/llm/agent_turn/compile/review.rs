//! The correction a Compile turn makes when the model stops early: it read a source and wrote
//! prose instead of proposing, or left a page it must revise unread. At most twice a turn.

use std::sync::LazyLock;

use regex::Regex;

use super::super::ordered_json::{self, Json};
use super::super::provider::{
    NormalizedResponse, Review, ToolResultPayload, TurnAssembly, WireExchange,
};
use super::tools::{PROPOSE_WIKI_PAGE, READ_SOURCE_TEXT, READ_WIKI_PAGE};
use super::wiki_reader::is_page_path;

const NUDGE_CAP: usize = 2;

/// Pages the brief names, which the model must read before it answers in prose.
static NAMED_PAGES: LazyLock<Regex> = LazyLock::new(|| {
    #[expect(
        clippy::expect_used,
        reason = "the pattern is constant, and the tests compile it"
    )]
    Regex::new(r"(?-u:\b)wiki/[a-z0-9]+(?:-[a-z0-9]+)*\.md(?-u:\b)").expect("a constant pattern")
});

/// Where the last read of one page stopped.
struct PageState {
    path: String,
    complete: bool,
    has_next: bool,
    is_error: bool,
}

/// What the turn's tool results come to so far.
#[derive(Default)]
struct Progress {
    sources_read: Vec<String>,
    pages: Vec<PageState>,
    /// The last word on each proposed page: ready, or refused or read again since.
    proposals: Vec<(String, bool)>,
}

impl Progress {
    /// O(tool results): each one is parsed once.
    fn of(exchanges: &[WireExchange]) -> Progress {
        let mut progress = Progress::default();
        for result in exchanges.iter().flat_map(|one| &one.tool_results) {
            progress.note(result);
        }
        progress
    }

    fn note(&mut self, result: &ToolResultPayload) {
        let Some(reply) = ordered_json::parse(&result.content) else {
            return;
        };
        let Some(path) = reply.get("path").and_then(Json::as_str) else {
            return;
        };
        let says = |key| reply.get(key) == Some(&Json::Bool(true));
        if result.name == READ_SOURCE_TEXT {
            if !result.is_error && says("readable") && !self.sources_read.iter().any(|p| p == path)
            {
                self.sources_read.push(path.to_string());
            }
            return;
        }
        if !is_page_path(path) {
            return;
        }
        let known = self.proposals.iter_mut().find(|(known, _)| known == path);
        if result.name == PROPOSE_WIKI_PAGE {
            match known {
                Some((_, ready)) => *ready = !result.is_error,
                None => self.proposals.push((path.to_string(), !result.is_error)),
            }
        } else if result.name == READ_WIKI_PAGE {
            // Reading a page again makes the proposal for it stale.
            if let Some((_, ready)) = known {
                *ready = false;
            }
            let state = PageState {
                path: path.to_string(),
                complete: says("complete") && !result.is_error,
                has_next: matches!(reply.get("nextCursor"), Some(Json::Number(_))),
                is_error: result.is_error,
            };
            match self.pages.iter_mut().find(|known| known.path == path) {
                Some(known) => *known = state,
                None => self.pages.push(state),
            }
        }
    }
}

fn quoted<'a>(paths: impl IntoIterator<Item = &'a str>) -> String {
    paths
        .into_iter()
        .map(|path| format!("`{path}`"))
        .collect::<Vec<_>>()
        .join(", ")
}

fn retry(expected_tool: &str, message: String) -> Review {
    Review::Retry {
        expected_tool: expected_tool.to_string(),
        message,
    }
}

pub(super) fn review(turn: &TurnAssembly<'_>, response: &NormalizedResponse) -> Review {
    let nudges = turn
        .exchanges
        .iter()
        .filter(|exchange| exchange.retry.is_some())
        .count();
    if !response.tool_calls.is_empty() || turn.tools.is_empty() || nudges >= NUDGE_CAP {
        return Review::Accept;
    }
    let progress = Progress::of(turn.exchanges);
    if progress.proposals.iter().any(|(_, ready)| *ready) {
        return Review::Accept;
    }
    let unfinished: Vec<&str> = progress
        .pages
        .iter()
        .filter(|page| !page.is_error && !page.complete && page.has_next)
        .map(|page| page.path.as_str())
        .collect();
    if !unfinished.is_empty() {
        return retry(
            READ_WIKI_PAGE,
            format!(
                "Continue reading {} with the exact `nextCursor` from the last result. Do not propose or answer in prose until the complete current page has been returned.",
                quoted(unfinished)
            ),
        );
    }
    let mut unread: Vec<&str> = Vec::new();
    for named in NAMED_PAGES.find_iter(turn.user_text).map(|at| at.as_str()) {
        let is_read = progress
            .pages
            .iter()
            .any(|page| page.path == named && page.complete);
        if !is_read && !unread.contains(&named) {
            unread.push(named);
        }
    }
    if !unread.is_empty() {
        return retry(
            READ_WIKI_PAGE,
            format!(
                "Read the existing page {} through `{READ_WIKI_PAGE}` before proposing a replacement. Follow every cursor and echo the final receipt; do not answer in prose.",
                quoted(unread)
            ),
        );
    }
    if progress.sources_read.is_empty() {
        return Review::Accept;
    }
    retry(
        PROPOSE_WIKI_PAGE,
        format!(
            "You already have the text of {}. Call {PROPOSE_WIKI_PAGE} now, once per file, with the fields for the page. Do not answer in prose and do not describe what you would write: nothing reaches the person until that tool is called.",
            quoted(progress.sources_read.iter().map(String::as_str))
        ),
    )
}
