//! Worktrees whose removal would take work nobody committed or merged.

use act_door::Became;

use super::through_the_door::{Atlas, data_of};
use super::*;
use crate::cleanup::removal::{Merged, remove};
use crate::operations::{CleanupFailure, CleanupLeft};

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

#[test]
fn a_worktree_with_a_submodule_is_not_offered() {
    let repo = Repo::new("submodule");
    let path = repo.worktree("feat/one");
    let part = path.join("part");
    fs::create_dir(&part).unwrap();
    git_in(&part, &["init", "-q"]);
    let author = ["-c", "user.name=a", "-c", "user.email=a@example.invalid"];
    let start = ["commit", "-q", "--allow-empty", "-m", "start"];
    git_in(&part, &[&author[..], &start].concat());
    let link = format!("160000,{},part", git_in(&part, &["rev-parse", "HEAD"]));
    git_in(&path, &["update-index", "--add", "--cacheinfo", &link]);
    git_in(&path, &["commit", "-qm", "part"]);
    repo.merge("feat/one");
    let reason = || reason_of(&repo, "branch:feat/one");
    assert_eq!(reason(), Some(KeptReason::Submodule));

    fs::write(path.join("draft.md"), "unsaved").unwrap();
    assert_eq!(reason(), Some(KeptReason::Uncommitted));
}

#[test]
fn a_secret_deep_in_an_ignored_folder_keeps_its_worktree() {
    let repo = Repo::new("deep-secret");
    fs::create_dir_all(repo.main.join("notes")).unwrap();
    let path = repo.worktree("feat/one");
    fs::create_dir_all(path.join("docs")).unwrap();
    // Merged with the rest, so nothing is lost with it.
    repo.commit_in(&path, "docs/passwords.yml");
    repo.merge("feat/one");
    fs::create_dir_all(path.join("notes/app")).unwrap();
    // As pnpm and Cargo leave them in every worktree that was built.
    for made in ["notes/node_modules/knip", "notes/target/whole"] {
        fs::create_dir_all(path.join(made)).unwrap();
        fs::write(path.join(made).join("keys.json"), "{}").unwrap();
    }
    fs::write(path.join("notes/target/CACHEDIR.TAG"), CACHE_TAG).unwrap();
    assert_eq!(reason_of(&repo, "branch:feat/one"), None);

    fs::write(path.join("notes/app/.env.local"), "KEY=1").unwrap();
    let holds = KeptReason::Secret {
        paths: vec!["notes/app/.env.local".into()],
        more: 0,
    };
    assert_eq!(reason_of(&repo, "branch:feat/one"), Some(holds));
}

#[test]
fn a_worktree_git_cannot_read_is_not_told_as_one_with_uncommitted_changes() {
    let repo = Repo::new("unread-index");
    let path = repo.main.join(".claude/worktrees/feat-one");
    repo.git(&["worktree", "add", "-q", "-b", "feat/one", &arg(&path)]);
    assert_eq!(
        reason_of(&repo, "branch:feat/one"),
        Some(KeptReason::NoWork)
    );
    let index = git_in(&path, &["rev-parse", "--absolute-git-dir"]) + "/index";
    fs::write(index, "no index").unwrap();
    assert_eq!(
        reason_of(&repo, "branch:feat/one"),
        Some(KeptReason::GitStopped)
    );
}

#[test]
fn a_file_beside_gits_records_of_worktrees_stops_nothing() {
    let repo = Repo::new("stray-record");
    repo.merged_worktree("feat/one");
    fs::write(repo.main.join(".git/worktrees/.DS_Store"), "").unwrap();
    assert_eq!(reason_of(&repo, "branch:feat/one"), None);
}

/// The two marks that keep a file out of every `git status`, and so out of Git's own refusal.
const MARKS_THAT_HIDE_EDITS: [&str; 2] = ["--assume-unchanged", "--skip-worktree"];

#[test]
fn an_edit_that_git_was_told_not_to_look_at_keeps_its_worktree() {
    for mark in MARKS_THAT_HIDE_EDITS {
        let repo = Repo::new(&format!("hidden-edit{mark}"));
        let path = repo.merged_worktree("feat/one");
        git_in(&path, &["update-index", mark, "feat-one.md"]);
        assert_eq!(reason_of(&repo, "branch:feat/one"), None, "{mark}: no edit");

        fs::write(path.join("feat-one.md"), "my own setting").unwrap();
        let reason = reason_of(&repo, "branch:feat/one");
        assert_eq!(reason, Some(KeptReason::Uncommitted), "{mark}");

        fs::remove_file(path.join("feat-one.md")).unwrap();
        assert_eq!(reason_of(&repo, "branch:feat/one"), None, "{mark}: gone");
    }
}

