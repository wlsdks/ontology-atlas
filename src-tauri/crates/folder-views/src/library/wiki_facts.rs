//! What the folder's last wiki check and its citations say about each page.

use std::collections::HashMap;
use std::collections::hash_map::Entry;

use super::composed;

pub(super) const WIKI: &str = "wiki/";
/// Saved answers are reviewed through their own flow, never as out of date.
pub(super) const ANSWERS: &str = "wiki/answers/";

/// What an agent's check says of the pages it names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgentFinding {
    Disagreement,
    Superseded,
    MissingLink,
}

/// Everything the last check says of one page.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct AgentFindings {
    pub disagreement: bool,
    pub superseded: bool,
    pub missing_link: bool,
}

/// The findings of one check by page slug. O(pages named).
pub fn agent_findings<'a, Text: AsRef<str> + 'a>(
    findings: impl IntoIterator<Item = (AgentFinding, &'a [Text])>,
) -> HashMap<String, AgentFindings> {
    let mut by_page: HashMap<String, AgentFindings> = HashMap::new();
    for (finding, pages) in findings {
        for page in pages {
            let page = composed(page.as_ref());
            let slug = if page.starts_with(WIKI) {
                page.into_owned()
            } else {
                format!("{WIKI}{page}")
            };
            let found = by_page.entry(slug).or_default();
            match finding {
                AgentFinding::Disagreement => found.disagreement = true,
                AgentFinding::Superseded => found.superseded = true,
                AgentFinding::MissingLink => found.missing_link = true,
            }
        }
    }
    by_page
}

/// A page that cites a source.
#[derive(Debug, Clone, Copy)]
pub struct WriteUpLink<'a> {
    pub slug: &'a str,
    /// The source is not the one the page was written from, as far as its record tells.
    pub is_behind: bool,
    /// The page recorded no hash of the source.
    pub is_unhashed: bool,
}

/// Why a page may be out of date.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceDoubt {
    /// The hash it recorded is not its source's.
    Stale,
    /// It recorded no hash, so nobody can tell.
    Unhashed,
}

/// Each page's doubt, a known difference before an unknown one. O(citations).
pub fn source_doubts<'a>(
    links: impl IntoIterator<Item = WriteUpLink<'a>>,
) -> HashMap<&'a str, SourceDoubt> {
    let mut doubts = HashMap::new();
    for link in links {
        if !link.is_behind || link.slug.starts_with(ANSWERS) {
            continue;
        }
        match (link.is_unhashed, doubts.entry(link.slug)) {
            (false, entry) => {
                entry.insert_entry(SourceDoubt::Stale);
            }
            (true, Entry::Vacant(entry)) => {
                entry.insert(SourceDoubt::Unhashed);
            }
            (true, Entry::Occupied(_)) => {}
        }
    }
    doubts
}
