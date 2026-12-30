//! The removal and Put back as the page asks for them, on real repositories.

use std::os::unix::fs::PermissionsExt;
use std::sync::mpsc;
use std::time::Duration;

use act_door::{CatalogueBuilder, Claim, Dispatched, Door, Performs, Turns};
use serde_json::{Value, json};
use tauri::test::MockRuntime;
use tokio::runtime::Builder;

use super::*;
use crate::cleaning::Cleaning;
use crate::cleanup::removal::{Merged, MergedSeen, remove};
use crate::operations::{
    CleanupFailure, WorkStatusCleanup, WorkStatusCleanupPlan, WorkStatusCleanupPlanInput,
    WorkStatusCleanupPutBack, WorkStatusCleanupStop,
};
use agents_at_work::atlas_in_tests::MINT;
use agents_at_work::running::{FilesHeld, HeldAt, HoldsFiles, IntoFolder};
use atlas_contract::{Budget, Fetches};
use branch_acts::holding;
use git_calls::running::Part;
use git_calls::turn::claims_of;
use granted_vault::EnforcedScope;
use test_acts::{Acts, Told};

const REMOVAL: &str = "work_status_cleanup";
const PUT_BACK: &str = "work_status_cleanup_put_back";
const STOP: &str = "work_status_cleanup_stop";

/// As the app hands it over.
pub(super) const HOLDS_FILES: HoldsFiles = HoldsFiles {
    hold: |turn, folder, files| {
        let held = holding::Held::of_ignored(turn, folder, files, "cleanup").ok()?;
        let (name, commit) = (held.name.clone(), held.points_at().to_string());
        Some(FilesHeld {
            at: HeldAt { name, commit },
            is_all_of: Box::new(move |folder| held.is_all_of(folder)),
        })
    },
    give_back: |turn, folder, at, into| {
        let into = match into {
            IntoFolder::Standing => holding::Into::Standing,
            IntoFolder::New => holding::Into::New,
        };
        holding::give_back(turn, folder, &at.name, &at.commit, into) == holding::GivenBack::Whole
    },
    let_go: |turn, folder, at| holding::let_go(turn, folder, &at.name, &at.commit),
};

pub(super) struct Atlas {
    acts: Acts,
    turns: Turns,
    pub(super) cleaning: Cleaning,
    _app: tauri::App<MockRuntime>,
}

impl Atlas {
    pub(super) fn over(data: &Path) -> Self {
        Self::working_on(Builder::new_multi_thread(), data)
    }

    fn working_on(pool: Builder, data: &Path) -> Self {
        Self::of(agents_at_work::atlas_in_tests::app(), pool, data)
    }

    pub(super) fn with_tasks(folders: Option<Vec<PathBuf>>, data: &Path) -> Self {
        let app = agents_at_work::atlas_in_tests::app_with_tasks(folders);
        Self::of(app, Builder::new_multi_thread(), data)
    }

    fn of(app: tauri::App<MockRuntime>, pool: Builder, data: &Path) -> Self {
        let mut cleaning = Cleaning::of(app.handle());
        cleaning.holds_files = HOLDS_FILES;
        Self::with(cleaning, app, pool, data)
    }

    pub(super) fn holding_by(holds_files: HoldsFiles, data: &Path) -> Self {
        let app = agents_at_work::atlas_in_tests::app();
        let mut cleaning = Cleaning::of(app.handle());
        cleaning.holds_files = holds_files;
        Self::with(cleaning, app, Builder::new_multi_thread(), data)
    }

    pub(super) fn that_holds_no_file(data: &Path) -> Self {
        let app = agents_at_work::atlas_in_tests::app();
        let cleaning = Cleaning::of(app.handle());
        Self::with(cleaning, app, Builder::new_multi_thread(), data)
    }

    fn with(cleaning: Cleaning, app: tauri::App<MockRuntime>, pool: Builder, data: &Path) -> Self {
        let turns = Turns::shared_with_nobody();
        let door = Door::with_log_in(data.to_path_buf(), turns.clone());
        let mut catalogue = CatalogueBuilder::with_door(door);
        catalogue.act::<WorkStatusCleanup>(cleaning.clone());
        catalogue.act::<WorkStatusCleanupPutBack>(cleaning.clone());
        catalogue.cue::<WorkStatusCleanupStop>(cleaning.clone());
        Self {
            acts: Acts::of(catalogue, pool, || MINT.caller()),
            turns,
            cleaning,
            _app: app,
        }
    }

