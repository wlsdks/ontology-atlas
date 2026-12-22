//! Why a changed file cannot be written on its own: the one reader every press asks.

use std::collections::{BTreeSet, HashMap};
use std::path::Path;

use hardened_git::{Filtered, OperationInProgress};
use serde::Serialize;

use super::differences::{Difference, differences, one_difference};
use super::listing::{ChangedFile, How, Known, Listing, Mode};
use super::{ended_by_nul, names_of, printed};
use crate::git::document::withheld::{FileOnDisk, read_without_links};
use crate::git::held_files::{HeldFiles, readable};
use crate::git::runner::{filtered_files, run_git, run_git_with_input};
use crate::git::snapshot::removed_but_kept;

/// The most of one file that is searched for the marks of a conflict.
const LONGEST_SEARCHED: u64 = 8 * 1024 * 1024;

/// Why the file has no tick.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(in super::super) enum NoTick {
    /// It is in conflict, and an act that Git was stopped in is under way or its marks stand.
    Conflict,
    /// It was taken out of Git and still stands on disk, whose text a commit would take.
    RemovedKept,
    /// The folder is a repository, and its changes are committed there.
    OwnRepository,
    /// Only this repository's own config names its filter, which Atlas does not start.
    Filter,
    /// The names differ only in letter case, which this disk does not tell apart.
    LetterCase,
    /// A new file outside a sparse checkout, which Git does not take.
    Sparse,
    /// Git finds nothing to commit in it alone: only its line ends differ, it is again as the last
    /// commit has it, or its edit is one Git was told not to look at.
    LineEnds,
}

/// What a listing alone does not say of its files.
#[derive(Debug, Default)]
pub(in super::super) struct Judged {
    reasons: HashMap<String, NoTick>,
    differences: HashMap<String, Difference>,
    /// By name, the `filter` and `diff` attributes where they are set.
    attributes: HashMap<String, Attributes>,
}

#[derive(Debug, Default, Clone)]
struct Attributes {
    filter: Option<String>,
    is_never_compared: bool,
    marker: Option<usize>,
}

impl Judged {
    pub(in super::super) fn no_tick(&self, file: &ChangedFile) -> Option<NoTick> {
        self.reasons.get(&file.path).copied()
    }

    /// How a file that the last commit has differs from it; `None` for a new one as well.
    pub(in super::super) fn difference(&self, file: &ChangedFile) -> Option<Difference> {
        self.differences.get(&file.path).copied()
    }

    pub(in super::super) fn is_large_file(&self, file: &ChangedFile) -> bool {
        let attributes = self.attributes.get(&file.path);
        attributes.and_then(|it| it.filter.as_deref()) == Some("lfs")
    }

    /// Whether the repository says that no lines of the file are compared.
    pub(in super::super) fn is_never_compared(&self, file: &ChangedFile) -> bool {
        let attributes = self.attributes.get(&file.path);
        attributes.is_some_and(|it| it.is_never_compared)
    }
}

/// Why each of `files`, all of them of `listing`, cannot be written on its own, where one cannot.
pub(in super::super) fn judge(
    repo_root: &Path,
    listing: &Listing,
    files: &[ChangedFile],
    operation: Option<OperationInProgress>,
) -> Result<Judged, String> {
    if files.is_empty() {
        return Ok(Judged::default());
    }
    let names: Vec<String> = files.iter().map(|file| file.path.clone()).collect();
    let (filtered, attributes, kept, unregistered, outside) = std::thread::scope(|scope| {
        let filtered = scope.spawn(|| filtered_files(repo_root, &[], Filtered::Stored(&names)));
        let attributes = scope.spawn(|| attributes(repo_root, &names));
        let kept = scope.spawn(|| kept_on_disk(repo_root, files));
        let unregistered = scope.spawn(|| unregistered(repo_root, files));
        let outside = outside_the_checkout(repo_root, files);
        (
            super::joined(filtered),
            super::joined(attributes),
            super::joined(kept),
            super::joined(unregistered),
            outside,
        )
    });
    let filtered = filtered??;
    let head = listing.head.as_deref();
    let differences = head.map_or_else(
        || Ok(HashMap::new()),
        |head| differences(repo_root, head, files, &filtered),
    )?;
    let mut judged = Judged {
        reasons: HashMap::new(),
        differences,
        attributes: attributes??,
    };
    let (kept, unregistered, outside) = (kept??, unregistered??, outside?);
    let folded = same_name_to_the_disk(repo_root, files)?;
    for file in files {
        let is_in = |names: &BTreeSet<String>| names.contains(&file.path);
        let reason = if file.how == How::Conflict {
            let is_settled = operation.is_none() && is_settled(repo_root, file, &judged)?;
            (!is_settled).then_some(NoTick::Conflict)
        } else if file.known == Known::NewRepository || is_in(&unregistered) {
            Some(NoTick::OwnRepository)
        } else if is_in(&kept) {
            Some(NoTick::RemovedKept)
        } else if filtered.binary_search(&file.path).is_ok() {
            Some(NoTick::Filter)
        } else if is_in(&folded) {
            Some(NoTick::LetterCase)
        } else if is_in(&outside) {
            Some(NoTick::Sparse)
        } else {
            holds_nothing_to_commit(file, &judged).then_some(NoTick::LineEnds)
        };
        judged
            .reasons
            .extend(reason.map(|reason| (file.path.clone(), reason)));
    }
    Ok(judged)
}

