//! What is checked out, and what of it is in no commit.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use atlas_contract::{Text, wire};
use git_calls::repo::{checked_out_ref, find_repo_root_or_refusal, read_head, unfinished};
use git_calls::runner::{file_names, filtered_files, replaces_a_filter};
use git_calls::side_by_side::side_by_side;
use git_calls::written_over::{NotedOver, noted_over};
use git_review::arriving::{Arriving, changed_on_disk, in_place_of_committed, passed_over, staged};
use granted_vault::AskedVault;
use hardened_git::Filtered;
use shown_changes::held_files::{alike, readable};
use shown_changes::unseen_edits::unseen_edits;

use crate::act_failure::BranchActFailure;
use crate::refusal::{BranchRefusal, Halted, NotStashable, unless_empty};
use crate::stashes::recovering::recover;

/// The letters of a commit's name, where Git names by SHA-256.
pub(crate) const LONGEST_HASH: usize = 64;
pub(crate) const LONGEST_NAME: usize = 255;

/// What the page showed as the person pressed.
#[wire(input)]
pub(crate) struct HereAsShown {
    /// `null` where a commit is checked out alone.
    branch: Option<Text<LONGEST_NAME>>,
    /// `null` before the first commit.
    head: Option<Text<LONGEST_HASH>>,
}

impl HereAsShown {
    pub(crate) fn into_here(self) -> Here {
        Here {
            branch: self.branch.map(|branch| branch.as_str().to_string()),
            head: self.head.map(|head| head.as_str().to_string()),
        }
    }
}

/// What is checked out.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Here {
    /// `null` where a commit is checked out alone.
    pub(crate) branch: Option<String>,
    /// `null` before the first commit.
    pub(crate) head: Option<String>,
}

impl Here {
    pub(crate) fn read(top: &Path) -> Result<Self, String> {
        let on = checked_out_ref(top)?;
        let branch = on.map(|on| on.strip_prefix("refs/heads/").unwrap_or(&on).to_string());
        Ok(Self {
            branch,
            head: read_head(top)?,
        })
    }

    /// As Git's own log of checkouts names it.
    pub(crate) fn revision(&self) -> &str {
        let head = self.head.as_deref().unwrap_or("HEAD");
        self.branch.as_deref().unwrap_or(head)
    }

    /// For the act log.
    pub(crate) fn name(&self) -> &str {
        self.branch.as_deref().unwrap_or("HEAD")
    }
}

/// The top of the repository around the folder a page named, under its grant as it is now.
pub(crate) fn repository_around(vault: &AskedVault) -> Result<PathBuf, BranchActFailure> {
    let vault = vault.granted().map_err(BranchActFailure::Vault)?;
    let top = find_repo_root_or_refusal(&vault).map_err(|error| BranchActFailure::of(&error))?;
    top.ok_or(BranchActFailure::NoRepository)
}

/// [`repository_around`], where no press that was cut off has left anything aside. What it finds goes
/// back first, and the person is told before anything else happens.
pub(crate) fn top_of(vault: &AskedVault) -> Result<PathBuf, Halted> {
    let top = repository_around(vault)?;
    match recover(&top)? {
        Some(found) => Err(BranchRefusal::FoundAside { found }.into()),
        None => Ok(top),
    }
}

/// Refuses in the middle of a merge or another act, and beside files left in conflict.
pub(crate) fn require_nothing_unfinished(top: &Path) -> Result<(), Halted> {
    if let Some(operation) = unfinished(top)? {
        let operation = operation.into();
        return Err(BranchRefusal::Unfinished { operation }.into());
    }
    unless_empty(unmerged(top)?, |files| BranchRefusal::Unsettled { files })
}

/// Refuses where Git would write over another branch as it notes where this one stands.
pub(crate) fn require_note_of_its_own(top: &Path) -> Result<(), Halted> {
    match noted_over(top)? {
        Some(NotedOver { file, branch }) => Err(BranchRefusal::NotedOver { file, branch }.into()),
        None => Ok(()),
    }
}

