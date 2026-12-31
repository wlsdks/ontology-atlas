//! A made-up repository with two worktrees, cleared through the door as the page does it. Every folder
//! that goes lies in the test's own temporary folder.
#![cfg(target_os = "macos")]

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use ::build_output::{KeepFree, Kept, Step};
use act_door::{Catalogue, CatalogueBuilder, Claim, Dispatched, Door, Drained, Turns};
use atlas_contract::Budget;
use confined_files::fault_points::{Fault, FaultRun};
use confined_files::repository_folder;
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::ProcessRecord;
use machine_calls::scripted::{Scripted, ScriptedProcesses};
use serde_json::{Value, json};
use tauri::Manager;

use super::computer::Computer;
use super::counted::Counted;
use super::find::{Surroundings, places_of};
use super::measuring::figure_of;
use super::rule::RuleStore;
use super::stand_in::{DISK, FILE_BYTES, SCALE, StandIn, age, built, on_a_made_up_disk, write};
use super::{
    Amount, BuildOutput, BuildOutputStep, BuildOutputToClear, Folder, FolderNotCleared, ReadingId,
};
use crate::test_folder::TestFolder;
use agents_at_work::atlas_in_tests::MINT;

const HOUR: Duration = Duration::from_hours(1);
/// How long a clear waits here for its space to show.
const SETTLES_FOR: Duration = Duration::from_millis(300);

/// The repository and the computer it is on.
#[derive(Clone)]
struct Ground {
    folder: PathBuf,
    computer: Arc<StandIn>,
}

struct Desk {
    ground: Ground,
    build_output: BuildOutput,
    catalogue: Catalogue,
    /// Those of the desk's door.
    turns: Turns,
    app: tauri::App<tauri::test::MockRuntime>,
    _folder: TestFolder,
}

impl std::ops::Deref for Desk {
    type Target = Ground;

    fn deref(&self) -> &Ground {
        &self.ground
    }
}

fn git(folder: &Path, args: &[&str]) {
    let ran = Command::new("git")
        .args([
            "-c",
            "user.name=atlas",
            "-c",
            "user.email=a@example.invalid",
        ])
        .args(["-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(folder)
        .output()
        .unwrap();
    assert!(
        ran.status.success(),
        "{}",
        String::from_utf8_lossy(&ran.stderr)
    );
}

/// `main` and the linked worktree `other`, neither built in.
fn desk() -> Desk {
    desk_waiting(SETTLES_FOR)
}

/// [`desk`], where a clear waits up to `settles_for` for its space to show.
fn desk_waiting(settles_for: Duration) -> Desk {
    let folder = TestFolder::canonical("build-output");
    let main = folder.join("main");
    fs::create_dir(&main).unwrap();
    git(&main, &["init", "-q"]);
    fs::write(main.join("Cargo.toml"), "[workspace]\n").unwrap();
    fs::write(main.join("Cargo.lock"), "version = 4\n").unwrap();
    fs::write(main.join(".gitignore"), "target/\n").unwrap();
    git(&main, &["add", "."]);
    git(&main, &["commit", "-qm", "one"]);
    git(&main, &["worktree", "add", "-q", "../other"]);

    let (computer, build_output) = on_a_made_up_disk(&folder, settles_for);
    let app = agents_at_work::atlas_in_tests::app();
    app.manage(build_output.clone());
    let turns = Turns::shared_with_nobody();
    let door = Door::with_log_in(folder.join("app-data"), turns.clone());
    app.manage(door.clone());
    let mut catalogue = CatalogueBuilder::with_door(door);
    crate::operations::register(&mut catalogue, &BuildOutput::of(app.handle()));
    Desk {
        ground: Ground {
            folder: folder.to_path_buf(),
            computer,
        },
        build_output,
        catalogue: catalogue.build().unwrap(),
        turns,
        app,
        _folder: folder,
    }
}

impl Ground {
    fn main(&self) -> PathBuf {
        self.folder.join("main")
    }

    fn other(&self) -> PathBuf {
        self.folder.join("other")
    }

    fn runs(&self, name: &str, executable: Option<PathBuf>, folder: PathBuf) {
        self.computer.processes.start(Scripted {
            record: ProcessRecord {
                key: ProcessKey::fixture(41),
                parent: 1,
                uid: 501,
                name: name.into(),
            },
            executable,
            working_folder: Some(folder),
        });
    }
}

impl Desk {
    fn ask(&self, name: &str, input: &Value) -> Result<Value, Value> {
        let answer = match self.catalogue.dispatch(&MINT.caller(), name, input) {
            Ok(Dispatched::Pending(fetch)) => tauri::async_runtime::block_on(fetch.run()),
            Ok(Dispatched::Acting(press)) => {
                let press = press.telling(Box::new(|_| {}));
                tauri::async_runtime::block_on(press.run())
            }
            Ok(Dispatched::Answered(answer)) => Ok(answer),
            Ok(Dispatched::Streaming(_)) => panic!("{name} is no stream"),
            Err(failure) => Err(failure),
        };
        answer
            .map(|answer| serde_json::from_str(&answer.into_string()).unwrap())
            .map_err(|failure| serde_json::to_value(failure.told()).unwrap())
    }

    fn read(&self, reads_figure: bool) -> Value {
        let input = json!({ "repositoryPath": self.main(), "readsFigure": reads_figure, "readsWorktrees": false });
        self.ask("build_output_read", &input).unwrap()
    }

    /// Asks until nothing goes on, as the page does.
    fn at_rest(&self, reads_figure: bool) -> Value {
        self.once_at_rest(self.read(reads_figure))
    }

    /// The entry of the worktree `id`, as a reading of all of them tells it.
    fn on_disk(&self, id: &str) -> Value {
        let input =
            json!({ "repositoryPath": self.main(), "readsFigure": false, "readsWorktrees": true });
        let told = self.once_at_rest(self.ask("build_output_read", &input).unwrap());
        let worktrees = told["figure"]["worktrees"].as_array().unwrap();
        let sum = |worktrees: &[Value]| -> u64 {
            let each = worktrees
                .iter()
                .map(|one| one["wholeProfileBytes"].as_u64());
            each.sum::<Option<u64>>().unwrap()
        };
        assert_eq!(
            told["figure"]["wholeProfileBytes"],
            sum(worktrees),
            "{told}"
        );
        let found = worktrees.iter().find(|one| one["worktreeId"] == id);
        found.unwrap().clone()
    }

    fn once_at_rest(&self, mut told: Value) -> Value {
        let since = Instant::now();
        while told["isMeasuring"] == true || !told["clearing"].is_null() {
            assert!(
                since.elapsed() < Duration::from_secs(20),
                "still at work: {told}"
            );
            std::thread::sleep(Duration::from_millis(10));
            told = self.read(false);
        }
        told
    }

    /// The name of a new reading; none where the disk is not offered.
    fn reading(&self) -> String {
        let id = &self.at_rest(true)["figure"]["readingId"];
        id.as_str().unwrap_or("none").to_string()
    }

    /// As a person presses who sees what is true now.
    fn offer(&self, step: &str) -> Result<Value, Value> {
        self.offer_from(&self.reading(), step)
    }

    fn offer_from(&self, reading: &str, step: &str) -> Result<Value, Value> {
        let input = json!({ "repositoryPath": self.main(), "readingId": reading, "step": step });
        self.ask(
            "build_output_clear",
            &json!({ "ask": "offer", "input": input }),
        )
    }

    fn press(&self, offer: &Value) -> Vec<Value> {
        let asked = json!({ "ask": "press", "id": offer["id"] });
        let ends = self.ask("build_output_clear", &asked).unwrap();
        ends.as_array().unwrap().clone()
    }

    /// Each target's end, a refusal by its code.
    fn clear(&self, step: &str) -> Vec<String> {
        let offer = self.offer(step).unwrap();
        self.press(&offer).iter().map(end_of).collect()
    }

    fn log(&self) -> Vec<Value> {
        let log = fs::read_to_string(self.folder.join("app-data/acts.log")).unwrap();
        log.lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }
}

fn end_of(end: &Value) -> String {
    let word = if end["kind"] == "not-done" {
        &end["failure"]["code"]
    } else {
        &end["kind"]
    };
    word.as_str().unwrap().to_string()
}

fn clear_id(offer: &Value) -> String {
    offer["shown"]["clearId"].as_str().unwrap().to_string()
}

/// A reading of the worktrees that no page asked for.
fn unnamed() -> Counted {
    Counted::new(ReadingId(String::new()), true)
}

const STAYS: &str = "build-output-stays";

#[test]
fn free_space_grows_by_at_least_the_figure_and_only_build_parts_go() {
    let desk = desk();
    let main = built(&desk.main().join("target/debug"), 3 * HOUR);
    let other = built(&desk.other().join("target/aarch64/release"), 2 * HOUR);
    // As Cargo does: the finished program is a link to the file in `deps`.
    fs::remove_file(main.join("app")).unwrap();
    write(&main.join("deps/app-1"));
    fs::hard_link(main.join("deps/app-1"), main.join("app")).unwrap();
    // Two names of one file, both in what goes.
    fs::hard_link(main.join("deps/libapp.rlib"), main.join("deps/libapp.2")).unwrap();
    // A clone whose other copy stays, and a whole `target` cloned with it, in which Cargo never built.
    fs::copy(
        other.join("deps/libapp.rlib"),
        desk.folder.join("kept.rlib"),
    )
    .unwrap();
    let copy = desk.other().join("target/copy");
    write(&copy.join("incremental/app-1/dep-graph.bin"));
    write(&copy.join("incremental/app-1/query-cache.bin"));
    write(&main.join("bundle/Atlas.dmg"));
    fs::write(main.join("notes.md"), "mine").unwrap();
    for profile in [&main, &other, &copy] {
        age(profile, 2 * HOUR);
    }

    let told = desk.at_rest(true);
    let figure = &told["figure"];
    assert_eq!(figure["incrementalBytes"], 4 * FILE_BYTES);
    assert_eq!(figure["wholeProfileBytes"], 5 * FILE_BYTES);
    assert_eq!(figure["hasOutput"], true);
    assert_eq!(told["diskBytes"], DISK);
    assert!(told["lastClear"].is_null());

    assert_eq!(desk.clear("incremental"), ["done", "done"]);
    let told = desk.at_rest(false);
    let ending = &told["lastClear"]["ending"];
    assert_eq!(ending["kind"], "cleared");
    assert!(ending["gainedBytes"].as_u64().unwrap() >= 4 * FILE_BYTES);
    assert!(!main.join("incremental").exists() && !other.join("incremental").exists());
    assert!(main.join("deps/app-1").exists(), "the second step's");

    // Under 1 GB is left in `other`, so the figure of the second step holds `main` alone.
    assert_eq!(told["figure"]["incrementalBytes"], 0);
    assert_eq!(told["figure"]["wholeProfileBytes"], FILE_BYTES);
    assert_eq!(desk.clear("whole-profile"), ["done"]);
    let ending = &desk.at_rest(false)["lastClear"]["ending"];
    assert!(ending["gainedBytes"].as_u64().unwrap() >= FILE_BYTES);
    assert!(!main.join("deps").exists());
    for kept in ["app", "bundle/Atlas.dmg", "notes.md", ".cargo-lock"] {
        assert!(main.join(kept).exists(), "{kept} went");
    }
    assert!(copy.join("incremental/app-1/dep-graph.bin").exists());
}

/// What keeps a folder, made between the offer and its turn or before both.
type Obstacle = fn(&Ground, &Path) -> Option<File>;

const OBSTACLES: [(&str, Obstacle); 9] = [
    ("a build holds its lock", |_, profile| {
        let lock = File::open(profile.join(".cargo-lock")).unwrap();
        lock.try_lock().unwrap();
        Some(lock)
    }),
    ("a program from inside runs", |ground, profile| {
        let program = profile.join("deps/app-1");
        ground.runs("app-1", Some(program), ground.folder.clone());
        None
    }),
    ("cargo works in the worktree", |ground, _| {
        ground.runs("cargo-nextest", None, ground.main().join("src"));
        None
    }),
    ("it was built in just now", |_, profile| {
        age(&profile.join("incremental/app-1"), Duration::ZERO);
        None
    }),
    ("Git tracks something in it", |ground, profile| {
        let file = profile.join("app");
        git(&ground.main(), &["add", "-f", file.to_str().unwrap()]);
        None
    }),
    ("Git does not ignore it", |ground, _| {
        fs::write(ground.main().join(".gitignore"), "").unwrap();
        None
    }),
    ("a link stands in its place", |ground, profile| {
        let elsewhere = ground.folder.join("elsewhere");
        fs::rename(profile, &elsewhere).unwrap();
        std::os::unix::fs::symlink(&elsewhere, profile).unwrap();
        // As old as what it stands for, so that its time does not give it away.
        let aged = Command::new("touch")
            .args(["-h", "-t", "202001010000"])
            .arg(profile)
            .status();
        assert!(aged.unwrap().success());
        None
    }),
    ("another volume is mounted there", |ground, profile| {
        *ground.computer.other_volume.lock().unwrap() = Some(profile.to_path_buf());
        None
    }),
    ("its lock file is gone", |_, profile| {
        let time = fs::metadata(profile).unwrap().modified().unwrap();
        fs::remove_file(profile.join(".cargo-lock")).unwrap();
        File::open(profile).unwrap().set_modified(time).unwrap();
        None
    }),
];

#[test]
fn a_folder_that_is_used_since_the_offer_stays_and_the_next_one_goes() {
    for (what, obstacle) in OBSTACLES {
        let desk = desk();
        let main = built(&desk.main().join("target/debug"), 3 * HOUR);
        let other = built(&desk.other().join("target/debug"), 2 * HOUR);
        let offer = desk.offer("incremental").unwrap();
        let _until_the_end = obstacle(&desk, &main);
        let ends: Vec<_> = desk.press(&offer).iter().map(end_of).collect();
        let first = &ends[0];
        assert!(
            first == STAYS || first == "target-changed",
            "{what}: {ends:?}"
        );
        assert_eq!(ends[1], "done", "{what}");
        assert!(
            main.join("incremental/app-1/s-1/dep-graph.bin").exists(),
            "{what}"
        );
        assert!(!other.join("incremental").exists(), "{what}");
        let told = desk.at_rest(false);
        assert_eq!(told["lastClear"]["ending"]["kind"], "cleared", "{what}");
    }
}

#[test]
fn a_folder_in_use_is_neither_counted_nor_offered() {
    for (what, obstacle) in OBSTACLES {
        let desk = desk();
        let main = built(&desk.main().join("target/debug"), 3 * HOUR);
        built(&desk.other().join("target/debug"), 2 * HOUR);
        let holds_a_lock = obstacle(&desk, &main).is_some();
        let figure = &desk.at_rest(true)["figure"];
        // Reading takes no lock, so a build that has just begun is met at the folder's turn.
        let counted = if holds_a_lock { 4 } else { 2 };
        assert_eq!(figure["incrementalBytes"], counted * FILE_BYTES, "{what}");
        assert_eq!(
            desk.clear("incremental").len(),
            usize::try_from(counted / 2).unwrap()
        );
    }
}

/// The locks are free and every look passed: the program starts while the folder's size is read.
#[test]
fn a_folder_taken_between_the_look_and_the_locks_stays() {
    for (what, obstacle) in OBSTACLES {
        let desk = desk();
        let main = built(&desk.main().join("target/debug"), 3 * HOUR);
        let offer = desk.offer("incremental").unwrap();
        let held = Arc::new(Mutex::new(None));
        let (ground, profile, holds) = (desk.ground.clone(), main.clone(), Arc::clone(&held));
        *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
            *holds.lock().unwrap() = Some(obstacle(&ground, &profile));
        }));
        let ends = desk.press(&offer);
        *desk.computer.at_size.lock().unwrap() = None;
        assert_eq!(end_of(&ends[0]), STAYS, "{what}");
        assert!(
            main.join("incremental/app-1/s-1/dep-graph.bin").exists(),
            "{what}"
        );
        assert!(held.lock().unwrap().is_some(), "{what} was made");
        let told = desk.at_rest(false);
        assert_eq!(
            told["lastClear"]["ending"]["kind"], "nothing-to-clear",
            "{what}"
        );
    }
}