    pub(super) fn removal_of(&self, repo: &Repo) -> Value {
        self.offer(REMOVAL, &json!({ "repositoryPath": repo.main }))
            .unwrap()
    }

    pub(super) fn seen(&self, target: &Merged) -> MergedSeen {
        Performs::<WorkStatusCleanup>::look(&self.cleaning, target).unwrap()
    }

    pub(super) fn refusal_of(&self, target: &Merged) -> Option<CleanupFailure> {
        Performs::<WorkStatusCleanup>::look(&self.cleaning, target).err()
    }

    pub(super) fn put_back_of(&self, removal: &Value) -> Told {
        self.offer(PUT_BACK, &json!({ "removal": removal["id"] }))
    }

    /// As the page stops it, whatever goes on.
    pub(super) fn stop(&self, stop_id: &str) {
        let told = self.ask(STOP, &json!({ "stopId": stop_id }));
        let Dispatched::Answered(answer) = told else {
            panic!("a cue is answered at once")
        };
        assert_eq!(answer.into_string(), "null");
    }

    pub(super) fn ends(&self, offer: &Value) -> Vec<String> {
        ends_of(&self.pressed(offer).unwrap())
    }
}

impl std::ops::Deref for Atlas {
    type Target = Acts;

    fn deref(&self) -> &Acts {
        &self.acts
    }
}

/// The code of a target that was not done, or what the others became.
fn end_of(ended: &Value) -> String {
    let did = &ended["did"];
    [&ended["failure"]["code"], &did["left"], did, &ended["kind"]]
        .into_iter()
        .find_map(Value::as_str)
        .unwrap()
        .to_string()
}

pub(super) fn ends_of(all: &Value) -> Vec<String> {
    all.as_array().unwrap().iter().map(end_of).collect()
}

pub(super) fn data_of(repo: &Repo) -> PathBuf {
    repo.dir.join("atlas")
}

fn line_words(repo: &Repo) -> Vec<String> {
    let lines = fs::read_to_string(data_of(repo).join("acts.log")).unwrap();
    lines
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .map(|line| line["became"].as_str().unwrap_or("will").to_string())
        .collect()
}

#[test]
fn what_a_press_removes_one_press_puts_back() {
    let repo = Repo::new("door-round");
    let path = repo.merged_worktree("feat/one");
    git_in(&path, &["branch", "--set-upstream-to=origin/main"]);
    for (setting, value) in [("description", "two\nlines"), ("pushremote", "origin")] {
        repo.git(&["config", &format!("branch.feat/one.{setting}"), value]);
    }
    let settings = || repo.git(&["config", "--local", "--get-regexp", "^branch\\.feat/one"]);
    let settings_before = settings();
    repo.lock(
        &path,
        "claude agent agent-x (pid 999999 start Sat Nov 21 09:47:42 2026)",
    );
    repo.branch_only("feat/two");
    let heads = ["feat/one", "feat/two"].map(|branch| repo.head_of(branch).unwrap());
    let atlas = Atlas::over(&data_of(&repo));

    let removal = atlas.removal_of(&repo);
    assert_eq!(removal["shown"]["remove"].as_array().unwrap().len(), 2);
    let shown = removal["shown"]["remove"].as_array().unwrap();
    assert!(
        shown
            .iter()
            .any(|item| item["place"] == ".claude/worktrees/feat-one")
    );
    assert_eq!(removal["shown"]["kept"][0]["reason"]["kind"], "main");
    assert_eq!(atlas.ends(&removal), ["nothing", "nothing"]);
    assert!(!path.exists());
    assert_eq!(repo.head_of("feat/one"), None);
    assert_eq!(repo.head_of("feat/two"), None);

    let put_back = atlas.put_back_of(&removal).unwrap();
    assert_eq!(atlas.ends(&put_back), ["whole", "whole"]);
    assert_eq!(repo.head_of("feat/one").as_ref(), Some(&heads[0]));
    assert_eq!(repo.head_of("feat/two").as_ref(), Some(&heads[1]));
    assert_eq!(git_in(&path, &["status", "--porcelain"]), "");
    assert_eq!(
        git_in(&path, &["rev-parse", "--abbrev-ref", "@{upstream}"]),
        "origin/main"
    );
    assert_eq!(settings(), settings_before);
    assert_eq!(line_words(&repo), ["will", "done"].repeat(4));
    let log = fs::read_to_string(data_of(&repo).join("acts.log")).unwrap();
    assert!(!log.contains(&*repo.dir.to_string_lossy()), "no path");
    assert_eq!(
        atlas.put_back_of(&removal),
        Err("cleanup-nothing-to-put-back")
    );
}

