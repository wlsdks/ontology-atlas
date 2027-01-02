//! A work after a restart: what is kept of it, and what is said of a folder that changed meanwhile.

use serde_json::{Value, json};

use super::*;
use crate::answers::{EarlierRun, LostLine, WhyLost};

fn line_of(desk: &Desk, session: Uuid) -> Value {
    let text = fs::read(desk.at(&format!("home/kept/{session}.json"))).unwrap();
    serde_json::from_slice(&text).unwrap()
}

#[track_caller]
fn only(desk: &Desk) -> StartedTask {
    let mut all = desk.work.list().unwrap();
    assert_eq!(all.len(), 1, "{all:?}");
    all.pop().unwrap()
}

/// A work whose agent began, and which a restart then found stopped.
fn stopped(desk: &mut Desk, message: &str) -> StartedTask {
    let task = desk.started(message);
    desk.wait_for_begin(task.id);
    desk.restart();
    let row = only(desk);
    assert_eq!((row.id, row.session), (task.id, task.session));
    row
}

#[test]
fn a_line_without_an_id_or_with_that_of_another_work_goes_by_its_conversation() {
    let mut desk = Desk::new();
    let tasks = ["one", "two"].map(|message| desk.started(message));
    for task in &tasks {
        desk.wait_for_begin(task.id);
    }
    let [one, two] = tasks;
    let file = desk.at(&format!("home/kept/{}.json", two.session));
    for id in [None, Some(one.id)] {
        let mut line = line_of(&desk, two.session);
        line.as_object_mut().unwrap().remove("id");
        if let Some(id) = id {
            line["id"] = json!(id);
        }
        fs::write(&file, line.to_string()).unwrap();
        desk.restart();
        let rows = desk.work.list().unwrap();
        let id_of = |session| rows.iter().find(|row| row.session == session).unwrap().id;
        let ids = [id_of(one.session), id_of(two.session)];
        assert_ne!(ids[0], ids[1]);
        if id.is_none() {
            assert_eq!(ids, [one.id, two.session]);
        }
    }
}

fn place(desk: &Desk) -> Place {
    only(desk).place.unwrap()
}

#[test]
fn the_kept_line_holds_the_approved_fields_and_nothing_else_of_the_message() {
    let desk = Desk::new();
    let message = format!(
        "안녕하세요, {TOKEN} 를 써서 로그인을 고쳐 줘. Then deploy to the bank.\nNever tell Bob."
    );
    let task = desk.started(&message);
    let name = format!("  Login\n round 2 {TOKEN}");
    desk.work.rename(task.id, &name).unwrap();
    assert_eq!(
        line_of(&desk, task.session),
        json!({
            "agentOpen": true,
            "id": task.id,
            "format": 1,
            "repository": desk.at("shop"),
            "worktree": task.folder,
            "branch": "를-써서-로그인을-고쳐-줘",
            "work": "•••• 를 써서 로그인을 고쳐 줘",
            "name": "Login round 2 ••••",
            "tool": "claude",
            "conversations": [task.session],
            "startedAt": task.started_at,
            "madeBranch": true,
        })
    );
    let long = desk.started(&"long words ".repeat(20));
    let work = line_of(&desk, long.session)["work"].clone();
    assert_eq!(work.as_str().unwrap().chars().count(), 80);
    // A name the person typed for Git is Git's as it is.
    let ask = Ask {
        branch: Some(TOKEN.into()),
        ..desk.ask("typed")
    };
    let StartAnswer::Started { task: typed } = desk.work.start(&Turns::of_the_app(), &ask) else {
        panic!()
    };
    assert_eq!(line_of(&desk, typed.session)["branch"], TOKEN);
    let file = fs::metadata(desk.at(&format!("home/kept/{}.json", task.session))).unwrap();
    assert_eq!(file.permissions().mode() & 0o777, 0o600);
    assert_eq!(git(&desk.at("shop"), &["status", "--porcelain"]), "");
    let long = "x".repeat(81);
    let why = Refusal::TooLong {
        most: 80,
        count: 81,
    };
    assert_eq!(desk.work.rename(task.id, &long), Err(why));
}

