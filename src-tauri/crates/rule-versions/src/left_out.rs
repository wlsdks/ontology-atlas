//! The project's own files that a run with a copy leaves out, in the patterns of `claudeMdExcludes`.

use std::path::Path;

use confined_files::real_path;

use crate::PLACE;

/// Every instruction file at the root of `worktree` and below its `.claude/rules`, the copy excepted, also
/// one that comes while the task runs, as by a merge. Claude Code may know the folder by either spelling.
pub fn files_to_leave_out(worktree: &Path) -> Option<Vec<String>> {
    let given = worktree.to_str()?.to_owned();
    let real = real_path(worktree).ok()?.to_str()?.to_owned();
    let [settings, rules, copy] = PLACE;
    let mut patterns = Vec::new();
    for folder in std::iter::once(&given).chain((real != given).then_some(&real)) {
        let folder = literally(folder);
        let own = format!("{folder}/{settings}/{rules}/!({copy})");
        patterns.extend([
            format!("{folder}/CLAUDE.md"),
            format!("{folder}/AGENTS.md"),
            format!("{folder}/{settings}/CLAUDE.md"),
            format!("{own}/**"),
            own,
            // The pattern above also passes over a name that only begins as the copy's does.
            format!("{folder}/{settings}/{rules}/{copy}?*/**"),
            format!("{folder}/{settings}/{rules}/{copy}?*"),
        ]);
    }
    Some(patterns)
}

/// `path` with no letter in it that a pattern reads as another.
fn literally(path: &str) -> String {
    let mut pattern = String::with_capacity(path.len());
    for letter in path.chars() {
        if "\\*?[]{}()!+@|".contains(letter) {
            pattern.push('\\');
        }
        pattern.push(letter);
    }
    pattern
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_is_named_letter_for_letter() {
        assert_eq!(literally("/a (b)/[c]+d"), "/a \\(b\\)/\\[c\\]\\+d");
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