#[test]
fn what_changed_between_the_offer_and_the_press_is_not_removed() {
    type Change = fn(&Repo, &Path);
    let changes: [(&str, Change); 6] = [
        ("cleanup-changed", |_, path| {
            fs::write(path.join("after.md"), "new").unwrap();
        }),
        ("cleanup-changed", |_, path| {
            fs::create_dir(path.join("notes")).unwrap();
            fs::write(path.join("notes/ignored.md"), "new").unwrap();
        }),
        ("cleanup-changed", |repo, path| {
            repo.commit_in(path, "after.md");
        }),
        ("target-changed", |repo, _| {
            repo.commit_in(&repo.main, "later.md");
            repo.push();
        }),
        ("target-changed", |_, path| {
            git_in(path, &["branch", "--set-upstream-to=origin/main"]);
        }),
        ("target-changed", |repo, path| {
            repo.lock(
                path,
                "claude agent agent-x (pid 999999 start Sat Nov 21 09:47:42 2026)",
            );
        }),
    ];
    for (n, (code, change)) in changes.into_iter().enumerate() {
        let repo = Repo::new(&format!("door-between-{n}"));
        let path = repo.merged_worktree("feat/one");
        let atlas = Atlas::over(&data_of(&repo));
        let removal = atlas.removal_of(&repo);
        change(&repo, &path);
        assert_eq!(atlas.ends(&removal), [code], "change {n}");
        assert!(path.join("feat-one.md").exists() && repo.head_of("feat/one").is_some());
        assert_eq!(
            atlas.put_back_of(&removal),
            Err("cleanup-nothing-to-put-back")
        );
    }
}

/// Every file and folder below, with when it last changed.
fn files_below(folder: &Path) -> BTreeMap<PathBuf, std::time::SystemTime> {
    let mut found = BTreeMap::new();
    let mut folders = vec![folder.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder).unwrap().flatten() {
            let about = entry.metadata().unwrap();
            if about.is_dir() {
                folders.push(entry.path());
            }
            found.insert(entry.path(), about.modified().unwrap());
        }
    }
    found
}

#[test]
fn the_plan_without_a_press_asks_no_remote_and_changes_nothing() {
    let repo = Repo::new("door-plan");
    repo.merged_worktree("feat/one");
    repo.worktree("feat/open");
    let atlas = Atlas::over(&data_of(&repo));
    let programs = repo.dir.join("programs");
    fs::create_dir(&programs).unwrap();
    let ran = repo.dir.join("ran");
    let body = format!(
        "echo \"$*\" >> '{}'\nPATH='{}' exec git \"$@\"",
        ran.display(),
        std::env::var("PATH").unwrap()
    );
    test_git_settings::write_stand_in(&programs.join("git"), &body);
    let _installed = crate::test_git::stand_in::install(&programs, Duration::from_mins(1));
    let asked_a_remote = || {
        let ran = fs::read_to_string(&ran).unwrap();
        let mut words = ran.split_whitespace();
        words.any(|word| matches!(word, "fetch" | "ls-remote" | "pull" | "update"))
    };

    let before = files_below(&repo.main);
    let input = WorkStatusCleanupPlanInput {
        repository_path: arg(&repo.main).into(),
    };
    let budget = Budget::of(Duration::from_mins(1));
    let Ok(plan) = Fetches::<WorkStatusCleanupPlan>::fetch(&atlas.cleaning, input, &budget) else {
        panic!("no plan");
    };
    let plan = serde_json::to_value(plan).unwrap();
    assert!(!asked_a_remote());
    assert!(before == files_below(&repo.main), "something changed");
    assert_eq!(plan["fetch"], "not-fetched");
    assert!(plan["fetchedAt"].is_string());

    // On this thread, whose Git is the stand-in.
    fetch_and_plan(&atlas.turns, &repo.main, live_holders(), Some(Vec::new())).unwrap();
    assert!(asked_a_remote(), "a press does");
    let pressed = &atlas.removal_of(&repo)["shown"];
    assert!(plan["stopId"].is_null() && pressed["stopId"].is_string());
    assert_eq!(plan["remove"], pressed["remove"]);
    assert_eq!(plan["kept"], pressed["kept"]);
}