/// Git's own answer goes by the letters, and the disk does not: one folder has both names.
#[test]
fn a_target_with_a_file_tracked_under_another_spelling_of_its_folder_stays() {
    // The second is one word in both, composed on the disk and decomposed for Git. The third is one name
    // to a Mac's disk and two to Rust's lower case.
    for (on_disk, in_git) in [
        ("Pkg", "pkg"),
        ("caf\u{e9}", "cafe\u{301}"),
        ("strasse", "stra\u{17f}se"),
    ] {
        let desk = desk();
        let main = desk.main();
        let package = main.join(on_disk);
        fs::create_dir(&package).unwrap();
        fs::write(package.join("Cargo.toml"), "[package]\n").unwrap();
        git(&main, &["add", "."]);
        built(&package.join("target/debug"), 3 * HOUR);
        assert_eq!(
            desk.offer("incremental").unwrap()["act"],
            "build_output_clear"
        );

        let empty = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";
        git(&main, &["hash-object", "-w", "/dev/null"]);
        let entry = format!("100644,{empty},{in_git}/target/debug/incremental/notes.md");
        git(
            &main,
            &[
                "-c",
                "core.precomposeunicode=false",
                "update-index",
                "--add",
                "--cacheinfo",
                &entry,
            ],
        );
        let refused = desk.offer("incremental").unwrap_err();
        assert_eq!(
            refused["code"], "build-output-nothing-to-clear",
            "{on_disk}"
        );
    }
}

/// The folder of a worktree Git listed at the offer, by now a repository of its own.
#[test]
fn a_folder_of_a_worktree_git_no_longer_lists_stays() {
    let desk = desk();
    let other = built(&desk.other().join("target/debug"), 3 * HOUR);
    let offer = desk.offer("incremental").unwrap();
    fs::remove_file(desk.other().join(".git")).unwrap();
    git(&desk.other(), &["init", "-q"]);
    git(&desk.other(), &["add", "."]);
    assert_eq!(end_of(&desk.press(&offer)[0]), STAYS);
    assert!(other.join("incremental").exists());
}

/// Not used just now, and yet not as it was.
#[test]
fn a_folder_that_became_another_since_it_was_seen_stays() {
    for is_after_the_look in [false, true] {
        let desk = desk();
        let main = built(&desk.main().join("target/debug"), 3 * HOUR);
        let offer = desk.offer("incremental").unwrap();
        if is_after_the_look {
            let profile = main.clone();
            *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
                age(&profile, 2 * HOUR);
            }));
        } else {
            age(&main, 2 * HOUR);
        }
        let end = end_of(&desk.press(&offer)[0]);
        *desk.computer.at_size.lock().unwrap() = None;
        let expected = if is_after_the_look {
            STAYS
        } else {
            "target-changed"
        };
        assert_eq!(end, expected);
        assert!(main.join("incremental").exists());
    }
}

/// Each is all that some build moved: `deps` with Cargo 1.95 and the piece's `fingerprint` with 1.100,
/// after an edit and without `incremental`.
#[test]
fn a_folder_compiled_in_just_now_stays_whichever_folder_tells() {
    for written in [
        "deps",
        ".fingerprint/app-1",
        "build/app/1/fingerprint",
        "build",
        "incremental",
        "incremental/app-1",
    ] {
        let desk = desk();
        let profile = built(&desk.main().join("target/debug"), 3 * HOUR);
        fs::create_dir_all(profile.join(written)).unwrap();
        age(&profile, 3 * HOUR);
        let reading = desk.reading();
        let folder = File::open(profile.join(written)).unwrap();
        folder.set_modified(SystemTime::now()).unwrap();
        let refused = desk.offer_from(&reading, "whole-profile").unwrap_err();
        assert_eq!(
            refused["code"], "build-output-nothing-to-clear",
            "{written}"
        );
        let figure = &desk.at_rest(true)["figure"];
        assert_eq!(figure["wholeProfileBytes"], 0, "{written}");
    }
}

/// The Cargo of this computer, asked the way that moves the least.
#[test]
fn a_real_build_after_an_edit_is_seen() {
    let desk = desk();
    let main = desk.main();
    let manifest = "[package]\nname = \"app\"\nversion = \"0.1.0\"\nedition = \"2024\"\n";
    fs::write(main.join("Cargo.toml"), manifest).unwrap();
    fs::create_dir(main.join("src")).unwrap();
    let check = |source: &str| {
        fs::write(main.join("src/lib.rs"), source).unwrap();
        let ran = Command::new("cargo")
            .args(["check", "--offline", "--quiet"])
            .env("CARGO_INCREMENTAL", "0")
            .env_remove("CARGO_TARGET_DIR")
            .current_dir(&main)
            .output()
            .unwrap();
        assert!(
            ran.status.success(),
            "{}",
            String::from_utf8_lossy(&ran.stderr)
        );
    };
    check("pub fn one() {}");
    let profile = main.join("target/debug");
    age(&profile, 3 * HOUR);
    // Too little for a reading to count, so the folders are asked for as the rule asks.
    let offered = || {
        let budget = Budget::of(Duration::from_secs(20));
        let step = BuildOutputStep::WholeProfile;
        let of = &desk.build_output;
        of.offer_folders(&main, step, &|_| true, None, &budget)
            .map_or(0, |offer| offer.targets.len())
    };
    assert_eq!(offered(), 1);
    check("pub fn two() -> u8 { 2 }");
    assert_eq!(offered(), 0, "it was built in just now");
}

#[test]
fn the_longest_unused_goes_first_and_each_step_waits_its_own_time() {
    let desk = desk();
    built(&desk.main().join("target/debug"), Duration::from_mins(20));
    built(&desk.other().join("target/release"), 5 * HOUR);
    built(&desk.other().join("target/debug"), Duration::from_mins(5));
    let figure = &desk.at_rest(true)["figure"];
    assert_eq!(figure["incrementalBytes"], 4 * FILE_BYTES);
    assert_eq!(figure["wholeProfileBytes"], 3 * FILE_BYTES);
    assert_eq!(desk.clear("whole-profile"), ["done"]);
    assert_eq!(desk.clear("incremental"), ["done"]);
    let log = desk.log();
    let profiles: Vec<_> = log
        .iter()
        .filter_map(|line| line["will"]["profile"].as_str())
        .collect();
    assert_eq!(profiles, ["release", "debug"]);

    let main = desk.main().join("target/debug");
    built(&main, 3 * HOUR);
    built(&desk.other().join("target/release"), 5 * HOUR);
    desk.at_rest(false);
    assert_eq!(desk.clear("incremental").len(), 2);
    let log = desk.log();
    let unused = log
        .iter()
        .filter_map(|line| line["will"]["unused-min"].as_u64());
    assert_eq!(unused.skip(2).collect::<Vec<_>>(), [300, 180]);
}