/// Between the second look and Git's own deletion, in every way that Git would not refuse.
#[test]
fn what_began_after_the_last_judgement_is_seen_before_git_deletes() {
    type Change = fn(&Repo, &Path);
    let changes: [(&str, Change); 6] = [
        ("a commit", |repo, path| {
            repo.commit_in(path, "after.md");
        }),
        ("an ignored file", |_, path| {
            fs::write(path.join(".env.local"), "KEY=1").unwrap();
        }),
        ("an untracked file", |_, path| {
            fs::write(path.join("after.md"), "new").unwrap();
        }),
        ("a worktree in an ignored folder", |_, path| {
            let inner = arg(&path.join("target/inner"));
            git_in(path, &["worktree", "add", "-q", "-b", "feat/inner", &inner]);
        }),
        ("a bisect", |_, path| {
            git_in(path, &["bisect", "start"]);
        }),
        ("an edit hidden from git status", |_, path| {
            git_in(path, &["update-index", "--skip-worktree", "feat-one.md"]);
            fs::write(path.join("feat-one.md"), "my own setting").unwrap();
        }),
    ];
    for (n, (what, change)) in changes.into_iter().enumerate() {
        let repo = Repo::new(&format!("last-look-{n}"));
        let path = repo.merged_worktree("feat/one");
        for folder in [&repo.main, &path] {
            fs::create_dir_all(folder.join("target")).unwrap();
            fs::write(folder.join("target/built"), "").unwrap();
        }
        let atlas = Atlas::over(&data_of(&repo));
        let seen = atlas.seen(&Merged::of(&repo.main, "feat/one"));
        change(&repo, &path);
        let became = remove(&crate::test_git::a_turn(), Some("feat/one"), &seen, None);
        assert_eq!(became, Became::NotDone(CleanupFailure::Changed), "{what}");
        assert!(path.join("feat-one.md").exists(), "{what}");
    }
}

#[test]
fn a_branch_that_another_worktree_is_on_by_now_stays() {
    let repo = Repo::new("branch-elsewhere");
    let path = repo.merged_worktree("feat/one");
    let atlas = Atlas::over(&data_of(&repo));
    let seen = atlas.seen(&Merged::of(&repo.main, "feat/one"));
    let elsewhere = arg(&repo.dir.join("elsewhere"));
    repo.git(&["worktree", "add", "-q", "--force", &elsewhere, "feat/one"]);
    let became = remove(&crate::test_git::a_turn(), Some("feat/one"), &seen, None);
    assert_eq!(became, Became::Done(CleanupLeft::Branch));
    assert!(!path.exists() && repo.head_of("feat/one").is_some());
}

#[test]
fn a_branch_that_went_meanwhile_is_told_as_gone() {
    let repo = Repo::new("branch-went");
    repo.branch_only("feat/one");
    let atlas = Atlas::over(&data_of(&repo));
    let seen = atlas.seen(&Merged::of(&repo.main, "feat/one"));
    repo.git(&["branch", "-q", "-D", "feat/one"]);
    let became = remove(&crate::test_git::a_turn(), Some("feat/one"), &seen, None);
    assert_eq!(became, Became::NotDone(CleanupFailure::Gone));
}

/// `main` here was merged into and not pushed, so `origin/main` has the task's commit not yet.
#[test]
fn work_that_only_the_base_here_holds_is_told_by_that_branch_and_what_is_not_committed_goes_first()
{
    let repo = Repo::new("base-ahead");
    let path = repo.worktree("feat/one");
    repo.git(&["merge", "-q", "--no-ff", "-m", "merge", "feat/one"]);
    // Begun from there since, so it holds the commit too, and is the newer one.
    let later = repo.worktree("feat/later");
    repo.commit_in(&later, "later-still.md");
    let of_one = |repo: &Repo| reason_of(repo, "branch:feat/one");
    let in_base = KeptReason::InOther {
        branch: "main".into(),
    };
    assert_eq!(of_one(&repo), Some(in_base));
    fs::write(path.join("draft.md"), "unsaved").unwrap();
    assert_eq!(of_one(&repo), Some(KeptReason::Uncommitted));
}
