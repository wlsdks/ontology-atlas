//! The project's own files that a run with a copy leaves out, in the patterns of `claudeMdExcludes`.

use std::path::Path;

use confined_files::real_path;

use crate::PLACE;

/// Every instruction file at the root of `worktree` and below its `.claude/rules`, the copy excepted, also
/// one that comes while the task runs, as by a merge.
pub fn files_to_leave_out(worktree: &Path) -> Option<Vec<String>> {
    let [settings, rules, copy] = PLACE;
    let of_a_folder = |folder: String| {
        let own = format!("{folder}/{settings}/{rules}/!({copy})");
        [
            format!("{folder}/CLAUDE.md"),
            format!("{folder}/AGENTS.md"),
            format!("{folder}/{settings}/CLAUDE.md"),
            format!("{own}/**"),
            own,
            // The pattern above also passes over a name that only begins as the copy's does.
            format!("{folder}/{settings}/{rules}/{copy}?*/**"),
            format!("{folder}/{settings}/{rules}/{copy}?*"),
        ]
    };
    Some(
        spelled(worktree)?
            .into_iter()
            .flat_map(of_a_folder)
            .collect(),
    )
}

/// All in the copy: a rule that the agent writes there would be one of no file of the project's.
pub fn files_of_the_copy(worktree: &Path) -> Option<Vec<String>> {
    let copy = PLACE.join("/");
    let folders = spelled(worktree)?.into_iter();
    Some(
        folders
            .map(|folder| format!("{folder}/{copy}/**"))
            .collect(),
    )
}

/// `worktree` as a pattern, by either name Claude Code may know it by.
fn spelled(worktree: &Path) -> Option<Vec<String>> {
    let given = worktree.to_str()?;
    let real = real_path(worktree).ok()?;
    let mut folders = vec![literally(given)?];
    folders.extend(
        (real != worktree)
            .then(|| literally(real.to_str()?))
            .flatten(),
    );
    Some(folders)
}

/// A pattern of `path` alone, or of one that differs in a letter a pattern reads as another: Claude Code takes
/// no `\` before such a letter. A path with a `\` in it has no pattern.
fn literally(path: &str) -> Option<String> {
    let as_pattern = |letter| {
        if "*?[]{}()!+@|".contains(letter) {
            '?'
        } else {
            letter
        }
    };
    (!path.contains('\\')).then(|| path.chars().map(as_pattern).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_letter_that_a_pattern_reads_as_another_stands_for_any() {
        assert_eq!(literally("/a (b)/[c]+d").unwrap(), "/a ?b?/?c??d");
        assert_eq!(literally("/a\\b"), None);
    }

    #[test]
    #[cfg(unix)]
    fn a_folder_behind_a_link_is_named_by_both_spellings() {
        let around = tempfile::tempdir().unwrap();
        let real = around.path().canonicalize().unwrap().join("real");
        std::fs::create_dir(&real).unwrap();
        let link = around.path().join("link");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let patterns = files_to_leave_out(&link).unwrap();
        for folder in [&link, &real] {
            let own = format!("{}/.claude/rules/!(atlas-version)/**", folder.display());
            assert!(patterns.contains(&own), "{patterns:?}");
        }
    }
}
