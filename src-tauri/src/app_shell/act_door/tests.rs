use std::iter::empty;
use std::path::Path;
use std::sync::mpsc;
use std::thread::{sleep, spawn};
use std::time::{Duration, Instant};

use act_door::{Claim, Door, Drained, Turns};
use atlas_contract::DoorCode;
use serde_json::json;

use super::{CutShort, finish_work, of};
use crate::transports::page::tests::acts::Acting;
use crate::{Shutdown, shut_down};

/// What `pnpm operation:new` writes a change of a repository from, compiled as the app stands.
#[path = "../../../crates/act-door/tests/operation_templates/new_turn.rs"]
mod new_turn;

/// As a command does, on the runtime every command runs on.
fn start_blocking(work: impl FnOnce() + Send + 'static) {
    actor_kit::blocking::start_blocking(tauri::async_runtime::handle().inner(), work);
}

const LIMIT: Duration = Duration::from_secs(1);
const SOON: Duration = Duration::from_millis(10);

/// The changes the next start of Atlas finds without an ending in the log as it stands now.
fn left_without_an_ending(data: &Path) -> usize {
    let copy = tempfile::tempdir().unwrap();
    std::fs::copy(data.join("acts.log"), copy.path().join("acts.log")).unwrap();
    let next_start = Door::with_log_in(copy.path().to_path_buf(), Turns::shared_with_nobody());
    next_start.unended().unwrap().len()
}

#[test]
fn a_quit_waits_for_the_change_in_hand_and_begins_no_other() {
    let data = tempfile::tempdir().unwrap();
    let door = Door::with_log_in(data.path().to_path_buf(), Turns::shared_with_nobody());
    let page = Acting::through(&door);
    let labels = page.labels();
    labels.hold(true);
    let press = page.press(&page.offer("Emma", Some("Silas Marner")));
    labels.until_one_waits();

    let ends_soon = labels.clone();
    let cut_short = shut_down(Shutdown::StopAgentsAndFinishWork, &door, || {
        spawn(move || {
            sleep(Duration::from_millis(100));
            ends_soon.hold(false);
        });
    });
    assert_eq!(
        cut_short,
        CutShort::NOTHING,
        "[R-LIFE-2] a quit cut off a change that ends in time"
    );
    assert_eq!(labels.stuck(), 1);
    let told = press.reply().unwrap();
    assert_eq!(told[0], json!({ "kind": "done", "did": "Emma" }));
    assert_eq!(told[1]["failure"]["code"], "app-closing");
    assert_eq!(left_without_an_ending(data.path()), 0);
}

#[test]
fn a_change_a_quit_cuts_off_costs_a_save_nothing_and_is_found_by_the_next_start() {
    let data = tempfile::tempdir().unwrap();
    let door = Door::with_log_in(data.path().to_path_buf(), Turns::shared_with_nobody());
    let page = Acting::through(&door);
    page.labels().hold(true);
    let press = page.press(&page.offer("Emma", None));
    page.labels().until_one_waits();
    let (saved, is_saved) = mpsc::channel();
    start_blocking(move || {
        sleep(LIMIT / 2);
        saved.send(()).unwrap();
    });

    let expected = CutShort {
        changes: Drained::SomeStillRun,
        operations: 0,
    };
    assert_eq!(finish_work(&door, LIMIT, empty()), expected);
    assert!(is_saved.try_recv().is_ok(), "the save had its time");
    assert_eq!(page.labels().stuck(), 0);
    assert_eq!(left_without_an_ending(data.path()), 1);
    page.labels().hold(false);
    assert!(press.reply().is_ok());
}

#[test]
fn a_quit_waits_for_a_save_when_no_act_runs() {
    start_blocking(|| sleep(LIMIT / 4));
    assert_eq!(
        finish_work(&Door::default(), LIMIT, empty()),
        CutShort::NOTHING
    );
}

#[test]
fn an_act_and_a_save_that_both_hang_hold_a_quit_until_one_moment() {
    let data = tempfile::tempdir().unwrap();
    let door = Door::with_log_in(data.path().to_path_buf(), Turns::shared_with_nobody());
    let page = Acting::through(&door);
    page.labels().hold(true);
    let press = page.press(&page.offer("Emma", None));
    page.labels().until_one_waits();
    let (go_on, hangs) = mpsc::channel::<()>();
    start_blocking(move || {
        let _ = hangs.recv();
    });

    let began = Instant::now();
    let expected = CutShort {
        changes: Drained::SomeStillRun,
        operations: 1,
    };
    assert_eq!(finish_work(&door, LIMIT, empty()), expected);
    let took = began.elapsed();
    assert!(LIMIT <= took && took < LIMIT * 2, "{took:?}");
    drop(go_on);
    page.labels().hold(false);
    assert!(press.reply().is_ok());
}

#[test]
fn a_press_after_a_quit_began_changes_nothing_and_leaves_no_line() {
    let data = tempfile::tempdir().unwrap();
    let door = Door::with_log_in(data.path().to_path_buf(), Turns::shared_with_nobody());
    let page = Acting::through(&door);
    let offered = page.offer("Emma", None);
    let mut while_agents_end = None;
    let cut_short = shut_down(Shutdown::StopAgents, &door, || {
        while_agents_end = Some(page.press(&offered).reply());
    });
    assert_eq!(cut_short, CutShort::NOTHING);
    for refused in [while_agents_end.unwrap(), page.press(&offered).reply()] {
        assert_eq!(refused.unwrap_err()["code"], "app-closing");
    }
    assert_eq!(page.labels().stuck(), 0);
    let log = std::fs::read_to_string(data.path().join("acts.log")).unwrap();
    assert_eq!(log, "");
}

#[test]
fn a_quit_closes_and_waits_for_the_turns_of_the_whole_app() {
    let app = tauri::test::mock_app();
    let door = of(app.handle());
    let folder = tempfile::tempdir().unwrap();
    let [held, asked] = [(); 2].map(|()| [Claim::repository(folder.path())]);
    let turn = Turns::of_the_app().wait(held).unwrap();
    assert_eq!(
        finish_work(&door, SOON, empty()).changes,
        Drained::SomeStillRun
    );
    let next = spawn(|| Turns::of_the_app().wait(asked).map(drop));
    assert_eq!(next.join().unwrap(), Err(DoorCode::AppClosing));
    drop(turn);
    assert_eq!(finish_work(&door, LIMIT, empty()), CutShort::NOTHING);
}

#[test]
fn a_new_change_of_a_repository_waits_for_its_turn_and_changes_nothing_until_it_is_written() {
    let folder = tempfile::tempdir().unwrap();
    let vault = crate::vault::AskedVault::from(folder.path());
    let answer = tauri::async_runtime::block_on(new_turn::new_turn(vault));
    assert_eq!(answer.unwrap_err(), "new-turn-not-written");
}
