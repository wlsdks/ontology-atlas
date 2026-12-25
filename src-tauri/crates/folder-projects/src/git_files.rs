//! Git's own small files read as text: the log of a checkout, the addresses a repository was fetched
//! from, and the one line of a linked worktree. Whoever wrote them may have meant harm, so whatever
//! does not read as Git writes it says nothing.

use std::path::{Component, Path, PathBuf};

use atlas_contract::Moment;
use confined_files::ProbedEnds;
use sha2::{Digest, Sha256};

use crate::answer::Worked;

/// A clock may be a little off; a date later than this is no date.
const LATEST_AHEAD_MS: i64 = 24 * 60 * 60 * 1000;

/// What the log of one checkout says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LogSays {
    pub(crate) worked: Worked,
    /// A hash of its first line, which a move and a rename keep and a second clone does not have.
    pub(crate) mark: Option<String>,
}

pub(crate) fn read_log(ends: &ProbedEnds, now_ms: i64) -> LogSays {
    let head = String::from_utf8_lossy(&ends.head);
    let tail = String::from_utf8_lossy(&ends.tail);
    let first = head.lines().next().filter(|line| Entry::of(line).is_some());
    // The first line of the tail may be cut. Work in the head of a longer log is old work: what came
    // after it was not read, so it gives no date.
    let newest = if ends.is_whole { &head } else { &tail };
    let latest = Moment::at_epoch_ms(now_ms.saturating_add(LATEST_AHEAD_MS));
    let last_work = newest
        .lines()
        .skip(usize::from(!ends.is_whole))
        .filter_map(Entry::of)
        .filter(|entry| entry.is_work() && Some(entry.at) <= latest)
        .map(|entry| entry.at)
        .max();
    let is_clone = first
        .and_then(Entry::of)
        .is_some_and(|entry| entry.said.starts_with("clone"));
    let holds_no_work = || {
        !head
            .lines()
            .filter_map(Entry::of)
            .any(|entry| entry.is_work())
    };
    let worked = match last_work {
        Some(at) => Worked::At { at },
        None if ends.is_whole && is_clone && holds_no_work() => Worked::OnlyFetched,
        None => Worked::Unknown,
    };
    LogSays {
        worked,
        mark: first.map(mark_of),
    }
}

fn mark_of(line: &str) -> String {
    let digest = Sha256::digest(line.as_bytes());
    digest
        .iter()
        .take(16)
        .fold(String::new(), |mark, byte| mark + &format!("{byte:02x}"))
}

/// `<before> <after> Name <address> <seconds> <zone>\t<what was done>`.
struct Entry<'a> {
    at: Moment,
    said: &'a str,
}

impl<'a> Entry<'a> {
    fn of(line: &'a str) -> Option<Self> {
        let (who_and_when, said) = line.split_once('\t')?;
        let mut from_the_end = who_and_when.rsplit(' ');
        let zone = from_the_end.next()?;
        let seconds: i64 = from_the_end.next()?.parse().ok()?;
        (zone.len() == 5 && seconds > 0).then_some(Self {
            at: Moment::at_epoch_ms(seconds.checked_mul(1000)?)?,
            said,
        })
    }

    /// Something was made here. Fetching and moving between branches is not that.
    fn is_work(&self) -> bool {
        let (verb, rest) = self.said.split_once(':').unwrap_or((self.said, ""));
        let first = verb.split([' ', '(']).next().unwrap_or_default();
        match first {
            "commit" | "cherry-pick" | "revert" | "am" | "rebase" => true,
            "merge" => rest.contains("Merge made"),
            _ => false,
        }
    }
}

/// The later work of two checkouts of one repository; one that is not known leaves the other's say.
pub(crate) fn later(left: Worked, right: Worked) -> Worked {
    match (left, right) {
        (Worked::At { at: one }, Worked::At { at: other }) => Worked::At { at: one.max(other) },
        (at @ Worked::At { .. }, _) | (_, at @ Worked::At { .. }) => at,
        (Worked::OnlyFetched, _) => Worked::OnlyFetched,
        _ => Worked::Unknown,
    }
}