/// What a fetch leaves where the merged branch is not in the base any more.
fn origin_goes_back(repo: &Repo) {
    let reference = "refs/remotes/origin/main";
    repo.git(&["update-ref", reference, &format!("{reference}^1")]);
}

#[test]
fn a_fetch_under_way_as_the_question_is_answered_goes_first_and_keeps_the_worktree() {
    let repo = Repo::new("door-fetch-first");
    let path = repo.merged_worktree("feat/one");
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    let fetch = atlas
        .turns
        .wait(claims_of(&repo.main, Part::Remote))
        .unwrap();
    let (began, has_begun) = mpsc::channel();
    let press = atlas.press_telling(
        &removal,
        Box::new(move |_| {
            let _ = began.send(());
        }),
    );
    let early = has_begun.recv_timeout(Duration::from_secs(1));
    origin_goes_back(&repo);
    drop(fetch);
    assert!(early.is_err(), "it began beside the fetch");
    let told = atlas.pool.block_on(press).unwrap().unwrap();
    assert_eq!(end_of(&told[0]), "cleanup-changed");
    assert!(path.exists() && repo.head_of("feat/one").is_some());
}

/// Asked by a thread of its own, as whoever holds a turn is refused another.
fn is_kept_from_the_remote(turns: &Turns, repository: &Path) -> bool {
    let asks = || turns.now(claims_of(repository, Part::Remote)).is_err();
    std::thread::scope(|scope| scope.spawn(asks).join().unwrap())
}

#[test]
fn a_fetch_that_begins_after_the_last_look_waits_until_all_is_removed() {
    let repo = Repo::new("door-fetch-after");
    let paths = ["feat/one", "feat/two"].map(|branch| repo.merged_worktree(branch));
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    let (turns, main) = (atlas.turns.clone(), repo.main.clone());
    let (tell, told) = mpsc::channel();
    let press = atlas.press_telling(
        &removal,
        Box::new(move |_| {
            let _ = tell.send(is_kept_from_the_remote(&turns, &main));
        }),
    );
    assert!(atlas.pool.block_on(press).unwrap().is_ok());
    let kept_out: Vec<bool> = told.iter().collect();
    assert!(
        kept_out.len() >= 2 && kept_out.iter().all(|it| *it),
        "{kept_out:?}"
    );
    assert!(paths.iter().all(|path| !path.exists()));
    let next = atlas.turns.now(claims_of(&repo.main, Part::Remote));
    assert!(next.is_ok(), "the remote is free again");
}

/// As in the plan's own test, everything but the safe three stands after the press.
#[test]
fn a_press_removes_only_the_three_safe_ones_of_the_planted() {
    let planted = plant_rule_three();
    let repo = &planted.repo;
    let atlas = Atlas::over(&data_of(repo));
    assert_eq!(atlas.ends(&atlas.removal_of(repo)), ["nothing"; 3]);
    assert_eq!(repo.head_of("feat/outside"), None);
    assert_eq!(repo.head_of("feat/stale-lock"), None);
    assert_eq!(repo.head_of("feat/branch-only"), None);
    let worktrees = repo.main.join(".claude/worktrees");
    assert!(!worktrees.join("feat-stale-lock").exists());
    for kept in ["sleep", "shell", "env", "notes", "dirty"] {
        assert!(repo.head_of(&format!("feat/{kept}")).is_some(), "{kept}");
        assert!(worktrees.join(format!("feat-{kept}")).exists(), "{kept}");
    }
    assert!(repo.head_of("review/never-moved").is_some());
    assert!(worktrees.join("feat-notes/notes/idea.md").exists());
}

