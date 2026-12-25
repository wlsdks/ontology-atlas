//! The folder made to do harm. Nothing in it is run, followed, waited for or changed.

use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
use std::path::Path;
use std::time::{Duration, Instant};

use folder_projects::{Look, Worked};

use crate::plant::{Planted, cloned, line, project, worked};

fn hostile() -> Planted {
    let planted = Planted::new();
    let commit = |who: &str| [cloned(who, 9), line(who, 1, "commit: x")];
    planted.repository("pipe", "", &[]);
    planted.folder("pipe/.git/logs");
    let made = std::process::Command::new("mkfifo")
        .arg(planted.at("pipe/.git/logs/HEAD"))
        .status()
        .expect("mkfifo");
    assert!(made.success());
    // 3 GB, of which the disk holds none.
    planted.repository("endless", "", &commit("endless"));
    std::fs::File::options()
        .write(true)
        .open(planted.at("endless/.git/logs/HEAD"))
        .and_then(|log| log.set_len(3 * 1024 * 1024 * 1024))
        .expect("a long log");
    planted.file("to-etc/.git", "gitdir: /etc\n");
    planted.file("to-etc/main.py", "");
    planted.repository("linked-log", "", &[]);
    symlink("/etc", planted.at("linked-log/.git/logs")).expect("a link");
    symlink(planted.top(), planted.at("circle")).expect("a link");
    symlink(planted.at("runs"), planted.at("alias")).expect("a link");
    planted.repository("runs", "", &commit("runs"));
    let program = planted.at("runs/run.sh");
    planted.file(
        "runs/run.sh",
        "#!/bin/sh\ntouch \"$(dirname \"$0\")/ran\"\n",
    );
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).expect("a program");
    let settings = format!(
        "[core]\n\tfsmonitor = {0}\n\tpager = {0}\n\tsshCommand = {0}\n[alias]\n\tstatus = !{0}\n",
        program.display()
    );
    planted.file("runs/.git/config", &settings);
    planted.repository("turn\u{202e}gnp.exe", "", &commit("turn"));
    planted.repository("two\nlines", "", &commit("lines"));
    let future = [cloned("future", 9), line("future", -300_000, "commit: x")];
    planted.repository("future", "", &future);
    planted
}

/// Every name below `folder` with what a change to it would move.
fn standing(folder: &Path) -> Vec<(String, u64, i64, i64)> {
    let mut all = Vec::new();
    let mut pending = vec![folder.to_path_buf()];
    while let Some(folder) = pending.pop() {
        for entry in std::fs::read_dir(folder).expect("a folder") {
            let entry = entry.expect("an entry");
            let is = entry.metadata().expect("facts");
            let path = entry.path().to_string_lossy().into_owned();
            all.push((path, is.len(), is.mtime_nsec(), is.ctime_nsec()));
            if is.is_dir() {
                pending.push(entry.path());
            }
        }
    }
    all.sort();
    all
}

#[test]
fn nothing_planted_to_do_harm_runs_hangs_or_is_changed() {
    let planted = hostile();
    let before = standing(&planted.top());
    let began = Instant::now();
    let found = planted.found();
    assert!(
        began.elapsed() < Duration::from_secs(1),
        "{:?}",
        began.elapsed()
    );
    assert_eq!(standing(&planted.top()), before);
    assert_eq!((found.slow, found.refused), (0, 0));
    for unknown in ["pipe", "linked-log", "future", "to-etc", "endless"] {
        assert_eq!(worked(&found, unknown), Worked::Unknown, "{unknown}");
    }
    assert!(!project(&found, "to-etc").has_git);
    assert!(matches!(worked(&found, "runs"), Worked::At { .. }));
    assert_eq!(found.projects.len(), 8, "{:?}", found.projects);
}

#[test]
fn no_address_and_no_name_of_a_log_is_in_the_answer() {
    let planted = Planted::new();
    let log = [line("secretperson", 1, "commit: secretwords")];
    planted.repository("a", "https://me:secretkey@example.com/a", &log);
    planted.repository("b", "", &[]);
    let answer = format!("{:?}", planted.look());
    assert!(!answer.contains("secret"), "{answer}");
}

#[test]
fn a_folder_the_system_refuses_is_counted_and_the_rest_is_listed() {
    let planted = Planted::new();
    planted.repository("a", "", &[]);
    planted.repository("b", "", &[]);
    planted.repository("locked", "", &[]);
    let open = std::fs::Permissions::from_mode(0o755);
    let shut = |path: &str| {
        std::fs::set_permissions(planted.at(path), std::fs::Permissions::from_mode(0o000))
            .expect("shut");
    };
    shut("locked");
    if std::fs::read_dir(planted.at("locked")).is_ok() {
        // The administrator is refused nothing.
        return;
    }
    let found = planted.found();
    assert_eq!((found.projects.len(), found.refused), (2, 1));
    assert_eq!(planted.look_at("locked"), Look::Refused);
    std::fs::set_permissions(planted.at("locked"), open).expect("open");
}
