//! The repositories among the folders a person chose before, so one of them can be added to Work without
//! the system's panel. It runs no Git: of each folder it asks only when its `.git` last changed.

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use crate::grants::chosen_folders;

/// More than a menu shows, as the page leaves out those already in its list.
const MOST: usize = 40;

pub(crate) fn recent_projects() -> Vec<PathBuf> {
    newest_first(chosen_folders())
}

fn newest_first(folders: Vec<PathBuf>) -> Vec<PathBuf> {
    let worked = |folder: PathBuf| Some((last_worked(&folder)?, folder));
    let mut found: Vec<(SystemTime, PathBuf)> = folders.into_iter().filter_map(worked).collect();
    found.sort_by(|(a, one), (b, other)| b.cmp(a).then_with(|| one.cmp(other)));
    found.truncate(MOST);
    found.into_iter().map(|(_, folder)| folder).collect()
}

/// `None` where `folder` is gone or is not the top of a repository. The log of `HEAD` grows with every
/// commit and every change of branch; a linked worktree has a file for `.git`, which tells when it was made.
fn last_worked(folder: &Path) -> Option<SystemTime> {
    let git = folder.join(".git");
    let there = git.symlink_metadata().ok()?;
    if there.is_symlink() {
        return None;
    }
    let log = git.join("logs/HEAD").symlink_metadata().ok();
    let log = log.filter(std::fs::Metadata::is_file);
    log.unwrap_or(there).modified().ok()
}

#[cfg(test)]
mod tests {
    use std::fs::{self, File};
    use std::time::Duration;

    use super::*;

    #[test]
    fn the_repositories_worked_on_last_come_first_and_other_folders_not_at_all() {
        let base = tempfile::tempdir().unwrap();
        let at = |name: &str| base.path().join(name);
        for (name, seconds) in [("older", 1_000), ("newer", 2_000)] {
            fs::create_dir_all(at(name).join(".git/logs")).unwrap();
            let log = File::create(at(name).join(".git/logs/HEAD")).unwrap();
            log.set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(seconds))
                .unwrap();
        }
        fs::create_dir_all(at("notes")).unwrap();
        // One without a commit yet is a project too, and was made just now.
        fs::create_dir_all(at("empty/.git")).unwrap();
        let asked = ["older", "notes", "gone", "empty", "newer"].map(at);
        assert_eq!(
            newest_first(asked.to_vec()),
            ["empty", "newer", "older"].map(at)
        );
    }
}
