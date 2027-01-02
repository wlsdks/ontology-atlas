#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a scene that cannot be set up ends here"
)]

use std::fs::{self, File};
use std::io::{Read as _, Write as _};
use std::os::fd::{AsFd as _, OwnedFd};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use held_terminals::history::History;
use held_terminals::{Found, Leaves, Taken, leave, take};
use rustix::pty::{OpenptFlags, grantpt, openpt, ptsname, unlockpt};
use serde_json::json;

const OWN_PLACE: &str = "HELD_TERMINALS_OWN_PLACE";
const SOON: Duration = Duration::from_secs(10);

const SCENES: [(&str, fn()); 5] = [
    (
        "what_is_drawn_meanwhile_comes_back",
        what_is_drawn_meanwhile_comes_back,
    ),
    (
        "one_that_is_not_left_whole_is_not_left_at_all",
        one_that_is_not_left_whole_is_not_left_at_all,
    ),
    (
        "a_taker_that_breaks_off_loses_nothing",
        a_taker_that_breaks_off_loses_nothing,
    ),
    ("a_killed_holder_hangs_up", a_killed_holder_hangs_up),
    ("what_cannot_be_left_stays", what_cannot_be_left_stays),
];

/// Called as `cargo test` and cargo-nextest call a test program: with `--list`, or with a part of the names.
pub(crate) fn play() {
    if let Some(code) = held_terminals::run(std::env::args_os().skip(1)) {
        std::process::exit(code);
    }
    let asked: Vec<String> = std::env::args().skip(1).collect();
    let is_asked = |flag: &str| asked.iter().any(|one| one == flag);
    // None is ignored.
    if is_asked("--ignored") {
        return;
    }
    if is_asked("--list") {
        for (name, _) in SCENES {
            println!("{name}: test");
        }
        return;
    }
    // Holders of an Atlas that runs on this computer are not looked at.
    if std::env::var_os(OWN_PLACE).is_none() {
        let place = tempfile::Builder::new()
            .prefix("held")
            .tempdir_in("/tmp")
            .unwrap();
        let ran = Command::new(std::env::current_exe().unwrap())
            .args(&asked)
            .env("TMPDIR", place.path())
            .env(OWN_PLACE, "1")
            .status();
        assert!(ran.unwrap().success());
        return;
    }
    let part = asked.iter().find(|one| !one.starts_with("--"));
    for (name, scene) in SCENES {
        if part.is_none_or(|part| name.contains(part.as_str())) {
            scene();
            println!("test {name} ... ok");
        }
    }
}

/// A shell line in a terminal of its own.
struct Terminal {
    side: OwnedFd,
    program: Child,
}

impl Terminal {
    fn runs(line: &str) -> Self {
        let side = openpt(OpenptFlags::RDWR | OpenptFlags::NOCTTY).unwrap();
        grantpt(&side).unwrap();
        unlockpt(&side).unwrap();
        rustix::io::fcntl_setfd(&side, rustix::io::FdFlags::CLOEXEC).unwrap();
        let name = ptsname(&side, Vec::new()).unwrap();
        let inner = || {
            let file = File::options()
                .read(true)
                .write(true)
                .open(name.to_str().unwrap());
            Stdio::from(file.unwrap())
        };
        let program = Command::new("/bin/sh")
            .args(["-c", line])
            .stdin(inner())
            .stdout(inner())
            .stderr(inner())
            .spawn()
            .unwrap();
        Self { side, program }
    }

    fn reads_to(&self, text: &str) -> History {
        let mut history = History::default();
        reads_until(&self.side, &mut history, text);
        history.was_drawn_to(history.end());
        history
    }

    fn left<'a>(&'a self, id: &'a str, history: &History) -> Leaves<'a> {
        Leaves {
            id,
            side: self.side.as_fd(),
            lock: None,
            note: json!({ "folder": "/shop" }),
            drawn: history.parts(),
        }
    }
}

fn reads_until(side: &OwnedFd, history: &mut History, text: &str) {
    let mut side = File::from(side.try_clone().unwrap());
    let mut buffer = [0; 4096];
    while !held(history).contains(text) {
        let read = side.read(&mut buffer).unwrap();
        history.add(&buffer[..read]);
    }
}

fn held(history: &History) -> String {
    String::from_utf8_lossy(&history.parts().held).into_owned()
}

fn until(is_so: impl Fn() -> bool) {
    let since = Instant::now();
    while !is_so() {
        assert!(since.elapsed() < SOON, "it did not come");
        thread::sleep(Duration::from_millis(20));
    }
}

fn app_data() -> (tempfile::TempDir, PathBuf) {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().to_path_buf();
    (folder, path)
}

