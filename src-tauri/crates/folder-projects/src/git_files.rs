//! Git's own small files read as text: the log of a checkout, the addresses a repository was fetched
//! from, and the one line of a linked worktree. Whoever wrote them may have meant harm, so whatever
//! does not read as Git writes it says nothing.

use std::path::{Component, Path, PathBuf};

use atlas_contract::Moment;
use confined_files::ProbedEnds;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::answer::Worked;

/// A clock may be a little off; a date later than this is no date.
const LATEST_AHEAD_MS: i64 = 24 * 60 * 60 * 1000;

/// What the log of one checkout says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LogSays {
    pub(crate) worked: Worked,
    /// Of its first line, which a move and a rename keep and a second clone does not have.
    pub(crate) mark: Option<Sign>,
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
        mark: first.map(Sign::of),
    }
}

/// A hash of what tells a repository from others. The text itself may hold a password or a name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(into = "String", try_from = "String")]
pub(crate) struct Sign([u8; 16]);

impl From<Sign> for String {
    fn from(sign: Sign) -> Self {
        format!("{:032x}", u128::from_be_bytes(sign.0))
    }
}

impl TryFrom<String> for Sign {
    type Error = std::num::ParseIntError;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        u128::from_str_radix(&text, 16).map(|number| Self(number.to_be_bytes()))
    }
}

impl Sign {
    pub(crate) fn of(text: &str) -> Self {
        let digest = Sha256::digest(text.as_bytes());
        let mut sign = [0; 16];
        for (to, from) in sign.iter_mut().zip(digest) {
            *to = from;
        }
        Self(sign)
    }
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

    /// Something was made here. Fetching and moving between branches is not that, and a rebase is only
    /// where it wrote a commit of the person's anew: its start and its end are written without one too.
    fn is_work(&self) -> bool {
        const WRITES: [&str; 7] = [
            "(pick)",
            "(reword)",
            "(edit)",
            "(squash)",
            "(fixup)",
            "(merge)",
            "(continue)",
        ];
        let (verb, rest) = self.said.split_once(':').unwrap_or((self.said, ""));
        let first = verb.split([' ', '(']).next().unwrap_or_default();
        match first {
            "commit" | "cherry-pick" | "revert" | "am" => true,
            "rebase" => WRITES.iter().any(|step| verb.ends_with(step)),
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

/// Where a repository was fetched from.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Addresses {
    /// Of `origin`, else of the remote named first.
    pub(crate) own: Option<Sign>,
    /// Of `upstream`, which the clone of a fork has. Any other remote may be one that unrelated
    /// repositories share, as a template, and says nothing.
    pub(crate) forked_from: Option<Sign>,
}

pub(crate) fn addresses_in(settings: &[u8]) -> Addresses {
    let text = String::from_utf8_lossy(settings);
    let mut remote = None;
    let (mut origin, mut first, mut upstream) = (None, None, None);
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') {
            let named = line.strip_prefix("[remote \"");
            remote = named.and_then(|rest| rest.strip_suffix("\"]"));
        } else if let Some(remote) = remote
            && let Some((key, value)) = line.split_once('=')
            && key.trim().eq_ignore_ascii_case("url")
        {
            let place = one_spelling(value.trim().trim_matches('"'));
            let place = place.as_deref().map(Sign::of);
            match remote {
                "origin" => origin = origin.or(place),
                "upstream" => upstream = upstream.or(place),
                _ => first = first.or(place),
            }
        }
    }
    Addresses {
        own: origin.or(first),
        forked_from: upstream,
    }
}

/// An address in one spelling: `git@host:a/b.git` and `https://name:key@host/a/b` are both
/// `host/a/b`. `None` for a relative one, which names another place in every folder.
pub(crate) fn one_spelling(address: &str) -> Option<String> {
    let is_on_this_disk = Path::new(address).is_absolute() || address.starts_with("file://");
    let place = match address.split_once("://") {
        Some((_, rest)) if is_on_this_disk => rest.to_string(),
        Some((_, rest)) => without_sign_in(rest).to_lowercase(),
        None if is_on_this_disk => address.replace('\\', "/"),
        None => {
            let (host, path) = without_sign_in(address).split_once(':')?;
            format!("{host}/{}", path.trim_start_matches('/')).to_lowercase()
        }
    };
    let place = place.trim_end_matches('/');
    let place = place.strip_suffix(".git").unwrap_or(place);
    let place = place.trim_end_matches('/');
    (!place.is_empty()).then(|| place.to_string())
}

fn without_sign_in(address: &str) -> &str {
    let host_ends = address.find('/').unwrap_or(address.len());
    let sign_in = address.get(..host_ends).and_then(|host| host.rfind('@'));
    sign_in.map_or(address, |at| address.get(at + 1..).unwrap_or_default())
}

