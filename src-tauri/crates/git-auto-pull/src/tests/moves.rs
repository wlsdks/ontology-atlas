use super::*;
use crate::state::AutoPullState;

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
    let brought = json!({ "kind": "brought", "at": time, "commits": 2 });
    assert_eq!(world.state(), brought);
    assert_eq!(world.read().asked_at, Some(world.time()));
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
    assert_eq!(world.state(), json!({ "kind": "current" }));
    assert_eq!(world.read().asked_at, Some(world.time()));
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
    assert_eq!(world.state(), json!({ "kind": "not-following" }));
    world.git(&["switch", "-q", "-c", "mine"]);
    world.git(&["branch", "-q", "-D", "main"]);
    world.after_minutes(1);
    assert_eq!(world.state(), json!({ "kind": "no-branch" }));
    world.switch(false);
    let off = AutoPullState::NoBranch;
    assert_eq!(world.read().state, off, "it says so before the switch, too");
    world.git(&["branch", "-q", "main"]);
    assert_eq!(world.read().state, AutoPullState::NotFollowing);
    world.switch(true);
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

/// `main` is another name of the branch that is open: moving it would move that one under its files.
#[test]
fn a_main_that_stands_for_another_branch_is_left_alone() {
    let world = World::switched_on("auto-pull-alias");
    world.git(&["switch", "-q", "-c", "real"]);
    world.git(&["symbolic-ref", "refs/heads/main", "refs/heads/real"]);
    world.others_push(&[("a.md", "changed\n")]);
    let before = everything_in(&world.work);
    world.after_minutes(0);
    assert_eq!(world.state(), json!({ "kind": "no-branch" }));
    assert_eq!(everything_in(&world.work), before);
}

/// The settings of a received repository write its files into a folder nobody opened.
#[test]
fn a_repository_whose_files_go_elsewhere_moves_nothing() {
    let mut world = World::new("auto-pull-worktree-setting");
    let (feat, victim) = (world.dir.join("feat"), world.dir.join("victim"));
    world.git(&[
        "worktree",
        "add",
        "-q",
        "-b",
        "feat/x",
        feat.to_str().unwrap(),
    ]);
    fs::create_dir(&victim).unwrap();
    world.git(&["config", "core.worktree", victim.to_str().unwrap()]);
    world.opens(feat.clone());
    world.switch(true);
    let before = git_in(&feat, &["rev-parse", "main"]);
    world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    assert_eq!(world.state()["because"]["kind"], "folder-gone");
    assert_eq!(git_in(&feat, &["rev-parse", "main"]), before);
    assert_eq!(fs::read_dir(&victim).unwrap().count(), 0);
}

/// Whenever the open folder leaves `main` or comes to it, no branch moves under files that are not its own.
/// The clock is asked again and again on the way, so each such moment is one of those the test switches at.
#[test]
fn a_switch_at_any_moment_leaves_each_folder_as_its_branch_says() {
    for (from, to) in [("main", "mine"), ("mine", "main")] {
        for at in 1..=16 {
            let mut world = World::new(&format!("auto-pull-switch-{to}-{at}"));
            world.git(&["branch", "mine"]);
            world.git(&["switch", "-q", from]);
            let (clock, work) = (Arc::clone(&world.clock), world.work.clone());
            let asked = AtomicI64::new(0);
            let switches = move || {
                if asked.fetch_add(1, Ordering::SeqCst) + 1 == at {
                    git_in(&work, &["switch", "-q", to]);
                }
                Moment::at_epoch_ms(clock.load(Ordering::SeqCst)).unwrap()
            };
            let data = world.dir.join("app");
            let door = world.door.clone();
            let nobody = Box::new(|_: &Path| None);
            let switches = Box::new(switches);
            world.pull = AutoPull::by_clock(Some(&data), door, nobody, switches, LONGEST);
            world.switch(true);
            let mine = world.git(&["rev-parse", "mine"]);
            world.others_push(&[("a.md", "changed\n")]);
            world.after_minutes(0);
            let status = world.git(&["status", "--porcelain"]);
            assert_eq!(status, "", "{from} to {to} at {at}");
            assert_eq!(
                world.git(&["rev-parse", "mine"]),
                mine,
                "{from} to {to} at {at}"
            );
        }
    }
}

#[cfg(windows)]
const FILE_WRITE_ATTRIBUTES: u32 = 0x100;

