//! A made-up repository with two worktrees, cleared through the door as the page does it. Every folder
//! that goes lies in the test's own temporary folder.
#![cfg(target_os = "macos")]

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use ::build_output::KeepFree;
use act_door::{Catalogue, CatalogueBuilder, Claim, Dispatched, Door, Drained, Turns};
use atlas_contract::Budget;
use confined_files::fault_points::{Fault, FaultRun};
use confined_files::repository_folder;
use machine_calls::disk::Volume;
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{ProcessRecord, Processes};
use machine_calls::scripted::{Scripted, ScriptedProcesses};
use serde_json::{Value, json};
use tauri::Manager;

use super::computer::Computer;
use super::measuring::figure_of;
use super::rule::RuleStore;
use super::{Amount, BuildOutput, BuildOutputStep, Folder, FolderNotCleared};
use crate::act_crash_tests::Scene;
use crate::test_folder::TestFolder;
use crate::transports::page::catalogue_of;
use crate::transports::page::tests::MINT;
use crate::work_status::operations::{BuildOutputClear, BuildOutputRuleSet};
use crate::work_status::running::Running;

/// Each file is this large, and each of its bytes stands for a thousand.
const FILE: usize = 1 << 20;
const SCALE: u64 = 1_000;
const FILE_BYTES: u64 = (FILE as u64) * SCALE;
const DISK: u64 = 1_000_000_000_000;
const HOUR: Duration = Duration::from_hours(1);
/// How long a clear waits here for its space to show.
const SETTLES_FOR: Duration = Duration::from_millis(300);

type AtSize = Box<dyn FnMut(&Path) + Send>;

/// This Mac's own reading of a folder, scaled. Free space is what the files of the test leave of a
/// made-up disk, counted by what is in them and not by that reading: a clone and a link hold nothing.
struct StandIn {
    folder: PathBuf,
    processes: ScriptedProcesses,
    is_apfs: AtomicBool,
    /// What is mounted there.
    other_volume: Mutex<Option<PathBuf>>,
    /// What the disk says is free, whatever goes, and until when; for good without a time. A time, and
    /// not a number of reads: a slow computer reads less often in the time that a clear waits.
    stuck_at: Mutex<Option<(u64, Option<Instant>)>>,
    /// What else fills the disk.
    taken: AtomicU64,
    /// Done as each folder's size is read.
    at_size: Mutex<Option<AtSize>>,
}

fn contents_below(folder: &Path, seen: &mut HashSet<[u8; 8]>) {
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let kind = entry.file_type().unwrap();
        if kind.is_dir() {
            contents_below(&entry.path(), seen);
        } else if kind.is_file() && entry.metadata().unwrap().len() == FILE as u64 {
            let mut content = [0; 8];
            File::open(entry.path())
                .unwrap()
                .read_exact(&mut content)
                .unwrap();
            seen.insert(content);
        }
    }
}

impl Computer for StandIn {
    fn volume(&self, path: &Path) -> io::Result<Volume> {
        let real = machine_calls::disk::volume(path)?;
        let mut contents = HashSet::new();
        contents_below(&self.folder, &mut contents);
        let mut free = DISK - contents.len() as u64 * FILE_BYTES - self.taken.load(SeqCst);
        if let Some((stuck_at, until)) = *self.stuck_at.lock().unwrap()
            && until.is_none_or(|until| Instant::now() < until)
        {
            free = stuck_at;
        }
        let mounted = self.other_volume.lock().unwrap();
        let is_elsewhere = mounted
            .as_ref()
            .is_some_and(|folder| path.starts_with(folder));
        Ok(Volume {
            device: real.device + u64::from(is_elsewhere),
            total: DISK,
            free,
            is_local_apfs: self.is_apfs.load(SeqCst),
        })
    }

    fn held_alone(
        &self,
        folders: &[PathBuf],
        should_stop: &dyn Fn() -> bool,
    ) -> io::Result<Option<Vec<u64>>> {
        if let Some(act) = &mut *self.at_size.lock().unwrap() {
            act(&folders[0]);
        }
        let read = machine_calls::disk::held_alone(folders, should_stop)?;
        Ok(read.map(|sizes| sizes.into_iter().map(|size| size * SCALE).collect()))
    }

    fn processes(&self) -> &dyn Processes {
        &self.processes
    }

