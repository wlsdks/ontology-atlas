//! How the body and the members of a summary node changed over its history in Git: for each
//! revision of its file, when it was authored, and what its body and its containment list were.
//! Only those two things are kept, each as a SHA-256, so two clocks can be told apart: the day the
//! description was last written and the day its membership last changed.

use std::cmp::Ordering;
use std::collections::HashMap;

use hardened_git::{BlobAt, RepoPath, Repository};
use sha2::{Digest, Sha256};
use vault_document::frontmatter::Frontmatter;

/// The keys through which a parent holds what is below it.
pub const CONTAINMENT_KEYS: [&str; 4] = ["contains", "capabilities", "elements", "domains"];

/// Most revisions read for one node; the oldest are dropped.
pub const MAX_REVISIONS: usize = 40;

/// A revision past this size leaves its node unread; the page's own read stopped at it.
pub const MAX_REVISION_BYTES: usize = 2 * 1024 * 1024;

/// A revision listing more members leaves its node unread; this repository's largest summary
/// lists 27.
pub const MAX_REVISION_MEMBERS: usize = 10_000;

/// One revision of a node's file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Revision {
    /// The author time as Git wrote it (`%aI`).
    pub changed_at: String,
    pub body: [u8; 32],
    /// The members, each once and sorted, hashed: two lists with the same members are the same
    /// membership.
    pub membership: [u8; 32],
}

fn compared(left: &str, right: &str) -> Ordering {
    #[cfg(test)]
    tests::COMPARISONS.with(|count| count.set(count.get() + 1));
    left.cmp(right)
}

/// `members` each once, sorted, in O(n log n) comparisons.
fn each_once(mut members: Vec<String>) -> Vec<String> {
    members.sort_unstable_by(|left, right| compared(left, right));
    members.dedup_by(|later, earlier| compared(later, earlier) == Ordering::Equal);
    members
}

/// The slugs a node holds under the containment keys, each once, sorted.
pub fn contained_slugs(frontmatter: &Frontmatter) -> Vec<String> {
    let mut slugs: Vec<String> = Vec::new();
    for key in CONTAINMENT_KEYS {
        for reference in frontmatter.list(key).unwrap_or_default() {
            let reference = answer_format::whitespace::trim(reference);
            if !reference.is_empty() {
                slugs.push(reference.to_string());
            }
        }
    }
    each_once(slugs)
}

/// One SHA-256 for a membership; each member's length goes first, so no two lists share a hash.
pub(crate) fn membership_hash(members: &[String]) -> [u8; 32] {
    let mut hash = Sha256::new();
    for member in members {
        hash.update(
            u64::try_from(member.len())
                .unwrap_or(u64::MAX)
                .to_le_bytes(),
        );
        hash.update(member.as_bytes());
    }
    hash.finalize().into()
}

/// A past revision split by lines and without a YAML parser: an old revision may predate the
/// schema, and a strict parse would take the whole advisory down. The frontmatter is what lies
/// between the opening `---` line and the next line that starts with `---`.
fn split_revision(text: &str) -> (&str, &str) {
    let Some(rest) = text
        .strip_prefix("---\r\n")
        .or_else(|| text.strip_prefix("---\n"))
    else {
        return ("", text);
    };
    let mut at = 0;
    while at < rest.len() {
        let here = rest.get(at..).unwrap_or_default();
        let closing_width = if here.starts_with("\r\n---") {
            Some("\r\n---".len())
        } else if here.starts_with("\n---") {
            Some("\n---".len())
        } else {
            None
        };
        if let Some(width) = closing_width {
            let after = here.get(width..).unwrap_or_default();
            let body = after
                .strip_prefix("\r\n")
                .or_else(|| after.strip_prefix('\n'))
                .unwrap_or(after);
            return (rest.get(..at).unwrap_or_default(), body);
        }
        at += here.chars().next().map_or(1, char::len_utf8);
    }
    ("", text)
}

