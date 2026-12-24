//! Which files a commit moved, as `git` finds them by their content.

use std::collections::HashMap;

use crate::repo_path::RepoPath;
use crate::repository::{CommitId, GitReadError, Repository};

const RECORD_START: char = '\u{1e}';
/// Files one commit may compare by content; past it `git` still finds the ones moved unedited.
const COMPARED_FILES_MAX: &str = "-l1000";

/// By the name a file had before the commit, the name the commit gave it.
pub type Renames = HashMap<RepoPath, RepoPath>;

impl Repository {
    /// The files each of `commits` moved. A commit that moved none has an empty map. A merge names
    /// none: what it brought in was moved by the commits it merged.
    pub fn renames(
        &self,
        commits: &[CommitId],
    ) -> Result<HashMap<CommitId, Renames>, GitReadError> {
        if commits.is_empty() {
            return Ok(HashMap::new());
        }
        let args = [
            "log",
            "--no-walk=unsorted",
            "--stdin",
            "-z",
            "--format=%x1e%H",
            "--name-status",
            "--find-renames",
            COMPARED_FILES_MAX,
            "--diff-filter=R",
        ];
        let names: Vec<&str> = commits.iter().map(CommitId::as_str).collect();
        let output = self.history_read(&args, &names.join("\n"))?;
        Ok(parse_renames(&output))
    }
}

/// The text of `git log -z --format=%x1e%H --name-status --diff-filter=R`: a commit, then for each
/// file a status and its two names, each its own token, so a name is read whole whatever it holds.
fn parse_renames(text: &str) -> HashMap<CommitId, Renames> {
    let mut by_commit: HashMap<CommitId, Renames> = HashMap::new();
    let mut current: Option<CommitId> = None;
    let mut tokens = text.split('\0');
    while let Some(token) = tokens.next() {
        if let Some(hash) = token.strip_prefix(RECORD_START) {
            current = CommitId::new(hash.trim());
            if let Some(commit) = &current {
                by_commit.entry(commit.clone()).or_default();
            }
            continue;
        }
        if !token.trim_start_matches('\n').starts_with('R') {
            continue;
        }
        let (Some(from), Some(to)) = (tokens.next(), tokens.next()) else {
            break;
        };
        if let (Some(commit), Some(from), Some(to)) =
            (&current, RepoPath::new(from), RepoPath::new(to))
        {
            by_commit
                .entry(commit.clone())
                .or_default()
                .insert(from, to);
        }
    }
    by_commit
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const B: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    #[test]
    fn both_names_are_read_whole_and_a_commit_that_moved_nothing_is_kept() {
        let text = format!(
            "\u{1e}{A}\0\nR100\0old name.md\0\u{1e}new\tname.md\0R075\0Rust.rs\0lib/rust.rs\0\u{1e}{B}\0"
        );
        let found = parse_renames(&text);
        let moved = found.get(&CommitId::new(A).expect("id")).expect("commit");
        let named = |name: &str| RepoPath::new(name).expect("path");
        assert_eq!(
            moved.get(&named("old name.md")),
            Some(&named("\u{1e}new\tname.md"))
        );
        assert_eq!(moved.get(&named("Rust.rs")), Some(&named("lib/rust.rs")));
        assert_eq!(
            found.get(&CommitId::new(B).expect("id")).map(HashMap::len),
            Some(0)
        );
    }
}
