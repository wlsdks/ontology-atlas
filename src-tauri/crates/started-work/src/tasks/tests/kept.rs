//! What a later run of Atlas knows of the tasks of an earlier one.

use super::*;

impl Desk {
    /// Atlas is closed and opened again: its terminals end, and only the disk is left.
    pub(super) fn open_again(&mut self) {
        self.open_again_with(SETTINGS);
    }

    fn open_again_with(&mut self, settings: Settings) {
        self.work.stop();
        self.work.host.end_all();
        let home = self.at("home");
        let host = Terminals::for_account("tester", &home, Path::new("/bin/zsh"));
        self.work = StartedWork::new(settings, host);
        self.work.keep_in(&home.join("data"));
    }

    fn kept(&self) -> String {
        fs::read_to_string(self.at("home/data/started-work.json")).unwrap_or_default()
    }

    /// The one line as an earlier run would have left it, with `change` made to it.
    fn change_line(&self, change: impl Fn(&mut serde_json::Map<String, serde_json::Value>)) {
        let mut kept: serde_json::Value = serde_json::from_str(&self.kept()).unwrap();
        change(kept["tasks"][0].as_object_mut().unwrap());
        fs::write(self.at("home/data/started-work.json"), kept.to_string()).unwrap();
    }

    #[track_caller]
    fn only_row(&self) -> StartedTask {
        let mut rows = self.work.list().unwrap();
        assert_eq!(rows.len(), 1, "{rows:?}");
        rows.remove(0)
    }
}

#[test]
fn after_a_restart_one_press_goes_on_with_the_same_conversation() {
    let mut desk = Desk::new();
    let task = desk.started("안녕! 결제 화면을 고쳐 줘. API_KEY=hunter2 는 비밀");
    desk.wait_for_begin(task.id);
    desk.open_again();

    let back = desk.only_row();
    assert_eq!(back.title, "결제 화면을 고쳐 줘");
    assert_eq!((back.session, back.commit), (task.session, task.commit));
    assert_eq!(
        (&back.folder, &back.branch, back.started_at, &back.phase),
        (&task.folder, &task.branch, task.started_at, &Phase::Ready)
    );
    assert!(back.can_continue && !back.holds_message && back.terminals.is_empty());

    desk.work.continue_task(back.id, SIZE).unwrap();
    until(|| desk.calls().len() == 2, || format!("{:?}", desk.calls()));
    assert_eq!(desk.calls(), ["begin", "resume"]);
    let calls = desk.said("calls").unwrap();
    assert!(
        calls.ends_with(&format!("resume {}\n", task.session)),
        "{calls}"
    );
    assert_ne!(desk.row(back.id).conversation, ConversationState::NotFound);
}

#[test]
fn a_line_holds_what_was_allowed_and_nothing_more() {
    let desk = Desk::new();
    let task = desk.started("deploy with API_KEY=hunter2 now. The second sentence\nThe third");
    let kept: serde_json::Value = serde_json::from_str(&desk.kept()).unwrap();
    let line = kept["tasks"][0].as_object().unwrap();
    assert_eq!(line["what"], "deploy with API_KEY=•••• now");
    let mut names: Vec<&str> = line.keys().map(String::as_str).collect();
    names.sort_unstable();
    let allowed = [
        "branch",
        "conversation",
        "folder",
        "repository",
        "startedAt",
        "tool",
        "what",
    ];
    assert_eq!(names, allowed);

    desk.work.rename(task.id, "  release\nday ").unwrap();
    assert_eq!(desk.row(task.id).name.as_deref(), Some("release day"));
    assert!(desk.kept().contains("\"name\": \"release day\""));
    desk.work.rename(task.id, " ").unwrap();
    assert!(!desk.kept().contains("\"name\""));
}

#[test]
fn a_line_goes_with_the_row_and_with_the_folder() {
    let mut desk = Desk::new();
    let (kept, off, gone) = (
        desk.started("one"),
        desk.started("two"),
        desk.started("three"),
    );
    for task in [&off, &gone] {
        desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    }
    desk.work.take_off(off.id).unwrap();
    git(
        &desk.at("shop"),
        &["worktree", "remove", gone.folder.to_str().unwrap()],
    );
    desk.open_again();
    assert_eq!(desk.only_row().branch, kept.branch);
    assert!(!desk.kept().contains("two") && !desk.kept().contains("three"));
}

#[test]
fn tasks_of_a_repository_nobody_can_ask_now_stay_and_a_new_start_loses_none() {
    let mut desk = Desk::new();
    desk.repository("away");
    let away = desk.start_in(&desk.at("away"), "one");
    fs::rename(desk.at("away"), desk.at("unplugged")).unwrap();
    desk.open_again();
    desk.started("two");
    let rows = desk.work.list().unwrap();
    let branches: Vec<&str> = rows.iter().map(|row| row.branch.as_str()).collect();
    assert_eq!(branches, ["one", "two"]);
    assert!(desk.work.continue_task(rows[0].id, SIZE).is_err());
    fs::rename(desk.at("unplugged"), desk.at("away")).unwrap();
    desk.work.continue_task(rows[0].id, SIZE).unwrap();
    assert_eq!(desk.row(rows[0].id).session, away.session);

    desk.open_again_with(Settings {
        is_granted: |_| false,
        ..SETTINGS
    });
    let row = desk.work.list().unwrap().remove(0);
    let refused = desk.work.continue_task(row.id, SIZE);
    assert_eq!(refused, Err(Refusal::NotGranted));
}