    fn on_utility_threads(&self, threads: usize, work: &(dyn Fn() + Sync)) {
        machine_calls::disk::on_utility_threads(threads, work);
    }
}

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

    let computer = Arc::new(StandIn {
        folder: folder.to_path_buf(),
        processes: ScriptedProcesses::running(501, Vec::new()),
        is_apfs: AtomicBool::new(true),
        other_volume: Mutex::default(),
        stuck_at: Mutex::default(),
        taken: AtomicU64::new(0),
        at_size: Mutex::default(),
    });
    let build_output = BuildOutput::on(
        Some(computer.clone()),
        settles_for,
        RuleStore::in_folder(Some(folder.join("app-data"))),
    );
    let app = tauri::test::mock_app();
    app.manage(build_output.clone());
    let turns = Turns::shared_with_nobody();
    app.manage(Door::with_log_in(folder.join("app-data"), turns.clone()));
    let catalogue = catalogue_of(app.handle(), |app, catalogue| {
        crate::work_status::operations::register(catalogue, &Running::of(app));
    });
    Desk {
        ground: Ground {
            folder: folder.to_path_buf(),
            computer,
        },
        build_output,
        catalogue: catalogue.unwrap(),
        turns,
        app,
        _folder: folder,
    }
}

static NEXT_CONTENT: AtomicU64 = AtomicU64::new(1);

/// A file like no other.
fn write(path: &Path) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut bytes = vec![7; FILE];
    let content = NEXT_CONTENT.fetch_add(1, SeqCst).to_ne_bytes();
    bytes[..8].copy_from_slice(&content);
    fs::write(path, bytes).unwrap();
}

/// Every folder of `profile`, as if last touched `unused` ago.
fn age(profile: &Path, unused: Duration) {
    let time = SystemTime::now() - unused;
    let mut folders = vec![profile.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder).unwrap().flatten() {
            if entry.file_type().unwrap().is_dir() {
                folders.push(entry.path());
            }
        }
        File::open(folder).unwrap().set_modified(time).unwrap();
    }
}

/// Three files' worth in `incremental` and `deps`, as a build `unused` ago left them.
fn built(profile: &Path, unused: Duration) -> PathBuf {
    write(&profile.join("incremental/app-1/s-1/query-cache.bin"));
    write(&profile.join("incremental/app-1/s-1/dep-graph.bin"));
    write(&profile.join("deps/libapp.rlib"));
    write(&profile.join("app"));
    fs::write(profile.join(".cargo-lock"), "").unwrap();
    age(profile, unused);
    profile.to_path_buf()
}

/// One profile with an `incremental` folder long unused.
pub(crate) fn clearing_scene(door: Door) -> Scene {
    let desk = desk();
    let profile = built(&desk.main().join("target/debug"), 5 * HOUR);
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<BuildOutputClear>(Running::of(desk.app.handle()));
    Scene {
        catalogue,
        input: json!({ "repositoryPath": desk.main(), "step": "incremental" }),
        flips: profile.join("incremental"),
        keeps: Box::new(desk),
    }
}

/// No rule yet, on a disk that takes one.
pub(crate) fn rule_scene(door: Door) -> Scene {
    let desk = desk();
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<BuildOutputRuleSet>(Running::of(desk.app.handle()));
    Scene {
        catalogue,
        input: json!({ "repositoryPath": desk.main(), "amount": "gb200" }),
        flips: desk.build_output.rule_file(),
        keeps: Box::new(desk),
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
        let input = json!({ "repositoryPath": self.main(), "readsFigure": reads_figure });
        self.ask("build_output_read", &input).unwrap()
    }

    /// Asks until nothing goes on, as the page does.
    fn at_rest(&self, reads_figure: bool) -> Value {
        let mut told = self.read(reads_figure);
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

    fn offer(&self, step: &str) -> Result<Value, Value> {
        let input = json!({ "repositoryPath": self.main(), "step": step });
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
    assert_eq!(desk.clear("whole-profile").len(), 2);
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
        let folder = File::open(profile.join(written)).unwrap();
        folder.set_modified(SystemTime::now()).unwrap();
        let refused = desk.offer("whole-profile").unwrap_err();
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
    assert_eq!(
        desk.offer("whole-profile").unwrap()["act"],
        "build_output_clear"
    );
    check("pub fn two() -> u8 { 2 }");
    assert!(
        desk.offer("whole-profile").is_err(),
        "it was built in just now"
    );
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
    fs::remove_dir_all(profile.join("incremental")).unwrap();
    fs::create_dir_all(profile.join("incremental/app-1")).unwrap();
    fs::write(profile.join("incremental/app-1/small"), vec![1; 900_000]).unwrap();
    age(&profile, 3 * HOUR);
    assert_eq!(desk.at_rest(true)["figure"]["incrementalBytes"], 0);
    assert_eq!(desk.clear("incremental"), [STAYS]);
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
    let build_output = desk.build_output.clone();
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| build_output.stop()));
    assert_eq!(desk.clear("incremental"), ["done", "build-output-stopped"]);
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
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        for stops in [false, true] {
            if stops {
                build_output.stop();
            }
            let read = serde_json::to_value(build_output.read(&root, true)).unwrap();
            let is_measuring = read["isMeasuring"].as_bool().unwrap();
            told.lock()
                .unwrap()
                .push((read["clearing"].clone(), is_measuring));
        }
    }));
    desk.clear("incremental");
    *desk.computer.at_size.lock().unwrap() = None;
    let phases = phases.lock().unwrap();
    assert_eq!(
        phases[..],
        [
            (json!({ "phase": "clearing", "step": "incremental" }), false),
            (json!({ "phase": "stopping", "step": "incremental" }), false)
        ]
    );
}

