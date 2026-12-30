//! A removal that somebody stops: what went stays gone and can be put back, and the rest stands.

use std::sync::{Mutex, mpsc};

use act_door::OnStep;
use agents_at_work::running::HoldsFiles;
use serde_json::Value;
use test_acts::Told;
use tokio::task::JoinHandle;

use super::through_the_door::{Atlas, HOLDS_FILES, data_of, ends_of};
use super::*;
use crate::cleanup::stops::Stops;

const STOPPED: &str = "cleanup-stopped";

fn id_of(removal: &Value) -> String {
    removal["shown"]["stopId"].as_str().unwrap().to_string()
}

/// The branches of `removal`, in the order they go.
fn branches_of(removal: &Value) -> Vec<String> {
    let items = removal["shown"]["remove"].as_array().unwrap().iter();
    let branches = items.map(|item| item["branch"].as_str().unwrap().to_string());
    branches.collect()
}

/// Whether the worktree and the branch both stand, or neither does.
fn stands(repo: &Repo, branch: &str) -> bool {
    let folder = repo.main.join(".claude/worktrees");
    let folder = folder.join(branch.replace('/', "-"));
    assert_eq!(folder.exists(), repo.head_of(branch).is_some(), "{branch}");
    folder.exists()
}

/// Tells of each step what the page hears of it.
fn telling(at: impl Fn(&Value) + Send + Sync + 'static) -> OnStep {
    Box::new(move |step| at(&serde_json::to_value(step).unwrap()))
}

#[test]
fn a_stop_before_the_first_removes_nothing_and_asks_nothing_of_a_target() {
    let repo = Repo::new("stop-first");
    let path = repo.merged_worktree("feat/one");
    repo.merged_worktree("feat/two");
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    // Looked at, it would say that it changed.
    fs::write(path.join("after.md"), "new").unwrap();
    atlas.stop(&id_of(&removal));
    assert_eq!(atlas.ends(&removal), [STOPPED, STOPPED]);
    assert!(stands(&repo, "feat/one") && stands(&repo, "feat/two"));
    let nothing = Err("cleanup-nothing-to-put-back");
    assert_eq!(atlas.put_back_of(&removal), nothing);
    fs::remove_file(path.join("after.md")).unwrap();
    let next = atlas.removal_of(&repo);
    assert_eq!(atlas.ends(&next), ["nothing"; 2], "it stops one removal");
}

#[test]
fn a_stop_between_two_leaves_the_rest_and_put_back_holds_what_went() {
    let repo = Repo::new("stop-between");
    for branch in ["feat/one", "feat/two", "feat/three"] {
        repo.merged_worktree(branch);
    }
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    let all = branches_of(&removal);
    let head = repo.head_of(&all[0]);
    let (stopping, id) = (atlas.cleaning.stops.clone(), id_of(&removal));
    let press = atlas.press_telling(
        &removal,
        telling(move |step| {
            if step["n"] == 0 && !step["became"].is_null() {
                stopping.stop(&id);
            }
        }),
    );
    let ends = ends_of(&atlas.pool.block_on(press).unwrap().unwrap());
    assert_eq!(ends, ["nothing", STOPPED, STOPPED]);
    let standing = [0, 1, 2].map(|n| stands(&repo, &all[n]));
    assert_eq!(standing, [false, true, true]);

    let put_back = atlas.put_back_of(&removal).unwrap();
    let keys = &put_back["shown"]["keys"];
    assert_eq!(*keys, serde_json::json!([format!("branch:{}", all[0])]));
    assert_eq!(atlas.ends(&put_back), ["whole"]);
    assert_eq!(repo.head_of(&all[0]), head);
    assert!(all.iter().all(|branch| stands(&repo, branch)));
}

/// What a stop is given to as a worktree's own files are held, after its last look.
static AS_ONE_GOES: Mutex<Option<(Stops, String)>> = Mutex::new(None);