fn is_line_break(character: char) -> bool {
    matches!(character, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

/// The members of the first line that reads `key: [a, b]`, with one quote taken off either end of
/// each. A list written one entry to a line is not read.
fn inline_members(frontmatter: &str, key: &str) -> Vec<String> {
    let marker = format!("{key}:");
    for line in frontmatter.split(is_line_break) {
        let Some(rest) = line.strip_prefix(marker.as_str()) else {
            continue;
        };
        let Some(list) = rest.trim_start_matches([' ', '\t']).strip_prefix('[') else {
            continue;
        };
        let Some((inside, _)) = list.split_once(']') else {
            continue;
        };
        return inside
            .split(',')
            .map(|item| {
                let item = answer_format::whitespace::trim(item);
                let item = item.strip_prefix(['"', '\'']).unwrap_or(item);
                item.strip_suffix(['"', '\'']).unwrap_or(item).to_string()
            })
            .filter(|item| !item.is_empty())
            .collect();
    }
    Vec::new()
}

/// The revision `text` is, or `None` when it lists more than [`MAX_REVISION_MEMBERS`] members.
fn revision_of(changed_at: String, text: &str) -> Option<Revision> {
    let (frontmatter, body) = split_revision(text);
    let mut members: Vec<String> = Vec::new();
    for key in CONTAINMENT_KEYS {
        for member in inline_members(frontmatter, key) {
            let member = answer_format::whitespace::trim(&member);
            if !member.is_empty() {
                members.push(member.to_string());
            }
        }
        if members.len() > MAX_REVISION_MEMBERS {
            return None;
        }
    }
    Some(Revision {
        changed_at,
        body: Sha256::digest(body.as_bytes()).into(),
        membership: membership_hash(&each_once(members)),
    })
}

/// The revisions of one file, newest first, from its commits and the blob each holds; `None` when
/// one is past a bound, so the node is unread rather than judged on part of its history.
fn revisions_of(
    commits: Vec<(hardened_git::CommitId, String)>,
    blobs: Vec<Option<Vec<u8>>>,
) -> Option<Vec<Revision>> {
    let mut revisions = Vec::with_capacity(commits.len());
    for ((_, changed_at), blob) in commits.into_iter().zip(blobs) {
        let Some(bytes) = blob else {
            continue;
        };
        if bytes.len() > MAX_REVISION_BYTES {
            return None;
        }
        revisions.push(revision_of(changed_at, &String::from_utf8_lossy(&bytes))?);
    }
    Some(revisions)
}

/// What the history said about a set of nodes, and whether it was asked about every one of them.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct NodeRevisions {
    /// The revisions of each node's file, newest first, for the nodes whose file has a history.
    /// A node with none is absent, never guessed.
    pub by_slug: HashMap<String, Vec<Revision>>,
    /// How many nodes were not read (a run that failed, or a revision past a bound): their absence
    /// says nothing, where the absence of a node read says it has no history.
    pub unread: usize,
    /// Those nodes by slug, in the order asked, for a screen that names each one; no answer an
    /// agent reads carries it.
    pub unread_slugs: Vec<String>,
}

impl NodeRevisions {
    /// Whether every node was read, which is the only answer worth keeping for the next call.
    pub fn is_complete(&self) -> bool {
        self.unread == 0
    }

    /// About the bytes this answer holds: per node its slug and list, per revision two hashes and
    /// its time, whatever the size of its file.
    pub fn held_bytes(&self) -> usize {
        let read: usize = self
            .by_slug
            .iter()
            .map(|(slug, revisions)| {
                size_of::<(String, Vec<Revision>)>()
                    + slug.len()
                    + revisions
                        .iter()
                        .map(|revision| size_of::<Revision>() + revision.changed_at.len())
                        .sum::<usize>()
            })
            .sum();
        let unread: usize = self
            .unread_slugs
            .iter()
            .map(|slug| size_of::<String>() + slug.len())
            .sum();
        read + unread
    }

    fn not_read(&mut self, slug: &str) {
        self.unread += 1;
        self.unread_slugs.push(slug.to_string());
    }
}

/// The revisions of each node's file for the nodes of `slugs`. `vault_scope` is where the vault
/// lies below the top of `repository`.
pub fn node_revisions(
    repository: &Repository,
    vault_scope: &RepoPath,
    slugs: &[&str],
) -> NodeRevisions {
    let mut found = NodeRevisions::default();
    for slug in slugs {
        let Some(file) = RepoPath::new(&format!("{slug}.md")) else {
            continue;
        };
        let path = vault_scope.join(&file);
        let Ok(commits) = repository.file_commits(&path, MAX_REVISIONS) else {
            found.not_read(slug);
            continue;
        };
        let requests: Vec<BlobAt> = commits
            .iter()
            .map(|(commit, _)| BlobAt {
                commit: commit.clone(),
                path: path.clone(),
            })
            .collect();
        let Ok(blobs) = repository.blobs(&requests) else {
            found.not_read(slug);
            continue;
        };
        let Some(revisions) = revisions_of(commits, blobs) else {
            found.not_read(slug);
            continue;
        };
        if !revisions.is_empty() {
            found.by_slug.insert((*slug).to_string(), revisions);
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use super::*;

    thread_local! {
        /// Member comparisons made on this thread.
        pub(super) static COMPARISONS: Cell<usize> = const { Cell::new(0) };
    }

    fn comparisons_in(work: impl FnOnce()) -> usize {
        COMPARISONS.with(|count| count.set(0));
        work();
        COMPARISONS.with(Cell::get)
    }

    fn revision(text: &str) -> Revision {
        revision_of("t".into(), text).expect("within the bounds")
    }

    fn members_hash(members: &[&str]) -> [u8; 32] {
        let members: Vec<String> = members.iter().map(ToString::to_string).collect();
        membership_hash(&members)
    }

    #[test]
    fn a_revision_keeps_the_body_and_the_sorted_inline_members() {
        let first = revision("---\nkind: domain\ncapabilities: [b, 'a']\n---\nBody\n");
        let crlf = revision("---\r\nkind: domain\r\ncapabilities: [a, \"b\"]\r\n---\r\nBody\n");
        assert_eq!(first.membership, members_hash(&["a", "b"]));
        assert_eq!(first, crlf);
        let rewritten = revision("---\nkind: domain\ncapabilities: [a, b]\n---\nOther\n");
        assert_ne!(first.body, rewritten.body);
        assert_eq!(first.membership, rewritten.membership);
        assert_ne!(members_hash(&["ab"]), members_hash(&["a", "b"]));
    }

    /// A crafted list of n members cost n^2 / 2 comparisons, three seconds a revision at 80,000;
    /// sorting first costs n log n, and a list past the bound is not sorted at all.
    #[test]
    fn members_are_kept_once_in_n_log_n_comparisons_and_a_list_past_the_bound_is_refused() {
        let distinct = MAX_REVISION_MEMBERS / 2;
        let written: Vec<String> = (0..distinct)
            .rev()
            .chain((0..distinct).rev())
            .map(|index| format!("capabilities/m{index:05}"))
            .collect();
        let total = written.len();
        let bound = 3 * total * usize::try_from(usize::BITS - total.leading_zeros()).unwrap();
        let text = format!("---\ncontains: [{}]\n---\nBody\n", written.join(", "));
        let mut read = None;
        let comparisons = comparisons_in(|| read = revision_of("t".into(), &text));
        assert!(
            comparisons <= bound,
            "{comparisons} comparisons for {total} members"
        );
        let once: Vec<String> = (0..distinct)
            .map(|index| format!("capabilities/m{index:05}"))
            .collect();
        assert_eq!(
            read.expect("at the bound").membership,
            membership_hash(&once)
        );

        let frontmatter = vault_document::Document::from_text(&text).into_frontmatter();
        let mut slugs = Vec::new();
        let comparisons = comparisons_in(|| slugs = contained_slugs(&frontmatter));
        assert!(
            comparisons <= bound,
            "{comparisons} comparisons for {total} slugs"
        );
        assert_eq!(slugs, once);

        let past = format!(
            "---\ncontains: [{}, one-more]\n---\nBody\n",
            written.join(", ")
        );
        assert_eq!(revision_of("t".into(), &past), None);
    }

    #[test]
    fn a_block_list_is_not_read_as_members_and_a_file_without_frontmatter_is_all_body() {
        let block = revision("---\ncapabilities:\n  - a\n---\nBody\n");
        assert_eq!(block.membership, members_hash(&[]));
        let plain = revision("Just text\n");
        assert_eq!(
            plain.body.as_slice(),
            Sha256::digest(b"Just text\n").as_slice()
        );
    }
}
