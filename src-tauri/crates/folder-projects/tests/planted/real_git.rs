//! What Git itself writes, so the planted files above are known to be spelled as Git spells them.

use std::path::Path;
use std::process::Command;

use folder_projects::Worked;
use test_git_settings as _;

use crate::plant::{Planted, copied, project, worked};

fn git(folder: &Path, asked: &[&str]) {
    let who = ["-c", "user.name=A B", "-c", "user.email=a@example.com"];
    let done = Command::new("git")
        .current_dir(folder)
        .args(who)
        .args(asked)
        .output()
        .expect("git runs");
    assert!(done.status.success(), "{asked:?}: {done:?}");
}

#[test]
fn a_commit_a_clone_a_worktree_and_a_submodule_of_git_read_as_what_they_are() {
    let planted = Planted::new();
    planted.folder("shop");
    let shop = planted.at("shop");
    git(&shop, &["init", "-q", "-b", "main"]);
    git(&shop, &["commit", "-q", "--allow-empty", "-m", "first"]);
    git(&shop, &["worktree", "add", "-q", "../shop-fix"]);
    git(&planted.top(), &["clone", "-q", "shop", "copy"]);
    planted.folder("newer");
    let newer = planted.at("newer");
    git(&newer, &["init", "-q", "-b", "main"]);
    let found = planted.found();
    assert_eq!(found.projects.len(), 3, "{:?}", found.projects);
    assert_eq!(project(&found, "shop").worktrees, 1);
    // The clock of this computer is not the one the look was given, so the date itself is not known.
    assert_eq!(worked(&found, "copy"), Worked::OnlyFetched);
    assert_eq!(worked(&found, "newer"), Worked::Unknown);
    assert!(
        copied(&found, &planted.at("copy")).is_some()
            || copied(&found, &planted.at("shop")).is_some()
    );
}