#[test]
fn the_one_that_goes_as_it_is_stopped_is_finished_whole() {
    let repo = Repo::new("stop-during");
    fs::create_dir(repo.main.join("notes")).unwrap();
    fs::write(repo.main.join("notes/a.md"), "main's").unwrap();
    for branch in ["feat/one", "feat/two"] {
        let path = repo.merged_worktree(branch);
        fs::create_dir(path.join("notes")).unwrap();
        fs::write(path.join("notes/a.md"), branch).unwrap();
    }
    let holds = HoldsFiles {
        hold: |turn, folder, files| {
            let (stops, id) = AS_ONE_GOES.lock().unwrap().take().expect("one goes");
            stops.stop(&id);
            (HOLDS_FILES.hold)(turn, folder, files)
        },
        ..HOLDS_FILES
    };
    let atlas = Atlas::holding_by(holds, &data_of(&repo));
    let removal = atlas.removal_of(&repo);
    let all = branches_of(&removal);
    *AS_ONE_GOES.lock().unwrap() = Some((atlas.cleaning.stops.clone(), id_of(&removal)));
    assert_eq!(atlas.ends(&removal), ["nothing", STOPPED]);
    assert!(!stands(&repo, &all[0]) && stands(&repo, &all[1]));
    let put_back = atlas.put_back_of(&removal).unwrap();
    assert_eq!(atlas.ends(&put_back), ["whole"]);
    let folder = repo.main.join(".claude/worktrees");
    let notes = folder.join(all[0].replace('/', "-")).join("notes/a.md");
    assert_eq!(fs::read_to_string(notes).unwrap(), all[0]);
}

#[test]
fn a_stop_after_the_last_or_of_no_removal_does_nothing() {
    let repo = Repo::new("stop-last");
    repo.merged_worktree("feat/one");
    let atlas = Atlas::over(&data_of(&repo));
    let removal = atlas.removal_of(&repo);
    atlas.stop("never offered");
    atlas.stop("");
    assert_eq!(atlas.ends(&removal), ["nothing"]);
    atlas.stop(&id_of(&removal));
    assert_eq!(atlas.ends(&removal), ["nothing"], "the answer stands");
    repo.merged_worktree("feat/two");
    let next = atlas.removal_of(&repo);
    atlas.stop(&id_of(&removal));
    assert_eq!(atlas.ends(&next), ["nothing"]);
    assert_eq!(atlas.ends(&atlas.put_back_of(&next).unwrap()), ["whole"]);
}

#[test]
fn of_two_removals_at_once_in_two_repositories_the_named_one_stops() {
    let [goes, waits] = ["stop-here", "stop-there"].map(Repo::new);
    for repo in [&goes, &waits] {
        repo.merged_worktree("feat/one");
        repo.merged_worktree("feat/two");
    }
    let atlas = Atlas::over(&data_of(&goes));
    let offers = [&goes, &waits].map(|repo| atlas.removal_of(repo));
    let (began, has_begun) = mpsc::channel();
    let (go_on, may_go_on) = mpsc::channel::<()>();
    let may_go_on = Mutex::new(may_go_on);
    let first = atlas.press_telling(
        &offers[0],
        telling(move |_| {
            let _ = began.send(());
            let _ = may_go_on.lock().unwrap().recv();
        }),
    );
    has_begun.recv().unwrap();
    let second = atlas.press_telling(&offers[1], Box::new(|_| {}));
    atlas.stop(&id_of(&offers[1]));
    drop(go_on);
    let ends = |press: JoinHandle<Told>| ends_of(&atlas.pool.block_on(press).unwrap().unwrap());
    assert_eq!(ends(first), ["nothing"; 2]);
    assert_eq!(ends(second), [STOPPED; 2]);
    for branch in ["feat/one", "feat/two"] {
        assert!(!stands(&goes, branch) && stands(&waits, branch));
    }
    let put_back = atlas.put_back_of(&offers[0]).unwrap();
    assert_eq!(atlas.ends(&put_back), ["whole"; 2], "the other's stands");
}
