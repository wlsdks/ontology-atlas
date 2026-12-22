//! The files a merge would write over that Git holds no copy of. Git's merge refuses to replace an
//! untracked file, but takes an ignored one, or a folder of them, away without a word: ignored means
//! expendable to Git, and to a person it is where the keys are.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use crate::coded_error::coded;
use crate::git::classify::{classified_error_string, classify_git_error, git_error_text};
use crate::git::held_files::{HeldFiles, bytes_of, readable};
use crate::git::runner::run_network_git_bytes;

/// What stands on disk where merging `heads` into `HEAD` would write a file that `HEAD` does not
/// have, and is ignored or untracked: each file, or the folder (ending in `/`) in which Git holds
/// nothing. In order of name.
pub(super) fn files_in_the_way(repo_root: &Path, heads: &[String]) -> Result<Vec<String>, String> {
    let mut arriving = Arriving::new();
    for head in heads {
        arriving.extend(arriving_with(repo_root, head)?);
    }
    let held = HeldFiles::of(repo_root);
    let mut found = BTreeSet::new();
    for (name, is_repository) in &arriving {
        look_at(&held, name, *is_repository, &mut found)?;
    }
    Ok(found.iter().map(|name| readable(name)).collect())
}

/// Files that a merge brings, by name, and whether one is another repository's commit: of that Git
/// makes a folder, or leaves the one that is there alone.
type Arriving = BTreeMap<Vec<u8>, bool>;

/// What merging `head` writes that `HEAD` does not have, and what it turns into another kind of
/// file. Asked of the merge's own result, so a file a rename on either side moves is found where the
/// merge puts it, and `--no-renames` lists where a rename lands as a new name.
fn arriving_with(repo_root: &Path, head: &str) -> Result<Arriving, String> {
    let merge = [
        "merge-tree",
        "--write-tree",
        "--no-messages",
        "-z",
        "HEAD",
        head,
    ];
    let merged = run_network_git_bytes(repo_root, &merge)?;
    let tree = merged.stdout.split(|byte| *byte == 0).next();
    // 1 is a merge with conflicts, which has a tree too.
    let tree = tree
        .filter(|_| matches!(merged.code, Some(0 | 1)))
        .and_then(|tree| std::str::from_utf8(tree).ok())
        .filter(|tree| !tree.is_empty());
    if let Some(tree) = tree {
        return changed_kind(repo_root, &["HEAD", tree])?
            .ok_or_else(|| coded("git-command-failed", "git diff"));
    }
    // Git before 2.38 has no such merge. What `head` holds and `HEAD` does not counts then, when
    // `head` changed it since the two parted; a folder this side renamed is not followed.
    let since_base = format!("HEAD...{head}");
    let (Some(mut new), Some(changed)) = (
        changed_kind(repo_root, &["HEAD", head])?,
        changed_names(repo_root, &since_base)?,
    ) else {
        // The two have no common commit, which a merge refuses in the words Git just used.
        let info = classify_git_error(&git_error_text(&merged.into()), "pull");
        return Err(classified_error_string(&info));
    };
    new.retain(|name, _| changed.contains(name));
    Ok(new)
}

/// The fields `git diff` prints between two commits, `None` when it cannot compare them.
fn diff_fields(repo_root: &Path, options: &[&str]) -> Result<Option<Vec<Vec<u8>>>, String> {
    let mut args = vec!["diff", "-z", "--no-renames", "--ignore-submodules=none"];
    args.extend(options);
    args.push("--");
    let out = run_network_git_bytes(repo_root, &args)?;
    let fields = out.stdout.split(|byte| *byte == 0);
    Ok(out.success().then(|| {
        fields
            .filter(|field| !field.is_empty())
            .map(<[u8]>::to_vec)
            .collect()
    }))
}

/// The files that are new, or another kind of file, in the second of `trees`.
fn changed_kind(repo_root: &Path, trees: &[&str]) -> Result<Option<Arriving>, String> {
    let mut options = vec!["--raw", "--diff-filter=AT"];
    options.extend(trees);
    let Some(fields) = diff_fields(repo_root, &options)? else {
        return Ok(None);
    };
    // `:<old mode> <new mode> <old id> <new id> <status>`, then the name.
    let (entries, _) = fields.as_chunks::<2>();
    let is_repository = |facts: &[u8]| facts.split(|byte| *byte == b' ').nth(1) == Some(b"160000");
    Ok(Some(
        entries
            .iter()
            .map(|[facts, name]| (name.clone(), is_repository(facts)))
            .collect(),
    ))
}

fn changed_names(repo_root: &Path, range: &str) -> Result<Option<BTreeSet<Vec<u8>>>, String> {
    let fields = diff_fields(repo_root, &["--name-only", "--diff-filter=d", range])?;
    Ok(fields.map(|names| names.into_iter().collect()))
}

/// Adds to `found` what the merge would take away to write `name`: a file or link where one of its
/// folders must be, else the file there, or what Git does not hold in a folder there.
fn look_at(
    held: &HeldFiles<'_>,
    name: &[u8],
    is_repository: bool,
    found: &mut BTreeSet<Vec<u8>>,
) -> Result<(), String> {
    let ends = name.iter().enumerate().filter(|(_, byte)| **byte == b'/');
    let ways = ends.map(|(end, _)| end).chain([name.len()]);
    for way in ways.filter_map(|end| name.get(..end)) {
        let stands = match fs::symlink_metadata(held.path(way)) {
            Ok(stands) => stands,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(unread(way, &error)),
        };
        if !stands.is_dir() {
            if !held.holds(way)? {
                found.insert(held.on_disk(way));
            }
            return Ok(());
        }
    }
    if is_repository {
        return Ok(());
    }
    not_held_in(held, held.on_disk(name), found)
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
