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

#[test]
fn a_bare_repository_and_one_apart_from_its_checkout_show_their_checkouts() {
    let planted = Planted::new();
    planted.folder("seed");
    let seed = planted.at("seed");
    git(&seed, &["init", "-q", "-b", "main"]);
    git(&seed, &["commit", "-q", "--allow-empty", "-m", "first"]);
    git(
        &planted.top(),
        &["clone", "-q", "--bare", "seed", "shop.git"],
    );
    let bare = planted.at("shop.git");
    git(&bare, &["worktree", "add", "-q", "../shop-main", "main"]);
    git(&bare, &["worktree", "add", "-q", "../shop-next"]);
    let apart = ["init", "-q", "--separate-git-dir", "kept/apart", "apart"];
    planted.folder("kept");
    git(&planted.top(), &apart);
    let commit = ["commit", "-q", "--allow-empty", "-m", "first"];
    git(&planted.at("apart"), &commit);
    git(
        &planted.at("apart"),
        &["worktree", "add", "-q", "../apart-fix"],
    );
    // Worktrees may stand in the bare repository itself.
    git(&planted.top(), &["clone", "-q", "--bare", "seed", "hub"]);
    git(
        &planted.at("hub"),
        &["worktree", "add", "-q", "main", "main"],
    );
    git(&planted.at("hub"), &["worktree", "add", "-q", "next"]);
    let found = planted.found();
    let mut names: Vec<&str> = found.projects.iter().map(|one| &*one.name).collect();
    names.sort_unstable();
    assert_eq!(names, ["apart", "main", "seed", "shop-main"]);
    assert!(found.projects.iter().all(|one| one.has_git));
    for with_one_more in ["apart", "main", "shop-main"] {
        let one = project(&found, with_one_more);
        assert_eq!(one.worktrees, 1, "{with_one_more}");
    }
    assert_eq!(project(&found, "main").above, "hub");
}

#[test]
fn a_clone_kept_up_to_date_by_rebase_is_only_fetched() {
    let planted = Planted::new();
    planted.folder("theirs");
    let theirs = planted.at("theirs");
    let commit = ["commit", "-q", "--allow-empty", "-m", "x"];
    git(&theirs, &["init", "-q", "-b", "main"]);
    git(&theirs, &commit);
    git(&planted.top(), &["clone", "-q", "theirs", "mine"]);
    git(&theirs, &commit);
    let mine = planted.at("mine");
    git(&mine, &["fetch", "-q"]);
    git(&mine, &["rebase", "-q", "origin/main"]);
    assert_eq!(worked(&planted.found(), "mine"), Worked::OnlyFetched);
}
