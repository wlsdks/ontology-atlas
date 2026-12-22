//! The files a merge would write over that Git holds no copy of. Git's merge refuses to replace an
//! untracked file, but takes an ignored one, or a folder of them, away without a word: ignored means
//! expendable to Git, and to a person it is where the keys are.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use hardened_git::GitOutput;

use crate::coded_error::coded;
use crate::git::classify::{classified_error_string, classify_git_error, git_error_text};
use crate::git::held_files::{HeldFiles, bytes_of, readable};
use crate::git::remote::merge_terms::{MergeTerms, not_foreseeable};
use crate::git::runner::{run_git, run_network_git_bytes};
use crate::git::unseen_edits::unseen_edits;

/// What stands on disk where merging `heads` into `HEAD` would write a file, and is ignored or
/// untracked: each file, or the folder (ending in `/`) in which Git holds nothing. An edit Git was
/// told not to show is named too, where the merge would undo it. In order of name.
///
/// Refuses when the merge cannot be told beforehand ([`not_foreseeable`]).
pub(super) fn files_in_the_way(repo_root: &Path, heads: &[String]) -> Result<Vec<String>, String> {
    let mut brings = Vec::new();
    let mut has_own_commits = false;
    for head in heads {
        let (own, theirs) = commits_apart(repo_root, head)?;
        if theirs > 0 {
            brings.push(head);
            has_own_commits |= own > 0;
        }
    }
    let head = match brings[..] {
        [] => return Ok(Vec::new()),
        [head] => head,
        // Another strategy merges several at once.
        _ => return Err(not_foreseeable("branch.<name>.merge")),
    };
    let terms = MergeTerms::read(repo_root)?;
    let forwards = !has_own_commits && terms.may_forward && terms.known().is_ok();
    let coming = if forwards {
        changes(repo_root, &["HEAD", head])?
    } else {
        merged(repo_root, head, &terms)?
    };

    let held = HeldFiles::of(repo_root);
    let mut found = BTreeSet::new();
    for (name, change) in &coming {
        match change.kind {
            Kind::Gone => {}
            // Its own place holds the file Git knows; a link may stand for one of its folders.
            Kind::Edited => {
                look_above(&held, name, &mut found)?;
            }
            Kind::New => look_at(&held, name, change.is_repository, &mut found)?,
        }
    }
    if !forwards || terms.sets_aside {
        found.extend(taken_by_a_reset(
            repo_root, &held, &coming, forwards, &terms,
        )?);
    }
    Ok(found.iter().map(|name| readable(name)).collect())
}

/// How many commits `HEAD` has that `head` does not, and the other way round.
fn commits_apart(repo_root: &Path, head: &str) -> Result<(u64, u64), String> {
    let range = format!("HEAD...{head}");
    let out = run_git(repo_root, &["rev-list", "--left-right", "--count", &range])?;
    let counts = out.stdout.trim().split_once('\t');
    counts
        .and_then(|(own, theirs)| Some((own.parse().ok()?, theirs.parse().ok()?)))
        .ok_or_else(|| coded("git-command-failed", "git rev-list"))
}

/// What a change does to the file of its name.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Gone,
    Edited,
    /// New, or a file of another kind, which Git writes as a new one.
    New,
}

struct Change {
    kind: Kind,
    /// Another repository's commit: of that Git makes a folder, or leaves the one that is there.
    is_repository: bool,
}

/// Files by name, and what changes in each.
type Changes = BTreeMap<Vec<u8>, Change>;

/// What `git diff` finds between two commits, or a commit and the disk. `--no-renames` lists where a
/// rename lands as a new name.
fn changes(repo_root: &Path, between: &[&str]) -> Result<Changes, String> {
    let mut args = vec![
        "diff",
        "--raw",
        "-z",
        "--no-renames",
        "--ignore-submodules=none",
    ];
    args.extend(between);
    args.push("--");
    let out = run_network_git_bytes(repo_root, &args)?;
    if !out.success() {
        return Err(refusal(out));
    }
    let fields = out.stdout.split(|byte| *byte == 0);
    let fields: Vec<_> = fields.filter(|field| !field.is_empty()).collect();
    // `:<old mode> <new mode> <old id> <new id> <status>`, then the name.
    let (entries, _) = fields.as_chunks::<2>();
    let entries = entries.iter().map(|[facts, name]| {
        let kind = match facts.last() {
            Some(b'D') => Kind::Gone,
            Some(b'M') => Kind::Edited,
            _ => Kind::New,
        };
        let is_repository = facts.split(|byte| *byte == b' ').nth(1) == Some(b"160000");
        (
            name.to_vec(),
            Change {
                kind,
                is_repository,
            },
        )
    });
    Ok(entries.collect())
}