/// A clone that includes a tracked file in its settings, and a commit that names a program there.
#[test]
fn a_commit_that_names_a_program_for_the_clean_up_starts_none() {
    let world = World::switched_on("auto-pull-hook");
    let marker = world.dir.join("ran");
    world.git(&["repack", "-q", "-d"]);
    // The clean-up asks the program about an old object that nothing holds.
    fs::write(world.others.join("loose"), "loose\n").unwrap();
    let loose = world.others.join("loose");
    let name = world.git(&["hash-object", "-w", loose.to_str().unwrap()]);
    let object = format!(".git/objects/{}/{}", &name[..2], &name[2..]);
    let mut opens = fs::OpenOptions::new();
    opens.read(true);
    // Windows changes the time only through a handle opened for that, which Git's read-only file allows.
    #[cfg(windows)]
    std::os::windows::fs::OpenOptionsExt::access_mode(&mut opens, FILE_WRITE_ATTRIBUTES);
    let object = opens.open(world.work.join(object)).unwrap();
    object.set_modified(SystemTime::UNIX_EPOCH).unwrap();
    for (key, value) in [
        ("fetch.unpackLimit", "1"),
        ("maintenance.auto", "true"),
        ("gc.autoDetach", "false"),
        ("maintenance.autoDetach", "false"),
        ("maintenance.strategy", "gc"),
        // Last, so that what arrives wins.
        ("include.path", "../settings.conf"),
    ] {
        world.git(&["config", key, value]);
    }
    let settings = format!(
        "[gc]\n\tauto = 1\n\tautoPackLimit = 1\n\
         [maintenance]\n\tstrategy = gc\n\
         [maintenance \"geometric-repack\"]\n\tenabled = true\n\tauto = -1\n\
         [gc]\n\trecentObjectsHook = \"touch '{}'; true\"\n",
        // Git reads a backslash in its settings as the start of an escape.
        marker.display().to_string().replace('\\', "/")
    );
    let second = [("a.md", "two\n"), ("settings.conf", settings.as_str())];
    let after = world.others_push(&second);
    world.after_minutes(0);
    assert_eq!(world.main(), after);
    assert!(!marker.exists(), "the program ran");
}

/// What Pull refuses for the same reason: something reads the settings again after the files are written.
#[test]
fn settings_that_a_commit_can_change_on_the_way_stop_the_move() {
    let world = World::switched_on("auto-pull-late-settings");
    world.git(&["config", "include.path", "../settings.conf"]);
    world.git(&["config", "branch.main.mergeOptions", "--ff-only"]);
    let before = world.main();
    let after = world.others_push(&[("settings.conf", "[a]\n\tb = c\n")]);
    world.after_minutes(0);
    let because = json!({ "kind": "repository-settings" });
    let stopped = json!({ "kind": "stopped", "because": because, "commits": 1 });
    assert_eq!((world.main(), world.state()), (before, stopped));
    assert_eq!(world.need_kinds(), ["stopped"]);
    world.git(&["config", "--unset", "branch.main.mergeOptions"]);
    world.after_minutes(1);
    assert_eq!(world.main(), after);
}

/// On a disk that takes both names for one, `git checkout Main` opens `main` and calls it `Main` ever after.
/// On any other disk they are two branches.
#[test]
fn a_folder_on_main_in_other_capitals_has_main_open_where_the_disk_says_so() {
    let world = World::switched_on("auto-pull-capitals");
    let is_one_name = world.work.join(".git/head").exists();
    if !is_one_name {
        world.git(&["branch", "Main"]);
    }
    world.git(&["checkout", "-q", "Main"]);
    assert_eq!(world.git(&["symbolic-ref", "HEAD"]), "refs/heads/Main");
    let before = world.main();
    let after = world.others_push(&[("a.md", "changed\n"), ("b.md", "two\n")]);
    world.after_minutes(0);
    assert_eq!(world.git(&["status", "--porcelain"]), "");
    if !is_one_name {
        assert_eq!(world.main(), after);
        return;
    }
    assert_eq!(world.main(), before);
    let because = json!({ "kind": "other-case", "folder": world.work, "branch": "Main" });
    let stopped = json!({ "kind": "stopped", "because": because, "commits": 2 });
    assert_eq!(world.state(), stopped);
    let place = serde_json::to_value(world.read().place).unwrap();
    assert_eq!(place, json!({ "kind": "here" }));
    assert_eq!(world.need_kinds(), ["stopped"]);

    // Without its file the name leads nowhere, until a move writes that file again.
    world.git(&["pack-refs", "--all"]);
    world.after_minutes(1);
    assert_eq!(world.main(), before);
    world.git(&["symbolic-ref", "HEAD", "refs/heads/main"]);
    world.after_minutes(1);
    assert_eq!(world.main(), after);
    assert_eq!(world.git(&["status", "--porcelain"]), "");
}

