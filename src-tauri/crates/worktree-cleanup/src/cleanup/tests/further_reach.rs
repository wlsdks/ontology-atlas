//! What goes though it lies outside the repository, holds a build no other checkout has, or never had
//! work of its own; and what stays all the same.

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use act_door::Became;

use super::through_the_door::{Atlas, HOLDS_FILES, data_of};
use super::{CACHE_TAG, Repo, arg, fetched, git_in, live_holders, verdicts};
use crate::cleanup::kept_files;
use crate::cleanup::plan::{self, Census, Guard};
use crate::cleanup::removal::{Merged, remove};
use crate::operations::{CleanupFailure, CleanupLeft, FetchState, KeptReason};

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

fn write(folder: &Path, file: &str, text: &str) {
    let place = folder.join(file);
    fs::create_dir_all(place.parent().unwrap()).unwrap();
    fs::write(place, text).unwrap();
}

/// The files that Git holds of removed worktrees.
fn held_names(repo: &Repo) -> String {
    repo.git(&["for-each-ref", "--format=%(refname)", "refs/atlas/tidied"])
}

#[test]
fn put_back_brings_the_ignored_files_that_a_worktree_alone_had() {
    let repo = Repo::new("only-copy");
    let merged = repo.merged_worktree("feat/one");
    let unused = made_by_another_app(&repo, "research");
    let detached = repo.dir.join("workspaces/detached");
    repo.git(&["worktree", "add", "-q", "--detach", &arg(&detached)]);
    write(&repo.main, "notes/2026/report.md", "main's report");
    write(&repo.main, "notes/same.md", "in both");
    for folder in [&merged, &unused, &detached] {
        write(folder, "notes/2026/report.md", "a day of work");
        write(folder, "notes/새 노트.md", "here alone");
        write(folder, "notes/same.md", "in both");
        for inside in ["notes", "notes/2026", "notes/same.md", "notes/새 노트.md"] {
            let at = SystemTime::now() - OVER_A_DAY;
            File::open(folder.join(inside))
                .unwrap()
                .set_modified(at)
                .unwrap();
        }
    }
    left_alone_for(&unused, OVER_A_DAY);
    left_alone_for(&detached, OVER_A_DAY);

    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&removal), ["nothing", "nothing", "nothing"]);
    assert!(!merged.exists() && !unused.exists() && !detached.exists());
    assert_eq!(held_names(&repo).lines().count(), 3);

    let back = atlas.put_back_of(&removal).unwrap();
    assert_eq!(atlas.ends(&back), ["whole", "whole", "whole"]);
    for folder in [&merged, &unused, &detached] {
        let read = |file: &str| fs::read_to_string(folder.join(file)).unwrap();
        assert_eq!(read("notes/2026/report.md"), "a day of work");
        assert_eq!(read("notes/새 노트.md"), "here alone");
        assert_eq!(git_in(folder, &["status", "--porcelain"]), "");
    }
    assert_eq!(held_names(&repo), "", "nothing is held once it is back");
}

#[test]
fn a_worktree_whose_files_cannot_be_held_stays() {
    let repo = Repo::new("not-held");
    let path = repo.merged_worktree("feat/one");
    write(&repo.main, "notes/a.md", "main's");
    write(&path, "notes/a.md", "mine");
    let atlas = Atlas::that_holds_no_file(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&removal), ["cleanup-files-not-held"]);
    assert_eq!(fs::read_to_string(path.join("notes/a.md")).unwrap(), "mine");
    assert!(repo.head_of("feat/one").is_some());
}

#[test]
fn files_come_back_into_a_folder_the_person_made_again_and_stay_held_until_then() {
    let repo = Repo::new("made-again");
    let path = repo.merged_worktree("feat/one");
    write(&repo.main, "notes/a.md", "main's");
    write(&path, "notes/a.md", "mine");
    let atlas = Atlas::over(&data_of(&repo));
    let sha = repo.head_of("feat/one").unwrap();
    let removal = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&removal), ["nothing"]);

    repo.git(&["branch", "feat/one", &sha]);
    repo.git(&["worktree", "add", "-q", &arg(&path), "feat/one"]);
    write(&path, "notes/a.md", "written since");
    let back = atlas.put_back_of(&removal).unwrap();
    assert_eq!(atlas.ends(&back), ["files-held"]);
    let text = || fs::read_to_string(path.join("notes/a.md")).unwrap();
    assert_eq!(text(), "written since");
    assert_ne!(held_names(&repo), "");

    fs::remove_file(path.join("notes/a.md")).unwrap();
    let back = atlas.put_back_of(&removal).unwrap();
    assert_eq!(atlas.ends(&back), ["whole"]);
    assert_eq!(text(), "mine");
    assert_eq!(held_names(&repo), "");
}

