//! What was merged since the person last looked: where the list starts, found from the bookmark Rust
//! keeps (`vault::merged_looks`). The changes themselves are read as a release's are, by
//! `git_change_release_span`, from the span this read issues.

use std::path::Path;

use atlas_contract::{Budget, Halt, Late, Moment, wire};
use sha2::{Digest, Sha256};

use super::last_work::UnreadWork;
use super::{Identity, READ_DEADLINE, exit_code_of_git, identity, picked_identity, text_git};
use crate::enclosing::{Enclosing, enclosing};
use crate::incoming::{LastFetch, last_fetch_of};
use crate::releases::is_shallow;
use confined_files::verbatim::as_recorded;
use confined_files::{hex_digest, is_one_repository};
use granted_vault::{GrantedVault, Look, Looks, looks_at};

#[cfg(test)]
mod tests;

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WhichLook {
    Latest,
    Before,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct MergedSinceLook {
    pub(crate) source_root: String,
    /// Whether the repository around the open folder is this one; `false` where that cannot be told.
    pub(crate) is_of_open_repository: bool,
    /// The integration branch, else the one checked out; `null` where a commit is checked out alone.
    pub(crate) branch: Option<String>,
    /// Names the bookmark of this repository's branch, to be sent back with the commit seen.
    pub(crate) line: String,
    pub(crate) tip: String,
    pub(crate) start: LookStart,
    pub(crate) has_before: bool,
    pub(crate) fetched: Fetched,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum LookStart {
    /// No earlier visit was kept.
    First,
    /// The commit then seen is in the branch: the changes after it are the span `snapshot` issues.
    Kept {
        at: Moment,
        snapshot: String,
        base: String,
    },
    /// The branch no longer holds the commit, as after a forced push.
    Gone { at: Moment },
    /// Only the newest commits were cloned, and it is not among them.
    Cut { at: Moment },
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Fetched {
    NoRemote,
    NeverRecorded,
    At { at: Moment },
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum MergedSinceRead {
    Read { since: MergedSinceLook },
    Unread { why: UnreadWork },
}

/// `project` names the code bound to it; none reads the repository around the folder.
pub(crate) fn merged_since(
    vault: &GrantedVault,
    project: &str,
    which: WhichLook,
    budget: &Budget,
) -> Result<MergedSinceRead, Late> {
    let read = history_of(vault, project)
        .map_err(Halt::Refused)
        .and_then(|identity| {
            let branch = branch_of(&identity);
            let looks = looks_at(vault, &line_key(&identity, branch.as_deref()));
            since(vault, identity, branch, looks, which, budget)
        });
    match read {
        Ok(since) => Ok(MergedSinceRead::Read { since }),
        Err(Halt::Refused(why)) => Ok(MergedSinceRead::Unread { why }),
        Err(Halt::Late) => Err(Late),
    }
}

fn since(
    vault: &Path,
    identity: Identity,
    branch: Option<String>,
    looks: Option<Looks>,
    which: WhichLook,
    budget: &Budget,
) -> Result<MergedSinceLook, Halt<UnreadWork>> {
    let line = line_key(&identity, branch.as_deref());
    let has_before = looks.as_ref().is_some_and(|looks| looks.earlier.is_some());
    let from = looks.and_then(|looks| match which {
        WhichLook::Latest => looks.base,
        WhichLook::Before => looks.earlier,
    });
    let start = match from {
        Some(look) => start_of(&identity, look, budget)?,
        None => LookStart::First,
    };
    let fetched = branch.as_deref().map_or(Fetched::NoRemote, |branch| {
        Fetched::from(last_fetch_of(&identity.root, branch))
    });
    Ok(MergedSinceLook {
        is_of_open_repository: is_one_repository(vault, &identity.root, |_| true),
        source_root: as_recorded(&identity.root).to_string_lossy().into_owned(),
        branch,
        line,
        tip: identity.head,
        start,
        has_before,
        fetched,
    })
}

fn history_of(vault: &GrantedVault, project: &str) -> Result<Identity, UnreadWork> {
    if !project.is_empty() {
        return identity(&vault.to_string_lossy(), project).map_err(|why| UnreadWork::from(&why));
    }
    match enclosing(vault, "") {
        Enclosing::WorkTree(root) => {
            picked_identity(&root.to_string_lossy()).map_err(|why| UnreadWork::from(&why))
        }
        Enclosing::UntrackedProject(_) | Enclosing::Nothing => Err(UnreadWork::NoHistory),
    }
}

fn branch_of(identity: &Identity) -> Option<String> {
    identity.line.clone().or_else(|| {
        text_git(
            &identity.root,
            &["symbolic-ref", "--quiet", "--short", "HEAD"],
        )
        .ok()
        .filter(|name| !name.is_empty())
    })
}

fn line_key(identity: &Identity, branch: Option<&str>) -> String {
    let named = format!(
        "{}\0{}",
        identity.root.to_string_lossy(),
        branch.unwrap_or_default()
    );
    hex_digest(&Sha256::digest(named))
}

fn start_of(
    identity: &Identity,
    look: Look,
    budget: &Budget,
) -> Result<LookStart, Halt<UnreadWork>> {
    let at = i64::try_from(look.at_ms)
        .ok()
        .and_then(Moment::at_epoch_ms)
        .ok_or(Halt::Refused(UnreadWork::Unreadable))?;
    if !is_ancestor(&identity.root, &look.tip, &identity.head, budget)? {
        return Ok(if is_shallow(identity) {
            LookStart::Cut { at }
        } else {
            LookStart::Gone { at }
        });
    }
    let snapshot = span_of(identity, &look.tip);
    Ok(LookStart::Kept {
        at,
        snapshot,
        base: look.tip,
    })
}

/// A commit Git does not hold is no ancestor either; a question Git could not answer is a failure.
fn is_ancestor(
    root: &Path,
    commit: &str,
    tip: &str,
    budget: &Budget,
) -> Result<bool, Halt<UnreadWork>> {
    let ask = |args: &[&str]| -> Result<i32, Halt<UnreadWork>> {
        let ended = exit_code_of_git(root, args, budget.at_most(READ_DEADLINE)?);
        budget.left()?;
        ended.map_err(|_| Halt::Refused(UnreadWork::Unreadable))
    };
    match ask(&["merge-base", "--is-ancestor", commit, tip])? {
        0 => Ok(true),
        1 => Ok(false),
        _ if ask(&["cat-file", "-e", commit])? == 1 => Ok(false),
        _ => Err(Halt::Refused(UnreadWork::Unreadable)),
    }
}

/// Stands for the span from `base` to the tip `identity` read. It holds no secret: the page may read
/// this branch by dates as well, and what it guards is a list read of one state shown with another.
fn span_of(identity: &Identity, base: &str) -> String {
    let named = format!(
        "since\0{}\0{}\0{:?}\0{base}",
        identity.root.to_string_lossy(),
        identity.head,
        identity.object
    );
    hex_digest(&Sha256::digest(named))
}

/// Whether this read gave out `snapshot` for the span from `base` to the tip `current` still has.
pub(crate) fn is_issued(current: &Identity, snapshot: &str, base: Option<&str>, tip: &str) -> bool {
    tip == current.head && base.is_some_and(|base| span_of(current, base) == snapshot)
}

impl From<LastFetch> for Fetched {
    fn from(fetch: LastFetch) -> Self {
        match fetch {
            LastFetch::NoRemote => Self::NoRemote,
            LastFetch::NeverRecorded => Self::NeverRecorded,
            LastFetch::At(since) => i64::try_from(since.as_millis())
                .ok()
                .and_then(Moment::at_epoch_ms)
                .map_or(Self::NeverRecorded, |at| Self::At { at }),
        }
    }
}