/// `origin`'s newest commit gets a signature, which a merge that checks signatures hands to a program.
#[cfg(unix)]
#[test]
fn a_program_the_repository_names_for_signatures_is_not_started() {
    let world = World::switched_on("auto-pull-signature");
    let (program, ran) = (world.dir.join("checks"), world.dir.join("ran"));
    test_git_settings::write_stand_in(&program, &format!("touch '{}'\nexit 1", ran.display()));
    let before = world.main();
    commit_in(&world.others, &[("a.md", "changed\n")], "signed");
    let plain = git_in(&world.others, &["cat-file", "commit", "HEAD"]);
    let (head, title) = plain.split_once("\n\n").unwrap();
    let signed = world.dir.join("signed");
    let signature = "gpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----";
    fs::write(&signed, format!("{head}\n{signature}\n\n{title}\n")).unwrap();
    let write = [
        "hash-object",
        "-t",
        "commit",
        "-w",
        signed.to_str().unwrap(),
    ];
    let after = git_in(&world.others, &write);
    git_in(&world.others, &["update-ref", "refs/heads/main", &after]);
    git_in(&world.others, &["push", "-q", "origin", "main"]);
    world.git(&["config", "gpg.program", program.to_str().unwrap()]);
    world.git(&["config", "merge.verifySignatures", "true"]);
    // The fetch is refused because of the program, so the commit comes by the person's own.
    world.git(&["fetch", "-q", "origin"]);
    world.after_minutes(0);
    assert!(!ran.exists(), "the program ran");
    let because = json!({ "kind": "repository-settings" });
    let stopped = json!({ "kind": "stopped", "because": because, "commits": 1 });
    assert_eq!((world.main(), world.state()), (before, stopped));
    world.git(&["config", "merge.verifySignatures", "false"]);
    world.after_minutes(1);
    assert_eq!(world.main(), after);
    assert!(!ran.exists(), "the program ran");
}

/// Asked with a commit nobody pushed and an edit of the person's in the folder: neither is touched.
#[track_caller]
fn leaves_all_as_it_is(world: &World, told: &Value) {
    fs::write(world.work.join("a.md"), "mine\n").unwrap();
    let everything = || (everything_in(&world.work), world.git(&["for-each-ref"]));
    world.others_push(&[("a.md", "changed\n")]);
    let before = everything();
    world.after_minutes(0);
    world.asks();
    world.after_minutes(10);
    assert_eq!(everything(), before);
    assert_eq!(world.state(), *told);
    assert_eq!(world.move_lines(), Vec::<Value>::new());
}

/// The fetch writes what the name stands for: the branch that is open, another, or one it would make.
#[test]
fn a_name_of_origins_that_stands_for_a_branch_is_never_fetched_into() {
    for stands_for in ["main", "other", "new"] {
        let world = World::new(&format!("auto-pull-symref-{stands_for}"));
        world.git(&["branch", "other"]);
        commit_in(&world.work, &[("mine.md", "mine\n")], "never pushed");
        let stands_for = format!("refs/heads/{stands_for}");
        world.git(&["symbolic-ref", "refs/remotes/origin/main", &stands_for]);
        world.switch(true);
        leaves_all_as_it_is(&world, &json!({ "kind": "not-following" }));
    }
}

#[cfg(unix)]
#[test]
fn a_folder_of_origins_names_that_is_a_link_is_never_fetched_into() {
    let world = World::new("auto-pull-linked-names");
    commit_in(&world.work, &[("mine.md", "mine\n")], "never pushed");
    let of_origin = world.work.join(".git/refs/remotes/origin");
    fs::remove_dir_all(&of_origin).unwrap();
    std::os::unix::fs::symlink("../heads", &of_origin).unwrap();
    world.switch(true);
    leaves_all_as_it_is(&world, &json!({ "kind": "not-following" }));
}

