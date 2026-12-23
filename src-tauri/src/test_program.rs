//! A stand-in program that a test writes and then runs under a deadline. macOS checks a new
//! program before its first run, and on a busy machine that check alone outlasts a 5 s deadline,
//! so the stand-in runs once here, its body skipped, before the test's deadline starts.
//!
//! That first run has a limit of its own. When the system's checker (`syspolicyd`) crashes, the
//! check it was making is lost and the program never begins; it waits until it is killed.

use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::Duration;

use crate::child_process::command_output::{self, CaptureError};

/// Set only for that first run; the stand-in exits before its body when it is.
const FIRST_RUN: &str = "ATLAS_STAND_IN_FIRST_RUN";
const FIRST_RUN_LIMIT: Duration = Duration::from_secs(60);

/// Writes `body` as a `/bin/sh` program at `path` and returns once it has run once.
pub(crate) fn write_stand_in(path: &Path, body: &str) {
    std::fs::write(
        path,
        format!("#!/bin/sh\n[ -n \"${FIRST_RUN}\" ] && exit 0\n{body}\n"),
    )
    .expect("the stand-in is written");
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755))
        .expect("the stand-in is runnable");
    first_run(path, FIRST_RUN_LIMIT);
}

fn first_run(path: &Path, limit: Duration) {
    let mut command = std::process::Command::new(path);
    crate::child_process::no_console::hide_console(&mut command);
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
mod tests {
    use super::*;

    #[test]
    fn the_first_run_skips_the_body_and_later_runs_do_not() {
        let folder = crate::test_folder::TestFolder::new("stand-in");
        let marker = folder.join("ran");
        let program = folder.join("program");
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

    /// A program that never begins looks the same from here as one that never ends.
    #[test]
    #[should_panic(expected = "did not begin within")]
    fn a_first_run_that_never_ends_fails_by_name() {
        let folder = crate::test_folder::TestFolder::new("stand-in-held");
        let program = folder.join("program");
        write_stand_in(&program, "");
        std::fs::write(&program, "#!/bin/sh\nexec sleep 30\n").expect("the program is written");
        first_run(&program, Duration::from_millis(300));
    }
}
