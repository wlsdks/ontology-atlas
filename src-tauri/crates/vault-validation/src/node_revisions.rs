//! How the body and the members of a summary node changed over its history in Git: for each
//! revision of its file, when it was authored, and what its body and its containment list were.
//! Only those two things are kept, each as a SHA-256, so two clocks can be told apart: the day the
//! description was last written and the day its membership last changed.

use std::borrow::Cow;
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

use hardened_git::{BlobAt, CommitId, RepoPath, Repository};
use sha2::{Digest, Sha256};
use vault_document::frontmatter::{Frontmatter, Margin};
use vault_document::{Document, RawShape};

const BYTE_ORDER_MARK: char = '\u{feff}';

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
    /// The author time as Git wrote it (`%aI`), or nothing where a shallow clone cuts the history:
    /// the file was already like this before, nobody here knows since when.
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

/// A past revision split by lines, for a file in which the vault reader finds no frontmatter: an
/// old revision may predate the schema. The frontmatter is what lies between the opening `---`
/// line and the next line that starts with `---`; `text` has LF line endings.
fn split_revision(text: &str) -> (&str, &str) {
    let Some(rest) = text.strip_prefix("---\n") else {
        return ("", text);
    };
    let Some(closing) = rest.find("\n---") else {
        return ("", text);
    };
    let after = rest.get(closing + "\n---".len()..).unwrap_or_default();
    (
        rest.get(..closing).unwrap_or_default(),
        after.strip_prefix('\n').unwrap_or(after),
    )
}

