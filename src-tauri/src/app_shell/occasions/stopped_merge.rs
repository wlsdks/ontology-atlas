//! Whether a conflict stopped a merge in a worktree, from the two files Git leaves there until it is
//! committed or taken back. Run once a minute, so it starts no program.

use std::fs::File;
use std::io::{BufRead as _, BufReader, Read as _, Take};
use std::path::{Path, PathBuf};

const READ_AT_MOST: u64 = 1 << 20;

/// The beginning of a plain file. A pipe under its name would hold the read for ever.
fn beginning_of(file: &Path) -> Option<BufReader<Take<File>>> {
    let is_plain = std::fs::symlink_metadata(file).ok()?.is_file();
    let file = is_plain.then(|| File::open(file).ok())??;
    Some(BufReader::new(file.take(READ_AT_MOST)))
}

pub(super) fn is_in(folder: &Path) -> bool {
    let Some(git) = folder.ancestors().find_map(git_folder_of) else {
        return false;
    };
    git.join("MERGE_HEAD").is_file() && names_conflicts(&git.join("MERGE_MSG"))
}

/// In a linked worktree `.git` is a file that names its folder.
fn git_folder_of(top: &Path) -> Option<PathBuf> {
    let git = top.join(".git");
    if git.is_dir() {
        return Some(git);
    }
    let mut line = String::new();
    beginning_of(&git)?.read_line(&mut line).ok()?;
    Some(top.join(line.strip_prefix("gitdir:")?.trim()))
}

/// Git writes `# Conflicts:` there, after whatever sign comments begin with. A clean merge has no such line.
fn names_conflicts(message: &Path) -> bool {
    let Some(beginning) = beginning_of(message) else {
        return false;
    };
    beginning
        .split(b'\n')
        .any(|line| line.is_ok_and(|line| line.trim_ascii().ends_with(b" Conflicts:")))
}

#[cfg(test)]
mod tests {
    use std::process::{Command, Stdio};

    use super::*;

    fn git(folder: &Path, args: &[&str]) -> bool {
        let mut git = Command::new("git");
        git.args(["-c", "user.name=a", "-c", "user.email=a@example.com"]);
        git.args(args).current_dir(folder).stdout(Stdio::null());
        git.spawn().unwrap().wait().unwrap().success()
    }

    #[test]
    fn only_a_merge_that_a_conflict_stopped_counts_also_in_a_linked_worktree() {
        let folder = tempfile::tempdir().unwrap();
        let repo = folder.path().join("shop");
        std::fs::create_dir_all(repo.join("src")).unwrap();
        let writes = |at: &Path, text: &str| std::fs::write(at.join("src/a.txt"), text).unwrap();
        git(&repo, &["init", "-q", "-b", "main"]);
        writes(&repo, "one\n");
        git(&repo, &["add", "."]);
        git(&repo, &["commit", "-qm", "one"]);
        let linked = folder.path().join("linked");
        git(
            &repo,
            &[
                "worktree",
                "add",
                "-q",
                "-b",
                "side",
                linked.to_str().unwrap(),
            ],
        );
        writes(&linked, "side\n");
        git(&linked, &["commit", "-qam", "side"]);
        writes(&repo, "main\n");
        git(&repo, &["commit", "-qam", "main"]);
        assert!(!is_in(&repo.join("src")) && !is_in(&linked));
        assert!(!git(&linked, &["merge", "main"]));
        assert!(is_in(&linked.join("src")) && !is_in(&repo));
        git(&linked, &["merge", "--abort"]);
        assert!(!is_in(&linked));
    }
}
