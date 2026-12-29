use super::*;

/// `holds` keeps `main` where it is, byte for byte, and `ends` lets it move a minute later without
/// another fetch.
#[track_caller]
fn waits(label: &str, told: &Value, holds: impl FnOnce(&World), ends: impl FnOnce(&World)) {
    let world = World::switched_on(label);
    let origins = world.others_push(&[("a.md", "changed\n"), (".env", "KEY=theirs\n")]);
    holds(&world);
    let before = everything_in(&world.work);
    world.after_minutes(0);
    assert_eq!(world.state(), *told);
    assert_eq!(everything_in(&world.work), before, "{label}");
    assert_eq!(world.move_lines(), Vec::<Value>::new());

    ends(&world);
    let asked = world
        .pull
        .standings()
        .of(&repository_folder(&world.work))
        .tried_at;
    world.after_minutes(1);
    let tried = world
        .pull
        .standings()
        .of(&repository_folder(&world.work))
        .tried_at;
    assert_eq!(tried, asked, "origin was asked again");
    let tip = world.main();
    let has_it = ["merge-base", "--is-ancestor", &origins, &tip];
    world.git(&has_it);
    assert_ne!(world.state()["kind"], told["kind"]);
}

fn write(world: &World, name: &str, text: &str) {
    fs::write(world.work.join(name), text).unwrap();
}

#[test]
fn an_unfinished_merge_holds_it_back() {
    waits(
        "auto-pull-merge",
        &json!({ "kind": "unfinished", "act": "merge", "commits": 2 }),
        |world| {
            world.git(&["switch", "-q", "-c", "side"]);
            commit_in(&world.work, &[("side.md", "x\n")], "side");
            world.git(&["switch", "-q", "main"]);
            world.git(&["merge", "-q", "--no-ff", "--no-commit", "side"]);
        },
        |world| drop(world.git(&["merge", "--abort"])),
    );
}

/// Git lists that worktree without a branch until the rebase ends.
#[test]
fn a_rebase_of_main_in_another_worktree_holds_it_back() {
    waits(
        "auto-pull-rebase",
        &json!({ "kind": "unfinished", "act": "rebase", "commits": 2 }),
        |world| {
            world.git(&["switch", "-q", "-c", "side"]);
            let second = world.dir.join("second");
            world.git(&["worktree", "add", "-q", second.to_str().unwrap(), "main"]);
            let rebase = [
                "-c",
                "sequence.editor=echo break >",
                "rebase",
                "-q",
                "-i",
                "--root",
            ];
            git_in(&second, &rebase);
        },
        |world| drop(git_in(&world.dir.join("second"), &["rebase", "--abort"])),
    );
}

#[test]
fn a_commit_of_its_own_holds_it_back() {
    waits(
        "auto-pull-unsent",
        &json!({ "kind": "unsent", "own": 1, "commits": 2 }),
        |world| drop(commit_in(&world.work, &[("mine.md", "x\n")], "mine")),
        |world| drop(world.git(&["reset", "-q", "--hard", "HEAD~1"])),
    );
}

#[test]
fn a_changed_a_staged_and_a_new_file_hold_it_back() {
    waits(
        "auto-pull-files",
        &json!({ "kind": "files", "files": 3, "commits": 2 }),
        |world| {
            write(world, "a.md", "mine\n");
            write(world, "staged.md", "mine\n");
            world.git(&["add", "staged.md"]);
            write(world, "new.md", "mine\n");
        },
        |world| drop(world.git(&["stash", "-q", "--include-untracked"])),
    );
}

#[test]
fn an_ignored_file_that_a_commit_brings_holds_it_back() {
    waits(
        "auto-pull-in-way",
        &json!({ "kind": "in-way", "file": ".env", "commits": 2 }),
        |world| write(world, ".env", "KEY=mine\n"),
        |world| fs::remove_file(world.work.join(".env")).unwrap(),
    );
}

#[test]
fn claude_code_at_work_holds_it_back() {
    waits(
        "auto-pull-agent",
        &json!({ "kind": "agent", "commits": 2 }),
        |world| world.is_agent_there.store(true, Ordering::SeqCst),
        |world| world.is_agent_there.store(false, Ordering::SeqCst),
    );
}

#[test]
fn a_head_that_moved_a_moment_ago_and_a_locked_index_hold_it_back() {
    waits(
        "auto-pull-quiet",
        &json!({ "kind": "moment", "commits": 2 }),
        |world| world.set_clock(SystemTime::now() + Duration::from_secs(65)),
        |_| {},
    );
    waits(
        "auto-pull-locked",
        &json!({ "kind": "moment", "commits": 2 }),
        |world| fs::write(world.work.join(".git/index.lock"), "").unwrap(),
        |world| fs::remove_file(world.work.join(".git/index.lock")).unwrap(),
    );
}

/// The look asks for agents after it read the files, so what is saved as it asks came after that look: at
/// the second of three before the line, at the third right before Git runs.
#[test]
fn a_file_saved_between_the_looks_is_not_written_over() {
    for saved_at in [2, 3] {
        let mut world = World::new(&format!("auto-pull-saved-{saved_at}"));
        let (looks, file) = (AtomicI64::new(0), world.work.join("a.md"));
        world.has_agent(Box::new(move |_| {
            if looks.fetch_add(1, Ordering::SeqCst) + 1 == saved_at {
                fs::write(&file, "saved just now\n").unwrap();
            }
            false
        }));
        world.switch(true);
        let before = world.main();
        world.others_push(&[("a.md", "changed\n")]);
        world.after_minutes(0);
        assert_eq!(world.main(), before);
        let text = fs::read_to_string(world.work.join("a.md")).unwrap();
        assert_eq!(text, "saved just now\n");
        assert_eq!(world.git(&["status", "--porcelain"]), " M a.md");
        assert_eq!(
            world.state(),
            json!({ "kind": "files", "files": 1, "commits": 1 })
        );

        world.git(&["restore", "a.md"]);
        world.after_minutes(1);
        assert_eq!(world.state()["kind"], "brought");
    }
}