#[test]
fn a_folder_that_would_return_under_a_gigabyte_stays() {
    let desk = desk();
    let profile = built(&desk.main().join("target/debug"), 3 * HOUR);
    let reading = desk.reading();
    fs::remove_dir_all(profile.join("incremental")).unwrap();
    fs::create_dir_all(profile.join("incremental/app-1")).unwrap();
    fs::write(profile.join("incremental/app-1/small"), vec![1; 900_000]).unwrap();
    age(&profile, 3 * HOUR);
    let offer = desk.offer_from(&reading, "incremental").unwrap();
    assert_eq!(end_of(&desk.press(&offer)[0]), STAYS);
    assert_eq!(desk.at_rest(true)["figure"]["incrementalBytes"], 0);
    let refused = desk.offer("incremental").unwrap_err();
    assert_eq!(refused["code"], "build-output-nothing-to-clear");
    assert!(profile.join("incremental/app-1/small").exists());
}

#[test]
fn on_a_full_disk_the_folders_go_and_the_line_is_written_afterwards() {
    for makes_room in [true, false] {
        let desk = desk();
        let main = built(&desk.main().join("target/debug"), 3 * HOUR);
        let offer = desk.offer("incremental").unwrap();
        let full = FaultRun::under(&desk.folder.join("app-data"), 0, Fault::DiskFull);
        let mut full = Some(full);
        *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
            if makes_room {
                drop(full.take());
            }
        }));
        let ends = desk.press(&offer);
        assert_eq!(end_of(&ends[0]), "done", "{ends:?}");
        assert!(!main.join("incremental").exists());
        if !makes_room {
            assert_eq!(ends[0]["isUnrecorded"], true);
            continue;
        }
        let log = desk.log();
        let [line] = &log[..] else {
            panic!("{log:?}");
        };
        assert_eq!(
            (&line["written"], &line["became"]),
            (&json!("afterwards"), &json!("done"))
        );
        assert!(line["after"]["free-bytes"].as_u64() > line["will"]["free-bytes"].as_u64());
    }
}

#[test]
fn the_log_says_what_went_and_nothing_of_where() {
    let desk = desk();
    let target = desk.main().join("target");
    built(&target.join("aarch64-apple-darwin/release"), 3 * HOUR);
    let note = json!({ "outputs": { "1": { "stdout": "___\n" }, "2": { "stdout": "rustc 1.97.0 (abc 2026-01-01)\nbinary: rustc\n" } } });
    fs::write(target.join(".rustc_info.json"), note.to_string()).unwrap();
    assert_eq!(desk.clear("whole-profile"), ["done"]);
    let log = desk.log();
    let [will, became] = &log[..] else {
        panic!("{log:?}");
    };
    let expected = json!({
        "tool": "cargo", "step": "whole-profile", "profile": "release",
        "platform": "aarch64-apple-darwin", "unused-min": 180, "free-bytes": DISK - 4 * FILE_BYTES,
        "compiler": "1.97.0", "cargo-lock": will["will"]["cargo-lock"],
        "repository": will["will"]["repository"],
    });
    assert_eq!(will["will"], expected);
    assert_eq!(will["will"]["cargo-lock"].as_str().unwrap().len(), 16);
    assert_eq!(will["will"]["repository"].as_str().unwrap().len(), 32);
    assert_eq!(became["became"], "done");
    assert_eq!(became["after"], json!({ "free-bytes": DISK - FILE_BYTES }));
    let text = fs::read_to_string(desk.folder.join("app-data/acts.log")).unwrap();
    assert!(!text.contains("atlas-build-output") && !text.contains("main"));
}

#[test]
fn a_folder_the_person_named_is_no_platform_in_the_log() {
    for (named, told) in [
        ("acme-login", "other"),
        ("aarch64-acme-login", "other"),
        ("x86_64", "other"),
        ("wasm32-wasip1", "wasm32-wasip1"),
        ("", "host"),
    ] {
        let desk = desk();
        built(
            &desk.main().join("target").join(named).join("debug"),
            3 * HOUR,
        );
        assert_eq!(desk.clear("incremental"), ["done"]);
        assert_eq!(desk.log()[0]["will"]["platform"], told, "{named}");
    }
}

#[test]
fn a_stop_ends_the_press_after_the_folder_that_goes() {
    let desk = desk();
    let main = built(&desk.main().join("target/debug"), 3 * HOUR);
    let other = built(&desk.other().join("target/debug"), 2 * HOUR);
    let offer = desk.offer("incremental").unwrap();
    let (build_output, id) = (desk.build_output.clone(), clear_id(&offer));
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| build_output.stop(&id)));
    let ends: Vec<_> = desk.press(&offer).iter().map(end_of).collect();
    assert_eq!(ends, ["done", "build-output-stopped"]);
    *desk.computer.at_size.lock().unwrap() = None;
    assert!(!main.join("incremental").exists() && other.join("incremental").exists());
    assert_eq!(
        desk.at_rest(false)["lastClear"]["ending"]["kind"],
        "cleared"
    );
    assert_eq!(desk.clear("incremental"), ["done"], "a stop ends one press");
}

#[test]
fn the_page_is_told_what_goes_on() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let phases = Arc::new(Mutex::new(Vec::new()));
    let (build_output, told, root) = (desk.build_output.clone(), Arc::clone(&phases), desk.main());
    let offer = desk.offer("incremental").unwrap();
    let id = clear_id(&offer);
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        for stops in [false, true] {
            if stops {
                build_output.stop(&id);
            }
            let read = serde_json::to_value(build_output.read(&root, true, false)).unwrap();
            let is_measuring = read["isMeasuring"].as_bool().unwrap();
            told.lock()
                .unwrap()
                .push((read["clearing"].clone(), is_measuring));
        }
    }));
    desk.press(&offer);
    *desk.computer.at_size.lock().unwrap() = None;
    let phases = phases.lock().unwrap();
    let id = clear_id(&offer);
    assert_eq!(
        phases[..],
        [
            (
                json!({ "clearId": id, "phase": "clearing", "step": "incremental" }),
                false
            ),
            (
                json!({ "clearId": id, "phase": "stopping", "step": "incremental" }),
                false
            )
        ]
    );
}

#[test]
fn space_that_shows_late_is_waited_for_and_none_at_all_is_said() {
    let build_and_stick = |desk: &Desk| {
        built(&desk.main().join("target/debug"), 3 * HOUR);
        let free = desk.read(false)["freeBytes"].as_u64().unwrap();
        *desk.computer.stuck_at.lock().unwrap() = Some(free);
    };
    // The space shows once the wait for it was seen, so that wait is a long one.
    let desk = desk_waiting(10 * SETTLES_FOR);
    build_and_stick(&desk);
    desk.clear("incremental");
    assert_eq!(desk.read(false)["clearing"]["phase"], "awaiting-space");
    assert_eq!(desk.read(false)["figure"], Value::Null);
    *desk.computer.stuck_at.lock().unwrap() = None;
    let ending = desk.at_rest(false)["lastClear"]["ending"].clone();
    let gained = json!({ "kind": "cleared", "gainedBytes": 2 * FILE_BYTES });
    assert_eq!(ending, gained);

    let desk = desk_waiting(SETTLES_FOR);
    build_and_stick(&desk);
    desk.clear("incremental");
    let told = desk.at_rest(false);
    assert_eq!(
        told["lastClear"]["ending"],
        json!({ "kind": "free-space-did-not-grow" })
    );
    assert!(!told["figure"].is_null(), "read again once the press ended");
}

#[test]
fn a_folder_that_cannot_be_deleted_is_a_failure_and_the_next_one_goes() {
    let desk = desk();
    let main = built(&desk.main().join("target/debug"), 3 * HOUR);
    let other = built(&desk.other().join("target/debug"), 2 * HOUR);
    let offer = desk.offer("incremental").unwrap();
    let ends = {
        let _refused = FaultRun::under(&main, 0, Fault::Fails);
        desk.press(&offer)
    };
    assert_eq!(end_of(&ends[0]), "build-output-delete-failed");
    assert_eq!(end_of(&ends[1]), "done");
    assert!(!other.join("incremental").exists());
    assert_eq!(
        desk.at_rest(false)["lastClear"]["ending"]["kind"],
        "cleared-in-part"
    );

    age(&main, 3 * HOUR);
    let _refused = FaultRun::under(&main, 0, Fault::Fails);
    desk.clear("incremental");
    let ending = &desk.at_rest(false)["lastClear"]["ending"];
    assert_eq!(*ending, json!({ "kind": "failed" }));
}

#[test]
fn a_folder_of_which_a_part_went_is_told_as_cleared_in_part() {
    let desk = desk();
    let main = built(&desk.main().join("target/debug"), 3 * HOUR);
    desk.at_rest(true);
    let offer = desk.offer("whole-profile").unwrap();
    let ends = {
        // Past `incremental`: its five files and folders went.
        let _refused = FaultRun::under(&main, 5, Fault::Fails);
        desk.press(&offer)
    };
    assert_eq!(ends[0]["did"]["extent"], "partly", "{ends:?}");
    assert_eq!(desk.log()[1]["became"], "partly");
    assert!(main.join("deps/libapp.rlib").exists());
    let told = desk.at_rest(false);
    let gained = json!({ "kind": "cleared-in-part", "gainedBytes": 2 * FILE_BYTES });
    assert_eq!(told["lastClear"]["ending"], gained);
    assert_eq!(told["figure"]["incrementalBytes"], 0, "read again");
}

#[test]
fn a_quit_cuts_the_delete_short_and_says_so_in_the_log() {
    let desk = desk();
    let main = built(&desk.main().join("target/debug"), 3 * HOUR);
    let offer = desk.offer("whole-profile").unwrap();
    // After the size was read and the locks are held.
    let build_output = desk.build_output.clone();
    let mut listings = 0;
    desk.computer.processes.before_each_listing(move |_, _| {
        listings += 1;
        if listings == 2 {
            build_output.0.is_quitting.store(true, SeqCst);
        }
    });
    let ends = desk.press(&offer);
    assert_eq!(ends[0]["did"]["extent"], "cut-short", "{ends:?}");
    assert_eq!(desk.log()[1]["became"], "cut-short");
    assert!(main.join("deps/libapp.rlib").exists());
}

/// A `rustc` anywhere on this computer that is listed and tells no folder, and `then` before the lists after
/// the first; what a clear of `main` may take beside it.
fn offered_beside_a_rustc_without_a_folder(
    then: impl Fn(&ScriptedProcesses, usize, &Path) + Send + 'static,
) -> Result<SystemTime, Kept> {
    let desk = desk();
    built(&desk.main().join("target/debug"), 5 * 24 * HOUR);
    let place = places_of(&desk.main(), &Budget::of(Duration::from_secs(15)));
    let place = place.unwrap().pop().unwrap();
    let computer = &*desk.computer;
    computer.processes.start(rustc_in(None));
    let main = desk.main();
    let mut lists = 0;
    computer.processes.before_each_listing(move |processes, _| {
        lists += 1;
        then(processes, lists, &main);
    });
    Surroundings::of(&desk.main(), computer).check(&place, Step::WholeProfile, computer)
}

fn rustc_in(folder: Option<PathBuf>) -> Scripted {
    Scripted {
        record: ProcessRecord {
            key: ProcessKey::fixture(41),
            parent: 1,
            uid: 501,
            name: "rustc".into(),
        },
        executable: None,
        working_folder: folder,
    }
}

#[test]
fn a_build_that_ended_since_the_list_and_waits_for_its_parent_keeps_nothing_from_a_clear() {
    let offered = offered_beside_a_rustc_without_a_folder(|processes, list, _| {
        if list == 2 {
            processes.exit_uncollected(ProcessKey::fixture(41));
        }
    });
    assert!(offered.is_ok(), "{offered:?}");
}

#[test]
fn a_build_that_tells_its_folder_when_asked_again_keeps_the_worktree_it_is_in() {
    let offered = offered_beside_a_rustc_without_a_folder(|processes, list, main| {
        if list == 3 {
            processes.end(ProcessKey::fixture(41));
            processes.start(rustc_in(Some(main.join("src"))));
        }
    });
    assert_eq!(offered, Err(Kept::CargoAtWork));
}

