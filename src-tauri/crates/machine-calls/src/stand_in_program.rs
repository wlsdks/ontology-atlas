//! A stand-in program that a test writes and then runs under a deadline. macOS checks a new
//! program before its first run, and on a busy machine that check alone outlasts a 5 s deadline,
//! so the stand-in runs once here, its body skipped, before the test's deadline starts.
//!
//! That first run has a limit of its own. When the system's checker (`syspolicyd`) crashes, the
//! check it was making is lost and the program never begins; it waits until it is killed.

use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::Duration;

use crate::command_output::{self, CaptureError};

/// Set only for that first run; the stand-in exits before its body when it is.
const FIRST_RUN: &str = "ATLAS_STAND_IN_FIRST_RUN";
const FIRST_RUN_LIMIT: Duration = Duration::from_secs(60);

/// Writes `body` as a `/bin/sh` program at `path` and returns once it has run once.
pub fn write_stand_in(path: &Path, body: &str) {
    std::fs::write(
        path,
        format!("#!/bin/sh\n[ -n \"${FIRST_RUN}\" ] && exit 0\n{body}\n"),
    )
    .expect("the stand-in is written");
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755))
        .expect("the stand-in is runnable");
    first_run(path, FIRST_RUN_LIMIT);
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

fn first_run(path: &Path, limit: Duration) {
    let mut command = std::process::Command::new(path);
    crate::no_console::hide_console(&mut command);
    command.env(FIRST_RUN, "1");
    let ran = command_output::run(command, limit, 1024);
    assert_ne!(
        ran,
        Err(CaptureError::TimedOut),
        "the stand-in {} did not begin within {limit:?}: the system never finished its check of \
         a new program (look for a syspolicyd crash report)",
        path.display()
    );
    assert!(
        matches!(ran, Ok((true, _))),
        "the stand-in's first run failed: {ran:?}"
    );
}

#[cfg(test)]
#[expect(
    clippy::disallowed_methods,
    reason = "a test may wait on the program it started: the test runner ends one that hangs"
)]
mod tests {
    use super::*;

    fn test_folder(label: &str) -> tempfile::TempDir {
        let made = tempfile::Builder::new().prefix(label).tempdir();
        made.expect("a temporary folder")
    }

    #[test]
    fn the_first_run_skips_the_body_and_later_runs_do_not() {
        let folder = test_folder("stand-in");
        let marker = folder.path().join("ran");
        let program = folder.path().join("program");
        write_stand_in(&program, &format!("echo body > '{}'", marker.display()));
        assert!(!marker.exists(), "the first run reached the body");

        let later = std::process::Command::new(&program)
            .output()
            .expect("the stand-in runs again");
        assert!(later.status.success());
        assert_eq!(
            std::fs::read_to_string(&marker).expect("the body ran"),
            "body\n"
        );
    }

    /// The test that forgot to raise the flag is gone with its folder; no program stays behind it.
    #[test]
    fn a_stand_in_that_waits_ends_with_its_folder() {
        let folder = test_folder("stand-in-waits");
        let elsewhere = test_folder("stand-in-program");
        let program = elsewhere.path().join("program");
        write_stand_in(&program, &until_flagged(&folder.path().join("go")));
        let mut waits = std::process::Command::new(&program)
            .spawn()
            .expect("the stand-in runs");
        assert!(waits.try_wait().expect("its state").is_none());
        drop(folder);
        assert_eq!(waits.wait().expect("its end").code(), Some(70));
    }

    /// A program that never begins looks the same from here as one that never ends.
    #[test]
    #[should_panic(expected = "did not begin within")]
    fn a_first_run_that_never_ends_fails_by_name() {
        let folder = test_folder("stand-in-held");
        let program = folder.path().join("program");
        write_stand_in(&program, "");
        std::fs::write(&program, "#!/bin/sh\nexec sleep 30\n").expect("the program is written");
        first_run(&program, Duration::from_millis(300));
    }
}