#[test]
fn a_program_that_starts_in_one_worktree_keeps_that_one_and_the_rest_go() {
    let repo = Repo::new("door-process");
    let all = ["feat/a1", "feat/a2", "feat/a3"].map(|branch| repo.merged_worktree(branch));
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    let _running = Running::sleep_in(&all[1]);
    let mut ends = atlas.ends(&removal);
    ends.sort();
    assert_eq!(ends, ["cleanup-changed", "nothing", "nothing"]);
    assert_eq!(all.map(|path| path.exists()), [false, true, false]);
}

#[test]
fn a_press_that_cannot_write_its_line_removes_nothing() {
    let repo = Repo::new("door-log-first");
    let path = repo.merged_worktree("feat/one");
    fs::write(data_of(&repo), "not a folder").unwrap();
    let atlas = Atlas::over(&data_of(&repo));
    let refused = atlas.pressed(&atlas.removal_of(&repo)).unwrap_err();
    assert!(refused.starts_with("cannot-"), "{refused}");
    assert!(path.exists() && repo.head_of("feat/one").is_some());
}

#[test]
fn a_removal_ended_on_the_way_is_unknown() {
    let repo = Repo::new("door-cut");
    let path = repo.merged_worktree("feat/one");
    let atlas = Atlas::over(&data_of(&repo));
    let seen = atlas.seen(&Merged::of(&repo.main, "feat/one"));
    let stand_ins = repo.dir.join("stand-ins");
    fs::create_dir(&stand_ins).unwrap();
    test_git_settings::git_that_never_finishes(&stand_ins, "remove");
    let _installed = crate::test_git::stand_in::install(&stand_ins, Duration::from_secs(3));
    let became = remove(&crate::test_git::a_turn(), Some("feat/one"), &seen, None);
    assert_eq!(became, act_door::Became::Unknown);
    assert!(path.exists());
}

#[test]
fn a_worktree_that_went_another_way_is_told_as_gone() {
    let repo = Repo::new("door-gone");
    let path = repo.merged_worktree("feat/one");
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    repo.git(&["worktree", "remove", &arg(&path)]);
    repo.git(&["branch", "-q", "-D", "feat/one"]);
    assert_eq!(atlas.ends(&removal), ["cleanup-already-gone"]);
}

#[test]
fn a_folder_no_longer_granted_is_not_read_again() {
    let repo = Repo::new("door-grant");
    repo.merged_worktree("feat/one");
    let atlas = Atlas::over(&data_of(&repo));
    let target = Merged::of(&repo.main, "feat/one");
    assert!(Performs::<WorkStatusCleanup>::look(&atlas.cleaning, &target).is_ok());
    let _scope = EnforcedScope::granting(&[]);
    let read = Performs::<WorkStatusCleanup>::look(&atlas.cleaning, &target);
    let Err(CleanupFailure::Repository(refused)) = read else {
        panic!("it was read")
    };
    assert_eq!(
        atlas_contract::FailureCode::code(&refused),
        "repository-ungranted"
    );
}

#[test]
fn what_is_pressed_while_a_removal_runs_waits_and_then_looks_again() {
    let repo = Repo::new("door-busy");
    repo.branch_only("feat/first");
    let atlas = Atlas::over(&data_of(&repo));
    let first = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&first), ["nothing"]);
    let put_back = atlas.put_back_of(&first).unwrap();

    let path = repo.merged_worktree("feat/one");
    let (running, same_again) = (atlas.removal_of(&repo), atlas.removal_of(&repo));
    let (began, has_begun) = mpsc::channel();
    let (go_on, may_go_on) = mpsc::channel::<()>();
    let press = atlas.press_telling(
        &running,
        Box::new(move |_| {
            let _ = began.send(());
            let _ = may_go_on.recv();
        }),
    );
    has_begun.recv().unwrap();
    let waiting =
        [&same_again, &put_back].map(|offer| atlas.press_telling(offer, Box::new(|_| {})));
    assert!(atlas.turns.now([Claim::repository(&repo.main)]).is_err());
    assert!(path.exists() && repo.head_of("feat/first").is_none());
    drop(go_on);
    assert!(atlas.pool.block_on(press).unwrap().is_ok());
    assert!(!path.exists());
    let ends = waiting.map(|press| {
        let told = atlas.pool.block_on(press).unwrap().unwrap();
        told.as_array()
            .unwrap()
            .iter()
            .map(end_of)
            .collect::<Vec<_>>()
    });
    assert_eq!(
        ends,
        [["cleanup-already-gone"], ["whole"]].map(|end| Vec::from(end.map(String::from)))
    );
}