#[test]
fn a_build_that_runs_and_never_tells_its_folder_could_be_in_any_worktree() {
    let began = Instant::now();
    let offered = offered_beside_a_rustc_without_a_folder(|_, _, _| {});
    assert_eq!(offered, Err(Kept::Untold));
    assert!(
        began.elapsed() >= Duration::from_millis(200),
        "asked again first"
    );
    let offered = offered_beside_a_rustc_without_a_folder(|processes, list, _| {
        if list == 2 {
            processes.refuse();
        }
    });
    assert_eq!(offered, Err(Kept::Untold), "no new list says that it ended");
}

#[test]
fn a_clear_holds_up_no_change_of_the_repository_and_a_quit_waits_for_it() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let offer = desk.offer("incremental").unwrap();
    let door = desk.app.state::<Door>().inner().clone();
    let (turns, repository) = (desk.turns.clone(), desk.main());
    let told = Arc::new(Mutex::new(Vec::new()));
    let tells = Arc::clone(&told);
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        // From another thread, as a commit comes.
        let commits = || turns.now([Claim::repository(&repository)]).is_ok();
        let is_let = std::thread::scope(|scope| scope.spawn(commits).join().unwrap());
        let drained = door.drain(Instant::now());
        tells.lock().unwrap().push((is_let, drained));
    }));
    desk.press(&offer);
    *desk.computer.at_size.lock().unwrap() = None;
    assert_eq!(told.lock().unwrap()[0], (true, Drained::SomeStillRun));
}

#[test]
fn it_is_offered_on_a_mac_s_own_disk_alone() {
    let desk = desk();
    assert_eq!(desk.at_rest(true)["figure"]["hasOutput"], false);
    let refused = desk.offer("incremental").unwrap_err();
    assert_eq!(refused["code"], "build-output-nothing-to-clear");
    let ending = &desk.read(false)["lastClear"]["ending"];
    assert_eq!(ending["kind"], "nothing-to-clear");

    desk.computer.is_apfs.store(false, SeqCst);
    let volume = json!({ "kind": "not-offered", "why": "volume" });
    assert_eq!(desk.read(true), volume);
    let refused = desk.offer("incremental").unwrap_err();
    assert_eq!(refused["code"], "build-output-not-offered");

    let elsewhere = BuildOutput::on(None, Duration::ZERO, RuleStore::in_folder(None)).read(
        &desk.main(),
        true,
        false,
    );
    let told = serde_json::to_value(elsewhere).unwrap();
    assert_eq!(told, json!({ "kind": "not-offered", "why": "system" }));
}

#[test]
fn the_figure_is_the_same_however_many_folders_are_read_at_once() {
    let desk = desk();
    let mut profiles = Vec::new();
    for worktree in [desk.main(), desk.other()] {
        for name in ["debug", "release", "test"] {
            profiles.push(built(&worktree.join("target").join(name), 3 * HOUR));
        }
    }
    let [first, second, ..] = &profiles[..] else {
        panic!("{profiles:?}");
    };
    // One file in two folders: neither returns it.
    fs::hard_link(first.join("deps/libapp.rlib"), second.join("deps/shared")).unwrap();
    age(first, 3 * HOUR);
    age(second, 3 * HOUR);
    for threads in [1, 2, 4, 9] {
        let read = figure_of(
            &desk.main(),
            &*desk.computer,
            unnamed(),
            threads,
            &|| false,
            &|_| (),
        );
        let figure = serde_json::to_value(read.unwrap().0).unwrap();
        assert_eq!(figure["incrementalBytes"], 12 * FILE_BYTES, "{threads}");
        assert_eq!(figure["wholeProfileBytes"], 17 * FILE_BYTES, "{threads}");

        // Past the listing of the two worktrees, among the folders.
        let asked = AtomicU64::new(0);
        let should_stop = || asked.fetch_add(1, SeqCst) > 12;
        let stopped = figure_of(
            &desk.main(),
            &*desk.computer,
            unnamed(),
            threads,
            &should_stop,
            &|_| (),
        );
        assert!(
            stopped.is_none(),
            "a sum of some folders alone, on {threads}"
        );
    }
}

#[test]
fn a_map_inside_the_repository_tells_of_the_builds_around_it() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let map = desk.main().join("docs/ontology");
    fs::create_dir_all(&map).unwrap();
    let read = |root: &Path| {
        let figure = figure_of(root, &*desk.computer, unnamed(), 1, &|| false, &|_| ());
        let mut figure = serde_json::to_value(figure.unwrap().0).unwrap();
        figure["readAt"].take();
        figure
    };
    let told = read(&map);
    assert_eq!(told["hasOutput"], true);
    assert_eq!(told, read(&desk.main()));
}

#[test]
fn each_worktree_grows_to_what_it_holds_while_it_is_counted() {
    let desk = desk();
    for name in ["debug", "release"] {
        built(&desk.main().join("target").join(name), 3 * HOUR);
    }
    write(&desk.other().join("node_modules/of-other"));
    for threads in [1, 4] {
        let told = Mutex::new(Vec::new());
        let tell = |counted| told.lock().unwrap().push(counted);
        let root = desk.main();
        let read = figure_of(&root, &*desk.computer, unnamed(), threads, &|| false, &tell);
        let told = told.into_inner().unwrap();
        for worktree in read.unwrap().0.worktrees.unwrap() {
            let of_this = told
                .iter()
                .filter(|one| one.worktree_id == worktree.worktree_id);
            let of_this: Vec<_> = of_this.collect();
            let (last, before) = of_this.split_last().expect("told at least once");
            assert_eq!(
                (Some(last.held_bytes), last.is_whole),
                (worktree.held_bytes, true)
            );
            assert!(before.iter().all(|one| !one.is_whole));
            assert!(of_this.is_sorted_by_key(|one| one.held_bytes.get()));
            assert!(!before.is_empty(), "told while its one part is read");
        }
    }
}

#[test]
fn what_is_counted_so_far_is_told_only_while_it_is_counted() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let seen = Arc::new(Mutex::new(Vec::new()));
    let (build_output, told, root) = (desk.build_output.clone(), Arc::clone(&seen), desk.main());
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        let read = serde_json::to_value(build_output.read(&root, false, false)).unwrap();
        told.lock().unwrap().push(read);
    }));
    desk.on_disk("main");
    *desk.computer.at_size.lock().unwrap() = None;
    let seen = seen.lock().unwrap();
    let is_begun = |read: &Value| !read["counted"].as_array().unwrap().is_empty();
    assert!(seen.iter().any(is_begun), "{seen:?}");
    assert!(
        seen.iter().all(|read| read["figure"].is_null()),
        "no figure to clear by"
    );
    assert_eq!(desk.at_rest(false)["counted"], json!([]));
}

#[test]
fn each_worktree_tells_what_it_holds_without_those_that_stand_in_it() {
    let desk = desk();
    git(&desk.main(), &["worktree", "add", "-q", "inner"]);
    let held = |id: &str| desk.on_disk(id)["heldBytes"].as_u64().unwrap();
    let before = ["main", "other", "inner"].map(held);

    // Three files that go, and the finished program beside them.
    let profile = built(&desk.main().join("target/debug"), 3 * HOUR);
    // The other name of a file that goes lies in the rest of the worktree.
    fs::hard_link(
        profile.join("deps/libapp.rlib"),
        desk.main().join("target/linked"),
    )
    .unwrap();
    write(&desk.main().join("node_modules/of-main"));
    write(&desk.main().join("inner/notes"));
    age(&profile, 3 * HOUR);

    let after = ["main", "other", "inner"].map(held);
    let grew = [0, 1, 2].map(|n| after[n] - before[n]);
    assert_eq!(grew, [5 * FILE_BYTES, 0, FILE_BYTES]);
    let main = desk.on_disk("main");
    assert_eq!(main["wholeProfileBytes"], 2 * FILE_BYTES);
    assert!(main["outputStays"].is_null());
    assert!(desk.on_disk("other")["outputStays"].is_null(), "no output");
    let alone = desk.at_rest(true);
    assert!(
        alone["figure"]["worktrees"].is_null(),
        "asked for build output alone"
    );
}

#[test]
fn a_worktree_says_why_build_output_of_it_stays() {
    let desk = desk();
    let stays = || desk.on_disk("main")["outputStays"].clone();
    let goes = built(&desk.main().join("target/debug"), 3 * HOUR);
    assert_eq!(stays(), Value::Null);

    let small = desk.main().join("target/small");
    fs::create_dir_all(small.join("deps")).unwrap();
    fs::write(small.join(".cargo-lock"), "").unwrap();
    age(&small, 3 * HOUR);
    assert_eq!(stays(), Value::Null, "cleared before");
    fs::write(small.join("deps/app.d"), "app").unwrap();
    age(&small, 3 * HOUR);
    assert_eq!(stays(), "too-small");

    let elsewhere = built(&desk.main().join("target/elsewhere"), 3 * HOUR);
    *desk.computer.other_volume.lock().unwrap() = Some(elsewhere);
    assert_eq!(stays(), "untold");

    let cleared = desk.main().join("target/cleared");
    fs::create_dir_all(cleared.join("deps")).unwrap();
    fs::write(cleared.join(".cargo-lock"), "").unwrap();
    fs::write(cleared.join("deps/app.d"), "app").unwrap();
    fs::remove_dir_all(desk.main().join("target/elsewhere")).unwrap();
    for unused in [HOUR / 60, HOUR / 2] {
        age(&cleared, unused);
        assert_eq!(stays(), "too-small", "used {unused:?} ago");
    }

    let used = built(&desk.main().join("target/used"), HOUR / 2);
    assert_eq!(stays(), "just-used", "too short for a whole folder");
    age(&used, HOUR / 60);
    assert_eq!(stays(), "just-used", "too short for either step");
    let told = desk.on_disk("main");
    assert_eq!(told["wholeProfileBytes"], 3 * FILE_BYTES, "the first goes");

    desk.runs("app", Some(goes.join("app")), desk.folder.clone());
    assert_eq!(stays(), "in-use");
}

#[test]
fn build_output_that_stays_is_told_beside_what_goes() {
    let desk = desk();
    let main = desk.main();
    let before = desk.on_disk("main");
    assert_eq!(before["stayingOutputBytes"], 0);
    let goes = built(&main.join("target/debug"), 3 * HOUR);
    let used = built(&main.join("target/used"), HOUR / 2);
    let small = main.join("target/small");
    fs::create_dir_all(small.join("deps")).unwrap();
    fs::write(small.join(".cargo-lock"), "").unwrap();
    fs::write(small.join("deps/app.d"), vec![7; 4096]).unwrap();
    age(&small, 3 * HOUR);
    let small_bytes = 4096 * SCALE;

    let told = desk.on_disk("main");
    assert_eq!(told["wholeProfileBytes"], 3 * FILE_BYTES);
    assert_eq!(told["stayingOutputBytes"], 3 * FILE_BYTES + small_bytes);
    let held = |told: &Value| told["heldBytes"].as_u64().unwrap();
    // The two programs beside the build parts are neither.
    assert_eq!(held(&told) - held(&before), 8 * FILE_BYTES + small_bytes);

    // A build at work, with Cargo's lock held: it is read without the lock, and nothing moves.
    let lock = File::open(used.join(".cargo-lock")).unwrap();
    lock.try_lock().unwrap();
    desk.runs("cargo", None, main.join("src"));
    let building = desk.on_disk("main");
    assert_eq!(building["wholeProfileBytes"], 0);
    assert_eq!(building["stayingOutputBytes"], 6 * FILE_BYTES + small_bytes);
    assert_eq!(building["heldBytes"], told["heldBytes"], "each file once");
    assert_eq!(building["outputStays"], "in-use");
    assert!(goes.join("deps").exists() && used.join("deps").exists());
    let refused = desk.offer("whole-profile").unwrap_err();
    assert_eq!(refused["code"], "build-output-nothing-to-clear");

    *desk.computer.other_volume.lock().unwrap() = Some(main.join("target/elsewhere"));
    built(&main.join("target/elsewhere"), 3 * HOUR);
    let elsewhere = desk.on_disk("main")["stayingOutputBytes"].clone();
    assert_eq!(elsewhere, building["stayingOutputBytes"], "not read apart");
}