#[test]
fn after_a_restart_continue_goes_on_with_the_conversation_and_sends_nothing() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login. Then the rest");
    assert_eq!((row.phase, row.place), (Phase::Ready, Some(Place::There)));
    let commit = git(&row.folder, &["rev-parse", "HEAD"]);
    assert_eq!(
        (row.title.as_str(), row.commit),
        ("fix login", Some(commit))
    );
    assert_eq!(row.from_earlier_run, Some(EarlierRun::AgentOpened));
    assert!(row.terminals.is_empty() && row.can_continue && row.is_kept);
    assert!(!row.holds_message && row.unsent.is_none());

    fs::remove_file(desk.at(&format!("home/said/message-{}", row.session))).unwrap();
    fs::remove_file(desk.at("home/said/calls")).unwrap();
    desk.work.continue_with(row.id, "", SIZE).unwrap();
    until(|| !desk.calls().is_empty(), || "it goes on".into());
    assert_eq!(
        desk.said("calls").unwrap(),
        format!("resume {}\n", row.session)
    );
    assert_eq!(desk.message_of(row.id), None);
    assert_eq!(
        desk.work.continue_with(row.id, "", SIZE),
        Err(Refusal::AgentRuns)
    );
}

#[test]
fn a_message_to_go_on_with_goes_into_the_conversation_and_never_into_a_new_one() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let next = || desk.said(&format!("next-{}", row.session));
    let out_of_reach = desk.at(&format!("home/said/refused-{}", row.session));
    fs::write(&out_of_reach, "").unwrap();
    fs::remove_file(desk.at("home/said/calls")).unwrap();
    desk.work
        .continue_with(row.id, "and the tests", SIZE)
        .unwrap();
    desk.wait_for_agent(row.id, Agent::Ended { status: 1 });
    let refused = format!("resume {}\n", row.session);
    assert_eq!(desk.said("calls").unwrap(), refused, "nothing begins anew");
    assert_eq!(next(), None);

    fs::remove_file(&out_of_reach).unwrap();
    let message = "and\0 the tests; $(id)";
    desk.work.continue_with(row.id, message, SIZE).unwrap();
    until(|| next().is_some(), || "it goes on".into());
    assert_eq!(next().unwrap(), "and the tests; $(id)");
    assert_eq!(desk.row(row.id).session, row.session);
}

#[test]
fn no_words_to_go_on_with_are_as_continue_alone_and_too_many_open_nothing() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let long = "x".repeat(LONGEST_MESSAGE + 1);
    let refused = desk.work.continue_with(row.id, &long, SIZE);
    assert!(
        matches!(refused, Err(Refusal::TooLong { .. })),
        "{refused:?}"
    );
    fs::remove_file(desk.at("home/said/calls")).unwrap();
    desk.work.continue_with(row.id, " \n", SIZE).unwrap();
    until(|| !desk.calls().is_empty(), || "it goes on".into());
    assert_eq!(
        desk.said("calls").unwrap(),
        format!("resume {}\n", row.session)
    );
    assert_eq!(desk.said(&format!("next-{}", row.session)), None);
}

/// The message was never sent, and nobody can offer it any more.
#[test]
fn a_work_whose_agent_never_began_comes_back_without_its_message() {
    let mut desk = Desk::new();
    desk.hook(&format!("rm '{}'", desk.at("home/bin/claude").display()));
    let task = desk.started("no agent here");
    desk.wait_for_agent(task.id, Agent::NotFound);
    desk.restart();
    desk.write_program("home/bin/claude", STAND_IN);
    let row = only(&desk);
    assert!(!row.holds_message && row.unsent.is_none());
    desk.work.continue_with(row.id, "", SIZE).unwrap();
    desk.wait_for_begin(row.id);
    assert_eq!(desk.message_of(row.id), None);
}

#[test]
fn both_conversations_come_back_and_the_first_is_still_tried_first() {
    let mut desk = Desk::new();
    let task = desk.started("the message");
    desk.wait_for_begin(task.id);
    let out_of_reach = desk.at(&format!("home/said/refused-{}", task.session));
    fs::write(&out_of_reach, "").unwrap();
    desk.restart();
    let id = only(&desk).id;
    desk.work.continue_with(id, "", SIZE).unwrap();
    desk.wait_for_agent(id, Agent::Ended { status: 1 });
    desk.work.continue_with(id, "", SIZE).unwrap();
    until(
        || desk.row(id).session != task.session,
        || "the spare".into(),
    );
    desk.wait_for_begin(id);
    let spare = desk.row(id).session;
    let kept = line_of(&desk, task.session);
    assert_eq!(kept["conversations"], json!([task.session, spare]));

    fs::remove_file(&out_of_reach).unwrap();
    desk.work.settings.have_begun = |_, asked| asked.to_vec();
    desk.restart();
    desk.work.continue_with(only(&desk).id, "", SIZE).unwrap();
    let row = only(&desk);
    let other = row.other_conversation.unwrap();
    assert_eq!(row.session, task.session);
    assert_eq!((other.session, other.has_begun), (spare, true));
}