/// What a `.git` that is a file leads to, by its text alone: nothing says that it is there.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum LeadsTo {
    /// A linked worktree of the repository whose own folder is `git`.
    WorktreeOf {
        git: PathBuf,
    },
    /// Git's folder of this checkout alone.
    At(PathBuf),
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
    if checkout.starts_with(&place) {
        return LeadsTo::Nowhere;
    }
    let group = place.parent();
    let is_worktree = group
        .and_then(Path::file_name)
        .is_some_and(|name| name == "worktrees");
    match group.and_then(Path::parent) {
        Some(git) if is_worktree => LeadsTo::WorktreeOf {
            git: git.to_path_buf(),
        },
        _ => LeadsTo::At(place),
    }
}

/// The folder a person sees as the repository: the checkout around `.git`, else Git's folder itself.
pub(crate) fn repository_of(git: &Path) -> &Path {
    match git.parent() {
        Some(checkout) if git.file_name().is_some_and(|name| name == ".git") => checkout,
        _ => git,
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
        // Two folders of one disk may differ by their letters alone.
        #[cfg(unix)]
        assert_eq!(one_spelling("/dev/Shop.git").as_deref(), Some("/dev/Shop"));
        assert_eq!(
            one_spelling("file:///dev/Shop").as_deref(),
            Some("/dev/Shop")
        );
    }

    #[test]
    fn a_repository_is_known_by_its_origin_and_what_it_was_forked_from_and_by_no_other_remote() {
        let remote =
            |name: &str, path: &str| format!("[remote \"{name}\"]\n\turl = git@h.io:{path}.git\n");
        let sign = |path: &str| Some(Sign::of(&format!("h.io/{path}")));
        let of = |text: String| addresses_in(text.as_bytes());
        let around =
            |remotes: String| format!("[core]\n\turl = no\n{remotes}[branch \"m\"]\n\turl = no");
        let found = of(around(remote("template", "t/t") + &remote("origin", "a/b")));
        assert_eq!((found.own, found.forked_from), (sign("a/b"), None));
        let found = of(around(
            remote("origin", "me/b") + &remote("upstream", "a/b"),
        ));
        assert_eq!((found.own, found.forked_from), (sign("me/b"), sign("a/b")));
        assert_eq!(of(around(remote("work", "a/b"))).own, sign("a/b"));
        assert_eq!(of(around(String::new())), Addresses::default());
    }

    #[test]
    fn a_rebase_that_wrote_nothing_is_no_work() {
        let clone = line(1_700_000_000, "clone: from x");
        let start = line(1_790_000_000, "rebase (start): checkout origin/main");
        let finish = line(
            1_790_000_001,
            "rebase (finish): returning to refs/heads/main",
        );
        let old = line(1_790_000_002, "rebase finished: refs/heads/main onto abc");
        let updated = [clone, start, finish, old];
        assert_eq!(worked(&updated), Worked::OnlyFetched);
        let pick = line(1_780_000_000, "rebase -i (pick): mine");
        let at = Moment::at_epoch_ms(1_780_000_000_000).expect("a moment");
        assert_eq!(worked(&[&updated[..], &[pick]].concat()), Worked::At { at });
    }

    #[cfg(unix)]
    #[test]
    fn the_line_of_a_worktree_names_its_repository_also_a_bare_one() {
        let of = |line: &str| leads_to(Path::new("/dev/fix"), line.as_bytes());
        let worktree_of = |git: &str| LeadsTo::WorktreeOf { git: git.into() };
        let shop = worktree_of("/dev/shop/.git");
        assert_eq!(of("gitdir: /dev/shop/.git/worktrees/fix\n"), shop);
        assert_eq!(of("gitdir: ../shop/.git/worktrees/fix"), shop);
        let bare = worktree_of("/dev/shop.git");
        assert_eq!(of("gitdir: /dev/shop.git/worktrees/fix"), bare);
        assert_eq!(of("gitdir: ./.bare"), LeadsTo::At("/dev/fix/.bare".into()));
        assert_eq!(of("gitdir: /git/x"), LeadsTo::At("/git/x".into()));
        for nothing in ["gitdir: .", "gitdir: ..", "gitdir: ../../../../..", "hello"] {
            assert_eq!(of(nothing), LeadsTo::Nowhere, "{nothing}");
        }
        assert_eq!(
            repository_of(Path::new("/dev/shop/.git")),
            Path::new("/dev/shop")
        );
        assert_eq!(
            repository_of(Path::new("/dev/shop.git")),
            Path::new("/dev/shop.git")
        );
    }
}
