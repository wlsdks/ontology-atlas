//! A move that Git began and did not end.

use std::os::unix::fs::PermissionsExt;

use super::*;

const SAID: &str = "error: unable to unlink old 'shut/x.md': Permission denied";

fn may_write(world: &World, mode: u32) {
    let shut = world.work.join("shut");
    fs::set_permissions(shut, fs::Permissions::from_mode(mode)).unwrap();
}

/// `a.md` is written and the next file cannot be.
fn stops_halfway(label: &str) -> World {
    let world = World::new(label);
    fs::create_dir(world.others.join("shut")).unwrap();
    world.others_push(&[("shut/x.md", "one\n")]);
    world.git(&["pull", "-q", "origin", "main"]);
    world.switch(true);
    may_write(&world, 0o555);
    world.others_push(&[("a.md", "changed\n"), ("shut/x.md", "two\n")]);
    world.after_minutes(0);
    world
}

fn half(said: Option<&str>) -> Value {
    let because = json!({ "kind": "half-written", "files": ["a.md"], "said": said });
    json!({ "kind": "stopped", "because": because, "commits": 2 })
}

fn tries(world: &World) -> usize {
    let lines = world.move_lines();
    lines.iter().filter(|line| line["will"].is_object()).count()
}

#[test]
fn what_a_halted_move_wrote_is_told_as_origins_and_it_is_not_made_again() {
    let world = stops_halfway("auto-pull-halfway");
    assert_eq!(world.git(&["status", "--porcelain"]), " M a.md");
    assert_eq!(world.state(), half(Some(SAID)));
    assert_eq!(world.need_kinds(), ["stopped"]);
    world.after_minutes(1);
    assert_eq!(world.state(), half(Some(SAID)));

    // As it would be told of any other commit that comes meanwhile.
    world.others_push(&[("b.md", "more\n")]);
    world.after_minutes(10);
    assert_eq!(world.state()["because"], half(Some(SAID))["because"]);
    git_in(&world.others, &["reset", "-q", "--hard", "HEAD~1"]);
    git_in(&world.others, &["push", "-q", "-f", "origin", "main"]);
    world.after_minutes(10);

    world.git(&["stash", "-q"]);
    for _ in 0..3 {
        world.after_minutes(1);
    }
    assert_eq!(world.git(&["status", "--porcelain"]), "", "written again");
    assert_eq!(tries(&world), 1);
    let refused = json!({ "kind": "git-refused", "said": SAID });
    assert_eq!(world.state()["because"], refused);

    may_write(&world, 0o755);
    world.asks();
    world.after_minutes(1);
    assert_eq!(world.state()["kind"], "brought", "a person asked");
}

#[test]
fn an_edit_of_the_persons_among_them_is_a_wait_for_files() {
    let world = stops_halfway("auto-pull-halfway-mixed");
    fs::write(world.work.join("mine.md"), "mine\n").unwrap();
    world.after_minutes(1);
    let files = json!({ "kind": "files", "files": 2, "commits": 2 });
    assert_eq!(world.state(), files);
    fs::remove_file(world.work.join("mine.md")).unwrap();
    fs::write(world.work.join("a.md"), "changed\nand mine\n").unwrap();
    world.after_minutes(1);
    assert_eq!(world.state()["kind"], "files");
    // Missing, or cut off on the way.
    fs::write(world.work.join("a.md"), "chan").unwrap();
    world.after_minutes(1);
    assert_eq!(world.state(), half(Some(SAID)));
    fs::remove_file(world.work.join("a.md")).unwrap();
    world.after_minutes(1);
    assert_eq!(world.state(), half(Some(SAID)));
    may_write(&world, 0o755);
}

/// The quit left a line without an ending.
#[test]
fn after_a_quit_the_log_tells_whose_files_they_are_and_a_clean_folder_is_tried_again() {
    let mut world = stops_halfway("auto-pull-halfway-quit");
    let log = world.dir.join("app/acts.log");
    let held = fs::read_to_string(&log).unwrap();
    let lines = held.lines().filter(|line| !line.contains("became"));
    let begun: String = lines.map(|line| format!("{line}\n")).collect();
    // The door of the Atlas before still holds the file.
    let next = world.dir.join("next");
    fs::create_dir(&next).unwrap();
    fs::write(next.join("acts.log"), begun).unwrap();
    world.door = Door::with_log_in(next, world.turns.clone());
    world.starts_again();
    world.after_minutes(1);
    assert_eq!(world.state(), half(None));
    may_write(&world, 0o755);
    world.git(&["stash", "-q"]);
    world.after_minutes(1);
    assert_eq!(world.state()["kind"], "brought");
}