#[test]
fn an_ask_for_the_worktrees_takes_over_a_reading_of_build_output_alone() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let reading = || {
        let now = desk.build_output.now();
        now.measuring.as_ref().map(|one| one.given_up.clone())
    };
    let one_at_a_time = desk.build_output.0.reads_one.lock().unwrap();
    desk.build_output.measure(&desk.main(), false);
    let alone = reading().unwrap();
    desk.build_output.measure(&desk.main(), true);
    assert!(alone.load(SeqCst), "given up");
    let whole = reading().unwrap();
    desk.build_output.measure(&desk.main(), false);
    assert!(!whole.load(SeqCst), "it tells the figure too");
    drop(one_at_a_time);
}

#[test]
fn an_offer_names_the_worktree_of_each_folder_in_the_order_they_go() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 4 * HOUR);
    built(&desk.other().join("target/debug"), 3 * HOUR);
    built(&desk.main().join("target/release"), 2 * HOUR);
    let offer = desk.offer("whole-profile").unwrap();
    assert_eq!(
        offer["shown"]["worktreeIds"],
        json!(["main", "other", "main"])
    );
}

#[test]
fn a_clear_of_named_worktrees_takes_nothing_from_another() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 4 * HOUR);
    built(&desk.other().join("target/debug"), 3 * HOUR);
    let reading = desk.reading();
    let offer = |ids: &Value| {
        let input = json!({
            "repositoryPath": desk.main(), "readingId": reading, "step": "whole-profile", "worktreeIds": ids
        });
        let asked = json!({ "ask": "offer", "input": input });
        desk.ask("build_output_clear", &asked)
    };
    let other = offer(&json!(["other", "gone"])).unwrap();
    assert_eq!(other["shown"]["worktreeIds"], json!(["other"]));
    let all = offer(&Value::Null).unwrap();
    assert_eq!(all["shown"]["worktreeIds"], json!(["main", "other"]));
    let none = offer(&json!([])).unwrap_err();
    assert_eq!(none["code"], "build-output-nothing-to-clear");
}

/// How many folders a clear from `root` offers.
fn offered_from(desk: &Desk, root: &Path) -> usize {
    let budget = Budget::of(Duration::from_secs(20));
    let offer = desk.build_output.offer_folders(
        root,
        BuildOutputStep::Incremental,
        &|_| true,
        None,
        &budget,
    );
    offer.map_or(0, |offer| offer.targets.len())
}

#[test]
fn a_copied_worktree_reaches_no_builds_of_the_repository_it_was_copied_from() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let copy = desk.main().with_file_name("copy");
    let map = copy.join("docs");
    fs::create_dir_all(&map).unwrap();
    fs::copy(desk.other().join(".git"), copy.join(".git")).unwrap();
    let _grant = granted_vault::EnforcedScope::as_the_app(&map, &[&copy]);
    assert_eq!(offered_from(&desk, &map), 0);
    assert_eq!(offered_from(&desk, &copy), 0);
}

#[test]
fn a_folder_whose_git_file_points_elsewhere_reaches_no_builds_there() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let planted = desk.main().with_file_name("planted");
    let map = planted.join("docs");
    let admin = planted.join("g");
    fs::create_dir_all(&map).unwrap();
    fs::create_dir_all(&admin).unwrap();
    fs::write(planted.join(".git"), "gitdir: ./g\n").unwrap();
    fs::write(admin.join("HEAD"), "ref: refs/heads/main\n").unwrap();
    let common = desk.main().join(".git");
    fs::write(admin.join("commondir"), common.to_str().unwrap()).unwrap();
    let _grant = granted_vault::EnforcedScope::as_the_app(&map, &[&planted]);
    assert_eq!(offered_from(&desk, &map), 0);
    assert_eq!(offered_from(&desk, &planted), 0);
}

#[test]
fn a_map_reaches_the_builds_around_it_only_while_the_repository_is_granted() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let map = confined_files::real_path(&desk.main())
        .unwrap()
        .join("docs");
    fs::create_dir_all(&map).unwrap();
    let budget = Budget::of(Duration::from_secs(20));
    let found = {
        let _grant = granted_vault::EnforcedScope::as_the_app(&map, &[&desk.main()]);
        let step = BuildOutputStep::Incremental;
        let found = desk
            .build_output
            .offer_folders(&map, step, &|_| true, None, &budget);
        let found = found.ok().unwrap();
        assert!(found.targets[0].0.look().is_ok());
        found
    };
    let _map_alone = granted_vault::EnforcedScope::granting(std::slice::from_ref(&map));
    assert_eq!(offered_from(&desk, &map), 0);
    assert!(found.targets[0].0.look().is_err(), "withdrawn since");
}

#[test]
fn a_figure_nobody_asks_after_or_of_another_repository_is_given_up() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    desk.build_output.measure(&desk.other(), false);
    desk.build_output.measure(&desk.main(), false);
    let since = Instant::now();
    while desk.build_output.now().measuring.is_some() {
        assert!(since.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(5));
    }
    assert!(desk.read(false)["figure"].is_null(), "nobody asked");
    assert!(!desk.at_rest(true)["figure"].is_null());
}

/// A disk with this many GB free, each file of the desk standing for one.
fn with_free(desk: &Desk, gigabytes: u64) {
    desk.computer.taken.store(0, SeqCst);
    let untaken = desk.computer.volume(&desk.main()).unwrap().free;
    let taken = untaken - gigabytes * 1_000_000_000;
    desk.computer.taken.store(taken, SeqCst);
}

impl Desk {
    /// Through the door, as the page does it.
    fn set_rule(&self, amount: &Value) -> Result<Value, Value> {
        let input = json!({ "repositoryPath": self.main(), "amount": amount });
        let offer = self.ask(
            "build_output_rule_set",
            &json!({ "ask": "offer", "input": input }),
        )?;
        self.ask(
            "build_output_rule_set",
            &json!({ "ask": "press", "id": offer["id"] }),
        )
    }

    /// One look of the watch, which no test starts.
    fn check(&self) {
        let door = self.app.state::<Door>().inner().clone();
        self.build_output.check_all(&door);
    }

    fn rule(&self) -> Value {
        self.read(false)["rule"].clone()
    }

    fn begun_by_the_rule(&self) -> Vec<String> {
        let lines = self.log().into_iter();
        lines
            .filter(|line| line["by"] == "rule")
            .map(|line| line["will"]["step"].as_str().unwrap().to_string())
            .collect()
    }
}

#[test]
fn nothing_goes_by_itself_until_a_person_sets_the_rule() {
    let desk = desk();
    let profile = built(&desk.main().join("target/debug"), 3 * HOUR);
    with_free(&desk, 1);
    desk.check();
    assert!(profile.join("incremental").exists());
    let rule = desk.rule();
    assert_eq!(rule["keepsFree"], Value::Null);
    assert_eq!(rule["choices"], json!(["gb100", "gb200", "gb300"]));
    assert_eq!(rule["checkedAt"], Value::Null);

    desk.set_rule(&json!("gb100")).unwrap();
    assert_eq!(desk.rule()["keepsFree"], "gb100");
    desk.set_rule(&Value::Null).unwrap();
    desk.check();
    assert!(profile.join("incremental").exists(), "switched off again");
}

#[test]
fn it_clears_under_the_amount_alone() {
    let desk = desk();
    let profile = built(&desk.main().join("target/debug"), 3 * HOUR);
    desk.set_rule(&json!("gb100")).unwrap();
    with_free(&desk, 101);
    desk.check();
    assert!(profile.join("incremental").exists(), "at 101");
    assert_ne!(desk.rule()["checkedAt"], Value::Null);
    with_free(&desk, 99);
    desk.check();
    assert!(!profile.join("incremental").exists(), "at 99");
    assert!(profile.join("deps").exists(), "step one was enough");
    assert_eq!(desk.begun_by_the_rule(), ["incremental"]);
    let ending = desk.at_rest(false)["lastClear"]["ending"].clone();
    assert_eq!(ending["kind"], "cleared");
    assert_eq!(desk.at_rest(false)["lastClear"]["isByRule"], true);
    let gained = || desk.ask("build_output_rule_news", &json!({})).unwrap()["gainedBytes"].clone();
    assert_eq!(gained(), ending["gainedBytes"]);
    let alone = desk.build_output.cleared_alone().unwrap();
    assert_eq!(json!(alone.gained_bytes), ending["gainedBytes"]);
    desk.clear("whole-profile");
    assert_eq!(desk.build_output.cleared_alone(), Some(alone), "nor told");
    assert_eq!(desk.at_rest(false)["lastClear"]["isByRule"], false);
    assert_eq!(gained(), ending["gainedBytes"], "a press is no news");
}

#[test]
fn clears_that_follow_each_other_within_an_hour_are_told_as_one() {
    let cleared = |minutes: i64, gigabytes: u64| super::ClearedAlone {
        gained_bytes: atlas_contract::ByteSize::of(gigabytes * 1_000_000_000),
        ended_at: atlas_contract::Moment::at_epoch_ms(minutes * 60_000).unwrap(),
    };
    let first = cleared(100, 5).after(None);
    assert_eq!(first, cleared(100, 5));
    let second = cleared(159, 7).after(Some(first));
    assert_eq!(second, cleared(159, 12), "with the time of the last");
    assert_eq!(cleared(219, 3).after(Some(second)), cleared(219, 3));
}

#[test]
fn it_ends_as_soon_as_the_amount_is_free_with_the_longest_unused_gone() {
    let desk = desk();
    let newer = built(&desk.main().join("target/debug"), 3 * HOUR);
    let oldest = built(&desk.other().join("target/debug"), 9 * HOUR);
    desk.set_rule(&json!("gb100")).unwrap();
    with_free(&desk, 99);
    desk.check();
    assert!(!oldest.join("incremental").exists());
    assert!(newer.join("incremental").exists());
}

#[test]
fn every_folder_gives_its_cheap_part_before_any_goes_whole() {
    let desk = desk();
    let newer = built(&desk.main().join("target/debug"), 3 * HOUR);
    let oldest = built(&desk.other().join("target/debug"), 9 * HOUR);
    desk.set_rule(&json!("gb100")).unwrap();
    // Two of the four `incremental` files short of the amount, and one more.
    with_free(&desk, 95);
    desk.check();
    assert!(!newer.join("incremental").exists());
    assert!(newer.join("deps").exists() && oldest.join("deps").exists());
    desk.check();
    assert!(!oldest.join("deps").exists(), "one whole folder was enough");
    assert!(newer.join("deps").exists());
    let steps = desk.begun_by_the_rule();
    assert_eq!(steps[..3], ["incremental", "incremental", "whole-profile"]);
}