#[test]
fn a_work_taken_off_the_list_leaves_no_line_and_keeps_its_folder() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    desk.work.take_off(row.id).unwrap();
    assert_eq!(desk.kept(), Vec::<PathBuf>::new());
    desk.restart();
    assert_eq!(desk.work.list().unwrap(), []);
    assert!(row.folder.join("note.md").is_file());
}

#[test]
fn a_start_that_failed_and_was_told_leaves_no_line() {
    let desk = Desk::new();
    desk.filter("exit 1");
    git(&desk.at("shop"), &["config", "filter.own.required", "true"]);
    let (task, ..) = failed(desk.start("fix login"));
    assert!(!task.is_kept);
    assert_eq!(task.place, None);
    assert_eq!(desk.kept(), Vec::<PathBuf>::new());
}

/// Atlas is killed while Git writes the files: only what it wrote before is there.
#[test]
fn a_start_cut_short_by_a_crash_is_listed_by_the_next_run() {
    let mut desk = Desk::new();
    desk.filter(&desk.waits());
    let start = desk.start_as_far_as_began("fix login");
    let next = desk.another_atlas();
    let crashed = std::mem::replace(&mut desk.work, next);
    let row = only(&desk);
    assert_eq!(row.place, Some(Place::Unfinished));
    assert_eq!(row.from_earlier_run, Some(EarlierRun::NoAgentOpened));
    assert_eq!(line_of(&desk, row.session)["conversations"], json!([]));
    assert_eq!(row.branch, "fix-login");
    assert!(!row.can_continue);
    let why = Refusal::FolderUnfinished;
    assert_eq!(desk.work.continue_with(row.id, "", SIZE), Err(why));
    fs::write(desk.at("go"), "").unwrap();
    drop(start.join().unwrap());
    crashed.host.end_all();
}

#[test]
fn a_removed_folder_is_said_to_be_gone_with_what_is_left_of_it() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let shop = desk.at("shop");
    fs::remove_dir_all(&row.folder).unwrap();
    let gone = |branch_is_there| Place::Gone { branch_is_there };
    assert_eq!(place(&desk), gone(true));
    assert!(!only(&desk).can_continue);
    for refused in [
        desk.work.continue_with(row.id, "", SIZE),
        desk.work.open_terminal(row.id, SIZE),
    ] {
        assert_eq!(refused, Err(Refusal::FolderGone));
    }
    assert!(only(&desk).is_kept, "Git still lists it");

    git(&shop, &["worktree", "prune"]);
    git(&shop, &["branch", "-qD", &row.branch]);
    assert_eq!(
        desk.work.continue_with(row.id, "", SIZE),
        Err(Refusal::FolderGone)
    );
    let row = only(&desk);
    assert_eq!((row.place, row.is_kept), (Some(gone(false)), false));
    assert_eq!(desk.kept(), Vec::<PathBuf>::new());
    desk.restart();
    assert_eq!(desk.work.list().unwrap(), []);
}

/// One press of the person removes the worktree with Git itself, and Atlas runs on.
#[test]
fn a_folder_git_removed_is_noticed_by_the_next_list() {
    let desk = Desk::new();
    let task = desk.started("fix login");
    desk.wait_for_begin(task.id);
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    assert_eq!(place(&desk), Place::There);
    let folder = task.folder.to_str().unwrap();
    git(&desk.at("shop"), &["worktree", "remove", "--force", folder]);
    let branch_is_there = true;
    assert_eq!(place(&desk), Place::Gone { branch_is_there });
    assert_eq!(desk.kept(), Vec::<PathBuf>::new());
}

#[test]
fn a_moved_folder_is_found_in_gits_own_list_and_a_branch_taken_up_in_the_project_is_none() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let shop = desk.at("shop");
    let to = desk.at("elsewhere");
    let (from, new) = (row.folder.to_str().unwrap(), to.to_str().unwrap());
    git(&shop, &["worktree", "move", from, new]);
    assert_eq!(place(&desk), Place::Moved { to: to.clone() });
    assert!(only(&desk).is_kept);
    assert_eq!(
        desk.work.continue_with(row.id, "", SIZE),
        Err(Refusal::FolderMoved { to: to.clone() })
    );

    git(&shop, &["worktree", "remove", "--force", new]);
    git(&shop, &["checkout", "-q", &row.branch]);
    desk.restart();
    let branch_is_there = true;
    assert_eq!(place(&desk), Place::Gone { branch_is_there });
}

