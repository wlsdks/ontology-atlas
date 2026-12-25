//! Clearing a Cargo profile folder: what goes and what stays, what keeps it from going, links put in
//! its way at every moment, and a clear cut off before every file, the last with a real Cargo.
//!
//! Every test works in a temporary folder of its own.
#![cfg(target_os = "macos")]
#![expect(clippy::unwrap_used, reason = "a test fails by panicking")]

use std::cell::Cell;
use std::collections::BTreeSet;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, SystemTime};

use confined_files::fault_points::{Fault, FaultRun};
use confined_files::{ClearEnd, ClearStep, HeldProfile, HeldProfileError, real_path};

const LOCKS: [&str; 3] = [".cargo-lock", ".cargo-build-lock", ".cargo-artifact-lock"];
/// What must be there after any clear.
const KEPT: [&str; 5] = [
    "atlas",
    "atlas.d",
    "bundle/dmg/Atlas.dmg",
    "examples/tour",
    "notes.md",
];
/// Cargo's and rustc's notes, in both of Cargo's layouts.
const NOTES: [&str; 6] = [
    "incremental/atlas-1/s-1/dep-graph.bin",
    "incremental/gen-1/s-1/dep-graph.bin",
    ".fingerprint/atlas-1/bin-atlas",
    ".fingerprint/gen-1/lib-gen.json",
    "build/atlas/1/fingerprint/bin-atlas",
    "build/gen/1/fingerprint/lib-gen",
];
const PIECES: [&str; 8] = [
    "incremental/atlas-1/s-1/a.o",
    "incremental/gen-1/s-1/query-cache.bin",
    "build/atlas/1/atlas",
    "build/gen/1/out/deep/er/words.txt",
    "build/gen/1/out/wide/words.txt",
    "build/zlib-1/out/zlib.h",
    "deps/atlas-1",
    "deps/libgen-1.rlib",
];

/// A `target/debug` holding all of the above, and beside `target` a folder no clear may touch.
struct Built {
    folder: tempfile::TempDir,
    profile: PathBuf,
}

impl Built {
    fn new() -> Self {
        let folder = tempfile::tempdir().unwrap();
        let profile = real_path(folder.path()).unwrap().join("target/debug");
        let built = Self { folder, profile };
        for name in LOCKS.iter().chain(&KEPT).chain(&NOTES).chain(&PIECES) {
            write(&built.profile.join(name));
        }
        // Named like what a clear looks for, so one that follows a link takes them.
        for name in [
            "source.rs",
            "dep-graph.bin",
            "fingerprint/lib",
            "1/fingerprint/lib",
        ] {
            write(&built.outside().join(name));
        }
        built
    }

    fn outside(&self) -> PathBuf {
        self.folder.path().join("outside")
    }

    fn assert_outside_is_whole(&self, when: &str) {
        let expected = [
            "1/fingerprint/lib",
            "dep-graph.bin",
            "fingerprint/lib",
            "source.rs",
        ];
        assert_eq!(files_in(&self.outside()), set(&expected), "{when}");
    }

    fn hold(&self) -> Result<HeldProfile, HeldProfileError> {
        HeldProfile::hold(&self.profile)
    }
}

fn write(path: &Path) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, "words").unwrap();
}

fn set(names: &[&str]) -> BTreeSet<String> {
    names.iter().map(ToString::to_string).collect()
}

/// Every file and link below `folder`, by its path from there.
fn files_in(folder: &Path) -> BTreeSet<String> {
    fn collect(top: &Path, folder: &Path, files: &mut BTreeSet<String>) {
        for entry in fs::read_dir(folder).unwrap().map(Result::unwrap) {
            if entry.file_type().unwrap().is_dir() {
                collect(top, &entry.path(), files);
            } else {
                let path = entry.path();
                let name = path.strip_prefix(top).unwrap();
                files.insert(name.to_string_lossy().into_owned());
            }
        }
    }
    let mut files = BTreeSet::new();
    collect(folder, folder, &mut files);
    files
}

/// Puts a link to `outside` where `folder` is and keeps the folder beside it, as somebody swapping
/// the two would. `false` when the folder is gone already.
fn swap_for_link(folder: &Path, outside: &Path) -> bool {
    let is_swapped = fs::rename(folder, folder.with_extension("moved")).is_ok();
    if is_swapped {
        std::os::unix::fs::symlink(outside, folder).unwrap();
    }
    is_swapped
}