fn leaves(of: &Path, leaving: &[Leaves<'_>]) {
    leave(&std::env::current_exe().unwrap(), of, leaving).unwrap();
}

fn taken_one(of: &Path) -> (Taken, Found) {
    let mut taken = only_one(of);
    assert_eq!(taken.terminals.len(), 1);
    let found = taken.terminals.remove(0);
    (taken, found)
}

fn only_one(of: &Path) -> Taken {
    let mut all = take(of);
    let taken = all.next().unwrap().unwrap();
    assert!(all.next().is_none());
    taken
}

fn ends(mut terminal: Terminal) {
    let _ = terminal.program.kill();
    let _ = terminal.program.wait();
}

fn what_is_drawn_meanwhile_comes_back() {
    let (_folder, of) = app_data();
    let go = of.join("go");
    let line = format!(
        "echo before; while [ ! -e '{}' ]; do sleep 0.05; done; echo meanwhile; read word; echo \"got $word\"; exec sleep 60",
        go.display()
    );
    let mut terminal = Terminal::runs(&line);
    let history = terminal.reads_to("before\r\n");
    leaves(&of, &[terminal.left("one", &history)]);
    // Nobody but the holder has the terminal now.
    terminal.side = File::open("/dev/null").unwrap().into();
    fs::write(&go, "").unwrap();
    thread::sleep(Duration::from_millis(500));

    let (mut taken, mut found) = taken_one(&of);
    assert!(taken.left_at > 0);
    assert_eq!(found.note, json!({ "folder": "/shop" }));
    assert!(found.is_whole);
    let parts = found.history.parts();
    assert_eq!(&parts.held[..found.read_to], b"before\r\n");
    assert_eq!(parts.seen, found.read_to);
    assert!(held(&found.history).ends_with("meanwhile\r\n"));
    assert_eq!(found.drew.len(), 1);
    taken.has_them().unwrap();

    let mut side = File::from(found.side.try_clone().unwrap());
    side.write_all(b"again\n").unwrap();
    reads_until(&found.side, &mut found.history, "got again");
    until(|| holders() == 0);
    ends(terminal);
}

/// The folder of a holder goes with it.
fn holders() -> usize {
    let there = fs::read_dir(std::env::temp_dir()).unwrap().flatten();
    there
        .filter(|entry| entry.path().join("held").exists())
        .count()
}

fn one_that_is_not_left_whole_is_not_left_at_all() {
    let (_folder, of) = app_data();
    let terminal = Terminal::runs("sleep 60");
    let none = History::default();
    let mut broken = terminal.left("two", &none);
    // More than is ever said at once, so the second one is refused on this side.
    broken.drawn.settings = vec![0; 5 * 1024 * 1024];
    let refused = leave(
        &std::env::current_exe().unwrap(),
        &of,
        &[terminal.left("one", &none), broken],
    );
    assert!(refused.is_err());
    until(|| holders() == 0);
    assert!(
        take(&of).next().is_none(),
        "nobody else has a terminal that Atlas still has"
    );
    ends(terminal);
}

fn a_taker_that_breaks_off_loses_nothing() {
    let (_folder, of) = app_data();
    let (first, second) = (Terminal::runs("sleep 60"), Terminal::runs("sleep 60"));
    let none = History::default();
    leaves(&of, &[first.left("one", &none), second.left("two", &none)]);
    assert_eq!(only_one(&of).terminals.len(), 2);
    let mut taken = only_one(&of);
    let ids: Vec<_> = taken.terminals.iter().map(|one| one.id.as_str()).collect();
    assert_eq!(ids, ["one", "two"]);
    taken.has_them().unwrap();
    until(|| holders() == 0);
    ends(first);
    ends(second);
}

fn a_killed_holder_hangs_up() {
    let (_folder, of) = app_data();
    let mut terminal = Terminal::runs("echo here; read word");
    let history = terminal.reads_to("here");
    leaves(&of, &[terminal.left("one", &history)]);
    terminal.side = File::open("/dev/null").unwrap().into();
    thread::sleep(Duration::from_millis(300));
    assert!(
        terminal.program.try_wait().unwrap().is_none(),
        "the holder has it open"
    );
    let killed = Command::new("/usr/bin/pkill")
        .args([
            "-9",
            "-P",
            &std::process::id().to_string(),
            "-f",
            "--",
            "--hold-terminals",
        ])
        .status();
    assert!(killed.unwrap().success());
    let since = Instant::now();
    while terminal.program.try_wait().unwrap().is_none() {
        assert!(since.elapsed() < SOON, "nobody hung up");
        thread::sleep(Duration::from_millis(20));
    }
    assert!(take(&of).next().is_none());
}

fn what_cannot_be_left_stays() {
    let (_folder, of) = app_data();
    let mut terminal = Terminal::runs("sleep 60");
    let none = History::default();
    let (no_holder, before) = (Path::new("/usr/bin/true"), holders());
    assert!(leave(no_holder, &of, &[terminal.left("one", &none)]).is_err());
    assert!(leave(Path::new("/nowhere"), &of, &[terminal.left("one", &none)]).is_err());
    assert!(terminal.program.try_wait().unwrap().is_none());
    assert_eq!(holders(), before);
    ends(terminal);
}
