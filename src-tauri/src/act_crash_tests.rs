//! [T21] Atlas dies at every operation on its act log, in a program of its own, for every act the app
//! registers. What the next Atlas says is then compared with what became of the thing itself.

use std::any::Any;
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::thread;

use act_door::{Catalogue, CatalogueBuilder, Claim, Dispatched, Door, Turns};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::Manager;
use tauri::test::MockRuntime;
use tokio::runtime::{Builder, Runtime};

use crate::compositions::agent_changes::operations::take_back_scene;
use crate::compositions::ended_sessions::operations::{go_on_scene, let_be_scene};
use crate::compositions::new_tasks::operations::{
    delete_scene, keep_scene, save_scene, start_over_scene, use_scene,
};
use crate::compositions::projects_folder::operations::change_scene;
use crate::compositions::sent_pictures::operations::picture_tests::crash::{
    delete_scene as pictures_delete_scene, keep_scene as picture_keep_scene,
};
#[cfg(target_os = "macos")]
use crate::compositions::task_asks::tests::{
    ask_answer_scene,
    ends::end_settle_scene,
    panel::{talk_hold_scene, talk_open_scene},
    talk_pass_scene, talk_send_scene, talk_stop_scene,
};
use crate::compositions::task_folders::operations::{bring_back_scene, let_go_scene, tidy_scene};
use crate::compositions::tickets::shop_tests::crash::ticket_scene;
use crate::mac_hand::planted::to_crash;
use crate::test_folder::TestFolder;
use crate::transports::page::tests::MINT;
#[cfg(target_os = "macos")]
use crate::work_screen_tests::scenes::{clearing_scene, rule_scene};
use crate::work_screen_tests::scenes::{put_back_scene, removal_scene, stop_scene};
use crate::workarounds::fix_worktree::deletion::Fixes;
use crate::workarounds::fix_worktree::{FixStarts, start_in};

mod account_scenes;
mod branch_scenes;
mod follow_scenes;
#[cfg(unix)]
mod new_project_scenes;
mod pull_scenes;

use account_scenes::account_scene;
use branch_scenes::branch_scene;
use follow_scenes::follow_scene;
#[cfg(unix)]
use new_project_scenes::new_project_scene;
use pull_scenes::pull_scene;

/// One thing an act can change, ready to be offered.
pub(crate) struct Scene {
    pub(crate) catalogue: CatalogueBuilder,
    pub(crate) input: Value,
    /// A place that is there before the act or after it, and never both, or a file whose text it changes.
    pub(crate) flips: PathBuf,
    /// Whatever must outlive the press.
    pub(crate) keeps: Box<dyn Any>,
}

type SceneBehind = fn(Door) -> Scene;