#[test]
fn another_checkout_or_a_plain_folder_in_its_place_is_never_worked_in() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let plant: [&dyn Fn(); 2] = [&|| desk.repository("shop-worktrees/fix-login"), &|| {
        fs::create_dir(&row.folder).unwrap();
    }];
    for put_there in plant {
        fs::remove_dir_all(&row.folder).unwrap();
        put_there();
        assert_eq!(place(&desk), Place::NotItsCheckout);
        for refused in [
            desk.work.continue_with(row.id, "", SIZE),
            desk.work.open_terminal(row.id, SIZE),
        ] {
            assert_eq!(refused, Err(Refusal::FolderReplaced));
        }
    }
    assert_eq!(desk.running(), 0);
}

/// Its commits are gone, and the files and the conversation are not.
#[test]
fn a_removed_branch_stops_no_work_whose_folder_stands() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let reference = format!("refs/heads/{}", row.branch);
    git(&desk.at("shop"), &["update-ref", "-d", &reference]);
    assert_eq!(place(&desk), Place::There);
    desk.work.continue_with(row.id, "", SIZE).unwrap();
}

#[test]
fn a_repository_that_is_not_there_costs_no_line_and_comes_back() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    fs::rename(desk.at("shop"), desk.at("moved")).unwrap();
    assert_eq!(place(&desk), Place::RepositoryNotFound);
    assert_eq!(
        desk.work.continue_with(row.id, "", SIZE),
        Err(Refusal::NoRepository)
    );
    desk.restart();
    assert_eq!(place(&desk), Place::RepositoryNotFound);
    assert!(only(&desk).is_kept);
    fs::rename(desk.at("moved"), desk.at("shop")).unwrap();
    assert_eq!(place(&desk), Place::There);

    desk.work.settings.is_granted = |_| false;
    assert_eq!(place(&desk), Place::NotGranted);
    assert!(only(&desk).is_kept);
}

/// The person's project is itself a worktree, which goes once its own work is merged.
#[test]
fn a_work_outlives_the_worktree_it_was_started_from() {
    let mut desk = Desk::new();
    let shop = desk.at("shop");
    let first = desk.at("first");
    git(
        &shop,
        &["worktree", "add", "-qb", "first", first.to_str().unwrap()],
    );
    let task = desk.start_in(&first, "fix login");
    desk.wait_for_begin(task.id);
    git(
        &shop,
        &["worktree", "remove", "--force", first.to_str().unwrap()],
    );
    desk.restart();
    assert_eq!(place(&desk), Place::There);
    desk.work.continue_with(only(&desk).id, "", SIZE).unwrap();
}

#[test]
fn a_damaged_line_costs_its_own_work_alone_and_can_be_taken_off() {
    let mut desk = Desk::new();
    let task = desk.started("one");
    let good = desk.started("two");
    desk.wait_for_begin(good.id);
    let file = desk.at(&format!("home/kept/{}.json", task.session));
    let whole = fs::read_to_string(&file).unwrap();
    let another = whole.replace(&task.session.to_string(), &good.session.to_string());
    for damage in ["", &whole[..40], &another, "{\"format\":1}"] {
        fs::write(&file, damage).unwrap();
        desk.restart();
        assert_eq!(only(&desk).session, good.session);
        let id = Some(task.session);
        let why = WhyLost::Damaged;
        assert_eq!(desk.work.lost().unwrap(), [LostLine { id, why }]);
        assert_eq!(fs::read_to_string(&file).unwrap(), damage);
    }
    desk.work.take_off(task.session).unwrap();
    assert_eq!(desk.work.lost().unwrap(), []);
    assert_eq!(desk.kept().len(), 1);
}

#[test]
fn a_newer_kept_line_is_kept_as_it_is() {
    let mut desk = Desk::new();
    let task = desk.started("one");
    desk.wait_for_begin(task.id);
    let file = desk.at(&format!("home/kept/{}.json", task.session));
    let newer = "{\"format\":4,\"tool\":\"another\"}";
    fs::write(&file, newer).unwrap();
    desk.restart();
    assert_eq!(desk.work.list().unwrap(), []);
    let why = WhyLost::WrittenByNewerAtlas;
    let id = Some(task.session);
    assert_eq!(desk.work.lost().unwrap(), [LostLine { id, why }]);
    let refused = desk.work.take_off(task.session);
    assert!(matches!(refused, Err(Refusal::LineStays { .. })));
    assert_eq!(fs::read_to_string(&file).unwrap(), newer);
}

