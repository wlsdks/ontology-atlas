//! The folder made to do harm. Nothing in it is run, followed, waited for or changed.

use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
use std::path::Path;
use std::time::{Duration, Instant};

use folder_projects::{Facts, Look, Worked};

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
    let long = format!("gitdir: /x/{}/.git/worktrees/x\n", "SECRET ".repeat(500));
    planted.file("named/.git", &long);
    planted.file("to-nothing/.git", "gitdir: ./nothing-here\n");
    planted.file("to-nothing/main.py", "");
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
    tempfile::allow_names_windows_cannot_have();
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
    for unknown in [
        "pipe",
        "linked-log",
        "future",
        "to-etc",
        "endless",
        "named",
        "to-nothing",
    ] {
        assert_eq!(worked(&found, unknown), Worked::Unknown, "{unknown}");
    }
    assert!(!project(&found, "to-nothing").has_git);
    assert!(matches!(worked(&found, "runs"), Worked::At { .. }));
    assert_eq!(found.projects.len(), 10, "{:?}", found.projects);
}

#[test]
fn no_link_on_the_way_leads_a_look_out_of_the_picked_folder() {
    let outside = Planted::new();
    let log = [cloned("private", 9), line("private", 1, "commit: x")];
    let address = "git@example.com:me/private.git";
    outside.repository("private", address, &log);
    outside.folder("map/capabilities");
    outside.folder("docs/ontology/.ontology-atlas");

    let planted = Planted::new();
    planted.repository("also-private", address, &[cloned("also", 90)]);
    // Git's own folder, by the line of a checkout.
    planted.file("by-line/.git", "gitdir: ./x\n");
    planted.file("by-line/main.py", "");
    symlink(outside.at("private/.git"), planted.at("by-line/x")).expect("a link");
    // A folder in the middle of the way to a map.
    planted.repository("by-map", "", &log[..1]);
    planted.folder("by-map/docs");
    symlink(outside.at("map"), planted.at("by-map/docs/ontology")).expect("a link");
    // The map of the picked folder itself.
    symlink(outside.at("docs"), planted.at("docs")).expect("a link");

    let found = planted.found();
    let by_line = project(&found, "by-line");
    assert!(!by_line.has_git && !by_line.is_ticked, "{by_line:?}");
    assert_eq!(by_line.facts.worked(), Worked::Unknown);
    let copies = found.projects.iter().filter_map(|one| one.facts.copy_of());
    assert_eq!(copies.count(), 0);
    let by_map = &project(&found, "by-map").facts;
    assert!(matches!(by_map, Facts::Read { has_map: false, .. }));
}

#[test]
fn no_address_and_no_name_of_a_log_is_in_the_answer() {
    let planted = Planted::new();
    let log = [line("secretperson", 1, "commit: secretwords")];
    planted.repository("a", "https://me:secretkey@example.com/a", &log);
    planted.repository("b", "", &[]);
    let line = "gitdir: /x/secretfolder/.git/worktrees/c";
    planted.file("c/.git", line);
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
    // One that is seen beside one that is not is no answer to which the person meant.
    planted.repository("some/a", "", &[]);
    planted.folder("some/locked");
    planted.folder("none/locked");
    shut("some/locked");
    shut("none/locked");
    let some = planted.look_at("some");
    assert!(
        matches!(&some, Look::Several { found } if found.refused == 1),
        "{some:?}"
    );
    let none = planted.found_nothing("none");
    assert_eq!((none.looked, none.refused), (2, 1));
    // One that lets its names be listed and nothing be entered hides what it holds as well.
    planted.repository("half/ok", "", &[]);
    planted.repository("half/listed/a", "", &[]);
    let only_listed = std::fs::Permissions::from_mode(0o444);
    std::fs::set_permissions(planted.at("half/listed"), only_listed).expect("shut");
    let half = planted.look_at("half");
    assert!(
        matches!(&half, Look::Several { found } if found.refused == 1),
        "{half:?}"
    );
    // Nor is a folder with a document in it all that is there.
    planted.file("none/todo.txt", "");
    assert_eq!(planted.found_nothing("none").refused, 1);
    for path in ["locked", "some/locked", "none/locked", "half/listed"] {
        std::fs::set_permissions(planted.at(path), open.clone()).expect("open");
    }
}