#[test]
fn what_was_put_back_is_left_alone_until_its_branch_moves() {
    let repo = Repo::new("door-put-back-stays");
    let path = repo.merged_worktree("feat/one");
    let atlas = Atlas::over(&data_of(&repo));
    let kept = |offer: &Value| {
        let kept = offer["shown"]["kept"].as_array().unwrap().iter();
        let of_one = kept.filter(|row| row["item"]["branch"] == "feat/one");
        of_one.map(|row| row["reason"].clone()).collect::<Vec<_>>()
    };

    let removal = atlas.removal_of(&repo);
    atlas.pressed(&removal).unwrap();
    let put_back = atlas.put_back_of(&removal).unwrap();
    assert_eq!(atlas.ends(&put_back), ["whole"]);
    let is_put_back = [json!({ "kind": "put-back" })];
    assert_eq!(kept(&atlas.removal_of(&repo)), is_put_back);
    git_in(&path, &["checkout", "-q", "--detach"]);
    assert_eq!(kept(&atlas.removal_of(&repo)), is_put_back, "alone");
    git_in(&path, &["checkout", "-q", "feat/one"]);

    fs::write(path.join("draft.md"), "unsaved").unwrap();
    assert_eq!(
        kept(&atlas.removal_of(&repo)),
        [json!({ "kind": "uncommitted" })]
    );
    repo.commit_in(&path, "draft.md");
    repo.merge("feat/one");
    assert_eq!(atlas.ends(&atlas.removal_of(&repo)), ["nothing"]);
}

#[test]
fn put_back_leaves_a_name_and_a_folder_that_are_taken() {
    let repo = Repo::new("door-taken");
    let folder = repo.merged_worktree("feat/a-folder");
    repo.branch_only("feat/b-branch");
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&removal), ["nothing", "nothing"]);
    repo.git(&["branch", "feat/b-branch", "main"]);
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("mine.md"), "mine").unwrap();

    let put_back = atlas.put_back_of(&removal).unwrap();
    let mut ends = atlas.ends(&put_back);
    ends.sort();
    assert_eq!(ends, ["cleanup-branch-taken", "folder-taken"]);
    assert_eq!(repo.head_of("feat/b-branch"), repo.head_of("main"));
    assert!(repo.head_of("feat/a-folder").is_some());
    assert!(folder.join("mine.md").exists());

    // The branch is the one Atlas put back, so work on it takes nothing from the folder.
    repo.git(&["update-ref", "refs/heads/feat/a-folder", "main"]);
    // With the folder out of the way the rest comes back, and no other branch of the name does.
    fs::remove_dir_all(&folder).unwrap();
    let put_back = atlas.put_back_of(&removal).unwrap();
    let mut ends = atlas.ends(&put_back);
    ends.sort();
    assert_eq!(ends, ["cleanup-branch-taken", "whole"]);
    assert!(folder.join("feat-a-folder.md").exists());
}

/// As a removal that Git was ended in before it began leaves it.
#[test]
fn put_back_says_that_what_still_stands_was_not_removed() {
    let repo = Repo::new("door-stands");
    let path = repo.merged_worktree("feat/one");
    let head = repo.head_of("feat/one").unwrap();
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&removal), ["nothing"]);
    repo.git(&["branch", "feat/one", &head]);
    repo.git(&["worktree", "add", "-q", &arg(&path), "feat/one"]);
    let put_back = atlas.put_back_of(&removal).unwrap();
    assert_eq!(atlas.ends(&put_back), ["still-stands"]);
}