#[test]
fn a_start_atlas_died_in_is_named_by_the_next_run_with_what_it_left() {
    let mut desk = Desk::new();
    let shop = desk.at("shop");
    desk.started("kept");
    let whole = desk.kept();
    let mut kept: serde_json::Value = serde_json::from_str(&whole).unwrap();
    let line = kept["tasks"][0].as_object_mut().unwrap();
    line.remove("conversation");
    line.insert("branch".into(), "half".into());
    line.insert(
        "folder".into(),
        desk.at("shop-worktrees/half").to_str().into(),
    );
    let cut_off = kept.to_string();

    desk.open_again();
    fs::write(desk.at("home/data/started-work.json"), &cut_off).unwrap();
    assert_eq!(desk.work.list().unwrap(), []);

    git(&shop, &["branch", "half"]);
    desk.open_again();
    fs::write(desk.at("home/data/started-work.json"), &cut_off).unwrap();
    let Phase::Failed { left, .. } = desk.only_row().phase else {
        panic!("Git made no folder")
    };
    assert_eq!((left.branch.as_deref(), left.folder), (Some("half"), None));

    git(
        &shop,
        &["worktree", "add", "-q", "../shop-worktrees/half", "half"],
    );
    desk.open_again();
    fs::write(desk.at("home/data/started-work.json"), &cut_off).unwrap();
    let row = desk.only_row();
    assert_eq!((row.phase, row.can_continue), (Phase::Ready, true));
}

#[test]
fn the_line_is_there_before_git_makes_anything() {
    let desk = Desk::new();
    desk.hook(&desk.waits());
    let start = desk.start_as_far_as_began("slow");
    let kept: serde_json::Value = serde_json::from_str(&desk.kept()).unwrap();
    assert_eq!(kept["tasks"][0]["branch"], "slow");
    assert_eq!(kept["tasks"][0].get("conversation"), None);
    fs::write(desk.at("go"), "").unwrap();
    start.join().unwrap();
    assert!(desk.kept().contains("conversation"));
}

#[test]
fn a_newer_list_of_started_work_is_kept_as_it_is() {
    let mut desk = Desk::new();
    let file = desk.at("home/data/started-work.json");
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    let newer = r#"{"format":2,"tasks":"other"}"#;
    fs::write(&file, newer).unwrap();
    desk.open_again_with(Settings {
        is_not_kept: |_| {},
        ..SETTINGS
    });
    desk.started("one");
    assert_eq!(desk.kept(), newer);
}

#[test]
fn a_damaged_list_is_set_aside_and_a_new_one_begins() {
    let mut desk = Desk::new();
    let file = desk.at("home/data/started-work.json");
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(&file, "half a li").unwrap();
    desk.open_again();
    desk.started("two");
    assert!(desk.kept().contains("two"));
}

#[test]
fn no_secret_of_the_message_is_in_the_branch_the_folder_or_the_line() {
    let desk = Desk::new();
    let task = desk.started("use API_KEY=hunter2 now");
    let told = format!("{} {} {}", task.branch, task.folder.display(), desk.kept());
    assert!(!told.contains("hunter2"), "{told}");
}

#[test]
fn a_worktree_that_was_moved_or_cannot_be_listed_keeps_its_task() {
    let mut desk = Desk::new();
    let shop = desk.at("shop");
    let task = desk.started("moved");
    desk.wait_for_begin(task.id);
    desk.open_again();
    let elsewhere = desk.at("elsewhere");
    let paths = [&task.folder, &elsewhere].map(|path| path.to_str().unwrap());
    git(&shop, &["worktree", "move", paths[0], paths[1]]);
    let row = desk.only_row();
    assert_eq!((&row.folder, row.session), (&elsewhere, task.session));
    desk.work.continue_task(row.id, SIZE).unwrap();
    until(|| desk.calls().len() == 2, || format!("{:?}", desk.calls()));
    assert_eq!(desk.calls(), ["begin", "resume"]);

    let records = shop.join(".git/worktrees");
    let set = |mode| fs::set_permissions(&records, fs::Permissions::from_mode(mode)).unwrap();
    desk.open_again();
    set(0o000);
    let rows = desk.work.list();
    set(0o755);
    assert_eq!(rows.unwrap().len(), 1);
    assert!(desk.kept().contains(&task.session.to_string()));
}

#[test]
fn a_branch_checked_out_in_the_main_checkout_brings_no_agent_there() {
    let mut desk = Desk::new();
    let task = desk.started("mine");
    desk.open_again();
    let folder = task.folder.to_str().unwrap();
    git(&desk.at("shop"), &["worktree", "remove", folder]);
    git(&desk.at("shop"), &["checkout", "-q", "mine"]);
    assert_eq!(desk.work.list().unwrap(), []);
}

