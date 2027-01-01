//! Edits that `git status` never names, because Git was told not to look at their files
//! (`git update-index --assume-unchanged`, `--skip-worktree`). `git worktree remove` trusts the same
//! status, so a folder that looks clean by it can still hold a person's work.

use crate::classify::first_nonempty_line;
use std::borrow::Cow;
use std::fs;
use std::io;
use std::path::Path;

use hardened_git::GitOutput;

use crate::runner::{LocalRun, run_local, run_local_with_input};

/// A file Git does not look at, as the index holds it.
struct UnwatchedFile<'a> {
    path: &'a str,
    indexed_id: &'a str,
}

/// The files of `worktree` that Git does not look at and whose content the index does not hold. One
/// that is gone is none: nothing of it can be lost. One that cannot be compared is counted as edited.
///
/// `git_options` go before each subcommand, for a caller that names the repository and its worktree
/// itself; `run_in` is the folder Git starts in.
pub fn edits_hidden_from_status(
    run_in: &Path,
    git_options: &[&str],
    worktree: &Path,
) -> Result<Vec<String>, String> {
    let list_index = [git_options, &["ls-files", "-z", "-v", "--stage"]].concat();
    let index = stdout_of(run_local(run_in, LocalRun::Read, &list_index)?)?;

    let mut edited = Vec::new();
    let mut unwatched_files = Vec::new();
    for entry in index.split(|byte| *byte == 0) {
        match parse_unwatched(entry) {
            None => {}
            Some(Err(unreadable_path)) => edited.push(unreadable_path.into_owned()),
            Some(Ok(file)) => match fs::symlink_metadata(worktree.join(file.path)) {
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Ok(facts) if facts.is_file() => unwatched_files.push(file),
                _ => edited.push(file.path.to_string()),
            },
        }
    }
    if unwatched_files.is_empty() {
        return Ok(edited);
    }

    let paths_on_disk: String = unwatched_files
        .iter()
        .map(|file| format!("{}\n", worktree.join(file.path).to_string_lossy()))
        .collect();
    let hash_files = [
        git_options,
        &["hash-object", "--no-filters", "--stdin-paths"],
    ]
    .concat();
    let hashed = run_local_with_input(
        run_in,
        LocalRun::Read,
        &hash_files,
        paths_on_disk.as_bytes(),
    )?;
    let ids_on_disk = stdout_of(hashed)?;
    let ids_on_disk = String::from_utf8_lossy(&ids_on_disk);
    let ids_on_disk = ids_on_disk.lines().chain(std::iter::repeat(""));
    edited.extend(
        unwatched_files
            .iter()
            .zip(ids_on_disk)
            .filter(|(file, id_on_disk)| file.indexed_id != *id_on_disk)
            .map(|(file, _)| file.path.to_string()),
    );
    Ok(edited)
}

/// Reads one `<tag> <mode> <id> <stage>\t<path>`; `None` for a file Git looks at, whose tag is a
/// capital letter other than `S`. `Err` holds a path that cannot be handed to Git line by line.
fn parse_unwatched(entry: &[u8]) -> Option<Result<UnwatchedFile<'_>, Cow<'_, str>>> {
    let tab = entry.iter().position(|byte| *byte == b'\t')?;
    let (facts, path) = entry.split_at_checked(tab)?;
    let path = path.strip_prefix(b"\t")?;
    let mut facts = std::str::from_utf8(facts).ok()?.split(' ');
    let tag = facts.next()?;
    if tag != "S" && !tag.starts_with(|letter: char| letter.is_ascii_lowercase()) {
        return None;
    }
    let indexed_id = facts.nth(1)?;
    Some(match std::str::from_utf8(path) {
        Ok(path) if !path.contains('\n') => Ok(UnwatchedFile { path, indexed_id }),
        _ => Err(String::from_utf8_lossy(path)),
    })
}

/// What Git printed, or the first line of what it said against the question.
fn stdout_of(output: GitOutput) -> Result<Vec<u8>, String> {
    if output.success() {
        return Ok(output.stdout);
    }
    let said = first_nonempty_line(&output.stderr_text());
    Err(said.unwrap_or_else(|| "git".into()))
}
