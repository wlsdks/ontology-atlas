//! An agent's own `git status` runs without this crate. It goes without a question only where the repository's
//! files show that nothing they name would start.

use std::path::{Path, PathBuf};
use std::process::Command;

use tempfile::TempDir;

use super::only_reads_here;

fn git(folder: &Path, args: &[&str]) -> bool {
    let done = Command::new("git").args(args).current_dir(folder).output();
    done.expect("git starts").status.success()
}

fn plain_git(folder: &Path, args: &[&str]) {
    assert!(git(folder, args), "git {args:?}");
}

fn new_repository(base: &TempDir, name: &str) -> PathBuf {
    let repo = base.path().join(name);
    test_git_settings::repository(&repo, &test_git_settings::TESTER);
    repo
}

fn commit_note(repo: &Path) {
    std::fs::write(repo.join("note.md"), "# one\n").expect("a note");
    plain_git(repo, &["add", "-A"]);
    plain_git(repo, &["commit", "-qm", "one"]);
}

#[test]
fn an_ordinary_repository_only_reads_and_so_does_a_worktree_of_it() {
    let base = TempDir::new().expect("a folder");
    let repo = new_repository(&base, "repo");
    assert!(only_reads_here(&repo), "with no commit yet");
    commit_note(&repo);
    let address = "https://example.com/of/it.git";
    plain_git(&repo, &["remote", "add", "origin", address]);
    plain_git(&repo, &["config", "branch.main.remote", "origin"]);
    assert!(only_reads_here(&repo));
    let beside = base.path().join("beside");
    let to = beside.to_str().expect("a name").to_owned();
    plain_git(&repo, &["worktree", "add", "-q", "--detach", &to]);
    assert!(only_reads_here(&beside));
    let elsewhere = base.path().join("elsewhere");
    std::fs::create_dir(&elsewhere).expect("a folder");
    std::fs::copy(beside.join(".git"), elsewhere.join(".git")).expect("a copy");
    assert!(
        !only_reads_here(&elsewhere),
        "the repository names another folder"
    );
    assert!(!only_reads_here(&base.path().join("none")));
}

#[test]
fn each_setting_that_may_start_or_open_something_else_is_not_plain() {
    let base = TempDir::new().expect("a folder");
    let repo = new_repository(&base, "repo");
    commit_note(&repo);
    for (key, value) in [
        ("core.fsmonitor", "./x"),
        ("core.hooksPath", "hooks"),
        ("core.pager", "./x"),
        ("core.worktree", "/"),
        ("core.excludesFile", "/etc/hosts"),
        ("core.attributesFile", "/etc/hosts"),
        ("core.sshCommand", "./x"),
        ("diff.external", "./x"),
        ("diff.one.textconv", "./x"),
        ("diff.one.command", "./x"),
        ("filter.one.clean", "./x"),
        ("log.showSignature", "true"),
        ("gpg.program", "./x"),
        ("format.pretty", "%G?"),
        ("pretty.one", "%G?"),
        ("alias.status", "!./x"),
        ("include.path", "../x"),
        ("includeIf.gitdir:/.path", "../x"),
        ("remote.origin.promisor", "true"),
        ("remote.origin.uploadpack", "./x"),
        ("extensions.partialClone", "origin"),
        ("blame.ignoreRevsFile", "/etc/hosts"),
        ("pager.log", "./x"),
        ("some.newer", "x"),
    ] {
        assert!(only_reads_here(&repo), "before {key}");
        plain_git(&repo, &["config", key, value]);
        assert!(!only_reads_here(&repo), "{key}");
        let (section, _) = key.rsplit_once('.').expect("a section");
        plain_git(&repo, &["config", "--unset", key]);
        git(&repo, &["config", "--remove-section", section]);
        restore(&repo);
    }
}

/// What `--remove-section` took of the sections a repository begins with.
fn restore(repo: &Path) {
    std::fs::write(repo.join(".git/config"), "[core]\n\tbare = false\n").expect("a config");
}

#[test]
fn a_config_in_an_odd_form_is_not_plain() {
    let base = TempDir::new().expect("a folder");
    let repo = new_repository(&base, "repo");
    commit_note(&repo);
    for text in [
        "[core] fsmonitor = ./x\n",
        "[core]\n\tbare = false \\\n fsmonitor = ./x\n",
        "[CORE]\n\tFSMonitor = ./x\n",
        "[remote \"a\"] vcs = x\n",
        "[remote \"a\\\"]\"]\n",
        "bare = false\n",
        "[remote.origin]\n\turl = x\n",
    ] {
        std::fs::write(repo.join(".git/config"), text).expect("a config");
        assert!(!only_reads_here(&repo), "{text}");
    }
    let plain = "# one\r\n[Core]\r\n\tBare=false\r\n[remote \"o\"]\n\turl = https://x/y\n";
    std::fs::write(repo.join(".git/config"), plain).expect("a config");
    assert!(only_reads_here(&repo));
    std::fs::write(
        repo.join(".git/config.worktree"),
        "[diff]\n\texternal = ./x\n",
    )
    .expect("a config");
    assert!(!only_reads_here(&repo));
}

#[test]
fn another_repository_inside_a_hook_and_borrowed_objects_are_not_plain() {
    let base = TempDir::new().expect("a folder");
    let planted = |name: &str| {
        let repo = new_repository(&base, name);
        commit_note(&repo);
        assert!(only_reads_here(&repo));
        repo
    };
    let holds_another = planted("holds");
    let inner = holds_another.join("inner");
    test_git_settings::repository(&inner, &test_git_settings::TESTER);
    commit_note(&inner);
    plain_git(&holds_another, &["add", "inner"]);
    assert!(!only_reads_here(&holds_another));

    let hooked = planted("hooked");
    std::fs::create_dir_all(hooked.join(".git/hooks")).expect("hooks");
    std::fs::write(hooked.join(".git/hooks/post-index-change"), "#!/bin/sh\n").expect("a hook");
    assert!(!only_reads_here(&hooked));

    let borrows = planted("borrows");
    std::fs::create_dir_all(borrows.join(".git/objects/info")).expect("a folder");
    std::fs::write(borrows.join(".git/objects/info/alternates"), "/x\n").expect("alternates");
    assert!(!only_reads_here(&borrows));

    let broken = planted("broken");
    std::fs::write(broken.join(".git/HEAD"), "").expect("a head");
    assert!(!only_reads_here(&broken), "git goes on to the folder above");
}
