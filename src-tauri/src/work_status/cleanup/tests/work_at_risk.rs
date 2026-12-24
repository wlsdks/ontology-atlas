//! Worktrees whose removal would take work nobody committed or merged.

use super::*;

fn reason_of(repo: &Repo, key: &str) -> Option<KeptReason> {
    let plan = plan::plan(&repo.main, &census(repo), fetched());
    verdicts(&plan).remove(key).expect("it is listed")
}

/// A merged worktree with a tracked file beside the ignored place agents put their worktrees.
fn merged_with_agent_folder(name: &str) -> (Repo, PathBuf) {
    let repo = Repo::new(name);
    fs::write(
        repo.main.join(".gitignore"),
        ".claude/worktrees/\ntarget/\n",
    )
    .unwrap();
    fs::create_dir_all(repo.main.join(".claude")).unwrap();
    fs::write(repo.main.join(".claude/settings.json"), "{}").unwrap();
    repo.git(&["add", ".gitignore", ".claude/settings.json"]);
    repo.git(&["commit", "-qm", "agents"]);
    repo.push();
    let path = repo.merged_worktree("feat/one");
    (repo, path)
}

#[test]
fn a_worktree_that_holds_another_stays() {
    let (repo, path) = merged_with_agent_folder("holds-worktree");
    let inner = path.join(".claude/worktrees/inner");
    git_in(
        &path,
        &["worktree", "add", "-q", "-b", "feat/inner", &arg(&inner)],
    );
    fs::write(inner.join("precious.md"), "uncommitted").unwrap();
    let holds = KeptReason::HoldsWorktree {
        paths: vec![".claude/worktrees/inner".into()],
        more: 0,
    };
    assert_eq!(reason_of(&repo, "branch:feat/one"), Some(holds));
}

#[test]
fn a_repository_deep_in_an_ignored_folder_keeps_its_worktree() {
    for is_file in [false, true] {
        let (repo, path) = merged_with_agent_folder(&format!("deep-git-{is_file}"));
        fs::create_dir_all(repo.main.join("target")).unwrap();
        fs::write(repo.main.join("target/built"), "").unwrap();
        let git = path.join("target/deps/x/.git");
        fs::create_dir_all(git.parent().unwrap()).unwrap();
        if is_file {
            fs::write(&git, "gitdir: /elsewhere").unwrap();
        } else {
            fs::create_dir(&git).unwrap();
        }
        let holds = KeptReason::Secret {
            paths: vec!["target/deps/x/.git".into()],
            more: 0,
        };
        assert_eq!(reason_of(&repo, "branch:feat/one"), Some(holds));
    }
}

#[test]
fn a_worktree_stopped_in_an_operation_stays_with_its_branch() {
    let repo = Repo::new("in-operation");
    let commit_beside = |cwd: &Path, text: &str| {
        fs::write(cwd.join("both.md"), text).unwrap();
        git_in(cwd, &["add", "both.md"]);
        git_in(cwd, &["commit", "-qm", text]);
    };
    commit_beside(&repo.main, "base");
    let path = repo.worktree("feat/one");
    commit_beside(&path, "mine");
    repo.merge("feat/one");
    commit_beside(&repo.main, "later");
    repo.push();
    let other = repo.dir.join("side");
    repo.git(&[
        "worktree",
        "add",
        "-q",
        "-b",
        "side",
        &arg(&other),
        "main~2",
    ]);
    commit_beside(&other, "side");
    fs::write(path.join("feat-one.md"), "unsaved").unwrap();
    let stopped = Command::new("git")
        .args(["rebase", "--autostash", "side"])
        .current_dir(&path)
        .output()
        .unwrap();
    assert!(!stopped.status.success(), "the rebase stops at a conflict");
    // As a person half way leaves it: nothing shows as changed.
    git_in(&path, &["reset", "-q", "--hard"]);

    assert_eq!(
        reason_of(&repo, "branch:feat/one"),
        Some(KeptReason::InProgress)
    );
    assert_eq!(
        reason_of(&repo, "worktree:feat-one"),
        Some(KeptReason::InProgress)
    );
    let plan = plan::plan(&repo.main, &census(&repo), fetched());
    assert!(plan.remove.is_empty(), "{:?}", plan.remove);
}
