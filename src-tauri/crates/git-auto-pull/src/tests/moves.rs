use super::*;

#[test]
fn main_moves_once_to_where_origins_is_and_the_log_says_that_a_rule_began_it() {
    let world = World::switched_on("auto-pull-moves");
    let before = world.main();
    let after = world.others_push(&[("b.md", "two\n"), ("a.md", "changed\n")]);
    world.after_minutes(0);

    assert_eq!(world.main(), after);
    assert_eq!(world.git(&["status", "--porcelain", "--ignored"]), "");
    assert_eq!(
        fs::read_to_string(world.work.join("a.md")).unwrap(),
        "changed\n"
    );
    assert_eq!(world.git(&["rev-list", "--merges", "--count", "HEAD"]), "0");
    let time = serde_json::to_value(world.time()).unwrap();
    let brought = json!({ "kind": "brought", "at": time, "commits": 2, "askedAt": time });
    assert_eq!(world.state(), brought);
    let lines = world.move_lines();
    let [will, became] = &lines[..] else {
        panic!("{lines:?}");
    };
    assert_eq!(will["by"], "rule");
    assert_eq!(became["became"], "done");
    let says = &will["will"];
    assert_eq!(
        (&says["branch"], &says["before"], &says["after"]),
        (&json!("main"), &json!(before), &json!(after))
    );
    assert!(says["repository"].is_string() && !will.to_string().contains("work"));

    let moves = world.read().moves;
    assert_eq!(moves.len(), 1);
    assert_eq!(
        (
            moves[0].before.as_str(),
            moves[0].after.as_str(),
            moves[0].commits
        ),
        (before.as_str(), after.as_str(), 2)
    );
    assert_eq!(moves[0].title.as_deref(), Some("bring a.md"));

    world.after_minutes(10);
    assert_eq!(world.move_lines().len(), 2, "nothing more to bring in");
    world
        .pull
        .standings()
        .was_seen(world.open.to_str().unwrap());
    let time = serde_json::to_value(world.time()).unwrap();
    assert_eq!(world.state(), json!({ "kind": "current", "askedAt": time }));
}

#[test]
fn main_in_another_worktree_moves_there_and_the_open_folder_stays_as_it_is() {
    let mut world = World::new("auto-pull-elsewhere");
    let feat = world.dir.join("feat");
    world.git(&[
        "worktree",
        "add",
        "-q",
        "-b",
        "feat/x",
        feat.to_str().unwrap(),
    ]);
    world.opens(feat.clone());
    world.switch(true);
    // Its files would hold back a move that looked in the wrong folder.
    fs::write(feat.join("mine.md"), "mine\n").unwrap();
    let files = |folder: &Path| everything_in(folder).0;
    let before = (files(&feat), git_in(&feat, &["rev-parse", "feat/x"]));
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);

    assert_eq!(world.main(), after);
    assert_eq!(world.git(&["status", "--porcelain"]), "");
    assert_eq!(
        fs::read_to_string(world.work.join("a.md")).unwrap(),
        "changed\n"
    );
    assert_eq!(
        (files(&feat), git_in(&feat, &["rev-parse", "HEAD"])),
        before
    );
    let place = serde_json::to_value(world.read().place).unwrap();
    assert_eq!(place, json!({ "kind": "elsewhere", "folder": world.work }));
}

#[test]
fn main_in_no_folder_moves_by_its_name_alone_whatever_the_open_folder_holds() {
    let world = World::switched_on("auto-pull-nowhere");
    world.git(&["switch", "-q", "-c", "feat/x"]);
    fs::write(world.work.join("a.md"), "mine\n").unwrap();
    world.is_agent_there.store(true, Ordering::SeqCst);
    let (files, _) = everything_in(&world.work);
    let feat = world.git(&["rev-parse", "HEAD"]);
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);

    assert_eq!(world.main(), after);
    assert_eq!(everything_in(&world.work).0, files);
    assert_eq!(world.git(&["rev-parse", "HEAD"]), feat);
    assert_eq!(world.git(&["symbolic-ref", "HEAD"]), "refs/heads/feat/x");
    let place = serde_json::to_value(world.read().place).unwrap();
    assert_eq!(place, json!({ "kind": "nowhere" }));
}

#[test]
fn settings_that_never_move_a_branch_forward_make_no_merge_commit_of_it() {
    let world = World::switched_on("auto-pull-settings");
    for (key, value) in [
        ("merge.ff", "false"),
        ("merge.autoStash", "true"),
        ("pull.twohead", "ours"),
        ("branch.main.mergeOptions", "--no-ff --squash -s ours"),
    ] {
        world.git(&["config", key, value]);
    }
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    assert_eq!(
        (world.main(), world.state()["kind"].clone()),
        (after, json!("brought"))
    );
    assert_eq!(world.git(&["status", "--porcelain"]), "");
}

#[test]
fn main_in_two_worktrees_moves_in_neither_and_both_are_named() {
    let world = World::switched_on("auto-pull-twice");
    let second = world.dir.join("second");
    world.git(&[
        "worktree",
        "add",
        "-q",
        "-f",
        second.to_str().unwrap(),
        "main",
    ]);
    let before = world.main();
    world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    assert_eq!(world.main(), before);
    let state = world.state();
    assert_eq!(state["because"]["kind"], "open-twice", "{state}");
    assert_eq!(state["because"]["folders"].as_array().unwrap().len(), 2);
    assert_eq!(world.need_kinds(), ["stopped"]);
}

#[test]
fn a_repository_without_an_origin_or_a_main_that_follows_it_says_so() {
    let world = World::switched_on("auto-pull-cannot-act");
    world.git(&["branch", "--unset-upstream", "main"]);
    world.after_minutes(0);
    assert_eq!(world.state(), json!({ "kind": "no-branch" }));
    world.git(&["remote", "remove", "origin"]);
    world.after_minutes(1);
    assert_eq!(world.state(), json!({ "kind": "no-origin" }));
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
}

/// The disk has no room for the line: nothing moves, and once there is room the next minute does it.
#[test]
fn without_its_line_main_stays_where_it_is() {
    use confined_files::fault_points::{Fault, FaultRun};
    let world = World::switched_on("auto-pull-no-line");
    let before = world.main();
    let after = world.others_push(&[("a.md", "changed\n")]);
    let _taken = world.door.unended().unwrap();
    {
        let _full = FaultRun::under(&world.dir.join("app/acts.log"), 0, Fault::DiskFull);
        world.after_minutes(0);
    }
    assert_eq!(world.main(), before, "[I6] main moved without its line");
    let stopped = json!({ "kind": "stopped", "because": { "kind": "not-recorded" }, "commits": 1 });
    assert_eq!(world.state(), stopped);
    assert_eq!(world.need_kinds(), ["stopped"]);
    world.after_minutes(1);
    assert_eq!(world.main(), after);
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
}