/// What the merge of `head` leaves in `HEAD`, asked of the merge's own result: a file a rename on
/// either side moves is found where the merge puts it.
fn merged(repo_root: &Path, head: &str, terms: &MergeTerms) -> Result<Changes, String> {
    terms.known()?;
    let mut merge = vec!["merge-tree", "--write-tree", "--no-messages", "-z"];
    for option in &terms.options {
        merge.extend(["-X", option]);
    }
    if terms.allows_unrelated {
        merge.push("--allow-unrelated-histories");
    }
    merge.extend(["HEAD", head]);
    let out = run_network_git_bytes(repo_root, &merge)?;
    match out.code {
        // 1 is a merge with conflicts, which has a tree too.
        Some(0 | 1) => {
            let tree = out.stdout.split(|byte| *byte == 0).next();
            let tree = tree.and_then(|tree| std::str::from_utf8(tree).ok());
            changes(repo_root, &["HEAD", tree.unwrap_or_default()])
        }
        // An option this Git does not know: it is older than 2.38, or than `-X` here.
        Some(129) => merged_by_name(repo_root, head, terms),
        _ => Err(refusal(out)),
    }
}

/// [`merged`] for a Git that cannot merge into a tree: what differs in `head`, when `head` changed it
/// since the two parted. That is where the merge writes as long as nobody renamed a file; with a
/// rename only the merge itself knows.
fn merged_by_name(repo_root: &Path, head: &str, terms: &MergeTerms) -> Result<Changes, String> {
    const OLD_GIT: &str = "git < 2.38";
    if !terms.options.is_empty() || terms.allows_unrelated {
        return Err(not_foreseeable(OLD_GIT));
    }
    let theirs = format!("HEAD...{head}");
    for side in [&theirs, &format!("{head}...HEAD")] {
        let renames = [
            "diff",
            "--name-only",
            "--diff-filter=R",
            "-M",
            "-l7000",
            side,
            "--",
        ];
        let out = run_network_git_bytes(repo_root, &renames)?;
        if !out.success() {
            return Err(refusal(out));
        }
        if !out.stdout.is_empty() {
            return Err(not_foreseeable(OLD_GIT));
        }
    }
    let changed = changes(repo_root, &[&theirs])?;
    let mut coming = changes(repo_root, &["HEAD", head])?;
    coming.retain(|name, _| changed.contains_key(name));
    Ok(coming)
}

/// Why `git` gave no answer, as a pull would have said it.
fn refusal(run: GitOutput) -> String {
    classified_error_string(&classify_git_error(&git_error_text(&run.into()), "pull"))
}

/// What `git` would lose by putting every tracked file back as the last commit has it. It does so
/// before a merge that sets edits aside, and when it gives a merge of two sides up over edits. The
/// edits it can see come back after; what stands in a tracked file's place, and an edit it was told
/// not to show, do not.
fn taken_by_a_reset(
    repo_root: &Path,
    held: &HeldFiles<'_>,
    coming: &Changes,
    forwards: bool,
    terms: &MergeTerms,
) -> Result<BTreeSet<Vec<u8>>, String> {
    let mut found = BTreeSet::new();
    let on_disk = changes(repo_root, &["--ignore-submodules=all", "HEAD"])?;
    let is_staged = !changes(repo_root, &["--cached", "HEAD"])?.is_empty();
    let unseen = unseen_edits(repo_root, ".")?;
    let collides = |(name, change): (&Vec<u8>, &Change)| {
        // A file that is only missing is written again.
        change.kind != Kind::Gone && coming.contains_key(name)
    };
    let sets_aside = terms.sets_aside && (is_staged || !on_disk.is_empty());
    let gives_up = !forwards
        && (unseen.iter().any(|name| coming.contains_key(name))
            || (!terms.sets_aside && (is_staged || on_disk.iter().any(collides))));
    if sets_aside || gives_up {
        for (name, _) in on_disk.iter().filter(|(_, it)| it.kind != Kind::Edited) {
            look_at(held, name, false, &mut found)?;
        }
    }
    if gives_up {
        found.extend(unseen);
    }
    Ok(found)
}