/// The names among `files` that were taken out of Git and still stand on disk.
fn kept_on_disk(repo_root: &Path, files: &[ChangedFile]) -> Result<BTreeSet<String>, String> {
    if !files.iter().any(|file| file.how == How::Deleted) {
        return Ok(BTreeSet::new());
    }
    let kept = removed_but_kept(repo_root, ".")?;
    Ok(kept.iter().map(|name| readable(name)).collect())
}

/// The folders whose commit this repository cannot take: a repository that `.gitmodules` does not
/// name, whose pointer nobody else could follow, and one with nothing but changes of its own.
fn unregistered(repo_root: &Path, files: &[ChangedFile]) -> Result<BTreeSet<String>, String> {
    let repositories: Vec<&ChangedFile> = files
        .iter()
        .filter(|file| file.is_repository() && file.disk_mode == Mode::Repository)
        .collect();
    if repositories.is_empty() {
        return Ok(BTreeSet::new());
    }
    let mut registered = BTreeSet::new();
    if repo_root.join(".gitmodules").is_file() {
        let paths = [
            "config",
            "-z",
            "--file",
            ".gitmodules",
            "--get-regexp",
            r"^submodule\..*\.path$",
        ];
        // It ends with an error, too, when no line matches.
        let answer = run_git_with_input(repo_root, &paths, b"")?;
        let lines = names_of(&answer.stdout);
        registered.extend(
            lines
                .iter()
                .filter_map(|line| Some(line.split_once('\n')?.1.to_string())),
        );
    }
    let is_own = |file: &&ChangedFile| {
        let is_new = file.old_mode != Mode::Repository;
        let only_inside = file.inside.is_some_and(|inside| !inside.is_moved);
        (is_new && !registered.contains(&file.path))
            || (!is_new && only_inside && file.staged == super::Staged::Nothing)
    };
    Ok(repositories
        .into_iter()
        .filter(is_own)
        .map(|file| file.path.clone())
        .collect())
}

/// The new files among `files` that a sparse checkout leaves out. A Git before 2.41 does not tell
/// them, and then none is named here: the commit says it.
fn outside_the_checkout(
    repo_root: &Path,
    files: &[ChangedFile],
) -> Result<BTreeSet<String>, String> {
    let new: Vec<&str> = files
        .iter()
        .filter(|file| file.known == Known::New)
        .map(|file| file.path.as_str())
        .collect();
    let sparse = ["config", "--type=bool", "--get", "core.sparseCheckout"];
    if new.is_empty() || run_git(repo_root, &sparse)?.stdout.trim() != "true" {
        return Ok(BTreeSet::new());
    }
    let rules = ["sparse-checkout", "check-rules", "-z"];
    let names = ended_by_nul(new.iter().copied());
    let answer = run_git_with_input(repo_root, &rules, &names)?;
    if !answer.success() {
        return Ok(BTreeSet::new());
    }
    let laid_out = names_of(&answer.stdout);
    Ok(new
        .into_iter()
        .filter(|name| !laid_out.contains(*name))
        .map(str::to_string)
        .collect())
}