fn never() -> bool {
    false
}

/// A `should_stop` that says yes at the question after `count` others.
fn after(count: usize) -> impl Fn() -> bool {
    let asked = Cell::new(0);
    move || {
        asked.set(asked.get() + 1);
        asked.get() > count
    }
}

#[test]
fn only_cargos_leftovers_go_and_the_first_step_leaves_the_folders_time() {
    let built = Built::new();
    let last_used = SystemTime::now() - Duration::from_hours(5);
    let held = built.hold().unwrap();

    let step_one = ClearStep::Incremental { last_used };
    assert_eq!(held.clear(step_one, &never).unwrap(), ClearEnd::Done);
    let everything = LOCKS.iter().chain(&KEPT).chain(&NOTES).chain(&PIECES);
    let without_incremental = everything
        .filter(|name| !name.starts_with("incremental/"))
        .map(ToString::to_string)
        .collect();
    assert_eq!(files_in(&built.profile), without_incremental);
    let time = fs::metadata(&built.profile).unwrap().modified().unwrap();
    assert_eq!(time, last_used);

    let ended = held.clear(ClearStep::WholeProfile, &never).unwrap();
    assert_eq!(ended, ClearEnd::Done);
    let kept: Vec<&str> = LOCKS.into_iter().chain(KEPT).collect();
    assert_eq!(files_in(&built.profile), set(&kept));
    for folder in ["incremental", ".fingerprint", "build", "deps"] {
        assert!(!built.profile.join(folder).exists(), "{folder} is gone");
    }
}

#[test]
fn a_folder_without_cargos_lock_file_is_not_held_and_gets_none() {
    let built = Built::new();
    fs::remove_file(built.profile.join(".cargo-lock")).unwrap();
    let before = files_in(&built.profile);
    assert!(matches!(built.hold(), Err(HeldProfileError::NoLockFile)));
    assert_eq!(files_in(&built.profile), before);
}

/// Another program: the test below starts it. It holds one lock until its input ends.
#[test]
#[ignore = "another test starts it"]
fn another_program_holds_a_lock() {
    let lock = fs::File::open(std::env::var_os("HELD_LOCK").unwrap()).unwrap();
    lock.try_lock().unwrap();
    println!("\nheld");
    let _ = std::io::stdin().read_line(&mut String::new());
}

/// Ended with its test, also when that fails.
struct Program(Child);

