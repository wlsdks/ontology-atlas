//! A stand-in program that a test writes and then runs under a deadline. macOS checks a new
//! program before its first run, and on a busy machine that check alone outlasts a 5 s deadline,
//! so the stand-in runs once here, its body skipped, before the test's deadline starts.

use std::os::unix::fs::PermissionsExt;
use std::path::Path;

/// Set only for that first run; the stand-in exits before its body when it is.
const FIRST_RUN: &str = "ATLAS_STAND_IN_FIRST_RUN";

/// Writes `body` as a `/bin/sh` program at `path` and returns once it has run once.
pub(crate) fn write_stand_in(path: &Path, body: &str) {
    std::fs::write(
        path,
        format!("#!/bin/sh\n[ -n \"${FIRST_RUN}\" ] && exit 0\n{body}\n"),
    )
    .expect("the stand-in is written");
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755))
        .expect("the stand-in is runnable");
    let mut first_run = std::process::Command::new(path);
    crate::child_process::no_console::hide_console(&mut first_run);
    let first_run = first_run
        .env(FIRST_RUN, "1")
        .output()
        .expect("the stand-in runs");
    assert!(
        first_run.status.success(),
        "the stand-in's first run failed"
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
}