/// Where each act has something to change. No suite can guess that, so an act that the app registers
/// and that has no scene fails [`every_act_tells_the_truth_after_a_crash_at_each_step`] by its name.
const SCENES: &[(&str, SceneBehind)] = &[
    ("agent_changes_take_back", take_back_scene),
    ("auto_pull_set", |door| pull_scene("auto_pull_set", door)),
    ("branch_create", |door| branch_scene("branch_create", door)),
    ("branch_merge", |door| branch_scene("branch_merge", door)),
    ("branch_switch", |door| branch_scene("branch_switch", door)),
    ("branches_delete", |door| {
        branch_scene("branches_delete", door)
    }),
    ("branches_restore", |door| {
        branch_scene("branches_restore", door)
    }),
    #[cfg(target_os = "macos")]
    ("build_output_clear", clearing_scene),
    #[cfg(target_os = "macos")]
    ("build_output_rule_set", rule_scene),
    ("cut_off_tasks_let_be", let_be_scene),
    ("ended_session_go_on", go_on_scene),
    ("fix_worktree_delete", deletion_scene),
    ("git_account_choose", |door| {
        account_scene("git_account_choose", door)
    }),
    ("git_account_put_back", |door| {
        account_scene("git_account_put_back", door)
    }),
    ("git_account_remove", |door| {
        account_scene("git_account_remove", door)
    }),
    ("git_account_save", |door| {
        account_scene("git_account_save", door)
    }),
    ("git_key_accept", |door| {
        account_scene("git_key_accept", door)
    }),
    ("git_github_follow_set", follow_scene),
    ("hand_ask_answer", |door| {
        hand_scene("hand_ask_answer", door)
    }),
    ("hand_control_set", |door| {
        hand_scene("hand_control_set", door)
    }),
    ("hand_every_app_off", |door| {
        hand_scene("hand_every_app_off", door)
    }),
    ("hand_every_app_on", |door| {
        hand_scene("hand_every_app_on", door)
    }),
    ("hand_permission_ask", |door| {
        hand_scene("hand_permission_ask", door)
    }),
    ("hand_pick", |door| hand_scene("hand_pick", door)),
    ("hand_stop", |door| hand_scene("hand_stop", door)),
    ("hand_turn_off", |door| hand_scene("hand_turn_off", door)),
    ("hand_turn_on", |door| hand_scene("hand_turn_on", door)),
    ("hand_unpick", |door| hand_scene("hand_unpick", door)),
    ("main_forward", |door| pull_scene("main_forward", door)),
    ("merge_undo", |door| branch_scene("merge_undo", door)),
    #[cfg(unix)]
    ("new_project_clone", |door| {
        new_project_scene("new_project_clone", door)
    }),
    #[cfg(unix)]
    ("new_project_make", |door| {
        new_project_scene("new_project_make", door)
    }),
    ("new_task_setting_keep", keep_scene),
    ("new_task_settings_start_over", start_over_scene),
    ("projects_folder_change", change_scene),
    ("rule_version_delete", delete_scene),
    ("rule_version_save", save_scene),
    ("rule_version_use", use_scene),
    ("server_stop", stop_scene),
    ("stash_drop", |door| branch_scene("stash_drop", door)),
    ("stash_make", |door| branch_scene("stash_make", door)),
    ("stash_restore", |door| branch_scene("stash_restore", door)),
    ("stash_return", |door| branch_scene("stash_return", door)),
    #[cfg(target_os = "macos")]
    ("talk_hold", talk_hold_scene),
    #[cfg(target_os = "macos")]
    ("talk_open", talk_open_scene),
    #[cfg(target_os = "macos")]
    ("talk_pass", talk_pass_scene),
    ("talk_picture_keep", picture_keep_scene),
    ("talk_pictures_delete", pictures_delete_scene),
    #[cfg(target_os = "macos")]
    ("talk_send", talk_send_scene),
    #[cfg(target_os = "macos")]
    ("talk_stop", talk_stop_scene),
    #[cfg(target_os = "macos")]
    ("task_ask_answer", ask_answer_scene),
    #[cfg(target_os = "macos")]
    ("task_end_settle", end_settle_scene),
    ("task_folder_bring_back", bring_back_scene),
    ("task_folder_let_go", let_go_scene),
    ("task_folder_tidy", tidy_scene),
    ("ticket_remove", |door| ticket_scene("ticket_remove", door)),
    ("ticket_settle", |door| ticket_scene("ticket_settle", door)),
    ("ticket_write", |door| ticket_scene("ticket_write", door)),
    ("tickets_rule_add", |door| {
        ticket_scene("tickets_rule_add", door)
    }),
    ("work_status_cleanup", removal_scene),
    ("work_status_cleanup_put_back", put_back_scene),
];

/// A fix that has begun.
fn deletion_scene(door: Door) -> Scene {
    let folder = TestFolder::plain("fix-acts");
    let (repo, fixes) = (folder.join("my repo"), folder.join("fixes"));
    fs::create_dir(&fixes).unwrap();
    test_git_settings::repository(&repo, &test_git_settings::TESTER);
    fs::write(repo.join("a.ts"), "one\n").unwrap();
    for args in [&["add", "."][..], &["commit", "-qm", "start"]] {
        let git = Command::new("git").args(args).current_dir(&repo).output();
        assert!(git.unwrap().status.success(), "git {args:?}");
    }
    let turn = Turns::shared_with_nobody()
        .wait([Claim::repository(&repo)])
        .unwrap();
    let starts = Arc::<FixStarts>::default();
    let started = start_in(&turn, &starts, &fixes, &repo, "folder:src", "focusLater").unwrap();
    let mut catalogue = CatalogueBuilder::with_door(door);
    crate::fix_operations::register(&mut catalogue, &Fixes::of_a_test(starts, fixes));
    Scene {
        catalogue,
        input: json!({ "branch": started.branch }),
        flips: started.worktree.into(),
        keeps: Box::new(folder),
    }
}