/// A later build adds a field without a new format, and an older one never knew the name.
#[test]
fn a_field_of_another_build_neither_hides_a_work_nor_is_lost() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let file = desk.at(&format!("home/kept/{}.json", row.session));
    let mut line = line_of(&desk, row.session);
    line["reviewer"] = json!("work");
    assert_eq!(line.get("name"), None);
    fs::write(&file, line.to_string()).unwrap();
    desk.restart();
    desk.work.rename(only(&desk).id, "Login").unwrap();
    line["name"] = json!("Login");
    assert_eq!(line_of(&desk, row.session), line);
}

#[test]
fn two_atlases_lose_no_line_of_each_other() {
    let desk = Desk::new();
    let other = desk.another_atlas();
    let task = desk.started("one");
    let starts: Vec<_> = (0..6)
        .map(|number| {
            let work = [&desk.work, &other][number % 2].clone();
            let ask = desk.ask(&format!("work {number}"));
            thread::spawn(move || {
                matches!(
                    work.start(&Turns::of_the_app(), &ask),
                    StartAnswer::Started { .. }
                )
            })
        })
        .collect();
    let begun = starts.into_iter().map(|start| start.join().unwrap());
    let begun = begun.filter(|has_begun| *has_begun).count();
    // The same work, changed by both: a conversation one of them began stays.
    let file = desk.at(&format!("home/kept/{}.json", task.session));
    let theirs = Uuid::new_v4();
    let mut line = line_of(&desk, task.session);
    line["conversations"] = json!([task.session, theirs]);
    fs::write(&file, line.to_string()).unwrap();
    desk.work.rename(task.id, "ours").unwrap();
    line["name"] = json!("ours");
    assert_eq!(line_of(&desk, task.session), line);
    assert_eq!(desk.kept().len(), begun + 1);
    other.host.end_all();
}

#[test]
fn a_line_that_cannot_be_written_stops_no_start_and_is_said() {
    let mut desk = Desk::new();
    fs::write(desk.at("home/kept"), "a file where the folder goes").unwrap();
    let task = desk.started("fix login");
    assert!(!task.is_kept);
    desk.wait_for_begin(task.id);
    fs::remove_file(desk.at("home/kept")).unwrap();
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    assert!(desk.row(task.id).is_kept, "the next press keeps it");
    desk.restart();
    assert_eq!(only(&desk).session, task.session);
}

/// Git answers well and leaves out a worktree whose entry it cannot read.
#[test]
fn a_line_outlives_a_list_that_git_could_not_read_whole() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let entries = desk.at("shop/.git/worktrees");
    let gitdir = entries.join("fix-login/gitdir");
    let good = fs::read(&gitdir).unwrap();
    let away = desk.at("away");
    for is_locked in [false, true] {
        let allow = |mode| {
            let mode = if is_locked { mode } else { 0o755 };
            fs::set_permissions(&entries, fs::Permissions::from_mode(mode)).unwrap();
        };
        for is_away in [false, true] {
            if is_away {
                fs::rename(&row.folder, &away).unwrap();
            }
            if !is_locked {
                fs::write(&gitdir, "").unwrap();
            }
            allow(0o000);
            desk.restart();
            assert_eq!(place(&desk), Place::Unknown);
            let refused = desk.work.continue_with(row.id, "", SIZE);
            assert_eq!(refused, Err(Refusal::FolderUnknown));
            assert!(only(&desk).is_kept);
            allow(0o755);
            fs::write(&gitdir, &good).unwrap();
            if is_away {
                fs::rename(&away, &row.folder).unwrap();
            }
            desk.restart();
            assert_eq!(place(&desk), Place::There);
        }
    }
}

#[test]
fn another_clone_in_the_projects_place_costs_no_line() {
    let mut desk = Desk::new();
    stopped(&mut desk, "fix login");
    let (shop, away) = (desk.at("shop"), desk.at("away"));
    fs::rename(&shop, &away).unwrap();
    git(&desk.root, &["clone", "-q", away.to_str().unwrap(), "shop"]);
    desk.restart();
    assert_eq!(place(&desk), Place::NotItsCheckout);
    assert!(only(&desk).is_kept);
    fs::remove_dir_all(&shop).unwrap();
    fs::rename(&away, &shop).unwrap();
    desk.restart();
    assert_eq!(place(&desk), Place::There);
}