/// The files left in conflict. The index alone says so: `git diff` would look at every file on disk.
fn unmerged(top: &Path) -> Result<Vec<String>, String> {
    // One line for each side: `<mode> <id> <side>\t<name>`.
    let sides = file_names(top, &["ls-files", "--unmerged", "-z"])?;
    let name = |side: &Vec<u8>| side.splitn(2, |byte| *byte == b'\t').nth(1).map(readable);
    let mut files: Vec<String> = sides.iter().filter_map(name).collect();
    files.dedup();
    Ok(files)
}

/// Refuses for files of `commits`, of the index and of `new` that pass through a program Atlas
/// does not start.
pub(crate) fn require_unfiltered(
    top: &Path,
    commits: &[&str],
    new: &[String],
) -> Result<(), Halted> {
    if !replaces_a_filter(top)? {
        return Ok(());
    }
    // Git goes by the whole index, and a file staged now is in no commit.
    let mut stored = names(top, &["ls-files", "-z"])?;
    stored.extend_from_slice(new);
    let mut files = filtered_files(top, &[], Filtered::Stored(&stored))?;
    for commit in commits {
        files.extend(filtered_files(top, &[], Filtered::CheckedOut(commit))?);
    }
    files.sort_unstable();
    files.dedup();
    unless_empty(files, |files| BranchRefusal::Filtered { files })
}

pub(crate) fn require_fetched(top: &Path, arriving: &Arriving) -> Result<(), Halted> {
    let files = arriving.not_here(top)?;
    unless_empty(files, |files| BranchRefusal::NotFetched { files })
}

/// What a stash would take. Files of another repository inside this one are not among them: Git leaves
/// those where they are.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Uncommitted {
    pub(crate) new: Vec<String>,
    staged: Vec<String>,
    pub(crate) changed: Vec<String>,
}

impl Uncommitted {
    pub(crate) fn read(top: &Path) -> Result<Self, String> {
        Ok(Self {
            new: new_files(top)?,
            staged: staged(top)?,
            changed: changed_on_disk(top)?,
        })
    }

    /// [`Self::read`] to hold beside a later one. The new files are listed beside the others, which are
    /// asked no earlier than before: a file staged in that moment may be in neither, and then the two
    /// are not alike. What an act decides by what is there goes by [`Self::read`].
    pub(crate) fn to_compare(top: &Path) -> Result<Self, String> {
        let others = || Ok::<_, String>((staged(top)?, changed_on_disk(top)?));
        let (others, new) = side_by_side(others, || new_files(top));
        let (new, (staged, changed)) = (new?, others?);
        Ok(Self {
            new,
            staged,
            changed,
        })
    }

    /// Each file once.
    pub(crate) fn into_names(self) -> Vec<String> {
        self.names().into_iter().collect()
    }

    pub(crate) fn names(&self) -> BTreeSet<String> {
        let all = [&self.new, &self.staged, &self.changed];
        all.into_iter().flatten().cloned().collect()
    }

    /// The files that are new, staged or changed in one of the two and not in the other.
    pub(crate) fn not_alike(&self, other: &Self) -> BTreeSet<String> {
        let pairs = [
            (&self.new, &other.new),
            (&self.staged, &other.staged),
            (&self.changed, &other.changed),
        ];
        let mut found = BTreeSet::new();
        for (one, other) in pairs {
            let (one, other): (BTreeSet<_>, BTreeSet<_>) =
                (one.iter().collect(), other.iter().collect());
            found.extend(one.symmetric_difference(&other).map(|name| (*name).clone()));
        }
        found
    }

    pub(crate) fn is_any(&self) -> bool {
        !(self.new.is_empty() && self.staged.is_empty() && self.changed.is_empty())
    }
}

fn new_files(top: &Path) -> Result<Vec<String>, String> {
    let mut new = names(top, &["ls-files", "--others", "--exclude-standard", "-z"])?;
    new.retain(|name| !name.ends_with('/'));
    Ok(new)
}