/// Offered on a Mac's own disk alone, so no other system has a scene to crash. Their lines name no
/// folder of the person's.
const OF_THE_DISK: [&str; 2] = ["build_output_clear", "build_output_rule_set"];
/// Tried on a Mac alone. Their lines say nothing of what was asked or sent.
const OF_A_TERMINAL: [&str; 7] = [
    "talk_hold",
    "talk_open",
    "talk_pass",
    "talk_send",
    "talk_stop",
    "task_ask_answer",
    "task_end_settle",
];

/// Tried where a script can stand in for Git, which would ask another computer or want a name for the commit.
const OF_A_NEW_PROJECT: [&str; 2] = ["new_project_clone", "new_project_make"];

/// A picture has no name that says anything, and a delete takes them all.
const OF_THE_PICTURES: [&str; 2] = ["talk_picture_keep", "talk_pictures_delete"];

/// What an agent waits for or was stopped at is in Atlas's memory alone, so a crash leaves nothing of
/// this act that could be compared: the next Atlas has no agent that waits.
const OF_THE_MEMORY: [&str; 1] = ["hand_go_on"];

/// Its press stops what runs before its line, which a crash does too: the next Atlas has nothing of it to tell.
const STOPS_BEFORE_ITS_LINE: [&str; 1] = ["hand_stop"];

/// One act of the hand over planted parts, which has something to change.
fn hand_scene(act: &str, door: Door) -> Scene {
    let folder = TestFolder::plain("hand-acts");
    let to_crash = to_crash(act, &folder).unwrap();
    let mut catalogue = CatalogueBuilder::with_door(door);
    to_crash.register(&mut catalogue);
    Scene {
        catalogue,
        input: to_crash.input,
        flips: to_crash.flips,
        keeps: Box::new(folder),
    }
}

const ACT: &str = "ATLAS_CRASH_ACT";
const FOLDER: &str = "ATLAS_CRASH_FOLDER";
/// In that folder, and looked in first: a scene may put a program there that stands in for a real one.
const PROGRAMS: &str = "programs";
/// How `confined_files::fault_points` is told where a program dies, and how it then ends.
const DIES: &str = "ATLAS_TEST_FAULT";
const DIED: i32 = 9;

/// What the program that dies writes down before its press.
#[derive(Serialize, Deserialize)]
struct Pressed {
    request: String,
    flips: PathBuf,
    was: Stood,
}

/// What stood at a place: nothing, a file with a text, or something else.
#[derive(PartialEq, Serialize, Deserialize)]
enum Stood {
    Nothing,
    File(String),
    Something,
}

impl Stood {
    fn at(place: &Path) -> Self {
        match fs::read(place) {
            Ok(bytes) => Self::File(String::from_utf8_lossy(&bytes).into_owned()),
            Err(_) if place.exists() => Self::Something,
            Err(_) => Self::Nothing,
        }
    }
}

impl Pressed {
    fn has_happened(&self) -> bool {
        Stood::at(&self.flips) != self.was
    }
}

fn log_folder(folder: &Path) -> PathBuf {
    folder.join("app")
}

fn answer(pool: &Runtime, asked: Dispatched) -> Result<Value, &'static str> {
    let pending = match asked {
        Dispatched::Pending(read) => read,
        Dispatched::Acting(press) => press.telling(Box::new(|_| {})),
        Dispatched::Streaming(_) => panic!("an act is no stream"),
        Dispatched::Answered(answer) => {
            return Ok(serde_json::from_str(&answer.into_string()).unwrap());
        }
    };
    let answer = pool.block_on(pending.run());
    let answer = answer.map_err(|failure| failure.code())?;
    Ok(serde_json::from_str(&answer.into_string()).unwrap())
}

fn pool() -> Runtime {
    Builder::new_multi_thread().enable_time().build().unwrap()
}