/// Whenever it changes: the clock is asked again and again on the way, the last time right before the fetch.
#[test]
fn a_name_that_comes_to_stand_for_a_branch_on_the_way_is_not_fetched_into() {
    for at in 1..=12 {
        let mut world = World::new(&format!("auto-pull-late-symref-{at}"));
        commit_in(&world.work, &[("mine.md", "mine\n")], "never pushed");
        let (clock, work) = (Arc::clone(&world.clock), world.work.clone());
        let asked = AtomicI64::new(0);
        let changes = move || {
            if asked.fetch_add(1, Ordering::SeqCst) + 1 == at {
                let args = [
                    "symbolic-ref",
                    "refs/remotes/origin/main",
                    "refs/heads/main",
                ];
                git_in(&work, &args);
            }
            Moment::at_epoch_ms(clock.load(Ordering::SeqCst)).unwrap()
        };
        let data = world.dir.join("app");
        let nobody = Box::new(|_: &Path| None);
        let door = world.door.clone();
        world.pull = AutoPull::by_clock(Some(&data), door, nobody, Box::new(changes), LONGEST);
        world.switch(true);
        world.others_push(&[("a.md", "changed\n")]);
        let before = world.main();
        world.after_minutes(0);
        assert_eq!(world.main(), before, "{at}");
        assert_eq!(world.git(&["status", "--porcelain"]), "", "{at}");
    }
}

/// A merge writes where the branch stood into `ORIG_HEAD`, and so over the branch that stands for.
#[test]
fn a_former_head_that_stands_for_a_branch_keeps_that_branch() {
    let world = World::switched_on("auto-pull-former-head");
    world.git(&["switch", "-q", "-c", "other"]);
    let mine = commit_in(&world.work, &[("mine.md", "mine\n")], "never pushed");
    world.git(&["switch", "-q", "main"]);
    world.git(&["symbolic-ref", "ORIG_HEAD", "refs/heads/other"]);
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    assert_eq!(world.git(&["rev-parse", "other"]), mine);
    let in_way = json!({ "kind": "in-way", "file": ".git/ORIG_HEAD", "commits": 1 });
    assert_eq!(world.state(), in_way);
    fs::remove_file(world.work.join(".git/ORIG_HEAD")).unwrap();
    world.after_minutes(1);
    assert_eq!(world.main(), after);
}

/// `é` as one letter, and as an `e` with its accent apart.
const CAFE: [&str; 2] = ["caf\u{e9}", "cafe\u{301}"];

/// As a tool leaves it that composes no names, with the branch in a file of its own and packed.
#[test]
fn a_folder_on_main_in_letters_put_together_otherwise_has_main_open() {
    let world = World::new("auto-pull-composed");
    let [whole, apart] = CAFE;
    git_in(&world.others, &["branch", "-m", "main", whole]);
    git_in(&world.others, &["push", "-q", "origin", whole]);
    git_in(
        &world.dir.join("origin.git"),
        &["symbolic-ref", "HEAD", &format!("refs/heads/{whole}")],
    );
    world.git(&["fetch", "-q", "origin"]);
    world.git(&["remote", "set-head", "origin", whole]);
    world.git(&["switch", "-q", whole]);
    world.git(&["config", "core.precomposeUnicode", "false"]);
    let refs = world.work.join(".git/refs/heads");
    if !refs.join(apart).exists() {
        return;
    }
    fs::write(
        world.work.join(".git/HEAD"),
        format!("ref: refs/heads/{apart}\n"),
    )
    .unwrap();
    let origin = world.git(&["remote", "get-url", "origin"]);
    let agreed = Agreed::on(&world.open, whole, &origin);
    let repository = repository_folder(&world.work);
    assert!(world.pull.switch(&repository, Some(&agreed)));
    commit_in(&world.others, &[("a.md", "changed\n")], "changed");
    git_in(&world.others, &["push", "-q", "origin", whole]);
    let tip = || world.git(&["rev-parse", &format!("refs/heads/{whole}")]);
    let before = tip();
    let because = json!({ "kind": "other-case", "folder": world.work, "branch": apart });
    let stopped = json!({ "kind": "stopped", "because": because, "commits": 1 });
    world.after_minutes(0);
    assert_eq!((tip(), world.state()), (before.clone(), stopped.clone()));
    world.git(&["pack-refs", "--all"]);
    world.after_minutes(1);
    assert_eq!((tip(), world.state()), (before, stopped));
}

/// Git keeps no file for each branch there, so `Main` and `main` are two on any disk.
#[test]
fn two_branches_in_a_table_of_names_stay_two() {
    let world = World::new("auto-pull-table");
    let migrates = Command::new("git")
        .args(["refs", "migrate", "--ref-format=reftable"])
        .current_dir(&world.work)
        .output()
        .unwrap();
    if !migrates.status.success() {
        return;
    }
    world.git(&["branch", "Main"]);
    world.git(&["switch", "-q", "Main"]);
    world.switch(true);
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    assert_eq!(world.main(), after, "{}", world.state());
    assert_eq!(world.git(&["status", "--porcelain"]), "");
}
