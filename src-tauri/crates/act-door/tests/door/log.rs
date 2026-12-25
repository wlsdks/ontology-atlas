//! What stands on the disk when it is full, when a second Atlas runs and when Atlas dies.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::Duration;

use act_door::{CatalogueBuilder, Dispatched, Door, Failure, Step, Turns};
use confined_files::fault_points::{Fault, FaultRun};
use serde_json::json;

use crate::world::World;
use crate::{Atlas, RUNTIME, acts, endings, not_done};

/// Of one change: the two halves of its first line, that line's flush, the halves of its ending.
const STEPS_OF_A_CHANGE: usize = 5;

fn log_of(data: &tempfile::TempDir) -> PathBuf {
    data.path().join("app/acts.log")
}

#[test]
fn no_line_no_change_and_the_offer_stands() {
    let data = tempfile::tempdir().unwrap();
    let app = data.path().join("app");
    fs::write(&app, "a file where the folder would be").unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(1, "add");
    assert_eq!(
        atlas.pressed(&offer),
        Err("cannot-record"),
        "[I6] a change was made without its line: write it first"
    );
    assert_eq!(atlas.effects(), 0);
    fs::remove_file(app).unwrap();
    assert_eq!(endings(atlas.pressed(&offer)), ["done"]);
}

#[test]
fn a_folder_that_cannot_be_locked_refuses_every_act_in_words_of_its_own() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(1, "add");
    {
        let lock = data.path().join("app/acts.lock");
        let _no_locks_here = FaultRun::under(&lock, 1, Fault::Fails);
        assert_eq!(atlas.pressed(&offer), Err("cannot-lock-record"));
    }
    assert_eq!((atlas.effects(), log_of(&data).exists()), (0, false));
    assert_eq!(endings(atlas.pressed(&offer)), ["done"]);
}

#[test]
fn a_disk_that_fills_up_stops_the_changes_after_the_last_one_it_has_a_line_of() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let _taken = atlas.door.unended().unwrap();
    {
        let _full = FaultRun::under(&log_of(&data), STEPS_OF_A_CHANGE + 1, Fault::DiskFull);
        let offer = atlas.offer(3, "add");
        let told = endings(atlas.pressed(&offer));
        assert_eq!(
            told,
            ["done", "cannot-record", "cannot-record"],
            "[I6] a change was made without its line: write it first"
        );
        assert_eq!(atlas.effects(), 1);
    }
    let offer = atlas.offer(1, "add");
    assert_eq!(endings(atlas.pressed(&offer)), ["done"]);
    let log = fs::read_to_string(log_of(&data)).unwrap();
    assert_eq!(log.lines().count(), 5, "one torn line among them: {log}");
    assert_eq!(atlas.log(), ["will", "done", "will", "done"]);
}

#[test]
fn a_line_that_did_not_reach_the_disk_is_no_line() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let _taken = atlas.door.unended().unwrap();
    {
        let _fails = FaultRun::under(&log_of(&data), 2, Fault::Fails);
        let offer = atlas.offer(1, "add");
        assert_eq!(
            endings(atlas.pressed(&offer)),
            ["cannot-record"],
            "[I6] a change was made without its line: write it first"
        );
    }
    assert_eq!(atlas.effects(), 0);
    drop(atlas);
    let next = Atlas::over(data.path());
    let unended = next.door.unended().unwrap();
    assert!(unended.is_empty(), "it is known that it never happened");
}

#[test]
fn a_change_whose_ending_was_lost_is_told_as_done_and_found_by_the_next_start() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let _taken = atlas.door.unended().unwrap();
    {
        let _full = FaultRun::under(&log_of(&data), 3, Fault::DiskFull);
        let offer = atlas.offer(1, "add");
        assert_eq!(endings(atlas.pressed(&offer)), ["done"]);
    }
    drop(atlas);
    let next = Atlas::over(data.path());
    assert_eq!(next.door.unended().unwrap().len(), 1);
}

#[test]
fn a_door_without_a_place_for_its_log_offers_and_carries_out_nothing() {
    let data = tempfile::tempdir().unwrap();
    let world = World::new(data.path().to_path_buf(), Door::default());
    let mut catalogue = CatalogueBuilder::default();
    acts::register(&mut catalogue, &world);
    let atlas = Atlas {
        catalogue: catalogue.build().unwrap(),
        door: Door::default(),
        world,
        data: data.path().to_path_buf(),
        turns: Turns::shared_with_nobody(),
    };
    let offer = atlas.offer(1, "add");
    assert_eq!(atlas.pressed(&offer), Err("cannot-record"));
    assert_eq!(atlas.effects(), 0);
}

