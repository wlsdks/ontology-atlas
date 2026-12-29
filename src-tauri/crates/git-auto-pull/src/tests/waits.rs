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

/// Another Git took the index at `minutes` before now, by the clock of the test.
fn locks(world: &World, minutes: i64) {
    let lock = world.work.join(".git").join("index.lock");
    fs::write(&lock, "").unwrap();
    let at = world.time().epoch_ms() - minutes * MINUTE;
    date(&lock, Moment::at_epoch_ms(at).unwrap());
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

/// Its end writes `Main`, which is `main` on a disk that takes both names for one.
#[test]
fn a_rebase_of_main_in_other_capitals_holds_it_back() {
    let world = World::switched_on("auto-pull-rebase-capitals");
    if !world.work.join(".git/head").exists() {
        return;
    }
    world.git(&["checkout", "-q", "Main"]);
    let breaks = "sequence.editor=echo break >";
    world.git(&["-c", breaks, "rebase", "-q", "-i", "--root"]);
    let before = world.main();
    world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    let unfinished = json!({ "kind": "unfinished", "act": "rebase", "commits": 1 });
    assert_eq!((world.main(), world.state()), (before, unfinished));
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
        &json!({ "kind": "agent", "isWaiting": false, "commits": 2 }),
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
        |world| locks(world, 0),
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
        world.agent_in(Box::new(move |_| {
            if looks.fetch_add(1, Ordering::SeqCst) + 1 == saved_at {
                fs::write(&file, "saved just now\n").unwrap();
            }
            None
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

/// Beside changed files too: neither a stash nor a commit works past it.
#[test]
fn a_lock_of_ten_minutes_is_named_and_never_taken_away() {
    let world = World::switched_on("auto-pull-left-lock");
    let after = world.others_push(&[("a.md", "changed\n")]);
    write(&world, "new.md", "mine\n");
    locks(&world, 9);
    world.after_minutes(0);
    assert_eq!(world.state()["kind"], "files");
    world.after_minutes(1);
    let lock = world.work.join(".git").join("index.lock");
    let because = json!({ "kind": "lock-left", "file": lock });
    let stopped = json!({ "kind": "stopped", "because": because, "commits": 1 });
    assert_eq!(world.state(), stopped);
    assert_eq!(world.need_kinds(), ["stopped"]);
    assert!(lock.exists());
    fs::remove_file(&lock).unwrap();
    fs::remove_file(world.work.join("new.md")).unwrap();
    world.after_minutes(1);
    assert_eq!(world.main(), after);
}

/// The new commit of a submodule leaves its folder where it was: that is no work of the person's.
#[test]
fn a_submodule_on_another_commit_holds_nothing_back_and_an_edit_in_it_does() {
    let world = World::new("auto-pull-submodule");
    let by_file = ["-c", "protocol.file.allow=always"];
    let part = world.dir.join("part");
    test_git_settings::repository(&part, &test_git_settings::TESTER);
    commit_in(&part, &[("p.md", "one\n")], "part");
    let add = ["submodule", "add", "-q", part.to_str().unwrap(), "part"];
    git_in(&world.others, &[&by_file[..], &add].concat());
    git_in(&world.others, &["commit", "-qm", "with a part"]);
    git_in(&world.others, &["push", "-q", "origin", "main"]);
    world.git(&["pull", "-q", "origin", "main"]);
    let update = ["submodule", "update", "-q", "--init"];
    world.git(&[&by_file[..], &update].concat());
    world.switch(true);

    let inner = world.others.join("part");
    test_git_settings::set(&inner, &test_git_settings::TESTER);
    commit_in(&inner, &[("p.md", "two\n")], "part again");
    git_in(&world.others, &["commit", "-qam", "newer part"]);
    world.others_push(&[]);
    world.after_minutes(0);
    assert_eq!(world.git(&["status", "--porcelain"]), " M part");
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(10);
    assert_eq!(world.main(), after, "{}", world.state());

    fs::write(world.work.join("part/p.md"), "mine\n").unwrap();
    world.others_push(&[("a.md", "again\n")]);
    world.after_minutes(10);
    let files = json!({ "kind": "files", "files": 1, "commits": 1 });
    assert_eq!((world.main(), world.state()), (after, files));
}