#[test]
fn it_says_when_nothing_is_left_and_the_disk_still_runs_out() {
    let desk = desk();
    let busy = built(&desk.main().join("target/debug"), Duration::ZERO);
    desk.set_rule(&json!("gb100")).unwrap();
    with_free(&desk, 60);
    desk.check();
    assert_eq!(desk.rule()["isRunningOut"], false, "over half is free");
    with_free(&desk, 40);
    desk.set_rule(&json!("gb200")).unwrap();
    desk.check();
    assert_eq!(desk.rule()["isRunningOut"], true);
    let news = || desk.ask("build_output_rule_news", &json!({})).unwrap();
    let runs_out = || news()["shortFreeBytes"].clone();
    assert_eq!(news()["isOn"], true);
    assert_eq!(runs_out(), 40_000_000_000_u64);
    assert!(busy.join("incremental").exists());
    assert!(desk.begun_by_the_rule().is_empty());
    with_free(&desk, 150);
    desk.check();
    assert_eq!(
        desk.rule()["isRunningOut"],
        true,
        "the amount is not free yet"
    );
    with_free(&desk, 300);
    desk.check();
    assert_eq!(desk.rule()["isRunningOut"], false);
    assert_eq!(runs_out(), Value::Null);
    desk.set_rule(&Value::Null).unwrap();
    assert_eq!(news()["isOn"], false);
}

#[test]
fn little_is_left_under_a_tenth_and_with_a_rule_once_it_can_do_no_more() {
    let desk = desk();
    built(&desk.main().join("target/debug"), Duration::ZERO);
    let is_low = || {
        let told = desk.read(false)["isLow"].as_bool().expect("a yes or a no");
        let room = desk.build_output.room_around(&desk.other());
        assert_eq!(room.expect("a disk").is_low, told, "one rule for both");
        told
    };
    with_free(&desk, 100);
    assert!(!is_low());
    with_free(&desk, 99);
    assert!(is_low());
    desk.set_rule(&json!("gb100")).unwrap();
    assert!(!is_low(), "the rule was not tried yet");
    desk.check();
    assert!(!is_low(), "over half of its amount is free");
    with_free(&desk, 40);
    desk.set_rule(&json!("gb200")).unwrap();
    desk.check();
    assert!(is_low());
    with_free(&desk, 300);
    desk.check();
    with_free(&desk, 99);
    assert!(!is_low());
    for watched in desk.build_output.now().watched.values_mut() {
        watched.checked_at = atlas_contract::Moment::at_epoch_ms(0).unwrap();
    }
    assert!(is_low(), "nobody checks the rule any more");
    desk.set_rule(&json!("gb100")).unwrap();
    with_free(&desk, 4);
    assert!(is_low(), "all but full, whatever the rule does");
    let elsewhere = desk.main().join("mounted");
    fs::create_dir(&elsewhere).unwrap();
    with_free(&desk, 300);
    *desk.computer.other_volume.lock().unwrap() = Some(elsewhere.clone());
    let room = desk.build_output.room_around(&elsewhere).expect("a disk");
    assert!(
        !room.is_low,
        "a rule on another disk says nothing of this one"
    );
}

#[test]
fn switching_the_rule_off_ends_its_clear_before_the_next_folder_goes() {
    let desk = desk();
    let newer = built(&desk.main().join("target/debug"), 3 * HOUR);
    let oldest = built(&desk.other().join("target/debug"), 9 * HOUR);
    desk.set_rule(&json!("gb300")).unwrap();
    with_free(&desk, 1);
    let (build_output, root) = (desk.build_output.clone(), desk.main());
    let mut sizes_read = 0;
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        sizes_read += 1;
        if sizes_read == 2 {
            build_output.set_rule(&root, None).unwrap();
        }
    }));
    desk.check();
    *desk.computer.at_size.lock().unwrap() = None;
    assert!(!oldest.join("incremental").exists(), "gone before");
    assert!(oldest.join("deps").exists(), "no second step");
    assert!(newer.join("incremental").exists());
}

/// A clear of the rule as it stands once its folders are found, before the first had its turn.
#[test]
fn a_rule_switched_off_or_a_grant_withdrawn_while_folders_are_looked_for_clears_nothing() {
    let desk = desk();
    let profile = built(&desk.main().join("target/debug"), 3 * HOUR);
    desk.set_rule(&json!("gb300")).unwrap();
    let ruled = desk
        .build_output
        .clone()
        .keeping_free(KeepFree::gigabytes(300));
    let found = || {
        let budget = Budget::of(Duration::from_secs(20));
        let step = BuildOutputStep::Incremental;
        ruled
            .offer_folders(&desk.main(), step, &|_| true, None, &budget)
            .ok()
            .unwrap()
    };
    with_free(&desk, 1);
    let looked = |found: &act_door::Offered<BuildOutputToClear, Folder, SystemTime>| {
        found.targets[0].0.look()
    };
    assert!(looked(&found()).is_ok());
    let before = found();
    desk.set_rule(&json!("gb100")).unwrap();
    assert_eq!(
        looked(&before),
        Err(FolderNotCleared::Stopped),
        "another amount"
    );
    desk.set_rule(&Value::Null).unwrap();
    assert_eq!(looked(&before), Err(FolderNotCleared::Stopped), "off");
    desk.set_rule(&json!("gb300")).unwrap();
    assert!(looked(&before).is_ok());
    let _elsewhere = granted_vault::EnforcedScope::granting(&[]);
    assert_eq!(looked(&before), Err(FolderNotCleared::Stopped), "no grant");
    assert!(profile.join("incremental").exists());
}

#[test]
fn a_stopped_first_step_is_not_followed_by_whole_folders() {
    let desk = desk();
    let newer = built(&desk.main().join("target/debug"), 3 * HOUR);
    let oldest = built(&desk.other().join("target/debug"), 9 * HOUR);
    desk.set_rule(&json!("gb300")).unwrap();
    with_free(&desk, 1);
    let build_output = desk.build_output.clone();
    let repository = repository_folder(&desk.main());
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        let clearing = build_output.now().clearing_in(&repository).unwrap();
        build_output.stop(&clearing.clear_id.0);
    }));
    desk.check();
    *desk.computer.at_size.lock().unwrap() = None;
    assert!(!oldest.join("incremental").exists(), "it was going");
    assert!(oldest.join("deps").exists());
    assert!(newer.join("incremental").exists());
}

#[test]
fn a_clear_is_told_to_the_pages_of_its_repository_alone() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let elsewhere = desk.folder.join("elsewhere");
    fs::create_dir(&elsewhere).unwrap();
    git(&elsewhere, &["init", "-q"]);
    let told = Arc::new(Mutex::new(Vec::new()));
    let (build_output, telling) = (desk.build_output.clone(), Arc::clone(&told));
    let roots = [desk.main(), desk.other(), elsewhere];
    let offer = desk.offer("incremental").unwrap();
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        for root in &roots {
            let is_told = build_output
                .now()
                .clearing_in(&repository_folder(root))
                .is_some();
            telling.lock().unwrap().push(is_told);
        }
    }));
    desk.press(&offer);
    *desk.computer.at_size.lock().unwrap() = None;
    assert_eq!(told.lock().unwrap()[..3], [true, true, false]);
}

#[test]
fn every_worktree_of_a_repository_has_the_one_rule() {
    let desk = desk();
    let profile = built(&desk.main().join("target/debug"), 3 * HOUR);
    let (main, other) = (desk.main(), desk.other());
    let kept = |root: &Path| desk.build_output.rule_of(root).unwrap();
    desk.build_output
        .set_rule(&other, Some(Amount::Gb300))
        .unwrap();
    assert_eq!(kept(&main), Some(Amount::Gb300));
    assert_eq!(desk.rule()["keepsFree"], "gb300");
    desk.build_output.set_rule(&main, None).unwrap();
    assert_eq!(kept(&other), None);
    with_free(&desk, 1);
    desk.check();
    assert!(profile.join("incremental").exists());
}

#[test]
fn space_that_shows_late_costs_no_whole_folder() {
    let desk = desk();
    let newer = built(&desk.main().join("target/debug"), 3 * HOUR);
    let oldest = built(&desk.other().join("target/debug"), 9 * HOUR);
    desk.set_rule(&json!("gb100")).unwrap();
    // Four `incremental` files are enough, and the disk shows one of them until after the wait.
    with_free(&desk, 96);
    let computer = Arc::clone(&desk.computer);
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        *computer.stuck_at.lock().unwrap() = Some(97_000_000_000);
    }));
    desk.check();
    *desk.computer.at_size.lock().unwrap() = None;
    assert!(!newer.join("incremental").exists());
    assert!(newer.join("deps").exists() && oldest.join("deps").exists());
    *desk.computer.stuck_at.lock().unwrap() = None;
    let begun = desk.begun_by_the_rule();
    desk.check();
    assert!(newer.join("deps").exists() && oldest.join("deps").exists());
    assert_eq!(desk.begun_by_the_rule(), begun, "no second step began");
    assert_eq!(desk.rule()["hasFailed"], false);
}

#[test]
fn a_clear_that_frees_nothing_is_told_and_ends_there() {
    let desk = desk();
    let profile = built(&desk.main().join("target/debug"), 3 * HOUR);
    desk.set_rule(&json!("gb100")).unwrap();
    with_free(&desk, 40);
    *desk.computer.stuck_at.lock().unwrap() = Some(40_000_000_000);
    desk.check();
    assert!(!profile.join("incremental").exists());
    assert!(profile.join("deps").exists(), "a snapshot may hold it all");
    let rule = desk.rule();
    assert_eq!(
        (&rule["hasFailed"], &rule["isRunningOut"]),
        (&json!(true), &json!(true))
    );
    desk.check();
    assert!(profile.join("deps").exists(), "nor a minute later");
}

#[test]
fn a_rule_that_cannot_write_its_line_says_so() {
    let desk = desk();
    let profile = built(&desk.main().join("target/debug"), 3 * HOUR);
    desk.set_rule(&json!("gb300")).unwrap();
    with_free(&desk, 1);
    let deaf = Door::without_a_log(Turns::shared_with_nobody());
    desk.build_output.check_all(&deaf);
    assert!(profile.join("incremental").exists());
    let rule = desk.rule();
    assert_eq!(
        (&rule["hasFailed"], &rule["isRunningOut"]),
        (&json!(true), &json!(true))
    );
}

#[test]
fn a_folder_too_small_to_clear_costs_the_log_two_lines_once() {
    let desk = desk();
    let small = desk.main().join("target/debug");
    fs::create_dir_all(small.join("incremental")).unwrap();
    fs::write(small.join("incremental/note"), "small").unwrap();
    fs::write(small.join(".cargo-lock"), "").unwrap();
    age(&small, 3 * HOUR);
    desk.set_rule(&json!("gb100")).unwrap();
    with_free(&desk, 60);
    let check_anew = || {
        desk.build_output
            .check_soon(&repository_folder(&desk.main()));
        desk.check();
        desk.begun_by_the_rule().len()
    };
    let first = check_anew();
    assert!(first > 0);
    assert_eq!(check_anew(), first);
    age(&small, 2 * HOUR);
    assert!(check_anew() > first, "a build used it since");
}

#[test]
fn a_change_of_the_rule_ends_no_press() {
    let desk = desk();
    let newer = built(&desk.main().join("target/debug"), 3 * HOUR);
    built(&desk.other().join("target/debug"), 9 * HOUR);
    let (build_output, root) = (desk.build_output.clone(), desk.main());
    let offer = desk.offer("incremental").unwrap();
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        build_output.set_rule(&root, None).unwrap();
    }));
    desk.press(&offer);
    *desk.computer.at_size.lock().unwrap() = None;
    assert!(!newer.join("incremental").exists());
}

#[test]
fn a_disk_that_does_not_answer_leaves_the_time_of_the_last_check() {
    let desk = desk();
    desk.set_rule(&json!("gb100")).unwrap();
    desk.check();
    let before = desk.rule()["checkedAt"].clone();
    std::thread::sleep(Duration::from_millis(5));
    desk.computer.is_apfs.store(false, SeqCst);
    desk.check();
    desk.computer.is_apfs.store(true, SeqCst);
    assert_eq!(desk.rule()["checkedAt"], before);
    std::thread::sleep(Duration::from_millis(5));
    desk.check();
    assert_ne!(desk.rule()["checkedAt"], before);
}