/// The addresses of a repository's remotes, each in one spelling: `git@host:a/b.git` and
/// `https://name:key@host/a/b` are both `host/a/b`.
pub(crate) fn addresses_in(settings: &[u8]) -> Vec<String> {
    let text = String::from_utf8_lossy(settings);
    let mut is_remote = false;
    let mut found = Vec::new();
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') {
            is_remote = line.starts_with("[remote ");
        } else if is_remote
            && let Some((key, value)) = line.split_once('=')
            && key.trim().eq_ignore_ascii_case("url")
        {
            found.extend(one_spelling(value.trim().trim_matches('"')));
        }
    }
    found
}

/// `None` for a relative address, which names another place in every folder.
pub(crate) fn one_spelling(address: &str) -> Option<String> {
    let place = match address.split_once("://") {
        Some((_, rest)) => without_sign_in(rest).to_string(),
        None if Path::new(address).is_absolute() => address.replace('\\', "/"),
        None => {
            let (host, path) = without_sign_in(address).split_once(':')?;
            format!("{host}/{}", path.trim_start_matches('/'))
        }
    };
    let place = place.trim_end_matches('/');
    let place = place.strip_suffix(".git").unwrap_or(place);
    let place = place.trim_end_matches('/').to_lowercase();
    (!place.is_empty()).then_some(place)
}

fn without_sign_in(address: &str) -> &str {
    let host_ends = address.find('/').unwrap_or(address.len());
    let sign_in = address.get(..host_ends).and_then(|host| host.rfind('@'));
    sign_in.map_or(address, |at| address.get(at + 1..).unwrap_or_default())
}

/// What a `.git` that is a file leads to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum LeadsTo {
    /// A linked worktree of the repository whose checkout is this folder.
    WorktreeOf(PathBuf),
    /// Git's folder stands below the checkout, at this place.
    Below(String),
    /// A submodule on its own: its repository lies in another one.
    AnotherRepository,
    Nowhere,
}

pub(crate) fn leads_to(checkout: &Path, line: &[u8]) -> LeadsTo {
    let text = String::from_utf8_lossy(line);
    let Some(named) = text.lines().next().and_then(|l| l.strip_prefix("gitdir:")) else {
        return LeadsTo::Nowhere;
    };
    let Some(place) = plain(&checkout.join(named.trim())) else {
        return LeadsTo::Nowhere;
    };
    if let Ok(below) = place.strip_prefix(checkout) {
        let parts: Vec<_> = below
            .components()
            .map(|part| part.as_os_str().to_string_lossy())
            .collect();
        return if parts.is_empty() {
            LeadsTo::Nowhere
        } else {
            LeadsTo::Below(parts.join("/"))
        };
    }
    let is_named = |path: Option<&Path>, name: &str| {
        path.and_then(Path::file_name)
            .is_some_and(|found| found == name)
    };
    let group = place.parent();
    let git = group.and_then(Path::parent);
    if is_named(group, "worktrees") && is_named(git, ".git") {
        return git
            .and_then(Path::parent)
            .map_or(LeadsTo::Nowhere, |repository| {
                LeadsTo::WorktreeOf(repository.to_path_buf())
            });
    }
    let parts: Vec<_> = place.components().map(Component::as_os_str).collect();
    if parts.windows(2).any(|two| {
        two.first().is_some_and(|git| *git == ".git") && two.last().is_some_and(|m| *m == "modules")
    }) {
        LeadsTo::AnotherRepository
    } else {
        LeadsTo::Nowhere
    }
}