#[test]
#[ignore = "another test starts it, and it dies"]
fn an_atlas_that_dies_as_it_acts() {
    let of = |name: &str| std::env::var(name).unwrap();
    let (act, folder) = (of(ACT), PathBuf::from(of(FOLDER)));
    let (_, scene) = SCENES.iter().find(|(name, _)| *name == act).unwrap();
    let door = Door::with_log_in(log_folder(&folder), Turns::shared_with_nobody());
    let Scene {
        catalogue,
        input,
        flips,
        keeps,
    } = scene(door);
    let (catalogue, pool) = (catalogue.build().unwrap(), pool());
    let ask = |asked: Value| {
        let asked = catalogue.dispatch(&MINT.caller(), &act, &asked);
        answer(&pool, asked.unwrap())
    };
    let offer = ask(json!({ "ask": "offer", "input": input })).unwrap();
    let pressed = Pressed {
        request: offer["id"].as_str().unwrap().to_string(),
        was: Stood::at(&flips),
        flips,
    };
    let told = serde_json::to_vec(&pressed).unwrap();
    fs::write(folder.join("pressed"), told).unwrap();
    let ended = ask(json!({ "ask": "press", "id": pressed.request })).unwrap();
    assert_eq!(ended[0]["kind"], "done", "{ended}");
    assert_eq!(ended.as_array().map(Vec::len), Some(1), "one change");
    // The next Atlas looks at what is there.
    std::mem::forget(keeps);
}

/// The app as it starts, with every operation it registers.
struct NextAtlas {
    catalogue: Catalogue,
    pool: Runtime,
    _app: tauri::App<MockRuntime>,
}

impl NextAtlas {
    fn over(log_folder: PathBuf) -> Self {
        let app = tauri::test::mock_app();
        let door = Door::with_log_in(log_folder, Turns::shared_with_nobody());
        app.manage(started_work::StartedWork::new(
            crate::STARTED_WORK,
            terminal_host::Terminals::default(),
            agent_accounts::Accounts::default(),
            terminal_host::SignIns::default(),
        ));
        app.manage(crate::projects_folder());
        app.manage(door.clone());
        app.manage(crate::needs_of_running(app.handle()));
        let mut catalogue = CatalogueBuilder::with_door(door);
        crate::register_operations(app.handle(), &mut catalogue);
        Self {
            catalogue: catalogue.build().unwrap(),
            pool: pool(),
            _app: app,
        }
    }

    /// The operations that take a press.
    fn acts(&self) -> BTreeSet<&'static str> {
        let press = json!({ "ask": "press", "id": uuid::Uuid::nil().to_string() });
        let is_act = |name: &&'static str| {
            let asked = self.catalogue.dispatch(&MINT.caller(), name, &press);
            matches!(asked, Ok(Dispatched::Acting(_)))
        };
        self.catalogue.names().filter(is_act).collect()
    }

    fn ask(&self, name: &str, asked: &Value) -> Result<Value, &'static str> {
        let asked = self.catalogue.dispatch(&MINT.caller(), name, asked);
        answer(&self.pool, asked.unwrap())
    }

    fn cut_off(&self) -> Vec<Value> {
        let nowhere = json!({ "openFolder": null, "codeFolder": null });
        let told = self.ask("acts_cut_off", &nowhere).unwrap();
        told.as_array().unwrap().clone()
    }
}

/// The word that ends the one change in the log.
fn ending_in(log_folder: &Path) -> Option<String> {
    let log = fs::read_to_string(log_folder.join("acts.log")).unwrap_or_default();
    log.lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .find_map(|line| Some(line["became"].as_str()?.to_string()))
}

/// How a crash found the thing, and how the next Atlas speaks of it.
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Left {
    NothingBegun,
    CutOffBefore,
    CutOffAfter,
    Finished,
}