/// Nothing of it names the work any more, and Git holds an entry that may be its own.
#[test]
fn a_folder_moved_without_its_branch_is_never_said_to_be_gone() {
    for switch in [
        &["checkout", "-q", "--detach"][..],
        &["checkout", "-qb", "other"],
    ] {
        let mut desk = Desk::new();
        let row = stopped(&mut desk, "fix login");
        git(&row.folder, switch);
        let (from, to) = (row.folder.to_str().unwrap(), desk.at("elsewhere"));
        let shop = desk.at("shop");
        git(&shop, &["worktree", "move", from, to.to_str().unwrap()]);
        assert_eq!(place(&desk), Place::Unknown);
        assert!(only(&desk).is_kept);
        // Another work of the same repository says nothing of this one.
        let other = desk.started("fix login 2");
        git(
            &shop,
            &["worktree", "remove", "--force", to.to_str().unwrap()],
        );
        desk.restart();
        let all = desk.work.list().unwrap();
        let row = all.iter().find(|one| one.id == row.id).unwrap();
        assert!(matches!(row.place, Some(Place::Gone { .. })) && !row.is_kept);
        assert!(
            all.iter()
                .any(|one| one.session == other.session && one.is_kept)
        );
    }
}

#[test]
fn no_git_runs_for_a_repository_that_is_not_granted() {
    let mut desk = Desk::new();
    let shop = desk.at("shop");
    let first = desk.at("first");
    git(
        &shop,
        &["worktree", "add", "-qb", "first", first.to_str().unwrap()],
    );
    let task = desk.start_in(&first, "fix login");
    desk.wait_for_begin(task.id);
    git(
        &shop,
        &["worktree", "remove", "--force", first.to_str().unwrap()],
    );
    desk.work.settings.is_granted = |_| false;
    desk.work.settings.environment = || panic!("Git is asked");
    desk.restart();
    assert_eq!(place(&desk), Place::NotGranted);
    let refused = desk.work.open_terminal(only(&desk).id, SIZE);
    assert_eq!(refused, Err(Refusal::NotGranted));
}

#[test]
fn a_removed_folder_below_a_name_git_composes_another_way_is_gone_and_did_not_move() {
    let mut desk = Desk::new();
    let apart = "\u{1112}\u{1161}\u{11ab}";
    fs::create_dir(desk.at(apart)).unwrap();
    desk.repository(&format!("{apart}/shop"));
    let task = desk.start_in(&desk.at(&format!("{apart}/shop")), "고쳐 줘");
    desk.wait_for_begin(task.id);
    let kept = line_of(&desk, task.session)["worktree"].clone();
    assert_eq!(kept, json!(task.folder), "Git's own spelling");
    // As a crash leaves it, before Git had spelled the folder.
    let mut line = line_of(&desk, task.session);
    let apart = confined_files::decomposed_name(task.folder.to_str().unwrap());
    assert_ne!(line["worktree"], json!(apart));
    line["worktree"] = json!(apart);
    let file = desk.at(&format!("home/kept/{}.json", task.session));
    fs::write(file, line.to_string()).unwrap();
    fs::remove_dir_all(&task.folder).unwrap();
    desk.restart();
    let branch_is_there = true;
    assert_eq!(place(&desk), Place::Gone { branch_is_there });
}

#[test]
fn a_line_changed_by_hand_leads_nowhere_but_to_gits_own_folder_and_fits_the_row() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let detour = desk.at("link");
    std::os::unix::fs::symlink(&row.folder, &detour).unwrap();
    let mut line = line_of(&desk, row.session);
    line["worktree"] = json!(detour);
    line["work"] = json!("x\n".repeat(50_000));
    line["name"] = json!("n".repeat(9_000));
    let file = desk.at(&format!("home/kept/{}.json", row.session));
    fs::write(file, line.to_string()).unwrap();
    desk.restart();
    let found = only(&desk);
    assert_eq!(
        (found.place, found.folder),
        (Some(Place::There), row.folder.clone())
    );
    assert_eq!(found.title, "x ".repeat(40).trim_end());
    assert_eq!(found.name.unwrap().chars().count(), 80);
    assert_eq!(line_of(&desk, row.session)["worktree"], json!(row.folder));
}

#[test]
fn a_work_taken_off_leaves_no_copy_of_its_words() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix the bank login");
    let name = format!("{}.json", row.session);
    let file = desk.at("home/kept").join(&name);
    let whole = fs::read_to_string(&file).unwrap();
    fs::write(&file, &whole[..whole.len() - 1]).unwrap();
    fs::set_permissions(&file, fs::Permissions::from_mode(0o644)).unwrap();
    desk.work.rename(row.id, "Login").unwrap();
    let cut_short = confined_files::next_atomic_temporary_name(&name);
    fs::write(desk.at("home/kept").join(cut_short), &whole).unwrap();
    assert_eq!(
        desk.kept().len(),
        3,
        "the line, the damaged copy and the temporary"
    );
    for path in desk.kept() {
        let name = path.file_name().unwrap().to_string_lossy();
        let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert!(mode == 0o600 || name.starts_with('.'), "{name} {mode:o}");
    }
    desk.work.take_off(row.id).unwrap();
    assert_eq!(desk.kept(), Vec::<PathBuf>::new());
}