/// `path` without `.` and `..`, by its text alone; the disk is not asked.
fn plain(path: &Path) -> Option<PathBuf> {
    let mut plain = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                if !plain.pop() {
                    return None;
                }
            }
            part => plain.push(part),
        }
    }
    Some(plain)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW_MS: i64 = 1_800_000_000_000;

    fn line(seconds: i64, said: &str) -> String {
        format!(
            "{} {} A B <a@b.c> {seconds} +0900\t{said}\n",
            "0".repeat(40),
            "1".repeat(40)
        )
    }

    fn whole(lines: &[String]) -> ProbedEnds {
        ProbedEnds {
            head: lines.concat().into_bytes(),
            tail: Vec::new(),
            is_whole: true,
        }
    }

    fn worked(lines: &[String]) -> Worked {
        read_log(&whole(lines), NOW_MS).worked
    }

    #[test]
    fn a_pull_is_no_work_and_a_commit_is() {
        let clone = line(1_700_000_000, "clone: from https://example.com/a.git");
        let pull = line(1_790_000_000, "pull --rebase (pick): theirs");
        let commit = line(1_750_000_000, "commit (amend): mine");
        assert_eq!(worked(&[clone.clone(), pull.clone()]), Worked::OnlyFetched);
        let at = Moment::at_epoch_ms(1_750_000_000_000).expect("a moment");
        assert_eq!(worked(&[clone, commit, pull]), Worked::At { at });
    }

    #[test]
    fn a_missing_beginning_or_a_far_date_is_not_known() {
        let pull = line(1_790_000_000, "pull: Fast-forward");
        assert_eq!(worked(std::slice::from_ref(&pull)), Worked::Unknown);
        assert_eq!(worked(&["\u{0}\u{1}garbage\n".into()]), Worked::Unknown);
        assert_eq!(worked(&[]), Worked::Unknown);
        let far = line(9_999_999_999, "commit: from the future");
        let clone = line(1_700_000_000, "clone: from x");
        assert_eq!(worked(&[clone.clone(), far]), Worked::Unknown);
        let mut cut = whole(&[clone]);
        cut.is_whole = false;
        cut.tail = format!("half a line\n{pull}").into_bytes();
        assert_eq!(read_log(&cut, NOW_MS).worked, Worked::Unknown);
        // Work at the beginning of a long log says nothing of the last one.
        cut.head = line(1_700_000_000, "commit: long ago").into_bytes();
        assert_eq!(read_log(&cut, NOW_MS).worked, Worked::Unknown);
    }

    #[test]
    fn one_repository_has_one_spelling_and_no_sign_in() {
        for address in [
            "git@github.com:Acme/Shop.git",
            "https://name:secret@github.com/acme/shop/",
            "ssh://git@github.com/acme/shop.git",
        ] {
            assert_eq!(
                one_spelling(address).as_deref(),
                Some("github.com/acme/shop")
            );
        }
        assert_eq!(one_spelling("../shop"), None);
        let settings = b"[core]\n\turl = no\n[remote \"origin\"]\n\turl = git@h.io:a/b.git\n[branch \"m\"]\n\turl = no";
        assert_eq!(addresses_in(settings), ["h.io/a/b"]);
    }

    #[cfg(unix)]
    #[test]
    fn the_line_of_a_worktree_names_its_repository_and_nothing_else_is_followed() {
        let of = |line: &str| leads_to(Path::new("/dev/fix"), line.as_bytes());
        let shop = LeadsTo::WorktreeOf("/dev/shop".into());
        assert_eq!(of("gitdir: /dev/shop/.git/worktrees/fix\n"), shop);
        assert_eq!(of("gitdir: ../shop/.git/worktrees/fix"), shop);
        assert_eq!(of("gitdir: ./.bare"), LeadsTo::Below(".bare".into()));
        assert_eq!(
            of("gitdir: ../.git/modules/fix"),
            LeadsTo::AnotherRepository
        );
        for hostile in [
            "gitdir: /etc",
            "gitdir: .",
            "gitdir: ../../../../..",
            "hello",
        ] {
            assert_eq!(of(hostile), LeadsTo::Nowhere, "{hostile}");
        }
    }
}