#[test]
fn a_put_back_goes_only_once_something_new_is_removed() {
    let repo = Repo::new("door-let-go");
    repo.branch_only("feat/first");
    let atlas = Atlas::over(&data_of(&repo));
    let first = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&first), ["nothing"]);

    repo.branch_only("feat/second");
    let second = atlas.removal_of(&repo);
    let lock = repo.main.join(".git/refs/heads/feat/second.lock");
    fs::create_dir_all(lock.parent().unwrap()).unwrap();
    fs::write(&lock, "").unwrap();
    assert_eq!(atlas.ends(&second), ["cleanup-git-stopped"]);
    assert!(atlas.put_back_of(&first).is_ok());

    fs::remove_file(&lock).unwrap();
    assert_eq!(atlas.ends(&atlas.removal_of(&repo)), ["nothing"]);
    assert_eq!(
        atlas.put_back_of(&first),
        Err("cleanup-nothing-to-put-back")
    );
}

#[test]
fn the_line_of_a_worktree_without_a_branch_names_its_folder() {
    let repo = Repo::new("door-detached");
    let path = repo.main.join(".claude/worktrees/loose");
    repo.git(&["worktree", "add", "-q", "--detach", &arg(&path)]);
    let head = repo.commit_in(&path, "loose.md");
    repo.merge(&head);
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&removal), ["nothing"]);
    let log = fs::read_to_string(data_of(&repo).join("acts.log")).unwrap();
    assert!(log.contains(r#""folder":"loose""#), "{log}");
    assert_eq!(atlas.ends(&atlas.put_back_of(&removal).unwrap()), ["whole"]);
    assert_eq!(git_in(&path, &["rev-parse", "HEAD"]), head);
}

/// Git says no and keeps its record, and a file somebody deleted meanwhile is not told as its work.
#[test]
fn a_refusal_beside_a_missing_file_is_unknown_and_lets_no_put_back_go() {
    let repo = Repo::new("door-refused");
    repo.branch_only("feat/first");
    let stand_ins = repo.dir.join("stand-ins");
    fs::create_dir(&stand_ins).unwrap();
    let missing = repo.main.join(".claude/worktrees/feat-one/feat-one.md");
    let search_path = std::env::var("PATH").unwrap();
    crate::test_program::write_stand_in(
        &stand_ins.join("git"),
        &format!(
            "for argument in \"$@\"; do if [ \"$argument\" = remove ]; then\n\
             rm '{}'; exit 1\n\
             fi; done\n\
             PATH='{search_path}' exec git \"$@\"",
            arg(&missing),
        ),
    );
    let mut pool = Builder::new_multi_thread();
    pool.on_thread_start(move || {
        let limit = Duration::from_secs(20);
        std::mem::forget(crate::test_git::stand_in::install(&stand_ins, limit));
    });
    let atlas = Atlas::working_on(pool, &data_of(&repo));
    let first = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&first), ["nothing"]);

    let path = repo.merged_worktree("feat/one");
    assert_eq!(atlas.ends(&atlas.removal_of(&repo)), ["unknown"]);
    assert!(path.exists() && !missing.exists());
    assert_eq!(atlas.ends(&atlas.put_back_of(&first).unwrap()), ["whole"]);
}

/// Git deletes what it can, drops its record of the worktree, and only then answers no.
#[test]
fn a_folder_git_could_not_delete_whole_is_not_told_as_kept() {
    let repo = Repo::new("door-half");
    let path = repo.worktree("feat/one");
    let shut = path.join("shut");
    fs::create_dir(&shut).unwrap();
    repo.commit_in(&path, "shut/file.md");
    repo.merge("feat/one");
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    fs::set_permissions(&shut, fs::Permissions::from_mode(0o500)).unwrap();
    let ends = atlas.ends(&removal);
    fs::set_permissions(&shut, fs::Permissions::from_mode(0o700)).unwrap();
    assert_eq!(ends, ["folder"]);
    assert!(path.exists() && repo.head_of("feat/one").is_some());
    assert!(!repo.git(&["worktree", "list"]).contains("feat-one"));

    fs::remove_dir_all(&path).unwrap();
    let put_back = atlas.put_back_of(&removal).unwrap();
    assert_eq!(atlas.ends(&put_back), ["whole"]);
    assert_eq!(git_in(&path, &["status", "--porcelain"]), "");
}