#[test]
fn a_start_cut_off_before_its_agent_says_so_until_one_is_opened() {
    let mut desk = Desk::new();
    desk.hook(&desk.waits());
    let start = desk.start_as_far_as_began("cut short");
    desk.work.stop();
    start.join().unwrap();
    desk.open_again();
    let row = desk.only_row();
    assert_eq!(row.phase, Phase::Ready);
    assert_eq!(row.conversation, ConversationState::NeverBegan);

    // While its repository cannot be asked, nothing is made of the line.
    fs::rename(desk.at("shop"), desk.at("unplugged")).unwrap();
    desk.open_again();
    let row = desk.only_row();
    assert_eq!(row.conversation, ConversationState::NeverBegan);
    assert!(!desk.kept().contains("conversation"));
    fs::rename(desk.at("unplugged"), desk.at("shop")).unwrap();

    desk.work.continue_task(row.id, SIZE).unwrap();
    until(
        || desk.calls() == ["begin"],
        || format!("{:?}", desk.calls()),
    );
    let row = desk.only_row();
    assert_eq!(row.conversation, ConversationState::Usual);
    assert!(desk.kept().contains(&row.session.to_string()));
}

#[test]
fn a_half_written_checkout_gets_no_agent() {
    let mut desk = Desk::new();
    let task = desk.started("half");
    let folder = task.folder.to_str().unwrap();
    git(
        &desk.at("shop"),
        &["worktree", "lock", "--reason", "initializing", folder],
    );
    desk.change_line(|line| drop(line.remove("conversation")));
    let cut_off = desk.kept();
    fs::rename(desk.at("shop"), desk.at("unplugged")).unwrap();
    desk.open_again();
    fs::write(desk.at("home/data/started-work.json"), cut_off).unwrap();
    let row = desk.only_row();
    fs::rename(desk.at("unplugged"), desk.at("shop")).unwrap();
    let refused = desk.work.continue_task(row.id, SIZE);
    assert_eq!(refused, Err(Refusal::FolderGone));
}

#[test]
fn a_task_outlives_the_worktree_it_was_started_from() {
    let mut desk = Desk::new();
    let (shop, linked) = (desk.at("shop"), desk.at("linked"));
    git(&shop, &["worktree", "add", "-q", "../linked"]);
    let task = desk.start_in(&linked, "outlives");
    assert_eq!(task.repository, linked);
    desk.wait_for_begin(task.id);
    git(&shop, &["worktree", "remove", "../linked"]);
    desk.open_again();
    let row = desk.only_row();
    desk.work.continue_task(row.id, SIZE).unwrap();
}

#[test]
fn a_repository_that_is_not_there_is_told_from_one_not_granted() {
    let mut desk = Desk::new();
    desk.started("away");
    fs::rename(desk.at("shop"), desk.at("unplugged")).unwrap();
    desk.open_again_with(Settings {
        is_granted: Path::exists,
        ..SETTINGS
    });
    let row = desk.only_row();
    let refused = desk.work.continue_task(row.id, SIZE);
    assert_eq!(refused, Err(Refusal::NoRepository));
}

#[test]
fn a_conversation_that_never_began_gets_a_second_one_after_a_restart_too() {
    let mut desk = Desk::new();
    let task = desk.started("stuck");
    desk.wait_for_begin(task.id);
    fs::write(desk.at(&format!("home/said/refused-{}", task.session)), "").unwrap();
    desk.open_again();
    let row = desk.only_row();
    desk.work.continue_task(row.id, SIZE).unwrap();
    desk.wait_for_agent(row.id, Agent::Ended { status: 1 });
    desk.work.end(&Turns::of_the_app(), row.id).unwrap();
    desk.work.continue_task(row.id, SIZE).unwrap();
    until(
        || desk.row(row.id).session != task.session,
        || format!("{:?}", desk.calls()),
    );
    let second = desk.only_row().session;
    desk.wait_for_begin(row.id);

    desk.open_again();
    let row = desk.only_row();
    assert_eq!(row.session, second);
    desk.work.continue_task(row.id, SIZE).unwrap();
    until(
        || {
            desk.said("calls")
                .unwrap()
                .ends_with(&format!("resume {second}\n"))
        },
        || desk.said("calls").unwrap(),
    );
}

#[test]
fn a_change_the_disk_refuses_is_refused_and_leaves_the_task_as_it_was() {
    let mut desk = Desk::new();
    desk.open_again_with(Settings {
        is_not_kept: |_| {},
        ..SETTINGS
    });
    let task = desk.started("stays");
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    desk.work.list().unwrap();
    let data = desk.at("home/data");
    let set = |mode| fs::set_permissions(&data, fs::Permissions::from_mode(mode)).unwrap();
    set(0o500);
    let refused = (
        desk.work.rename(task.id, "another"),
        desk.work.take_off(task.id),
    );
    set(0o700);
    assert_eq!(refused, (Err(Refusal::NotSaved), Err(Refusal::NotSaved)));
    assert_eq!(desk.only_row().name, None);
    desk.work.take_off(task.id).unwrap();
    assert!(!desk.kept().contains("stays"));
}