#[test]
fn a_worktree_whose_files_change_after_they_were_held_stays() {
    let repo = Repo::new("changed-since-held");
    let path = repo.merged_worktree("feat/one");
    write(&repo.main, "notes/a.md", "main's");
    write(&path, "notes/a.md", "mine");
    for folder in [&repo.main, &path] {
        write(folder, "notes/same.md", "in both");
    }
    let turn = crate::test_git::a_turn();
    let atlas = Atlas::over(&data_of(&repo));
    let seen = atlas.seen(&Merged::of(&repo.main, "feat/one"));
    let held = (HOLDS_FILES.hold)(&turn, &path, &["notes/a.md".into()]).unwrap();
    for file in ["notes/a.md", "notes/same.md", "notes/new.md"] {
        let before = fs::read_to_string(path.join(file)).ok();
        write(&path, file, "more");
        let became = remove(&turn, Some("feat/one"), &seen, Some(&held));
        assert_eq!(became, Became::NotDone(CleanupFailure::Changed), "{file}");
        assert_eq!(fs::read_to_string(path.join(file)).unwrap(), "more");
        match before {
            Some(before) => write(&path, file, &before),
            None => fs::remove_file(path.join(file)).unwrap(),
        }
    }
    let became = remove(&turn, Some("feat/one"), &seen, Some(&held));
    assert_eq!(became, Became::Done(CleanupLeft::Nothing));
}

#[test]
fn a_worktree_with_nothing_to_hold_stays_once_a_file_was_written_since() {
    let repo = Repo::new("written-since-looked");
    let path = repo.merged_worktree("feat/one");
    for folder in [&repo.main, &path] {
        write(folder, "notes/same.md", "in both");
    }
    let atlas = Atlas::over(&data_of(&repo));
    let seen = atlas.seen(&Merged::of(&repo.main, "feat/one"));
    write(&path, "notes/new.md", "mine");
    let became = remove(&crate::test_git::a_turn(), Some("feat/one"), &seen, None);
    assert_eq!(became, Became::NotDone(CleanupFailure::Changed));
    assert!(path.join("notes/new.md").exists());
}

#[test]
fn what_is_held_goes_after_a_month_and_not_before() {
    const DAY: u64 = 24 * 60 * 60;
    let repo = Repo::new("held-for-a-month");
    let path = repo.merged_worktree("feat/one");
    write(&path, "notes/a.md", "mine");
    let turn = crate::test_git::a_turn();
    (HOLDS_FILES.hold)(&turn, &path, &["notes/a.md".into()]).unwrap();
    let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH);
    let now = now.unwrap().as_secs();
    kept_files::let_go_of_old(&HOLDS_FILES, &turn, &repo.main, now + 29 * DAY);
    assert_ne!(held_names(&repo), "");
    kept_files::let_go_of_old(&HOLDS_FILES, &turn, &repo.main, now + 31 * DAY);
    assert_eq!(held_names(&repo), "");
}

#[test]
fn a_file_is_never_compared_with_itself_through_a_link_of_the_main_checkout() {
    let repo = Repo::new("linked-notes");
    let path = repo.merged_worktree("feat/one");
    write(&path, "notes/report.md", "the only copy");
    std::os::unix::fs::symlink(path.join("notes"), repo.main.join("notes")).unwrap();
    write(&repo.main, ".git/info/exclude", "notes\n");
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&removal), ["nothing"]);
    let back = atlas.put_back_of(&removal).unwrap();
    assert_eq!(atlas.ends(&back), ["whole"]);
    let text = fs::read_to_string(path.join("notes/report.md")).unwrap();
    assert_eq!(text, "the only copy");
}

#[test]
fn the_certificates_of_a_python_environment_are_no_secret_of_a_person() {
    let repo = Repo::new("python");
    let path = repo.merged_worktree("feat/python");
    fs::create_dir_all(path.join("inner/lib/certifi")).unwrap();
    fs::write(path.join("inner/CACHEDIR.TAG"), CACHE_TAG).unwrap();
    fs::write(path.join("inner/pyvenv.cfg"), "").unwrap();
    fs::write(path.join("inner/lib/certifi/cacert.pem"), "public").unwrap();
    let census = census_beside(&repo, Some(Vec::new()));
    assert_eq!(answer_for(&repo, &census, "branch:feat/python"), None);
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
    assert_eq!(answer("branch:undone"), Some(KeptReason::CommitsInLogOnly));
    assert_eq!(
        answer("worktree:detached"),
        Some(KeptReason::CommitsInLogOnly)
    );
    repo.git(&["tag", "kept", &sha]);
    assert_eq!(answer("branch:undone"), None, "a tag has it");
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