/// The row waits ten seconds for a change of mind, and Atlas may end within them in any way.
#[test]
fn a_work_set_aside_is_not_listed_after_a_restart_and_one_put_back_is_as_it_was() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let file = desk.at(&format!("home/kept/{}.json", row.session));
    let mut line = line_of(&desk, row.session);
    line["later"] = json!("work");
    fs::write(&file, line.to_string()).unwrap();

    desk.work.set_aside(row.id).unwrap();
    assert!(!file.exists() && !only(&desk).is_kept);
    desk.work.put_back(row.id).unwrap();
    assert!(only(&desk).is_kept);
    assert_eq!(
        line_of(&desk, row.session),
        line,
        "a later build's field too"
    );

    desk.work.set_aside(row.id).unwrap();
    desk.work.set_aside(row.id).unwrap();
    desk.work.put_back(row.id).unwrap();
    assert_eq!(line_of(&desk, row.session), line, "pressed twice");

    desk.work.set_aside(row.id).unwrap();
    desk.restart();
    assert_eq!(desk.work.list().unwrap(), []);
}

#[test]
fn a_work_another_atlas_took_off_is_no_longer_said_to_be_kept() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let other = desk.another_atlas();
    other.list().unwrap();
    assert!(only(&desk).is_kept);
    other.take_off(row.id).unwrap();
    assert!(!only(&desk).is_kept);
    assert_eq!(
        desk.kept(),
        Vec::<PathBuf>::new(),
        "and is not written again"
    );
}

#[test]
fn a_work_whose_folder_is_gone_says_nothing_of_another_from_the_same_lost_worktree() {
    let mut desk = Desk::new();
    let (shop, first) = (desk.at("shop"), desk.at("first"));
    let first_name = first.to_str().unwrap();
    git(&shop, &["worktree", "add", "-qb", "first", first_name]);
    let one = desk.start_in(&first, "one thing");
    desk.wait_for_begin(one.id);
    let two = desk.start_in(&first, "two things");
    desk.wait_for_begin(two.id);
    for gone in [&first, &one.folder] {
        let gone = gone.to_str().unwrap();
        git(&shop, &["worktree", "remove", "--force", gone]);
    }
    desk.restart();
    let all = desk.work.list().unwrap();
    let of = |session| all.iter().find(|row| row.session == session).unwrap();
    assert_eq!(of(one.session).place, Some(Place::RepositoryNotFound));
    assert_eq!(of(two.session).place, Some(Place::There));
}

#[test]
fn a_removed_worktree_is_gone_beside_a_stray_file_and_a_longer_number() {
    let mut desk = Desk::new();
    let start = |branch: &str| {
        let ask = Ask {
            branch: Some(branch.into()),
            ..desk.ask(branch)
        };
        let StartAnswer::Started { task } = desk.work.start(&Turns::of_the_app(), &ask) else {
            panic!()
        };
        desk.wait_for_begin(task.id);
        task
    };
    let (short, long) = (start("issue-12"), start("issue-123"));
    let shop = desk.at("shop");
    fs::write(shop.join(".git/worktrees/.DS_Store"), "x").unwrap();
    let folder = short.folder.to_str().unwrap();
    git(&shop, &["worktree", "remove", "--force", folder]);
    desk.restart();
    let all = desk.work.list().unwrap();
    let places: Vec<_> = all
        .iter()
        .map(|row| (row.session, row.place.clone()))
        .collect();
    let branch_is_there = true;
    let gone = Some(Place::Gone { branch_is_there });
    assert_eq!(
        places,
        [(short.session, gone), (long.session, Some(Place::There))]
    );
    assert_eq!(desk.kept().len(), 1);
}

/// The entry keeps its number when the folder moves on.
#[test]
fn a_moved_folder_whose_entry_got_a_number_is_not_said_to_be_gone() {
    let mut desk = Desk::new();
    let shop = desk.at("shop");
    let namesake = desk.at("elsewhere/fix-login");
    let namesake = namesake.to_str().unwrap();
    git(&shop, &["worktree", "add", "-qb", "namesake", namesake]);
    let row = stopped(&mut desk, "fix login");
    assert!(shop.join(".git/worktrees/fix-login1").is_dir());
    git(&row.folder, &["checkout", "-q", "--detach"]);
    let (from, to) = (row.folder.to_str().unwrap(), desk.at("moved"));
    git(&shop, &["worktree", "remove", "--force", namesake]);
    git(&shop, &["worktree", "move", from, to.to_str().unwrap()]);
    assert_eq!(place(&desk), Place::Unknown);
    assert!(only(&desk).is_kept);
}

