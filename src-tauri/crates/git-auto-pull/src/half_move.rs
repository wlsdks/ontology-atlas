//! What a move that stopped on the way left in the folder, told apart from the person's own edits by content.

use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::Path;

use git_calls::runner::{run_git, run_git_with_input};
use git_calls::worktree_places::open_regular_no_follow;

use crate::looking::changed_files;

const NOTHING: &str = "000000";
const LINK: &str = "120000";
/// Longer than this, a file cut off halfway counts as the person's: that can cost nobody an edit.
const CUT_OFF_LIMIT: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Left {
    /// The changed files that hold what came, or are missing on the way there.
    pub(crate) by_the_move: Vec<String>,
    /// Another changed file is there: the person's.
    pub(crate) has_others: bool,
}

/// What the move wrote for a file: its mode and the name of its content.
type Came = (String, String);

/// The changed files of `folder`, after a move of its branch `from` one commit `to` another did not end.
pub(crate) fn left_by(folder: &Path, from: &str, to: &str) -> Result<Left, String> {
    let changed = changed_files(folder)?;
    let mut left = Left::default();
    if changed.is_empty() {
        return Ok(left);
    }
    let came = brought(folder, from, to)?;
    let mut whole: Vec<(String, &Came)> = Vec::new();
    for file in changed {
        // A name that is no text was read with a letter in its place, and would seem to be missing.
        let is_readable = !file.path.contains(['\n', char::REPLACEMENT_CHARACTER]);
        let Some(came) = came.get(&file.path).filter(|_| is_readable) else {
            left.has_others = true;
            continue;
        };
        match fs::symlink_metadata(folder.join(&file.path)) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                left.by_the_move.push(file.path);
            }
            Ok(there) if there.is_file() && came.0 != NOTHING && came.0 != LINK => {
                whole.push((file.path, came));
            }
            Ok(there) if there.is_symlink() && came.0 == LINK => {
                let to =
                    fs::read_link(folder.join(&file.path)).map_err(|error| error.to_string())?;
                let is_it = to.as_os_str().as_encoded_bytes() == content(folder, &came.1)?;
                left.takes(file.path, is_it);
            }
            _ => left.has_others = true,
        }
    }
    let names: Vec<&str> = whole.iter().map(|(name, _)| name.as_str()).collect();
    let stored = stored_as(folder, &names)?;
    for ((name, came), stored) in whole.into_iter().zip(stored) {
        let is_it = stored == came.1 || is_cut_off(folder, &name, &came.1);
        left.takes(name, is_it);
    }
    left.by_the_move.sort_unstable();
    Ok(left)
}

impl Left {
    fn takes(&mut self, name: String, is_by_the_move: bool) {
        if is_by_the_move {
            self.by_the_move.push(name);
        } else {
            self.has_others = true;
        }
    }
}

fn brought(folder: &Path, from: &str, to: &str) -> Result<HashMap<String, Came>, String> {
    let args = ["diff-tree", "-r", "-z", "--raw", "--no-renames", from, to];
    let out = run_git(folder, &args)?;
    if !out.success {
        return Err(format!("git diff-tree: {}", out.stderr.trim()));
    }
    // `:<mode> <mode> <content> <content> <how>` and the name, each ended by a NUL.
    let mut words = out.stdout.split('\0');
    let mut came = HashMap::new();
    while let (Some(how), Some(name)) = (words.next(), words.next()) {
        let mut parts = how.split(' ').skip(1);
        if let (Some(mode), Some(content)) = (parts.next(), parts.nth(1)) {
            came.insert(name.to_string(), (mode.to_string(), content.to_string()));
        }
    }
    Ok(came)
}

/// The name of the content each file has as Git would store it.
fn stored_as(folder: &Path, names: &[&str]) -> Result<Vec<String>, String> {
    if names.is_empty() {
        return Ok(Vec::new());
    }
    let asked = names.join("\n") + "\n";
    let args = ["hash-object", "--stdin-paths"];
    let out = run_git_with_input(folder, &args, asked.as_bytes())?;
    let stored: Vec<String> = out.stdout_text().lines().map(String::from).collect();
    if out.success() && stored.len() == names.len() {
        Ok(stored)
    } else {
        Err(format!("git hash-object: {}", out.stderr_text().trim()))
    }
}

fn content(folder: &Path, name: &str) -> Result<Vec<u8>, String> {
    let out = run_git_with_input(folder, &["cat-file", "blob", name], b"")?;
    if out.success() {
        Ok(out.stdout)
    } else {
        Err(format!("git cat-file: {}", out.stderr_text().trim()))
    }
}

/// Whether the file holds only the beginning of what came, as where the disk filled up. Nothing in it is
/// lost with it.
fn is_cut_off(folder: &Path, name: &str, came: &str) -> bool {
    let Some(file) = open_regular_no_follow(&folder.join(name)) else {
        return false;
    };
    let mut held = Vec::new();
    let is_read = file.take(CUT_OFF_LIMIT).read_to_end(&mut held).is_ok();
    is_read && content(folder, came).is_ok_and(|whole| whole.starts_with(&held))
}