/// The act alone, up to its death at operation `at`; whether it died, and what it left.
fn crashed(act: &str, at: usize) -> (bool, Left) {
    let folder = TestFolder::canonical("crash");
    // Short: macOS takes no path over 103 letters for a socket, and a hosted terminal has one in here.
    let own_temporary = tempfile::Builder::new().prefix("").rand_bytes(4).tempdir();
    let own_temporary = own_temporary.unwrap();
    let test = "act_crash_tests::an_atlas_that_dies_as_it_acts";
    let own_programs = folder.join(PROGRAMS);
    let programs = std::env::var_os("PATH").unwrap_or_default();
    let programs = std::iter::once(own_programs).chain(std::env::split_paths(&programs));
    let programs = std::env::join_paths(programs).unwrap();
    // Whatever it made goes with these two folders: it dies before it could clear up.
    let atlas = Command::new(std::env::current_exe().unwrap())
        .args([test, "--ignored", "--exact", "--nocapture"])
        .env(ACT, act)
        .env(FOLDER, &*folder)
        .env(DIES, format!("dies:{at}:{}", log_folder(&folder).display()))
        .env("TMPDIR", own_temporary.path())
        .env("PATH", programs)
        .output()
        .unwrap();
    let has_died = atlas.status.code() == Some(DIED);
    let said = String::from_utf8_lossy(&atlas.stderr);
    assert!(has_died || atlas.status.success(), "{act} at {at}: {said}");

    let pressed = fs::read(folder.join("pressed")).unwrap();
    let pressed: Pressed = serde_json::from_slice(&pressed).unwrap();
    let ending = ending_in(&log_folder(&folder));
    let next = NextAtlas::over(log_folder(&folder));
    let has_happened = pressed.has_happened();
    let left = match (next.cut_off().as_slice(), ending) {
        ([], None) => {
            let has_stopped = has_happened && STOPS_BEFORE_ITS_LINE.contains(&act);
            assert!(
                !has_happened || has_stopped,
                "[T21] {act} at {at}: changed, and no line"
            );
            Left::NothingBegun
        }
        ([], Some(word)) => {
            assert!(has_happened, "[T21] {act} at {at}: `{word}`, and unchanged");
            Left::Finished
        }
        ([one], None) => {
            let named = (&one["act"], &one["id"], &one["n"]);
            let this = (&json!(act), &json!(pressed.request), &json!(0));
            assert_eq!(named, this, "[T21] at {at}");
            let says_on_what = one["on"].is_string();
            let without_a_name = [&OF_THE_DISK[..], &OF_A_TERMINAL, &OF_THE_PICTURES];
            let is_unnamed = without_a_name.iter().any(|acts| acts.contains(&act));
            assert_eq!(says_on_what, !is_unnamed, "[T21] {one}");
            if has_happened {
                Left::CutOffAfter
            } else {
                Left::CutOffBefore
            }
        }
        (named, ending) => panic!("[T21] {act} at {at}: {named:?}, ended {ending:?}"),
    };
    let again = next.ask(act, &json!({ "ask": "press", "id": pressed.request }));
    let receipt = match left {
        Left::NothingBegun => "offer-expired",
        Left::CutOffBefore | Left::CutOffAfter => "act-cut-off",
        Left::Finished => "act-on-record",
    };
    assert_eq!(again, Err(receipt), "[T21] {act} at {at}");
    let is_as_it_was = pressed.has_happened() == has_happened;
    assert!(is_as_it_was, "[T21] {act} at {at}: the next Atlas acted");
    (has_died, left)
}

#[test]
fn every_act_tells_the_truth_after_a_crash_at_each_step() {
    let folder = TestFolder::canonical("crash-registry");
    let atlas = NextAtlas::over(folder.to_path_buf());
    let mut registered = atlas.acts();
    assert!(OF_THE_MEMORY.iter().all(|act| registered.remove(act)));
    if !cfg!(target_os = "macos") {
        assert!(OF_THE_DISK.iter().all(|act| registered.remove(act)));
        assert!(OF_A_TERMINAL.iter().all(|act| registered.remove(act)));
    }
    if !cfg!(unix) {
        assert!(OF_A_NEW_PROJECT.iter().all(|act| registered.remove(act)));
    }
    let with_scene: BTreeSet<_> = SCENES.iter().map(|(act, _)| *act).collect();
    assert_eq!(
        registered, with_scene,
        "[T21] an act without a scene: say in `SCENES` what it can change in a test"
    );
    thread::scope(|scope| {
        for act in registered {
            scope.spawn(move || {
                let mut all = BTreeSet::new();
                for at in 0.. {
                    let (has_died, left) = crashed(act, at);
                    if !has_died {
                        assert_eq!(left, Left::Finished, "{act} was not stopped");
                        break;
                    }
                    all.insert(left);
                }
                // The last half of its ending is written by an Atlas that then lives.
                let each = [Left::NothingBegun, Left::CutOffBefore, Left::CutOffAfter];
                let mut each = BTreeSet::from(each);
                if STOPS_BEFORE_ITS_LINE.contains(&act) {
                    each.remove(&Left::CutOffBefore);
                }
                assert_eq!(all, each, "[T21] {act} was not crashed at each side");
            });
        }
    });
}