#[test]
fn a_repository_taken_off_the_list_is_left_alone() {
    let desk = desk();
    let profile = built(&desk.main().join("target/debug"), 3 * HOUR);
    desk.set_rule(&json!("gb100")).unwrap();
    with_free(&desk, 1);
    {
        let _elsewhere = granted_vault::EnforcedScope::granting(&[]);
        desk.check();
    }
    assert!(profile.join("incremental").exists());
    assert_eq!(desk.rule()["keepsFree"], "gb100", "the choice stands");
    desk.check();
    assert!(!profile.join("incremental").exists(), "granted again");
}

#[test]
fn an_amount_this_disk_is_not_offered_is_refused() {
    let desk = desk();
    let refused = desk.set_rule(&json!("gb25")).unwrap_err();
    assert_eq!(refused["code"], "build-output-no-such-amount");
    assert!(desk.set_rule(&json!("gb1")).is_err());
    assert_eq!(desk.rule()["keepsFree"], Value::Null);
}

#[test]
fn the_choice_has_its_line_and_no_path_in_it() {
    let desk = desk();
    desk.set_rule(&json!("gb200")).unwrap();
    let log = desk.log();
    assert_eq!(log[0]["act"], "build_output_rule_set");
    assert_eq!(log[0]["will"]["before-gb"], 0);
    assert_eq!(log[0]["will"]["keep-free-gb"], 200);
    assert!(!log[0].to_string().contains("main"), "{}", log[0]);
}

/// A repository beside the desk's, with a build that can go.
fn beside(desk: &Desk, name: &str) -> PathBuf {
    let folder = desk.folder.join(name);
    fs::create_dir(&folder).unwrap();
    git(&folder, &["init", "-q"]);
    fs::write(folder.join("Cargo.toml"), "[workspace]\n").unwrap();
    fs::write(folder.join(".gitignore"), "target/\n").unwrap();
    git(&folder, &["add", "."]);
    git(&folder, &["commit", "-qm", "one"]);
    folder
}

/// The paths told from `root` while `chosen` alone is granted.
fn told_elsewhere(desk: &Desk, root: &Path, chosen: &[&Path]) -> Vec<PathBuf> {
    let chosen: Vec<_> = chosen.iter().map(|folder| folder.to_path_buf()).collect();
    let _grant = granted_vault::EnforcedScope::granting(&chosen);
    let told = desk.build_output.elsewhere(root);
    assert!(!told.has_more);
    let paths = told.repositories.into_iter().map(|one| one.path.into());
    paths.collect()
}

#[test]
fn another_opened_repository_is_told_once_by_a_path_that_can_be_handed_back() {
    let desk = desk();
    let shop = beside(&desk, "shop");
    let aside = desk.folder.join("aside");
    git(&shop, &["worktree", "add", "-q", "../aside"]);
    let map = shop.join("docs");
    fs::create_dir(&map).unwrap();
    let bakery = beside(&desk, "Bakery");
    let main = desk.main();
    let chosen = [&main, &map, &aside, &shop, &bakery].map(PathBuf::as_path);
    let told = told_elsewhere(&desk, &main, &chosen);
    assert_eq!(told, [bakery, shop.clone()], "by name, the main checkout");
    assert_eq!(
        told_elsewhere(&desk, &desk.main(), &[&aside]),
        [aside],
        "its main checkout is not granted"
    );

    let _grant = granted_vault::EnforcedScope::granting(std::slice::from_ref(&shop));
    let told = desk.build_output.elsewhere(&desk.main());
    let [one] = &told.repositories[..] else {
        panic!("{told:?}");
    };
    assert_eq!(one.name, "shop");
    assert!(one.shown_path.ends_with("/shop"));
    built(&shop.join("target/debug"), 3 * HOUR);
    assert_eq!(offered_from(&desk, Path::new(&one.path)), 1);
}

#[test]
fn the_repository_on_screen_is_never_told_by_any_of_its_worktrees() {
    let desk = desk();
    let map = desk.main().join("docs");
    fs::create_dir(&map).unwrap();
    let (main, other) = (desk.main(), desk.other());
    let of_it: [&Path; 3] = [&main, &other, &map];
    for root in of_it {
        assert!(told_elsewhere(&desk, root, &of_it).is_empty(), "{root:?}");
    }
}

#[test]
fn a_folder_that_cannot_be_read_from_here_is_not_told() {
    let desk = desk();
    let shop = beside(&desk, "shop");
    let told = |chosen: &Path| told_elsewhere(&desk, &desk.main(), &[chosen]);
    assert_eq!(told(&shop).len(), 1);

    let plain = desk.folder.join("plain");
    fs::create_dir(&plain).unwrap();
    assert!(told(&plain).is_empty(), "no Git repository");
    assert!(told(&desk.folder.join("gone")).is_empty(), "not there");

    let map = shop.join("docs");
    fs::create_dir(&map).unwrap();
    assert!(told(&map).is_empty(), "the repository is not granted");

    git(&shop, &["worktree", "add", "-q", "../aside"]);
    let copy = desk.folder.join("copy");
    fs::create_dir(&copy).unwrap();
    fs::copy(desk.folder.join("aside/.git"), copy.join(".git")).unwrap();
    assert!(told(&copy).is_empty(), "a copied worktree");

    desk.computer.is_apfs.store(false, SeqCst);
    assert!(told(&shop).is_empty(), "another kind of disk");
}

#[test]
fn no_more_repositories_are_told_than_a_page_can_hold() {
    let desk = desk();
    let made = |n: usize| {
        let folder = desk.folder.join(format!("many-{n:02}"));
        for part in ["objects", "refs"] {
            fs::create_dir_all(folder.join(".git").join(part)).unwrap();
        }
        fs::write(folder.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
        folder
    };
    let folders: Vec<_> = (0..=super::elsewhere::MOST).map(made).collect();
    let told = |folders: &[PathBuf]| {
        let _grant = granted_vault::EnforcedScope::granting(folders);
        let told = desk.build_output.elsewhere(&desk.main());
        (told.repositories.len(), told.has_more)
    };
    assert_eq!(told(&folders), (super::elsewhere::MOST, true));
    assert_eq!(told(&folders[1..]), (super::elsewhere::MOST, false));
}

#[test]
fn nothing_is_measured_when_repositories_are_told() {
    let desk = desk();
    let shop = beside(&desk, "shop");
    built(&shop.join("target/debug"), 3 * HOUR);
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(|folder| panic!("{folder:?}")));
    assert_eq!(told_elsewhere(&desk, &desk.main(), &[&shop]).len(), 1);
    assert!(desk.build_output.now().measuring.is_none());
}

#[test]
fn a_clear_in_another_repository_takes_nothing_here_and_leaves_both_rules() {
    let desk = desk();
    let here = built(&desk.main().join("target/debug"), 9 * HOUR);
    let shop = beside(&desk, "shop");
    let there = built(&shop.join("target/debug"), 3 * HOUR);
    desk.set_rule(&json!("gb100")).unwrap();
    let figure_here = desk.at_rest(true)["figure"].clone();

    let offer = offer_in(&desk, &shop, "whole-profile");
    assert_eq!(offer["shown"]["worktreeIds"], json!(["main"]));
    desk.press(&offer);

    assert!(!there.join("deps").exists());
    assert!(here.join("deps").exists() && here.join("incremental").exists());
    let told = desk.read(false);
    assert_eq!(told["figure"], figure_here);
    assert!(told["lastClear"].is_null() && told["clearing"].is_null());
    let rule = |root: &Path| desk.build_output.rule_of(root).unwrap();
    assert_eq!(rule(&desk.main()), Some(Amount::Gb100));
    assert_eq!(rule(&shop), None);
}

#[test]
fn a_clear_in_another_repository_ends_no_reading_here_and_refuses_none() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let shop = beside(&desk, "shop");
    built(&shop.join("target/debug"), 3 * HOUR);
    let reading = |root: &Path| {
        let now = desk.build_output.now();
        let one = now.measuring.as_ref().filter(|one| one.root == root);
        one.map(|one| one.given_up.clone())
    };
    let budget = Budget::of(Duration::from_secs(20));
    let step = BuildOutputStep::Incremental;
    let offer = desk
        .build_output
        .offer_folders(&shop, step, &|_| true, None, &budget);
    let offer = offer.ok().unwrap();
    let one_at_a_time = desk.build_output.0.reads_one.lock().unwrap();
    desk.build_output.read(&desk.main(), true, true);
    let here = reading(&desk.main()).unwrap();
    offer.targets[0].0.look().unwrap();
    assert!(!here.load(SeqCst), "it goes on beside the clear");
    desk.build_output.read(&shop, true, true);
    assert!(reading(&shop).is_none(), "folders go there");
    here.store(true, SeqCst);
    desk.build_output.now().measuring = None;
    desk.build_output.read(&desk.main(), true, true);
    assert!(reading(&desk.main()).is_some(), "asked during the clear");
    drop(offer);
    assert!(reading(&desk.main()).is_some(), "still when it ended");
    drop(one_at_a_time);
    assert!(!desk.at_rest(false)["figure"]["worktrees"].is_null());
}

#[test]
fn clears_in_two_repositories_at_once_end_each_by_itself() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    built(&desk.main().join("target/release"), 2 * HOUR);
    let shop = beside(&desk, "shop");
    let there = built(&shop.join("target/debug"), 3 * HOUR);
    let budget = Budget::of(Duration::from_secs(20));
    let offer = |root: &Path| {
        let step = BuildOutputStep::Incremental;
        let of = &desk.build_output;
        of.offer_folders(root, step, &|_| true, None, &budget)
            .ok()
            .unwrap()
    };
    let clear = |(folder, seen): &(Folder, SystemTime)| {
        folder.look().unwrap();
        matches!(folder.clear(*seen), act_door::Became::Done(_))
    };
    let here = offer(&desk.main());
    assert!(clear(&here.targets[0]));
    let elsewhere = offer(&shop);
    assert!(clear(&elsewhere.targets[0]));
    drop(elsewhere);
    assert!(!there.join("incremental").exists());
    let ask = json!({ "repositoryPath": shop, "readsFigure": false, "readsWorktrees": false });
    let since = Instant::now();
    loop {
        let told = desk.ask("build_output_read", &ask).unwrap();
        if told["clearing"].is_null() {
            assert_eq!(told["lastClear"]["ending"]["kind"], "cleared");
            break;
        }
        assert!(since.elapsed() < Duration::from_secs(20), "{told}");
        std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(desk.read(false)["clearing"]["phase"], "clearing");
    assert!(clear(&here.targets[1]), "the other clear stopped nothing");
}

#[test]
fn an_ask_of_one_repository_keeps_no_figure_of_another() {
    let desk = desk();
    let shop = beside(&desk, "shop");
    desk.read(false);
    let since = Instant::now();
    desk.build_output.measure(&shop, false);
    while desk.build_output.now().measuring.is_some() {
        assert!(since.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(5));
    }
    let told = desk.build_output.read(&shop, false, false);
    let told = serde_json::to_value(told).unwrap();
    assert!(told["figure"].is_null(), "nobody asked after it");
}