/// Refuses for what a stash would lose or could never return.
pub(crate) fn require_stashable(top: &Path) -> Result<(), Halted> {
    let hidden = unseen_edits(top, ".")?;
    let hidden = hidden.iter().map(|name| readable(name)).collect();
    for (because, files) in [
        (NotStashable::HiddenEdit, hidden),
        (
            NotStashable::InPlaceOfCommitted,
            in_place_of_committed(top)?,
        ),
    ] {
        unless_empty(files, |files| BranchRefusal::NotStashable {
            files,
            because,
        })?;
    }
    require_plain_index(top)
}

/// Refuses for what the index alone says of a file: Git forgets it wherever it puts changes aside, as a
/// merge of two sides does that it gives up.
pub(crate) fn require_plain_index(top: &Path) -> Result<(), Halted> {
    // The index gets new entries of what a stash takes, and those have no mark.
    let passed_over = passed_over(top)?;
    let mut marked = Vec::new();
    if !passed_over.is_empty() {
        marked = Uncommitted::read(top)?.into_names();
        marked.retain(|name| passed_over.contains(name));
    }
    unless_empty(announced(top)?, |files| BranchRefusal::NotStashable {
        files,
        because: NotStashable::OnlyAnnounced,
    })?;
    unless_empty(marked, |files| BranchRefusal::Marked { files })
}

/// The files of `git add -N`, on disk or not: what the index has only where Git is asked to count them.
fn announced(top: &Path) -> Result<Vec<String>, String> {
    let staged = |counted: &str| {
        let ask = [
            "diff",
            "--cached",
            "--raw",
            "-z",
            "--no-abbrev",
            "--no-renames",
        ];
        let found = file_names(top, &[&ask[..], &[counted, "HEAD", "--"]].concat())?;
        let (entries, _) = found.as_chunks::<2>();
        Ok::<BTreeSet<_>, String>(entries.iter().cloned().collect())
    };
    let without = staged("--ita-invisible-in-index")?;
    let with = staged("--ita-visible-in-index")?;
    let only = with.difference(&without);
    Ok(only.map(|[_, name]| readable(name)).collect())
}

/// How many names one command line takes.
const NAMES_AT_ONCE: usize = 500;

/// Of what stands in the way: what a stash takes along, and what it leaves.
pub(crate) fn taken_by_a_stash(
    top: &Path,
    standing: Vec<String>,
) -> Result<(Vec<String>, Vec<String>), String> {
    let mut left = Vec::new();
    let mut taken = Vec::new();
    for some in standing.chunks(NAMES_AT_ONCE) {
        let below = |options: &[&str]| {
            let mut args = vec!["ls-files", "--others", "--exclude-standard", "-z"];
            args.extend(options);
            args.push("--");
            args.extend(some.iter().map(String::as_str));
            names(top, &args)
        };
        left.extend(below(&["--ignored"])?);
        let new = below(&[])?;
        // A repository of its own, which a stash passes over.
        let (own, new): (Vec<_>, Vec<_>) = new.into_iter().partition(|name| name.ends_with('/'));
        left.extend(own);
        taken.extend(new);
    }
    // A Mac's Git lists a syllable composed that the disk may hold apart.
    let form = |names: &[String]| -> Vec<Vec<u8>> {
        names.iter().map(|name| alike(name.as_bytes())).collect()
    };
    let (taken, left) = (form(&taken), form(&left));
    let is_at = |found: &[Vec<u8>], place: &String| {
        let place = alike(place.as_bytes());
        let is_below = |name: &Vec<u8>| place.ends_with(b"/") && name.starts_with(&place);
        found.iter().any(|name| *name == place || is_below(name))
    };
    // One Git lists nowhere is not known to be held by any stash.
    let (new, ignored) = standing
        .into_iter()
        .partition(|place| is_at(&taken, place) && !is_at(&left, place));
    Ok((new, ignored))
}

pub(crate) fn names(top: &Path, args: &[&str]) -> Result<Vec<String>, String> {
    let found = file_names(top, args)?;
    Ok(found.iter().map(|name| readable(name)).collect())
}