#[test]
fn space_that_shows_late_is_waited_for_and_none_at_all_is_said() {
    let build_and_stick = |desk: &Desk| {
        built(&desk.main().join("target/debug"), 3 * HOUR);
        let free = desk.read(false)["freeBytes"].as_u64().unwrap();
        *desk.computer.stuck_at.lock().unwrap() = Some((free, None));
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

    let elsewhere =
        BuildOutput::on(None, Duration::ZERO, RuleStore::in_folder(None)).read(&desk.main(), true);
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
        let read = figure_of(&desk.main(), &*desk.computer, threads, &|| false);
        let figure = serde_json::to_value(read.unwrap()).unwrap();
        assert_eq!(figure["incrementalBytes"], 12 * FILE_BYTES, "{threads}");
        assert_eq!(figure["wholeProfileBytes"], 17 * FILE_BYTES, "{threads}");

        // Past the listing of the two worktrees, among the folders.
        let asked = AtomicU64::new(0);
        let should_stop = || asked.fetch_add(1, SeqCst) > 12;
        let stopped = figure_of(&desk.main(), &*desk.computer, threads, &should_stop);
        assert!(
            stopped.is_none(),
            "a sum of some folders alone, on {threads}"
        );
    }
}

#[test]
fn a_figure_nobody_asks_after_or_of_another_repository_is_given_up() {
    let desk = desk();
    built(&desk.main().join("target/debug"), 3 * HOUR);
    desk.build_output.measure(&desk.other());
    desk.build_output.measure(&desk.main());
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
        self.build_output
            .check_all(&door, &|| Running::of(self.app.handle()));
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
    desk.clear("whole-profile");
    assert_eq!(desk.at_rest(false)["lastClear"]["isByRule"], false);
    assert_eq!(gained(), ending["gainedBytes"], "a press is no news");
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
        ruled.offer(&desk.main(), step, &budget).ok().unwrap()
    };
    with_free(&desk, 1);
    let looked = |found: &act_door::Offered<(), Folder, SystemTime>| found.targets[0].0.look();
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
    let _elsewhere = crate::vault::EnforcedScope::granting(&[]);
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
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| build_output.stop()));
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
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        for root in &roots {
            let is_told = build_output
                .now()
                .clearing_in(&repository_folder(root))
                .is_some();
            telling.lock().unwrap().push(is_told);
        }
    }));
    desk.clear("incremental");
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
    // Four `incremental` files are enough, and the disk shows one of them for most of the wait. The
    // last look comes when the wait is over, so however slow this computer is, it sees all four.
    with_free(&desk, 96);
    let computer = Arc::clone(&desk.computer);
    *desk.computer.at_size.lock().unwrap() = Some(Box::new(move |_| {
        let shows_all_at = Instant::now() + SETTLES_FOR * 9 / 10;
        *computer.stuck_at.lock().unwrap() = Some((97_000_000_000, Some(shows_all_at)));
    }));
    desk.check();
    *desk.computer.at_size.lock().unwrap() = None;
    assert!(!newer.join("incremental").exists());
    assert!(newer.join("deps").exists() && oldest.join("deps").exists());
    assert_eq!(desk.build_output.now().presses, 1, "no second step began");
    assert_eq!(desk.rule()["hasFailed"], false);
}

#[test]
fn a_clear_that_frees_nothing_is_told_and_ends_there() {
    let desk = desk();
    let profile = built(&desk.main().join("target/debug"), 3 * HOUR);
    desk.set_rule(&json!("gb100")).unwrap();
    with_free(&desk, 40);
    *desk.computer.stuck_at.lock().unwrap() = Some((40_000_000_000, None));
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
    desk.build_output
        .check_all(&deaf, &|| Running::of(desk.app.handle()));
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
        let _elsewhere = crate::vault::EnforcedScope::granting(&[]);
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