#[test]
fn a_worktree_tells_its_installed_packages_as_a_part_of_what_it_holds() {
    let desk = desk();
    git(&desk.main(), &["worktree", "add", "-q", "inner"]);
    let main = desk.main();
    let before = desk.on_disk("main");
    assert_eq!(before["nodeModulesBytes"], 0);
    let profile = built(&main.join("target/debug"), 3 * HOUR);
    write(&main.join("node_modules/a/index.js"));
    write(&main.join("node_modules/a/node_modules/b/index.js"));
    write(&main.join("app/node_modules/c/index.js"));
    write(&main.join("app/index.js"));
    write(&main.join("inner/node_modules/of-inner.js"));
    write(&main.join("target/package/node_modules/of-the-build.js"));
    write(&profile.join("deps/node_modules/of-the-build.js"));
    // As pnpm does with its store.
    write(&desk.folder.join("store/linked.js"));
    write(&desk.folder.join("store/cloned.js"));
    let app = main.join("app/node_modules");
    fs::hard_link(desk.folder.join("store/linked.js"), app.join("linked.js")).unwrap();
    fs::copy(desk.folder.join("store/cloned.js"), app.join("cloned.js")).unwrap();
    age(&profile, 3 * HOUR);

    let after = desk.on_disk("main");
    assert_eq!(after["nodeModulesBytes"], 3 * FILE_BYTES);
    let held = |told: &Value| told["heldBytes"].as_u64().unwrap();
    assert_eq!(held(&after) - held(&before), 10 * FILE_BYTES);
    assert_eq!(after["wholeProfileBytes"], 4 * FILE_BYTES);
    assert_eq!(desk.on_disk("inner")["nodeModulesBytes"], FILE_BYTES);

    *desk.computer.other_volume.lock().unwrap() = Some(main.join("inner"));
    let elsewhere = desk.on_disk("inner");
    assert!(elsewhere["heldBytes"].is_null() && elsewhere["nodeModulesBytes"].is_null());
}

/// Pressed from a reading of `root` made for it.
fn offer_in(desk: &Desk, root: &Path, step: &str) -> Value {
    let ask = |reads: bool| {
        let input =
            json!({ "repositoryPath": root, "readsFigure": reads, "readsWorktrees": false });
        desk.ask("build_output_read", &input).unwrap()
    };
    let mut told = ask(true);
    let since = Instant::now();
    while told["isMeasuring"] == true {
        assert!(since.elapsed() < Duration::from_secs(20), "{told}");
        std::thread::sleep(Duration::from_millis(5));
        told = ask(false);
    }
    let reading = &told["figure"]["readingId"];
    let input = json!({ "repositoryPath": root, "readingId": reading, "step": step });
    let asked = json!({ "ask": "offer", "input": input });
    desk.ask("build_output_clear", &asked).unwrap()
}

/// Each is what became true of a folder since the page drew what a clear gives back.
#[test]
fn a_press_takes_nothing_that_its_reading_did_not_count() {
    type Since = fn(&Path);
    let cases: [(&str, Since); 3] = [
        ("it was drawn as staying, and an hour passed", |release| {
            age(release, 2 * HOUR);
        }),
        ("another folder stands in its place", |release| {
            fs::rename(release, release.with_file_name("before")).unwrap();
            fs::remove_file(release.with_file_name("before/.cargo-lock")).unwrap();
            built(release, 2 * HOUR);
        }),
        ("it grew by more than a tenth", |release| {
            write(&release.join("deps/larger.rlib"));
            age(release, 2 * HOUR);
        }),
    ];
    for (n, (what, since)) in cases.into_iter().enumerate() {
        let desk = desk();
        let debug = built(&desk.main().join("target/debug"), 3 * HOUR);
        let unused = if n == 0 { HOUR / 12 } else { 2 * HOUR };
        let release = built(&desk.main().join("target/release"), unused);
        let figure = desk.at_rest(true)["figure"].clone();
        let counted = if n == 0 { 3 } else { 6 };
        assert_eq!(figure["wholeProfileBytes"], counted * FILE_BYTES, "{what}");
        since(&release);
        let reading = figure["readingId"].as_str().unwrap();
        desk.press(&desk.offer_from(reading, "whole-profile").unwrap());
        assert!(!debug.join("deps").exists(), "{what}: it was counted");
        assert!(release.join("deps").exists(), "{what}");
    }
}

#[test]
fn a_folder_that_became_another_after_its_offer_stays() {
    let desk = desk();
    let debug = built(&desk.main().join("target/debug"), 3 * HOUR);
    let offer = desk.offer("whole-profile").unwrap();
    fs::rename(&debug, debug.with_file_name("before")).unwrap();
    built(&debug, 3 * HOUR);
    let written = fs::metadata(debug.with_file_name("before/deps")).unwrap();
    let time = written.modified().unwrap();
    for folder in [
        "incremental/app-1/s-1",
        "incremental/app-1",
        "incremental",
        "deps",
        "",
    ] {
        File::open(debug.join(folder))
            .unwrap()
            .set_modified(time)
            .unwrap();
    }
    assert_ne!(end_of(&desk.press(&offer)[0]), "done");
    assert!(debug.join("deps").exists());
}

#[test]
fn a_folder_that_grew_a_little_or_shrank_since_its_reading_goes() {
    for grew in [true, false] {
        let desk = desk();
        let debug = built(&desk.main().join("target/debug"), 3 * HOUR);
        let reading = desk.reading();
        if grew {
            fs::write(debug.join("deps/little.rlib"), vec![1; 250_000]).unwrap();
        } else {
            fs::remove_file(debug.join("deps/libapp.rlib")).unwrap();
        }
        age(&debug, 2 * HOUR);
        let offer = desk.offer_from(&reading, "whole-profile").unwrap();
        assert_eq!(end_of(&desk.press(&offer)[0]), "done", "grew: {grew}");
        assert!(!debug.join("deps").exists());
    }
}

#[test]
fn a_reading_that_is_not_known_clears_nothing() {
    let desk = desk();
    let debug = built(&desk.main().join("target/debug"), 3 * HOUR);
    let refused = |reading: &str| {
        let refused = desk.offer_from(reading, "whole-profile").unwrap_err();
        refused["code"].as_str().unwrap().to_string()
    };
    let unknown = "build-output-reading-unknown";
    assert_eq!(refused(""), unknown);
    assert_eq!(refused("1-1"), unknown);

    let shop = beside(&desk, "shop");
    built(&shop.join("target/debug"), 3 * HOUR);
    offer_in(&desk, &shop, "whole-profile");
    let elsewhere = desk.build_output.read(&shop, false, false);
    let elsewhere = serde_json::to_value(elsewhere).unwrap();
    let reading = elsewhere["figure"]["readingId"].as_str().unwrap();
    assert_eq!(refused(reading), unknown, "it is of another repository");

    let without_an_id = json!({ "repositoryPath": desk.main(), "step": "whole-profile" });
    let asked = json!({ "ask": "offer", "input": without_an_id });
    assert!(desk.ask("build_output_clear", &asked).is_err());
    assert!(debug.join("deps").exists());
    assert!(desk.read(false)["lastClear"].is_null(), "nothing ended");
}

#[test]
fn a_reading_stays_known_through_a_clear_and_until_two_later_ones_of_its_kind() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let release = built(&desk.other().join("target/release"), 2 * HOUR);
    let with_worktrees = |desk: &Desk| {
        let input =
            json!({ "repositoryPath": desk.main(), "readsFigure": true, "readsWorktrees": true });
        let told = desk.once_at_rest(desk.ask("build_output_read", &input).unwrap());
        told["figure"]["readingId"].as_str().unwrap().to_string()
    };
    let drawn = with_worktrees(&desk);
    let input = json!({
        "repositoryPath": desk.main(), "readingId": drawn, "step": "whole-profile", "worktreeIds": ["main"]
    });
    let asked = json!({ "ask": "offer", "input": input });
    desk.press(&desk.ask("build_output_clear", &asked).unwrap());
    for _ in 0..3 {
        desk.reading();
    }
    let offer = |reading: &str| desk.offer_from(reading, "whole-profile");
    assert!(offer(&drawn).is_ok(), "the page still draws its worktrees");
    let next = with_worktrees(&desk);
    assert!(
        offer(&drawn).is_ok(),
        "the next one may arrive with the press"
    );
    with_worktrees(&desk);
    assert_eq!(
        offer(&drawn).unwrap_err()["code"],
        "build-output-reading-unknown"
    );
    desk.press(&offer(&next).unwrap());
    assert!(!release.join("deps").exists());
}

/// Stops `id` as the page does.
fn stop(desk: &Desk, id: &str) {
    let told = desk.ask("build_output_stop", &json!({ "clearId": id }));
    assert!(told.is_ok(), "{told:?}");
}

#[test]
fn a_clear_stopped_while_it_waits_for_another_takes_nothing_and_the_other_goes_on() {
    let desk = desk();
    let here = [
        built(&desk.main().join("target/debug"), 9 * HOUR),
        built(&desk.main().join("target/release"), 8 * HOUR),
    ];
    let shop = beside(&desk, "shop");
    let there = built(&shop.join("target/debug"), 3 * HOUR);
    let waits = offer_in(&desk, &shop, "whole-profile");
    let goes = desk.offer("whole-profile").unwrap();
    let (began, first_began) = std::sync::mpsc::channel();
    let (go_on, may_go_on) = std::sync::mpsc::channel::<()>();
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        let _ = began.send(());
        let _ = may_go_on.recv();
    }));
    let asked = |offer: &Value| json!({ "ask": "press", "id": offer["id"] });
    let press = |offer: &Value| {
        let pressed = desk
            .catalogue
            .dispatch(&MINT.caller(), "build_output_clear", &asked(offer));
        let Ok(Dispatched::Acting(press)) = pressed else {
            panic!("a press");
        };
        let run = press.telling(Box::new(|_| {})).run();
        tauri::async_runtime::spawn(run)
    };
    let first = press(&goes);
    first_began.recv().unwrap();
    let second = press(&waits);
    stop(&desk, &clear_id(&waits));
    stop(&desk, "a clear that is over");
    drop(go_on);
    let ends = |run: tauri::async_runtime::JoinHandle<Result<_, _>>| -> Vec<String> {
        let answer: act_door::AnswerJson =
            tauri::async_runtime::block_on(run).unwrap().ok().unwrap();
        let ends: Vec<Value> = serde_json::from_str(&answer.into_string()).unwrap();
        ends.iter().map(end_of).collect()
    };
    assert_eq!(ends(first), ["done", "done"], "the stop was not for it");
    assert_eq!(ends(second), ["build-output-stopped"]);
    assert!(there.join("deps").exists());
    assert!(here.iter().all(|profile| !profile.join("deps").exists()));
    let told = desk.build_output.read(&shop, false, false);
    let told = serde_json::to_value(told).unwrap();
    assert!(told["lastClear"].is_null() && told["clearing"].is_null());
    assert!(!told["figure"].is_null(), "what was read still holds");
}

#[test]
fn a_stop_of_a_persons_clear_is_none_of_the_rule() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    let offer = desk.offer("incremental").unwrap();
    let folders = desk.build_output.now().stops;
    let (build_output, id) = (desk.build_output.clone(), clear_id(&offer));
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| build_output.stop(&id)));
    desk.press(&offer);
    *desk.computer.at_size.lock().unwrap() = None;
    assert_eq!(desk.build_output.now().stops, folders);
}

/// Both made-up disks are equally large, as two external ones of a kind are.
#[test]
fn a_repository_on_another_volume_is_told_as_one_whatever_its_size() {
    let desk = desk();
    let (near, far) = (beside(&desk, "near"), beside(&desk, "far"));
    *desk.computer.other_volume.lock().unwrap() = Some(far.clone());
    let _grant = granted_vault::EnforcedScope::granting(&[near, far]);
    let told = desk.build_output.elsewhere(&desk.main());
    let told = told.repositories.iter();
    let told: Vec<_> = told.map(|one| (&*one.name, one.is_on_same_disk)).collect();
    assert_eq!(told, [("far", false), ("near", true)]);
}