/// Adds to `found` the file or link that stands for one of the folders of `name`, which the merge
/// would take away to write there. True when the folders are there or are not needed yet.
fn look_above(
    held: &HeldFiles<'_>,
    name: &[u8],
    found: &mut BTreeSet<Vec<u8>>,
) -> Result<bool, String> {
    let ends = name.iter().enumerate().filter(|(_, byte)| **byte == b'/');
    for folder in ends.filter_map(|(end, _)| name.get(..end)) {
        match stands_at(held, folder)? {
            None => return Ok(true),
            Some(stands) if stands.is_dir() => {}
            Some(_) => {
                if !held.holds(folder)? {
                    found.insert(held.on_disk(folder));
                }
                return Ok(false);
            }
        }
    }
    Ok(true)
}

/// Adds to `found` what the merge would take away to write the new file `name`: what stands for one
/// of its folders, else the file there, or what Git does not hold in a folder there.
fn look_at(
    held: &HeldFiles<'_>,
    name: &[u8],
    is_repository: bool,
    found: &mut BTreeSet<Vec<u8>>,
) -> Result<(), String> {
    if !look_above(held, name, found)? {
        return Ok(());
    }
    let Some(stands) = stands_at(held, name)? else {
        return Ok(());
    };
    if !stands.is_dir() {
        if !held.holds(name)? {
            found.insert(held.on_disk(name));
        }
        return Ok(());
    }
    if is_repository {
        return Ok(());
    }
    not_held_in(held, held.on_disk(name), found)
}

/// What `name` finds on disk; a link is itself, not what it points at.
fn stands_at(held: &HeldFiles<'_>, name: &[u8]) -> Result<Option<fs::Metadata>, String> {
    match fs::symlink_metadata(held.path(name)) {
        Ok(stands) => Ok(Some(stands)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(unread(name, &error)),
    }
}

/// Adds the files in `folder` that Git does not hold, or `folder/` when it holds none there.
fn not_held_in(
    held: &HeldFiles<'_>,
    folder: Vec<u8>,
    found: &mut BTreeSet<Vec<u8>>,
) -> Result<(), String> {
    let mut folders = vec![folder];
    while let Some(folder) = folders.pop() {
        if !held.holds_below(&folder)? {
            if holds_a_file(&held.path(&folder)).map_err(|error| unread(&folder, &error))? {
                found.insert([folder.as_slice(), b"/"].concat());
            }
            continue;
        }
        let entries = fs::read_dir(held.path(&folder)).map_err(|error| unread(&folder, &error))?;
        for entry in entries {
            let entry = entry.map_err(|error| unread(&folder, &error))?;
            let kind = entry.file_type().map_err(|error| unread(&folder, &error))?;
            let name = [folder.as_slice(), &bytes_of(entry.file_name())].join(&b'/');
            if kind.is_dir() {
                folders.push(name);
            } else if !held.holds(&name)? {
                found.insert(name);
            }
        }
    }
    Ok(())
}

/// Whether anything but folders lies in `folder`, at any depth.
fn holds_a_file(folder: &Path) -> std::io::Result<bool> {
    let mut folders = vec![folder.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder)? {
            let entry = entry?;
            if !entry.file_type()?.is_dir() {
                return Ok(true);
            }
            folders.push(entry.path());
        }
    }
    Ok(false)
}

/// What stands there cannot be told, so nothing is pulled over it.
fn unread(name: &[u8], error: &std::io::Error) -> String {
    coded("git-command-failed", format!("{}: {error}", readable(name)))
}
