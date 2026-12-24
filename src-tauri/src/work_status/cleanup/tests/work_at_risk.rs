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
