//! What goes though it lies outside the repository, holds a build no other checkout has, or never had
//! work of its own; and what stays all the same.

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use super::through_the_door::{Atlas, data_of};
use super::{CACHE_TAG, Repo, arg, fetched, git_in, live_holders, verdicts};
use crate::cleanup::plan::{self, Census, Guard};
use crate::cleanup::removal::Merged;
use crate::operations::{CleanupFailure, FetchState, KeptReason};

const JUST_UNDER_A_DAY: Duration = Duration::from_hours(23);
const OVER_A_DAY: Duration = Duration::from_hours(25);

fn census_beside(repo: &Repo, tasks: Option<Vec<PathBuf>>) -> Census {
    Census::read(&repo.main, live_holders(), tasks, FetchState::Fetched).unwrap()
}

/// `None` for one that goes.
fn answer_for(repo: &Repo, census: &Census, key: &str) -> Option<KeptReason> {
    let plan = plan::plan(&repo.main, census, fetched());
    verdicts(&plan).remove(key).expect("it has an answer")
}

/// As another app makes one: beside the repository, on a new branch at the base.
fn made_by_another_app(repo: &Repo, branch: &str) -> PathBuf {
    let path = repo.dir.join("workspaces").join(branch);
    repo.git(&["worktree", "add", "-q", "-b", branch, &arg(&path)]);
    path
}

fn left_alone_for(worktree: &Path, unused: Duration) {
    let git_dir = PathBuf::from(git_in(worktree, &["rev-parse", "--absolute-git-dir"]));
    let at = SystemTime::now() - unused;
    let written = ["logs/HEAD", "index"].map(|name| git_dir.join(name));
    for path in written.iter().map(PathBuf::as_path).chain([worktree]) {
        File::open(path).unwrap().set_modified(at).unwrap();
    }
}

#[test]
fn a_worktree_without_work_goes_only_once_unused_for_a_day() {
    let repo = Repo::new("without-work");
    let path = made_by_another_app(&repo, "second");
    let answer = || {
        answer_for(
            &repo,
            &census_beside(&repo, Some(Vec::new())),
            "branch:second",
        )
    };
    assert_eq!(answer(), Some(KeptReason::NoWork));
    left_alone_for(&path, JUST_UNDER_A_DAY);
    assert_eq!(answer(), Some(KeptReason::NoWork));
    left_alone_for(&path, OVER_A_DAY);
    assert_eq!(answer(), None);

    fs::create_dir_all(path.join("target/debug")).unwrap();
    fs::write(path.join("target/debug/app"), "built").unwrap();
    left_alone_for(&path, OVER_A_DAY);
    assert_eq!(answer(), Some(KeptReason::NoWork), "a build is a use of it");
}

#[test]
fn each_thing_a_use_writes_keeps_it_for_a_day_by_itself() {
    let repo = Repo::new("each-use");
    let path = made_by_another_app(&repo, "second");
    let git_dir = PathBuf::from(git_in(&path, &["rev-parse", "--absolute-git-dir"]));
    let answer = || {
        answer_for(
            &repo,
            &census_beside(&repo, Some(Vec::new())),
            "branch:second",
        )
    };
    for written in [
        git_dir.join("logs/HEAD"),
        git_dir.join("index"),
        path.clone(),
    ] {
        left_alone_for(&path, OVER_A_DAY);
        assert_eq!(answer(), None);
        let now = SystemTime::now();
        File::open(&written).unwrap().set_modified(now).unwrap();
        assert_eq!(answer(), Some(KeptReason::NoWork), "{}", written.display());
    }
}