/// The members of the first top-level line that reads `key: [a, b]`, with one quote taken off
/// either end of each. A list written one entry to a line is not read.
fn inline_members(frontmatter: &str, key: &str) -> Vec<String> {
    let marker = format!("{key}:");
    let mut margin = Margin::default();
    // Lines end where the vault reader ends them: at `\n`, a `\r` before it not part of the line.
    for line in frontmatter
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
    {
        let Some(rest) = margin
            .top_level(line)
            .and_then(|line| line.strip_prefix(marker.as_str()))
        else {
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
/// It is read as the vault reads the note on disk, without its byte-order mark and with LF line
/// endings, so a block list or a change of line endings alone reads as it does there. A key the
/// reader does not take as a list, and a file in which it finds no frontmatter, are read by the
/// inline scan, so an old revision the reader would refuse still gives its members.
fn revision_of(changed_at: String, text: &str) -> Option<Revision> {
    let text = text
        .strip_prefix(BYTE_ORDER_MARK)
        .unwrap_or(text)
        .replace("\r\n", "\n");
    let document = Document::from_text(&text);
    let (scanned_frontmatter, scanned_body) = split_revision(&text);
    let mut members: Vec<String> = Vec::new();
    for key in CONTAINMENT_KEYS {
        let scanned;
        let listed = match document.frontmatter().list(key) {
            Some(listed) => listed,
            None => {
                scanned = inline_members(scanned_frontmatter, key);
                scanned.as_slice()
            }
        };
        for member in listed {
            let member = answer_format::whitespace::trim(member);
            if !member.is_empty() {
                members.push(member.to_string());
            }
        }
        if members.len() > MAX_REVISION_MEMBERS {
            return None;
        }
    }
    let body = if document.shape() == RawShape::Framed {
        document.body()
    } else {
        Cow::Borrowed(scanned_body)
    };
    Some(Revision {
        changed_at,
        body: Sha256::digest(body.as_bytes()).into(),
        membership: membership_hash(&each_once(members)),
    })
}

/// The revisions of one file, newest first, from its commits and the blob each holds; `None` when
/// one is past a bound or is not here to read, as in a partial clone, so the node is unread rather
/// than judged on part of its history. `deleted_by` is asked whether a commit without a blob deleted
/// the file.
fn revisions_of(
    commits: Vec<(CommitId, String)>,
    blobs: Vec<Option<Vec<u8>>>,
    cut_at: &HashSet<CommitId>,
    deleted_by: impl Fn(&CommitId) -> bool,
) -> Option<Vec<Revision>> {
    let mut revisions = Vec::with_capacity(commits.len());
    for ((commit, authored_at), blob) in commits.into_iter().zip(blobs) {
        let Some(bytes) = blob else {
            if deleted_by(&commit) {
                continue;
            }
            return None;
        };
        let changed_at = if cut_at.contains(&commit) {
            String::new()
        } else {
            authored_at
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
    /// How many nodes were not read (a run that failed, a revision past a bound, or a read that
    /// stopped first): their absence says nothing, where the absence of a node read says it has
    /// no history.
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

/// How long one read of many nodes' histories may go on, as the page's read did; the nodes not
/// reached by then are unread.
pub const HISTORY_READ_BUDGET: Duration = Duration::from_secs(30);

/// Whether [`HISTORY_READ_BUDGET`] has passed since this was called: the `stop` of a read that
/// nothing else ends.
pub fn budget_spent() -> impl Fn() -> bool {
    let deadline = Instant::now() + HISTORY_READ_BUDGET;
    move || Instant::now() >= deadline
}

/// The revisions of each node's file for the nodes of `slugs`. `vault_scope` is where the vault
/// lies below the top of `repository`. `stop` is asked before each node; once it says so, that
/// node and every one after it are unread. Each history is read from `from`, or from what `HEAD`
/// names by then ([`Repository::touch_history`]).
pub fn node_revisions(
    repository: &Repository,
    from: Option<&CommitId>,
    vault_scope: &RepoPath,
    slugs: &[&str],
    stop: &dyn Fn() -> bool,
) -> NodeRevisions {
    let mut found = NodeRevisions::default();
    let cut_at = match repository.shallow_commits() {
        Ok(cut_at) => cut_at,
        Err(_) => {
            slugs.iter().for_each(|slug| found.not_read(slug));
            return found;
        }
    };
    for (index, slug) in slugs.iter().enumerate() {
        if stop() {
            for rest in slugs.get(index..).unwrap_or_default() {
                found.not_read(rest);
            }
            break;
        }
        let Some(file) = RepoPath::new(&format!("{slug}.md")) else {
            continue;
        };
        let path = vault_scope.join(&file);
        let Ok(commits) = repository.file_commits(from, &path, MAX_REVISIONS) else {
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
        let deleted_by = |commit: &CommitId| {
            let at = BlobAt {
                commit: commit.clone(),
                path: path.clone(),
            };
            matches!(repository.holds(&at), Ok(false))
        };
        let Some(revisions) = revisions_of(commits, blobs, &cut_at, deleted_by) else {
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
    fn the_inline_scan_splits_lines_where_the_reader_does() {
        for joiner in ["\r", "\u{2028}", "\u{2029}"] {
            let joined = revision(&format!(
                "---\ncapabilities: [a]{joiner}contains: [b]\n----\nBody\n"
            ));
            assert_eq!(joined.membership, members_hash(&["a"]), "{joiner:?}");
        }
    }

    #[test]
    fn members_come_from_the_top_level_key_and_never_from_a_nested_one() {
        for fence in ["---", "----"] {
            let nested = revision(&format!(
                "---\nsteps:\n  - id: x\n    capabilities: [z]\ncapabilities: [a]\n{fence}\nBody\n"
            ));
            assert_eq!(nested.membership, members_hash(&["a"]), "closed by {fence}");
            let indented = revision(&format!(
                "---\n  kind: domain\n  capabilities: [a]\n{fence}\nBody\n"
            ));
            assert_eq!(
                indented.membership,
                members_hash(&["a"]),
                "closed by {fence}"
            );
        }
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
    fn a_block_list_a_byte_order_mark_and_crlf_read_as_the_vault_reads_them() {
        let inline = revision("---\nkind: domain\ncapabilities: [a, b]\n---\nBody\n");
        let block = revision("---\nkind: domain\ncapabilities:\n  - b\n  - a\n---\nBody\n");
        let marked = revision("\u{feff}---\nkind: domain\ncapabilities: [a, b]\n---\nBody\n");
        let crlf = revision("---\r\nkind: domain\r\ncapabilities: [a, b]\r\n---\r\nBody\r\n");
        assert_eq!(block, inline, "the same members written as a block list");
        assert_eq!(marked, inline, "a byte-order mark hides no frontmatter");
        assert_eq!(crlf, inline, "line endings alone change no clock");
    }

    #[test]
    fn what_the_reader_does_not_take_as_a_list_is_read_inline_and_a_file_without_frontmatter_is_all_body()
     {
        let commented = revision("---\ncapabilities: [a, b] # two\n---\nBody\n");
        assert_eq!(commented.membership, members_hash(&["a", "b"]));
        let unfenced = revision("---\ncapabilities: [a, b]\n----\nBody\n");
        assert_eq!(unfenced.membership, members_hash(&["a", "b"]));
        let plain = revision("Just text\n");
        assert_eq!(
            plain.body.as_slice(),
            Sha256::digest(b"Just text\n").as_slice()
        );
    }
}