/// [R-STATE-2] The three things the next Atlas can hold of a request, each asked by its own id.
#[test]
fn the_next_atlas_has_a_receipt_of_every_request_in_its_log_and_does_none_again() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let [made, refused] = [(); 2].map(|()| atlas.offer(1, "add"));
    assert_eq!(endings(atlas.pressed(&made)), ["done"]);
    atlas.world.change_the_number();
    assert_eq!(endings(atlas.pressed(&refused)), ["target-changed"]);
    let unsure = atlas.offer(1, "cannot-tell");
    assert_eq!(endings(atlas.pressed(&unsure)), ["unknown"]);
    let cut_off = atlas.offer(1, "add");
    {
        let _full = FaultRun::under(&log_of(&data), 3, Fault::DiskFull);
        assert_eq!(endings(atlas.pressed(&cut_off)), ["done"]);
    }
    let cut_short = atlas.offer(5, "add");
    {
        let _full = FaultRun::under(&log_of(&data), 2 * STEPS_OF_A_CHANGE + 1, Fault::DiskFull);
        let told = endings(atlas.pressed(&cut_short));
        assert_eq!(told[..3], ["done", "done", "cannot-record"]);
    }
    let of_another_act = json!({ "act": "probe_alone", "id": made["id"] });
    let effects = atlas.effects();
    let no_request = json!({ "act": "probe_act", "id": "00000000-0000-4000-8000-000000000000" });
    drop(atlas);

    let next = Atlas::over(data.path());
    for (offer, receipt) in [
        (&made, "act-on-record"),
        (&refused, "act-on-record"),
        (&unsure, "act-cut-off"),
        (&cut_off, "act-cut-off"),
        (&cut_short, "act-cut-off"),
        (&of_another_act, "offer-expired"),
        (&no_request, "offer-expired"),
    ] {
        assert_eq!(next.pressed(offer), Err(receipt), "[R-STATE-2] {offer}");
    }
    let line = next.door.unended().unwrap().remove(0);
    next.door.seen(&line.id, line.n).unwrap();
    drop(next);
    let next = Atlas::over(data.path());
    assert_eq!(next.pressed(&cut_off), Err("act-cut-off"), "seen, not told");
    assert_eq!(next.effects(), effects, "nothing was done a second time");
}

#[test]
fn a_target_the_disk_refused_is_never_begun_by_the_same_press() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let _taken = atlas.door.unended().unwrap();
    let offer = atlas.offer(2, "add");
    let told = {
        let _full = FaultRun::under(&log_of(&data), 1, Fault::DiskFull);
        atlas.pressed(&offer)
    };
    let refused = not_done(&offer, "cannot-record", "outside");
    assert_eq!(told, Ok(json!([refused.clone(), refused])));
    assert_eq!(atlas.pressed(&offer), told, "there is room again");
    assert_eq!(atlas.effects(), 0);
    let anew = atlas.offer(2, "add");
    assert_eq!(endings(atlas.pressed(&anew)), ["done", "done"]);
}

#[test]
fn what_the_disk_answered_reaches_whoever_writes_the_apps_log() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let refused_with = |offer: &serde_json::Value| -> Failure {
        let press = json!({ "ask": "press", "id": offer["id"] });
        let Ok(Dispatched::Acting(press)) = atlas.ask("probe_act", &press) else {
            panic!("a press waits for its transport");
        };
        let answer = RUNTIME.block_on(press.telling(Box::new(|_| {})).run());
        answer.unwrap_err()
    };
    let offer = atlas.offer(1, "add");
    {
        let _no_locks_here = FaultRun::under(&data.path().join("app/acts.lock"), 1, Fault::Fails);
        let failure = refused_with(&offer);
        assert_eq!(failure.code(), "cannot-lock-record");
        assert!(failure.disk_error().is_some());
        assert!(std::error::Error::source(&failure).is_some());
    }
    let _taken = atlas.door.unended().unwrap();
    let (heard, steps) = std::sync::mpsc::channel();
    let _its_flush = FaultRun::under(&log_of(&data), 2, Fault::Fails);
    let tell = move |step: Step| {
        heard.send(step.disk_error().is_some()).unwrap();
    };
    let press = atlas.press_telling(&offer, Box::new(tell));
    let _ = RUNTIME.block_on(press).unwrap();
    assert_eq!(steps.iter().collect::<Vec<_>>(), [false, true]);
}

/// A second program: the tests below start it.
#[test]
#[ignore = "another test starts it"]
fn a_second_atlas_acts_and_runs_until_it_is_ended() {
    let data = PathBuf::from(std::env::var_os("PROBE_DATA").unwrap());
    let atlas = Atlas::over(&data);
    let offer = atlas.offer(3, &std::env::var("PROBE_DOES").unwrap());
    atlas.press(&offer);
    std::thread::sleep(Duration::from_mins(5));
}

/// Ended with its test, also when that fails.
struct Program(Child);

impl Drop for Program {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn started(data: &Path, does: &str) -> Program {
    let test = "door::log::a_second_atlas_acts_and_runs_until_it_is_ended";
    let program = Command::new(std::env::current_exe().unwrap())
        .args([test, "--ignored", "--exact", "--nocapture"])
        .env("PROBE_DATA", data)
        .env("PROBE_DOES", does)
        .spawn();
    Program(program.unwrap())
}

#[test]
fn a_start_after_a_death_between_line_and_change_names_it_and_repeats_nothing() {
    let data = tempfile::tempdir().unwrap();
    let ended = started(data.path(), "die-before-the-change").0.wait();
    assert!(!ended.unwrap().success(), "it died");
    let next = Atlas::over(data.path());
    let unended = next.door.unended().unwrap();
    let [one] = unended.as_slice() else {
        panic!("one line without an ending: {unended:?}");
    };
    assert_eq!(one.act, "probe_act");
    assert_eq!(one.will, json!({ "n": 0, "saw": 0 }));
    assert_eq!(
        (next.effects(), next.log().as_slice()),
        (0, &["will".to_string()][..])
    );
}

#[test]
fn of_two_running_copies_one_acts_and_the_other_after_it_quits() {
    let data = tempfile::tempdir().unwrap();
    let mut other = started(data.path(), "add");
    let atlas = Atlas::over(data.path());
    while atlas.effects() < 3 {
        assert!(other.0.try_wait().unwrap().is_none(), "it ended early");
        std::thread::sleep(Duration::from_millis(10));
    }
    let offer = atlas.offer(1, "add");
    assert_eq!(atlas.pressed(&offer), Err("another-atlas"));
    assert_eq!(atlas.effects(), 3);
    drop(other);
    assert_eq!(endings(atlas.pressed(&offer)), ["done"]);
}