/// The files whose old and new name find one file on this disk: a rename in the index, or a removal
/// and a new file where Git was told that the disk tells the names apart.
fn same_name_to_the_disk(
    repo_root: &Path,
    files: &[ChangedFile],
) -> Result<BTreeSet<String>, String> {
    let held = HeldFiles::of(repo_root);
    let mut same = BTreeSet::new();
    let mut is_removed_in_name_alone = false;
    for file in files.iter().filter(|file| file.known == Known::Tracked) {
        if let Some(old) = &file.old_path {
            // Its old name alone says nothing: `add -N` of the new one leaves the old in the index.
            if held.on_disk(old.as_bytes()) == held.on_disk(file.path.as_bytes()) {
                same.insert(file.path.clone());
            }
        } else if file.how == How::Deleted
            && std::fs::symlink_metadata(repo_root.join(&file.path)).is_ok_and(|it| it.is_file())
            && held.on_disk(file.path.as_bytes()) != file.path.as_bytes()
        {
            is_removed_in_name_alone = true;
            same.insert(file.path.clone());
        }
    }
    if is_removed_in_name_alone {
        for file in files.iter().filter(|file| file.known == Known::New) {
            if held.holds(file.path.as_bytes())? {
                same.insert(file.path.clone());
            }
        }
    }
    Ok(same)
}

fn holds_nothing_to_commit(file: &ChangedFile, judged: &Judged) -> bool {
    match file.known {
        Known::Unseen => true,
        Known::New | Known::NewRepository => false,
        Known::Tracked => {
            let is_mode_alone = file.old_mode != file.disk_mode;
            !file.is_repository()
                && file.how != How::Renamed
                && !is_mode_alone
                && match judged.difference(file) {
                    None => true,
                    Some(Difference::Lines { added, removed }) => added == 0 && removed == 0,
                    Some(Difference::Binary) => false,
                }
        }
    }
}

/// Whether a conflict that no act under way holds was settled by hand: the file has a text on both
/// sides, no mark of its own size is left, and it is no longer our side as it was.
fn is_settled(repo_root: &Path, file: &ChangedFile, judged: &Judged) -> Result<bool, String> {
    let Some((ours, true)) = &file.sides else {
        return Ok(false);
    };
    let is_text = !ours.is_empty()
        && file.disk_mode.is_text_or_binary()
        && !matches!(judged.difference(file), None | Some(Difference::Binary));
    if !is_text {
        return Ok(false);
    }
    let read = read_without_links(repo_root, &repo_root.join(&file.path), LONGEST_SEARCHED);
    let FileOnDisk::Read(text) = read else {
        return Ok(false);
    };
    let attributes = judged.attributes.get(&file.path);
    let size = attributes.and_then(|it| it.marker).unwrap_or(7);
    Ok(!holds_a_mark(&text, size) && one_difference(repo_root, ours, &file.path)?.is_some())
}

/// Whether a line starts or ends a conflict, with marks of `size`. The line between the sides is
/// none: a heading of Markdown looks the same.
fn holds_a_mark(text: &[u8], size: usize) -> bool {
    text.split(|byte| *byte == b'\n').any(|line| {
        let is_mark = |mark: u8| {
            line.iter().take_while(|byte| **byte == mark).count() == size
                && line.get(size).is_none_or(|next| next.is_ascii_whitespace())
        };
        is_mark(b'<') || is_mark(b'>')
    })
}

fn attributes(repo_root: &Path, names: &[String]) -> Result<HashMap<String, Attributes>, String> {
    let ask = [
        "check-attr",
        "-z",
        "--stdin",
        "filter",
        "diff",
        "conflict-marker-size",
    ];
    let names = ended_by_nul(names.iter().map(String::as_str));
    let answer = printed(repo_root, &ask, &names)?;
    let mut fields = answer.split(|byte| *byte == 0).map(readable);
    let mut found: HashMap<String, Attributes> = HashMap::new();
    while let (Some(name), Some(attribute), Some(value)) =
        (fields.next(), fields.next(), fields.next())
    {
        if value == "unspecified" {
            continue;
        }
        let of_file = found.entry(name).or_default();
        match attribute.as_str() {
            "filter" => of_file.filter = Some(value),
            "diff" => of_file.is_never_compared = value == "unset",
            _ => of_file.marker = value.parse().ok().filter(|size| *size > 0),
        }
    }
    Ok(found)
}