#[test]
fn one_without_work_stays_with_an_ignored_file_that_no_other_folder_holds() {
    let repo = Repo::new("only-copy");
    let note = "notes/2026/report.md";
    let path = made_by_another_app(&repo, "research");
    for (folder, text) in [(&repo.main, "main's report"), (&path, "a day of work")] {
        fs::create_dir_all(folder.join("notes/2026")).unwrap();
        fs::write(folder.join(note), text).unwrap();
    }
    let answer = || {
        for inside in ["notes/2026", "notes"] {
            let folder = File::open(path.join(inside)).unwrap();
            folder.set_modified(SystemTime::now() - OVER_A_DAY).unwrap();
        }
        left_alone_for(&path, OVER_A_DAY);
        let census = census_beside(&repo, Some(Vec::new()));
        answer_for(&repo, &census, "branch:research")
    };
    let only_here = Some(KeptReason::Files {
        paths: vec![note.into()],
        more: 0,
    });
    assert_eq!(answer(), only_here, "it is as long there, and reads otherwise");
    fs::write(path.join(note), "main's report").unwrap();
    assert_eq!(answer(), None);
    fs::remove_file(repo.main.join(note)).unwrap();
    assert_eq!(answer(), only_here, "it is not there");
}

#[test]
fn one_without_work_stays_with_a_commit_that_its_log_alone_names() {
    let repo = Repo::new("parked-commits");
    let undone = made_by_another_app(&repo, "undone");
    let sha = repo.commit_in(&undone, "real-work.md");
    git_in(&undone, &["reset", "-q", "--hard", "HEAD~1"]);
    let detached = repo.dir.join("workspaces/detached");
    repo.git(&["worktree", "add", "-q", "--detach", &arg(&detached)]);
    repo.commit_in(&detached, "more-work.md");
    git_in(&detached, &["checkout", "-q", "--detach", "main"]);
    left_alone_for(&undone, OVER_A_DAY);
    left_alone_for(&detached, OVER_A_DAY);

    let answer = |key| answer_for(&repo, &census_beside(&repo, Some(Vec::new())), key);
    assert_eq!(answer("branch:undone"), Some(KeptReason::NotInBase));
    assert_eq!(answer("worktree:detached"), Some(KeptReason::NotInBase));
    repo.git(&["branch", "kept", &sha]);
    assert_eq!(answer("branch:undone"), None, "a branch has it");
}

#[test]
fn a_press_takes_no_task_and_nothing_where_the_tasks_are_not_known() {
    let repo = Repo::new("task-at-the-door");
    repo.merged_worktree_outside("feat/task");
    let folder = repo.dir.join("elsewhere").join("outside");
    let offered = |tasks| {
        let atlas = Atlas::with_tasks(tasks, &data_of(&repo));
        atlas.removal_of(&repo)["shown"]["remove"].clone()
    };
    let nothing = serde_json::json!([]);
    assert_eq!(offered(Some(vec![folder])), nothing);
    assert_eq!(offered(None), nothing);
    assert_ne!(offered(Some(Vec::new())), nothing);
}

#[test]
fn a_task_that_began_after_the_offer_stays() {
    let repo = Repo::new("task-since-the-offer");
    repo.merged_worktree_outside("feat/task");
    let folder = repo.dir.join("elsewhere").join("outside");
    let atlas = Atlas::with_tasks(Some(vec![folder]), &data_of(&repo));
    let target = Merged::of(&repo.main, "feat/task");
    assert_eq!(atlas.refusal_of(&target), Some(CleanupFailure::Changed));
}

#[test]
fn a_worktree_without_work_stays_for_all_that_keeps_a_merged_one() {
    let repo = Repo::new("without-work-at-risk");
    let changed = made_by_another_app(&repo, "changed");
    fs::write(changed.join("draft.md"), "unsaved").unwrap();
    let secret = made_by_another_app(&repo, "secret");
    fs::write(secret.join(".env.local"), "TOKEN=worktree").unwrap();
    let used = made_by_another_app(&repo, "used");
    let _shell = super::Running::shell_in(&used);
    for path in [&changed, &used] {
        left_alone_for(path, OVER_A_DAY);
    }
    left_alone_for(&secret, OVER_A_DAY);
    let long_ago = SystemTime::now() - OVER_A_DAY;
    let env = File::open(secret.join(".env.local")).unwrap();
    env.set_modified(long_ago).unwrap();

    let census = census_beside(&repo, Some(Vec::new()));
    let answer = |key| answer_for(&repo, &census, key);
    assert_eq!(answer("branch:changed"), Some(KeptReason::Uncommitted));
    assert_eq!(answer("branch:used"), Some(KeptReason::Terminal));
    assert!(matches!(
        answer("branch:secret"),
        Some(KeptReason::Secret { .. })
    ));
}

