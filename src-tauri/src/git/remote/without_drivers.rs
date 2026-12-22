//! A merge that only looks runs none of the merge drivers a config names. `git merge-tree` starts them
//! as `git merge` does, and a driver may write the file in the folder itself (`%P`), as one for lock
//! files does: the look would leave an edit there, and the merge after it would stop at that.

use std::collections::BTreeMap;
use std::path::Path;

use super::merge_terms::not_foreseeable;
use crate::coded_error::coded;
use crate::git::runner::run_git;

/// Stands in for a driver. What that would make of the text is not known, so the file counts as
/// written and in conflict. This side's text and a line is neither side's own, and stays close enough
/// to both that Git still finds the file where one of them moved it.
const STAND_IN: &str = "echo atlas >> %A; exit 1";

/// The `-c` pairs that put [`STAND_IN`] in the place of every driver, whichever file gives a path its
/// `merge` attribute. A driver that is only the word for keeping this side's text stays.
pub(super) fn without_drivers(repo_root: &Path) -> Result<Vec<String>, String> {
    let named = ["config", "-z", "--get-regexp", r"^merge\..*\.driver$"];
    let out = run_git(repo_root, &named)?;
    // Without one, Git answers with 1 and says nothing.
    if !out.success && !out.stderr.trim().is_empty() {
        return Err(coded("git-command-failed", out.stderr.trim()));
    }
    let entries = out.stdout.split_terminator('\0');
    // Of several values the last is the one Git uses.
    let drivers: BTreeMap<_, _> = entries
        .map(|entry| entry.split_once('\n').unwrap_or((entry, "")))
        .collect();
    let mut pairs = Vec::new();
    for (key, command) in drivers {
        if ["true", ":"].contains(&command.trim()) {
            continue;
        }
        // Neither can be written in a pair.
        if key.contains(['=', char::REPLACEMENT_CHARACTER]) {
            return Err(not_foreseeable(key));
        }
        pairs.extend(["-c".to_string(), format!("{key}={STAND_IN}")]);
    }
    Ok(pairs)
}