impl Drop for Program {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn program_holding(lock: &Path) -> Program {
    let mut child = Command::new(std::env::current_exe().unwrap())
        .args([
            "another_program_holds_a_lock",
            "--ignored",
            "--exact",
            "--nocapture",
        ])
        .env("HELD_LOCK", lock)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let said = BufReader::new(child.stdout.take().unwrap()).lines();
    let program = Program(child);
    assert!(said.map(Result::unwrap).any(|line| line == "held"));
    program
}

#[test]
fn each_lock_another_program_holds_keeps_the_folder_until_it_lets_go() {
    for lock in LOCKS {
        let built = Built::new();
        let program = program_holding(&built.profile.join(lock));
        assert!(
            matches!(built.hold(), Err(HeldProfileError::HeldByBuild)),
            "{lock}"
        );
        drop(program);
        assert!(built.hold().is_ok(), "{lock} is free again");
    }
}

/// Cargo before 1.100 leaves only the first lock file.
#[test]
fn an_older_cargos_single_lock_file_is_enough() {
    let built = Built::new();
    for lock in &LOCKS[1..] {
        fs::remove_file(built.profile.join(lock)).unwrap();
    }
    assert!(built.hold().is_ok());
}

#[test]
fn a_second_clear_is_told_the_folder_is_held_until_the_first_ones_last_file() {
    let mut refusals = 0;
    for at in 0.. {
        let built = Built::new();
        let held = built.hold().unwrap();
        let (tell, told) = std::sync::mpsc::channel();
        let profile = built.profile.clone();
        let second = Box::new(move || {
            let refused = matches!(
                HeldProfile::hold(&profile),
                Err(HeldProfileError::HeldByBuild)
            );
            tell.send(refused).unwrap();
        });
        let run = FaultRun::under(&built.profile, at, Fault::Meanwhile(second));
        let ended = held.clear(ClearStep::WholeProfile, &never).unwrap();
        assert_eq!(ended, ClearEnd::Done);
        let Some(operation) = run.reached() else {
            break;
        };
        assert!(told.recv().unwrap(), "before {operation:?}");
        refusals += 1;
        drop(held);
        assert!(built.hold().is_ok(), "free once the first is done");
    }
    assert!(refusals > NOTES.len() + PIECES.len());
}

#[test]
fn a_link_on_the_way_to_the_folder_is_refused() {
    for swapped in ["target", "target/debug"] {
        let built = Built::new();
        let outside = built.outside();
        // Behind the link is a folder that could be held.
        for name in [".cargo-lock", "debug/.cargo-lock"] {
            write(&outside.join(name));
        }
        let folder = real_path(built.folder.path()).unwrap().join(swapped);
        assert!(swap_for_link(&folder, &outside));
        assert!(
            matches!(built.hold(), Err(HeldProfileError::Replaced(_))),
            "{swapped}"
        );
    }
}

#[test]
fn a_link_in_place_of_one_of_cargos_folders_stops_the_clear_before_any_file_goes() {
    for swapped in ["incremental", ".fingerprint", "build", "deps"] {
        let built = Built::new();
        let held = built.hold().unwrap();
        assert!(swap_for_link(
            &built.profile.join(swapped),
            &built.outside()
        ));
        let before = files_in(&built.profile);
        let refused = held.clear(ClearStep::WholeProfile, &never);
        assert!(
            matches!(refused, Err(HeldProfileError::Replaced(_))),
            "{swapped}"
        );
        assert_eq!(files_in(&built.profile), before, "{swapped}");
        built.assert_outside_is_whole(swapped);
    }
}

#[test]
fn a_link_put_in_a_folders_place_before_any_delete_is_never_followed() {
    // Two of each pair, whichever the disk lists first: the other is then swapped between the
    // listing that says it is a folder and its own turn.
    let victims = [
        "incremental/atlas-1",
        "incremental/gen-1",
        "build/gen/1/out/deep",
        "build/gen/1/out/wide",
        "deps",
    ];
    for victim in victims {
        let mut swaps = 0;
        for at in 0.. {
            let built = Built::new();
            let held = built.hold().unwrap();
            let (tell, told) = std::sync::mpsc::channel();
            let (folder, outside) = (built.profile.join(victim), built.outside());
            let swap = Box::new(move || {
                tell.send(swap_for_link(&folder, &outside)).unwrap();
            });
            let run = FaultRun::under(&built.profile, at, Fault::Meanwhile(swap));
            let ended = held.clear(ClearStep::WholeProfile, &never);
            let Some(operation) = run.reached() else {
                break;
            };
            swaps += usize::from(told.recv().unwrap());
            built.assert_outside_is_whole(&format!(
                "{victim} swapped before {operation:?}: {ended:?}"
            ));
        }
        assert!(swaps > 0, "{victim} was there to swap");
    }
}

#[test]
fn a_link_found_below_goes_as_a_link() {
    let built = Built::new();
    for name in ["build/gen/1/out/link", "deps/link", "build/gen/fingerprint"] {
        std::os::unix::fs::symlink(built.outside(), built.profile.join(name)).unwrap();
    }
    let held = built.hold().unwrap();
    let ended = held.clear(ClearStep::WholeProfile, &never).unwrap();
    assert_eq!(ended, ClearEnd::Done);
    assert!(!built.profile.join("deps").exists());
    built.assert_outside_is_whole("links inside");
}

/// The part of the profile a file is in, with the older layout's notes counted to what they are
/// about.
fn is_piece_of(note: &str, piece: &str) -> bool {
    match note.split('/').next() {
        Some(".fingerprint") => piece.starts_with("build/") || piece.starts_with("deps/"),
        Some(part) => piece.starts_with(&format!("{part}/")),
        None => false,
    }
}

#[test]
fn a_clear_stopped_before_any_file_has_taken_no_piece_whose_note_is_left() {
    let mut stops = 0;
    for count in 0.. {
        let built = Built::new();
        let held = built.hold().unwrap();
        let ended = held.clear(ClearStep::WholeProfile, &after(count)).unwrap();
        if ended == ClearEnd::Done {
            break;
        }
        stops += 1;
        let left = files_in(&built.profile);
        for note in NOTES.iter().filter(|note| left.contains(**note)) {
            for piece in PIECES.iter().filter(|piece| is_piece_of(note, piece)) {
                assert!(left.contains(*piece), "{piece} went before {note}");
            }
        }
        // What is left is an ordinary folder to clear.
        let ended = held.clear(ClearStep::WholeProfile, &never).unwrap();
        assert_eq!(ended, ClearEnd::Done);
        assert!(!built.profile.join("deps").exists());
    }
    assert!(stops > NOTES.len() + PIECES.len());
}

#[test]
fn a_file_that_cannot_go_ends_the_clear_and_every_other_file_stays() {
    let built = Built::new();
    let held = built.hold().unwrap();
    let _fault = FaultRun::under(&built.profile, 0, Fault::Fails);
    let before = files_in(&built.profile);
    let failed = held.clear(ClearStep::WholeProfile, &never);
    assert!(matches!(failed, Err(HeldProfileError::Io(_))), "{failed:?}");
    assert_eq!(files_in(&built.profile), before);
}

#[test]
fn a_file_that_cannot_go_after_others_did_is_told_as_a_part() {
    let built = Built::new();
    let held = built.hold().unwrap();
    let _fault = FaultRun::under(&built.profile, 4, Fault::Fails);
    let ended = held.clear(ClearStep::WholeProfile, &never).unwrap();
    assert_eq!(ended, ClearEnd::Partly);
    assert!(!built.profile.join(NOTES[0]).exists());
    assert!(built.profile.join("deps/atlas-1").exists());
}

#[test]
fn a_folder_a_build_left_read_only_goes_with_the_rest() {
    use std::os::unix::fs::PermissionsExt;
    let built = Built::new();
    for folder in [
        "build/gen/1/out/deep/er",
        "build/gen/1/out",
        "incremental/atlas-1",
    ] {
        let read_only = fs::Permissions::from_mode(0o555);
        fs::set_permissions(built.profile.join(folder), read_only).unwrap();
    }
    let held = built.hold().unwrap();
    let ended = held.clear(ClearStep::WholeProfile, &never).unwrap();
    assert_eq!(ended, ClearEnd::Done);
    let kept: Vec<&str> = LOCKS.into_iter().chain(KEPT).collect();
    assert_eq!(files_in(&built.profile), set(&kept));
}

/// Two crates of which one reads, while it runs, a file its build script wrote. Cargo asks only its
/// own note whether that script must run again, so a clear in the wrong order builds without a word
/// and the program says `LOST`.
struct Project {
    folder: tempfile::TempDir,
    words: [String; 2],
}

impl Project {
    fn new() -> Self {
        let folder = tempfile::tempdir().unwrap();
        let project = Self {
            folder,
            words: ["top".into(), "gen".into()],
        };
        let manifest = |name, more| {
            format!("[package]\nname = \"{name}\"\nversion = \"0.1.0\"\nedition = \"2021\"\n{more}")
        };
        for (name, text) in [
            (
                "Cargo.toml",
                "[workspace]\nmembers = [\"gen\", \"top\"]\nresolver = \"2\"\n".to_string(),
            ),
            ("gen/Cargo.toml", manifest("gen", "")),
            (
                "gen/build.rs",
                "fn main() {\n    let out = std::env::var(\"OUT_DIR\").unwrap();\n    \
                 std::fs::write(format!(\"{out}/words.txt\"), \"written\").unwrap();\n    \
                 println!(\"cargo::rerun-if-changed=build.rs\");\n}\n"
                    .to_string(),
            ),
            (
                "top/Cargo.toml",
                manifest("top", "[dependencies]\ngen = { path = \"../gen\" }\n"),
            ),
        ] {
            let path = project.folder.path().join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
        project.write_sources();
        project
    }

    fn write_sources(&self) {
        let [top, generated] = &self.words;
        for (name, text) in [
            (
                "gen/src/lib.rs",
                format!(
                    "pub fn say() -> String {{\n    let words = concat!(env!(\"OUT_DIR\"), \
                     \"/words.txt\");\n    let words = std::fs::read_to_string(words)\
                     .unwrap_or(\"LOST\".into());\n    format!(\"{generated} {{words}}\")\n}}\n"
                ),
            ),
            (
                "top/src/main.rs",
                format!("fn main() {{\n    println!(\"{top} {{}}\", gen::say());\n}}\n"),
            ),
        ] {
            let path = self.folder.path().join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            // A file written again unchanged would look changed to Cargo.
            if fs::read_to_string(&path).ok().as_ref() != Some(&text) {
                fs::write(path, text).unwrap();
            }
        }
    }

    /// Changes one of the two crates and leaves the other as it is, in turn.
    fn change(&mut self, round: usize) {
        let [top, generated] = &mut self.words;
        let changed = if round.is_multiple_of(2) {
            top
        } else {
            generated
        };
        changed.push('+');
        self.write_sources();
    }

    /// Builds and runs, and compares what the program says with the source.
    fn assert_builds_what_the_source_says(&self, when: &str) {
        let mut cargo = Command::new(env!("CARGO"));
        // The outer Cargo's settings are not this project's.
        for (name, _) in std::env::vars_os() {
            let name = name.to_string_lossy();
            if (name.starts_with("CARGO") && name != "CARGO_HOME") || name.starts_with("RUSTFLAGS")
            {
                cargo.env_remove(&*name);
            }
        }
        let built = cargo
            .args(["build", "--offline", "--jobs", "2"])
            .env("CARGO_INCREMENTAL", "1")
            // Whoever runs this may keep a compiler cache in their own settings, which refuses the line above.
            .env("RUSTC_WRAPPER", "")
            .env("RUSTC_WORKSPACE_WRAPPER", "")
            .current_dir(self.folder.path())
            .output()
            .unwrap();
        let log = String::from_utf8_lossy(&built.stderr);
        assert!(built.status.success(), "{when}: {log}");
        let program = self.folder.path().join("target/debug/top");
        let said = Command::new(program).output().unwrap().stdout;
        let [top, generated] = &self.words;
        assert_eq!(
            String::from_utf8(said).unwrap(),
            format!("{top} {generated} written\n"),
            "{when}: {log}"
        );
    }

    fn clear(&self, step: ClearStep, should_stop: &dyn Fn() -> bool) -> ClearEnd {
        let profile = real_path(self.folder.path()).unwrap().join("target/debug");
        let held = HeldProfile::hold(&profile).unwrap();
        held.clear(step, should_stop).unwrap()
    }

    /// Stops a clear after each of `counts` deletes, changes the source, and builds.
    fn assert_right_after_stopping(
        &mut self,
        step: ClearStep,
        counts: impl Iterator<Item = usize>,
    ) {
        for (round, count) in counts.enumerate() {
            let ended = self.clear(step, &after(count));
            self.change(round);
            self.assert_builds_what_the_source_says(&format!(
                "{step:?} {ended:?} after {count} deletes"
            ));
            if ended == ClearEnd::Done {
                return;
            }
        }
    }
}

/// Stops where a note left behind would do its harm: what the script wrote has just gone. With the
/// notes last, the build answers "Finished" and the program says `LOST`.
#[test]
fn a_real_build_after_a_clear_stopped_among_the_pieces_is_right() {
    let mut project = Project::new();
    project.assert_builds_what_the_source_says("first");
    let profile = project.folder.path().join("target/debug");
    let is_left = || {
        files_in(&profile)
            .iter()
            .any(|file| file.ends_with("/words.txt"))
    };
    assert!(is_left());
    let ended = project.clear(ClearStep::WholeProfile, &|| !is_left());
    assert_eq!(ended, ClearEnd::Stopped);
    project.change(0);
    project.assert_builds_what_the_source_says("once words.txt was gone");
}

#[test]
#[ignore = "one real build for each file a clear can stop at, minutes: \
            pnpm rust:test -p confined-files --run-ignored only each_stopping_point"]
fn a_real_build_after_a_clear_stopped_at_each_stopping_point_is_right() {
    let mut project = Project::new();
    project.assert_builds_what_the_source_says("first");
    let last_used = SystemTime::now();
    for step in [
        ClearStep::Incremental { last_used },
        ClearStep::WholeProfile,
    ] {
        project.assert_right_after_stopping(step, 0..);
    }
}