#[test]
fn a_task_of_atlas_stays_and_so_does_all_where_the_tasks_are_not_known() {
    let repo = Repo::new("task");
    repo.merged_worktree_outside("feat/task");
    let folder = repo.dir.join("elsewhere").join("outside");
    let key = "branch:feat/task";
    let of_a_task = census_beside(&repo, Some(vec![folder]));
    assert_eq!(answer_for(&repo, &of_a_task, key), Some(KeptReason::Task));
    assert_eq!(
        answer_for(&repo, &of_a_task.without(Guard::Task), key),
        None
    );
    let unknown = census_beside(&repo, None);
    assert_eq!(
        answer_for(&repo, &unknown, key),
        Some(KeptReason::TasksUnknown)
    );
    assert_eq!(
        answer_for(&repo, &census_beside(&repo, Some(Vec::new())), key),
        None
    );
}

#[test]
fn a_build_the_main_checkout_lacks_keeps_nothing_and_a_persons_file_does() {
    let repo = Repo::new("build-of-its-own");
    let built = repo.merged_worktree("feat/built");
    fs::create_dir_all(built.join("target/debug")).unwrap();
    fs::write(built.join("target/.rustc_info.json"), "{}").unwrap();
    let named_alike = repo.merged_worktree("feat/named-alike");
    fs::create_dir_all(named_alike.join("target")).unwrap();
    fs::write(named_alike.join("target/sales.md"), "mine").unwrap();

    let tagged = repo.merged_worktree("feat/tagged");
    fs::create_dir_all(tagged.join("target")).unwrap();
    fs::write(tagged.join("target/CACHEDIR.TAG"), "").unwrap();
    fs::write(tagged.join("target/interviews.csv"), "mine").unwrap();
    let backed_up = repo.merged_worktree("feat/not-backed-up");
    fs::create_dir_all(backed_up.join("target")).unwrap();
    fs::write(backed_up.join("target/CACHEDIR.TAG"), CACHE_TAG).unwrap();
    fs::write(backed_up.join("target/.env.local"), "KEY=1").unwrap();
    fs::write(repo.main.join("Cargo.toml"), "").unwrap();

    let census = census_beside(&repo, Some(Vec::new()));
    assert_eq!(answer_for(&repo, &census, "branch:feat/built"), None);
    assert!(matches!(
        answer_for(&repo, &census, "branch:feat/tagged"),
        Some(KeptReason::Files { .. })
    ));
    assert!(matches!(
        answer_for(&repo, &census, "branch:feat/not-backed-up"),
        Some(KeptReason::Secret { .. })
    ));
    assert!(matches!(
        answer_for(&repo, &census, "branch:feat/named-alike"),
        Some(KeptReason::Files { .. })
    ));
}

#[test]
fn one_press_takes_what_lies_outside_and_another_puts_it_back() {
    let repo = Repo::new("outside-and-back");
    repo.merged_worktree_outside("feat/outside");
    let merged = repo.dir.join("elsewhere").join("outside");
    let unused = made_by_another_app(&repo, "second");
    left_alone_for(&unused, OVER_A_DAY);
    let sha = repo.head_of("feat/outside");

    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&removal), ["nothing", "nothing"]);
    assert!(!merged.exists() && !unused.exists());
    assert_eq!(
        (repo.head_of("feat/outside"), repo.head_of("second")),
        (None, None)
    );

    let back = atlas.put_back_of(&removal).unwrap();
    assert_eq!(atlas.ends(&back), ["whole", "whole"]);
    assert!(merged.join("feat-outside.md").exists() && unused.join(".gitignore").exists());
    assert_eq!(repo.head_of("feat/outside"), sha);
    left_alone_for(&unused, OVER_A_DAY);
    let census = census_beside(&repo, Some(Vec::new()));
    assert_eq!(
        answer_for(&repo, &census, "branch:second"),
        Some(KeptReason::PutBack)
    );
}