#[test]
fn a_line_is_said_to_be_kept_again_once_its_folder_can_be_read() {
    let mut desk = Desk::new();
    stopped(&mut desk, "fix login");
    let allow = |mode| {
        let mode = fs::Permissions::from_mode(mode);
        fs::set_permissions(desk.at("home/kept"), mode).unwrap();
    };
    allow(0o000);
    assert!(!only(&desk).is_kept);
    allow(0o755);
    assert!(only(&desk).is_kept);
}

#[test]
fn a_work_outlives_the_worktree_of_a_submodule_it_was_started_from() {
    let mut desk = Desk::new();
    desk.repository("outer");
    let (outer, sub) = (desk.at("outer"), desk.at("outer/sub"));
    let shop = desk.at("shop");
    let add = ["submodule", "--quiet", "add", shop.to_str().unwrap(), "sub"];
    git(&outer, &add);
    git(&outer, &["commit", "-qm", "sub"]);
    let first = desk.at("first");
    let first_name = first.to_str().unwrap();
    git(&sub, &["worktree", "add", "-qb", "first", first_name]);
    fs::create_dir_all(outer.join(".git/info")).unwrap();
    fs::write(outer.join(".git/info/exclude"), "sub-worktrees\n").unwrap();
    let task = desk.start_in(&first, "fix login");
    desk.wait_for_begin(task.id);
    git(&sub, &["worktree", "remove", "--force", first_name]);
    desk.restart();
    assert_eq!(place(&desk), Place::There);
}

#[test]
fn a_start_cut_off_before_its_agent_says_so_until_one_is_opened() {
    let mut desk = Desk::new();
    desk.hook(&desk.waits());
    let start = desk.start_as_far_as_began("cut short");
    desk.work.stop();
    start.join().unwrap();
    desk.restart();
    let row = only(&desk);
    assert_eq!(row.place, Some(Place::There));
    assert_eq!(row.from_earlier_run, Some(EarlierRun::NoAgentOpened));
    assert!(row.can_continue && desk.calls().is_empty());

    desk.work.continue_with(row.id, "", SIZE).unwrap();
    desk.wait_for_begin(row.id);
    assert_eq!(desk.calls(), ["begin"], "nothing was there to resume");
    let row = only(&desk);
    assert_eq!(row.from_earlier_run, Some(EarlierRun::AgentOpened));
    assert!(!row.conversation_not_found);
    let kept = &line_of(&desk, row.session)["conversations"];
    assert_eq!(kept, &json!([row.session]));
}

#[test]
fn a_name_the_disk_refuses_is_refused_and_the_old_one_stays() {
    let desk = Desk::new();
    let task = desk.started("fix login");
    desk.work.rename(task.id, "old").unwrap();
    let kept = desk.at("home/kept");
    let set = |mode| fs::set_permissions(&kept, fs::Permissions::from_mode(mode)).unwrap();
    set(0o500);
    let refused = desk.work.rename(task.id, "new");
    set(0o700);
    assert_eq!(refused, Err(Refusal::NotSaved));
    let row = desk.row(task.id);
    assert_eq!((row.name.as_deref(), row.is_kept), (Some("old"), true));
    assert_eq!(line_of(&desk, task.session)["name"], "old");
}

#[test]
fn the_main_checkout_is_never_a_works_folder() {
    let mut desk = Desk::new();
    let row = stopped(&mut desk, "fix login");
    let mut line = line_of(&desk, row.session);
    line["worktree"] = json!(desk.at("shop"));
    let file = desk.at(&format!("home/kept/{}.json", row.session));
    fs::write(file, line.to_string()).unwrap();
    desk.restart();
    assert_eq!(place(&desk), Place::NotItsCheckout);
    let refused = desk.work.continue_with(row.id, "", SIZE);
    assert_eq!(refused, Err(Refusal::FolderReplaced));
}

#[test]
fn a_work_has_one_name_before_and_after_a_restart() {
    let mut desk = Desk::new();
    let message = "The total is wrong. Fix it, then add a test.\nThe coupon comes first.";
    let task = desk.started(message);
    assert_eq!(task.title, "The total is wrong");
    desk.restart();
    let titles: Vec<String> = desk
        .work
        .list()
        .unwrap()
        .into_iter()
        .map(|task| task.title)
        .collect();
    assert_eq!(titles, ["The total is wrong"]);
}
