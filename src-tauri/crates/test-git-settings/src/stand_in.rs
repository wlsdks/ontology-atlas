//! Stand-in programs that a test writes and then runs under a deadline. macOS checks a new program
//! file before its first run: 230 ms at rest, over a minute on a busy computer, and for ever when
//! its checker (`syspolicyd`) crashes meanwhile. So every stand-in is a link to one file that was
//! checked before, which reads what it does from a file beside it.

use std::fs::{self, Permissions};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use crate::ready;

/// Set only for the first run of the shared file, which then ends before any body.
const FIRST_RUN: &str = "ATLAS_STAND_IN_FIRST_RUN";
const FIRST_RUN_LIMIT: Duration = Duration::from_mins(5);

/// The unfinished file bears the process's number alone, so the threads of one take turns.
static MAKING: Mutex<()> = Mutex::new(());

/// A body lies beside its stand-in, or beside what a link leads to.
const SHARED: &str = "#!/bin/sh
[ -n \"$ATLAS_STAND_IN_FIRST_RUN\" ] && exit 0
stand_in=$0
[ -L \"$stand_in\" ] && stand_in=$(/usr/bin/readlink \"$stand_in\")
. \"$stand_in.body\"
";

/// Writes `body` as a `/bin/sh` program at `path`, and as `<path>.body` what it does. A test that moves
/// the program moves both.
///
/// # Panics
///
/// When a file cannot be written, or the system never lets the shared program begin.
pub fn write_stand_in(path: &Path, body: &str) {
    fs::write(path.with_added_extension("body"), format!("{body}\n")).expect("the body is written");
    let _ = fs::remove_file(path);
    let shared = shared_program();
    if fs::hard_link(&shared, path).is_err() {
        // Another disk.
        fs::copy(&shared, path).expect("the stand-in is copied");
        first_run(path, FIRST_RUN_LIMIT);
    }
}

/// A `git` in `folder` that runs a minute when an argument is `hung_on`, and is the real one
/// for every other run, so Atlas's own config pre-reads before a read still answer.
///
/// # Panics
///
/// As [`write_stand_in`].
pub fn git_that_never_finishes(folder: &Path, hung_on: &str) {
    let hangs = format!("[ \"$argument\" = '{hung_on}' ] && exec sleep 60");
    write_git(folder, &hangs);
}

/// The real `git`, after `seconds` when an argument is `slow_on`.
///
/// # Panics
///
/// As [`write_stand_in`].
pub fn git_that_waits(folder: &Path, slow_on: &str, seconds: &str) {
    let waits = format!("[ \"$argument\" = '{slow_on}' ] && sleep {seconds}");
    write_git(folder, &waits);
}

fn write_git(folder: &Path, for_each_argument: &str) {
    let real_path = std::env::var("PATH").expect("a search path");
    write_stand_in(
        &folder.join("git"),
        &format!(
            "for argument in \"$@\"; do {for_each_argument}; done\n\
             PATH='{}' exec git \"$@\"",
            real_path.replace('\'', "'\\''")
        ),
    );
}

/// Compiled here, since macOS 15 ends a copy of its own `bash` with SIGILL once it is signed anew.
const PROGRAM: &str = r#"
#include <sys/wait.h>
#include <unistd.h>

int main(int count, char **words) {
  char ignored;
  if (write(1, "\n", 1) < 0) return 1;
  if (count == 1) {
    while (read(0, &ignored, 1) > 0) {}
    return 0;
  }
  pid_t child = fork();
  if (child == 0) {
    execv(words[1], words + 1);
    _exit(127);
  }
  waitpid(child, 0, 0);
  sleep(60);
  return 0;
}
"#;

/// Places a small program at `path` under that file's name. The kernel names a script after its shell,
/// so a test about a process's name needs a program that is none. It has run once, to its end, when
/// this returns: `syspolicyd`, which checks it, has crashed in the second a new program was killed. One
/// that crashes within 20 minutes of its start stays away for the rest of them, and no program starts.
///
/// It writes a line break once it runs. Without arguments it stays until its input ends; with some, it
/// runs them as a child, by a whole path, and stays a minute after that child.
///
/// # Panics
///
/// When the program cannot be compiled or placed, or the system never lets it begin.
pub fn place_program(path: &Path) {
    fs::copy(small_program(), path).expect("the program is placed");
    first_run(path, FIRST_RUN_LIMIT);
}

fn small_program() -> PathBuf {
    let _turn = MAKING.lock().unwrap_or_else(PoisonError::into_inner);
    let folder = ready::of_this_program();
    let shared = folder.join("program");
    if !shared.exists() {
        fs::create_dir_all(folder).expect("a folder for the shared program");
        let own = folder.join(format!("program-{}", std::process::id()));
        let source = own.with_added_extension("c");
        fs::write(&source, PROGRAM).expect("the source is written");
        // Rust links with it, so a computer that built this test has it.
        let compiled = Command::new("cc")
            .arg("-o")
            .args([&own, &source])
            .output()
            .expect("the C compiler runs");
        let said = String::from_utf8_lossy(&compiled.stderr);
        assert!(compiled.status.success(), "cc: {said}");
        // Refused where another process was first; its file is as good.
        let _ = fs::hard_link(&own, &shared);
        let _ = fs::remove_file(&own);
        let _ = fs::remove_file(&source);
    }
    shared
}

/// Read-only, since a write through any of its links would change them all.
fn shared_program() -> PathBuf {
    let _turn = MAKING.lock().unwrap_or_else(PoisonError::into_inner);
    let folder = ready::of_this_program();
    let shared = folder.join("stand-in");
    if !shared.exists() {
        fs::create_dir_all(folder).expect("a folder for the shared program");
        let own = folder.join(format!("stand-in-{}", std::process::id()));
        fs::write(&own, SHARED).expect("the shared program is written");
        fs::set_permissions(&own, Permissions::from_mode(0o555)).expect("it is runnable");
        // Refused where another process was first; its file is as good.
        let _ = fs::hard_link(&own, &shared);
        let _ = fs::remove_file(&own);
    }
    first_run(&shared, FIRST_RUN_LIMIT);
    shared
}

#[expect(
    clippy::panic,
    reason = "only tests call this, and the message names what holds them"
)]
fn first_run(program: &Path, limit: Duration) {
    let started = Instant::now();
    let mut run = Command::new(program)
        .env(FIRST_RUN, "1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .spawn()
        .expect("the stand-in starts");
    let ended = loop {
        if let Some(ended) = run.try_wait().expect("its state") {
            break ended;
        }
        if started.elapsed() >= limit {
            let _ = run.kill();
            let _ = run.wait();
            panic!(
                "the stand-in {} did not begin within {limit:?}: the system never finished its \
                 check of a new program (look for a syspolicyd crash report)",
                program.display()
            );
        }
        thread::sleep(Duration::from_millis(2));
    };
    assert!(ended.success(), "the stand-in's first run failed: {ended}");
}

/// Shell lines that wait for the file `flag`, for a stand-in whose answer the test holds back. Code
/// that never ends its program leaves the end to the stand-in: it also ends when the flag's folder
/// goes, as it does with its test, and after 3,000 looks, which take over a minute.
pub fn until_flagged(flag: &Path) -> String {
    let folder = flag.parent().expect("a flag lies in a folder");
    format!(
        "looks=0\nwhile [ ! -e '{}' ]; do\n  [ -d '{}' ] && [ $looks -lt 3000 ] || exit 70\n  \
         looks=$((looks + 1))\n  /bin/sleep 0.02\ndone",
        flag.display(),
        folder.display()
    )
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::MetadataExt;

    use super::*;

    fn said(program: &Path, words: &[&str]) -> String {
        let out = Command::new(program).args(words).output().expect("it runs");
        String::from_utf8(out.stdout).expect("text")
    }

    #[test]
    fn each_stand_in_does_its_own_and_none_is_a_file_the_system_has_not_seen() {
        let folder = tempfile::tempdir().expect("a folder");
        let (one, two) = (folder.path().join("one"), folder.path().join("two"));
        write_stand_in(&one, "echo one \"$1\"");
        write_stand_in(&two, "echo two; exit 3");
        assert_eq!(said(&one, &["more"]), "one more\n");
        assert_eq!(said(&two, &[]), "two\n");
        let status = Command::new(&two).stdout(Stdio::null()).status();
        assert_eq!(status.expect("it runs").code(), Some(3));
        let file = |path: &Path| fs::metadata(path).expect("a file").ino();
        assert_eq!(file(&one), file(&two), "a new file would be checked anew");
        write_stand_in(&one, "echo again");
        assert_eq!(said(&one, &[]), "again\n");
        assert_eq!(said(&two, &[]), "two\n");
    }

    #[test]
    fn a_link_to_a_stand_in_does_the_same() {
        let folder = tempfile::tempdir().expect("a folder");
        let (real, link) = (folder.path().join("real"), folder.path().join("link"));
        write_stand_in(&real, "echo real");
        std::os::unix::fs::symlink(&real, &link).expect("a link");
        assert_eq!(said(&link, &[]), "real\n");
    }

    #[test]
    fn a_placed_program_runs_under_its_own_name() {
        let folder = tempfile::tempdir().expect("a folder");
        let program = folder.path().join("codex");
        place_program(&program);
        let mut runs = Command::new(&program)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("it starts");
        let says = runs.stdout.as_mut().expect("its output");
        std::io::Read::read_exact(says, &mut [0]).expect("it runs");
        let named = Command::new("/bin/ps")
            .args(["-o", "comm=", "-p", &runs.id().to_string()])
            .output()
            .expect("ps runs");
        runs.kill().expect("it ends");
        runs.wait().expect("it is collected");
        let named = String::from_utf8_lossy(&named.stdout);
        assert!(named.trim().ends_with("codex"), "{named}");
    }

    #[test]
    #[should_panic(expected = "did not begin within")]
    fn a_first_run_that_never_ends_fails_by_name() {
        let folder = tempfile::tempdir().expect("a folder");
        let program = folder.path().join("held");
        fs::write(&program, "#!/bin/sh\nexec sleep 30\n").expect("the program is written");
        fs::set_permissions(&program, Permissions::from_mode(0o755)).expect("it is runnable");
        first_run(&program, Duration::from_millis(300));
    }

    /// The test that forgot to raise the flag is gone with its folder; no program stays behind it.
    #[test]
    fn a_stand_in_that_waits_ends_with_its_folder() {
        let folder = tempfile::tempdir().expect("a folder");
        let elsewhere = tempfile::tempdir().expect("a folder");
        let program = elsewhere.path().join("program");
        write_stand_in(&program, &until_flagged(&folder.path().join("go")));
        let mut waits = Command::new(&program).spawn().expect("the stand-in runs");
        assert!(waits.try_wait().expect("its state").is_none());
        drop(folder);
        assert_eq!(waits.wait().expect("its end").code(), Some(70));
    }
}
