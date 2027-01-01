//! Starts on a branch that is there, and starts with no agent.

use super::*;
use crate::answers::{EarlierRun, Place};

fn on(reference: &str) -> ForThisTask {
    ForThisTask {
        goes_on_with: Some(serde_json::from_value(serde_json::json!(reference)).unwrap()),
        ..ForThisTask::default()
    }
}

fn terminal_only(own: ForThisTask) -> ForThisTask {
    ForThisTask {
        opens: Opens::Shell,
        ..own
    }
}

impl Desk {
    fn start_so(&self, message: &str, own: ForThisTask) -> StartAnswer {
        let ask = Ask {
            own,
            ..self.ask(message)
        };
        self.work.start(&Turns::of_the_app(), &ask)
    }

    #[track_caller]
    fn started_so(&self, message: &str, own: ForThisTask) -> StartedTask {
        match self.start_so(message, own) {
            StartAnswer::Started { task } => task,
            other => panic!("{other:?}"),
        }
    }

    #[track_caller]
    fn refused(&self, own: ForThisTask) -> Refusal {
        let shown = self.preview_so(&own);
        let StartAnswer::Refused { why } = self.start_so("go on", own) else {
            panic!("it started")
        };
        assert_eq!(shown, Preview::Refused { why: why.clone() });
        why
    }

    fn preview_so(&self, own: &ForThisTask) -> Preview {
        self.work
            .preview(&self.at("shop"), "go on", None, own, ReportAsked::No)
    }

    /// `name` with a commit of its own, checked out nowhere.
    fn branch_with_work(&self, name: &str) -> String {
        let shop = self.at("shop");
        git(&shop, &["checkout", "-q", "-b", name]);
        git(&shop, &["commit", "-q", "--allow-empty", "-m", "its work"]);
        git(&shop, &["checkout", "-q", "main"]);
        git(&shop, &["rev-parse", name])
    }

    /// `name` on origin alone, as a fetch leaves it.
    fn branch_on_origin(&self, name: &str) -> String {
        let shop = self.at("shop");
        let commit = self.branch_with_work(name);
        let remote = format!("refs/remotes/origin/{name}");
        git(&shop, &["update-ref", &remote, &commit]);
        git(&shop, &["branch", "-q", "-D", name]);
        let fetch = "+refs/heads/*:refs/remotes/origin/*";
        git(&shop, &["config", "remote.origin.url", "nowhere"]);
        git(&shop, &["config", "remote.origin.fetch", fetch]);
        commit
    }
}

/// The worktree it ran in, where that is on a branch.
fn on_its_branch(found: Result<WhereItRan, Refusal>) -> Result<LinkedWorktree, Refusal> {
    found.map(|place| match place {
        WhereItRan::Worktree(worktree) => worktree,
        other => panic!("it is on a branch: {other:?}"),
    })
}

#[test]
fn a_branch_that_is_there_gets_a_worktree_and_stays_as_it_was() {
    let desk = Desk::new();
    let commit = desk.branch_with_work("fix/login");
    let Preview::Would {
        branch,
        folder,
        from,
        makes,
        uncommitted,
        problem,
        ..
    } = desk.preview_so(&on("refs/heads/fix/login"))
    else {
        panic!("it can start")
    };
    assert_eq!((branch.as_str(), makes), ("fix/login", Makes::Worktree));
    assert_eq!((&from.commit, uncommitted, problem), (&commit, None, None));

    let task = desk.started_so("go on", on("refs/heads/fix/login"));
    assert_eq!((&task.branch, &task.folder), (&branch, &folder));
    assert_eq!(folder, desk.at("shop-worktrees/fix-login"));
    assert_eq!(git(&folder, &["rev-parse", "HEAD"]), commit);
    assert_eq!(git(&folder, &["branch", "--show-current"]), "fix/login");
    desk.wait_for_begin(task.id);
    assert_eq!(desk.message_of(task.id).as_deref(), Some("go on"));
}

#[test]
fn a_branch_on_origin_alone_gets_one_here_that_follows_it() {
    let desk = Desk::new();
    let commit = desk.branch_on_origin("team/search");
    let task = desk.started_so("go on", on("refs/remotes/origin/team/search"));
    assert_eq!(task.branch, "team/search");
    assert_eq!(git(&task.folder, &["rev-parse", "HEAD"]), commit);
    let follows = ["rev-parse", "--abbrev-ref", "@{upstream}"];
    assert_eq!(git(&task.folder, &follows), "origin/team/search");
}

#[test]
fn a_branch_of_a_remote_with_a_namesake_here_means_the_one_here() {
    let desk = Desk::new();
    desk.branch_on_origin("search");
    let shop = desk.at("shop");
    git(&shop, &["branch", "-q", "--no-track", "search", "main"]);
    let main = git(&shop, &["rev-parse", "main"]);
    let task = desk.started_so("go on", on("refs/remotes/origin/search"));
    assert_eq!(git(&task.folder, &["rev-parse", "HEAD"]), main);
}

#[test]
fn a_free_worktree_is_gone_on_in_with_what_is_uncommitted_there() {
    let desk = Desk::new();
    desk.hook(&format!("touch '{}'", desk.at("hook-ran").display()));
    let (shop, trees) = (desk.at("shop"), desk.at("elsewhere/login"));
    let tree = trees.to_str().unwrap();
    git(&shop, &["worktree", "add", "-q", "-b", "login", tree]);
    fs::remove_file(desk.at("hook-ran")).unwrap();
    fs::write(trees.join("note.md"), "half written\n").unwrap();
    fs::write(trees.join("new.md"), "new\n").unwrap();
    let before = desk.all_there_is();

    let Preview::Would {
        folder,
        makes,
        uncommitted,
        ..
    } = desk.preview_so(&on("refs/heads/login"))
    else {
        panic!("it can start")
    };
    assert_eq!((makes, uncommitted), (Makes::Nothing, Some(2)));
    assert_eq!(folder, trees);

    let task = desk.started_so("go on", on("refs/heads/login"));
    assert_eq!(task.folder, trees);
    assert_eq!(desk.all_there_is(), before);
    assert!(!desk.at("hook-ran").exists());
    let kept = fs::read_to_string(trees.join("note.md")).unwrap();
    assert_eq!(kept, "half written\n");
    assert_eq!(
        desk.refused(on("refs/heads/login")),
        Refusal::BranchHasTask { task: task.id }
    );

    // An agent may change the branch in its folder.
    git(&trees, &["switch", "-q", "-c", "other"]);
    let StartAnswer::Refused { why } = desk.start_so("go on", on("refs/heads/other")) else {
        panic!("a second task started in the worktree")
    };
    assert_eq!(why, Refusal::BranchHasTask { task: task.id });
}

#[test]
fn a_branch_that_git_would_read_as_an_option_is_refused_and_changes_nothing() {
    let desk = Desk::new();
    let shop = desk.at("shop");
    let main = git(&shop, &["rev-parse", "main"]);
    for name in ["-M", "-Bfeature"] {
        for reference in ["refs/heads/", "refs/remotes/origin/"].map(|of| format!("{of}{name}")) {
            git(&shop, &["update-ref", &reference, &main]);
            let before = desk.all_there_is();
            assert_eq!(desk.refused(on(&reference)), Refusal::BranchGone);
            assert_eq!(desk.all_there_is(), before, "{reference}");
            git(&shop, &["update-ref", "-d", &reference]);
        }
    }
}

#[test]
fn a_branch_that_cannot_follow_its_remote_is_taken_back() {
    let desk = Desk::new();
    desk.branch_on_origin("search");
    fs::write(desk.at("shop/.git/config.lock"), "").unwrap();
    let before = desk.all_there_is();
    let (_, _, said, left) = failed(desk.start_so("go on", on("refs/remotes/origin/search")));
    assert!(!said.is_empty());
    assert!(left.is_nothing(), "{left:?}");
    assert_eq!(desk.all_there_is(), before);
}

#[test]
fn a_branch_that_cannot_be_gone_on_with_is_refused_and_nothing_is_made() {
    let desk = Desk::new();
    let (shop, gone) = (desk.at("shop"), desk.at("gone"));
    let tree = gone.to_str().unwrap();
    git(&shop, &["worktree", "add", "-q", "-b", "lost", tree]);
    fs::remove_dir_all(&gone).unwrap();
    let before = desk.all_there_is();
    assert_eq!(
        desk.refused(on("refs/heads/main")),
        Refusal::BranchOpenHere { folder: shop }
    );
    assert_eq!(desk.refused(on("refs/heads/lost")), Refusal::FolderGone);
    for none in ["refs/heads/none", "refs/tags/main", "main", "--force"] {
        assert_eq!(desk.refused(on(none)), Refusal::BranchGone, "{none}");
    }
    assert_eq!(desk.all_there_is(), before);
    assert!(desk.work.list().unwrap().is_empty());
}

#[test]
fn a_start_that_fails_leaves_a_branch_that_was_there_and_takes_back_its_own() {
    let desk = Desk::new();
    desk.branch_with_work("login");
    desk.branch_on_origin("search");
    // Git cannot write below a file.
    fs::write(desk.at("shop-worktrees"), "in the way").unwrap();
    let described = ["config", "branch.search.description", "kept by the person"];
    git(&desk.at("shop"), &described);
    let sets_rebase = ["config", "branch.autoSetupRebase", "always"];
    git(&desk.at("shop"), &sets_rebase);
    let before = desk.all_there_is();
    let config = git(&desk.at("shop"), &["config", "--local", "--list"]);
    for reference in ["refs/heads/login", "refs/remotes/origin/search"] {
        let (_, _, said, left) = failed(desk.start_so("go on", on(reference)));
        assert!(!said.is_empty(), "{reference}");
        assert!(left.is_nothing(), "{reference}: {left:?}");
        assert_eq!(desk.all_there_is(), before, "{reference}");
    }
    let after = git(&desk.at("shop"), &["config", "--local", "--list"]);
    assert_eq!(after, config);
}

#[test]
fn a_folder_in_the_way_gives_the_worktree_another_name_and_the_branch_its_own() {
    let desk = Desk::new();
    desk.branch_with_work("login");
    fs::create_dir_all(desk.at("shop-worktrees/login")).unwrap();
    let task = desk.started_so("go on", on("refs/heads/login"));
    assert_eq!(task.branch, "login");
    assert_eq!(task.folder, desk.at("shop-worktrees/login-2"));
}

#[test]
fn a_terminal_alone_starts_no_agent_and_an_agent_can_come_later() {
    let mut desk = Desk::new();
    let task = desk.started_so("look at login", terminal_only(ForThisTask::default()));
    assert_eq!(task.branch, "look-at-login");
    assert_eq!(task.title, "look at login");
    let kinds: Vec<_> = task.terminals.iter().map(|one| one.kind).collect();
    assert_eq!(kinds, [TerminalKind::Shell]);
    assert!(task.is_without_agent && task.can_continue);
    assert_eq!((task.holds_message, &task.unsent), (false, &None));

    desk.restart();
    let row = desk.work.list().unwrap().remove(0);
    assert!(row.is_without_agent && row.can_continue);
    assert_eq!(row.from_earlier_run, Some(EarlierRun::NoAgentOpened));
    assert_eq!(row.place, Some(Place::There));
    assert!(desk.calls().is_empty());

    desk.work.continue_with(row.id, "", SIZE).unwrap();
    desk.wait_for_begin(row.id);
    assert_eq!(desk.calls(), ["begin"]);
    assert_eq!(desk.message_of(row.id), None);
    assert!(!desk.row(row.id).is_without_agent);
    desk.restart();
    assert!(!desk.work.list().unwrap().remove(0).is_without_agent);
}

#[test]
fn a_terminal_alone_opens_in_a_worktree_that_is_there() {
    let desk = Desk::new();
    let tree = desk.at("login");
    let folder = tree.to_str().unwrap();
    git(
        &desk.at("shop"),
        &["worktree", "add", "-q", "-b", "login", folder],
    );
    let task = desk.started_so("", terminal_only(on("refs/heads/login")));
    assert_eq!((task.title.as_str(), &task.folder), ("login", &tree));
    let terminal = task.terminals[0].id.clone();
    let typed = "pwd > \"$HOME/said/where\"\r";
    desk.work.host.write(&terminal, typed).unwrap();
    until(
        || desk.said("where").is_some_and(|told| told.ends_with('\n')),
        || "the shell answers".into(),
    );
    assert_eq!(desk.said("where").unwrap().trim_end(), folder);
    assert!(desk.calls().is_empty());
}

#[test]
fn an_ended_conversation_goes_on_in_its_own_worktree_and_again_after_a_restart() {
    let mut desk = Desk::new();
    let (shop, there) = (desk.at("shop"), desk.at("beside"));
    git(
        &shop,
        &[
            "worktree",
            "add",
            "-qb",
            "fix/login",
            there.to_str().unwrap(),
        ],
    );
    let conversation = Uuid::new_v4();
    let began = format!("home/said/began-{conversation}");
    fs::write(desk.at(&began), "").unwrap();

    let found = on_its_branch(desk.work.where_it_ran(&shop, &there)).unwrap();
    assert_eq!((&found.repository, &found.top), (&shop, &there));
    let own = desk.work.where_it_ran(&shop, &shop).unwrap();
    assert_eq!(own, WhereItRan::OwnFolder(shop));

    let ask = |reference: &str| Ask {
        own: on(reference),
        conversation: Some(EarlierConversation {
            id: conversation,
            ran_in: there.clone(),
        }),
        ..desk.ask("")
    };
    desk.branch_with_work("free");
    let elsewhere = desk
        .work
        .start(&Turns::of_the_app(), &ask("refs/heads/free"));
    assert!(
        matches!(elsewhere, StartAnswer::Refused { .. }),
        "a new folder would not hold the conversation: {elsewhere:?}"
    );
    let StartAnswer::Started { task } = desk.work.start(&Turns::of_the_app(), &ask(&found.branch))
    else {
        panic!("it goes on")
    };
    assert_eq!(task.folder, there);
    let resumed = |times: usize| Some(format!("resume {conversation}\n").repeat(times));
    let told = || format!("{:?}", desk.said("calls"));
    until(|| desk.said("calls") == resumed(1), told);

    desk.restart();
    let rows = desk.work.list().unwrap();
    desk.work.continue_with(rows[0].id, "", SIZE).unwrap();
    let told = || format!("{:?}", desk.said("calls"));
    until(|| desk.said("calls") == resumed(2), told);
}

#[test]
fn a_worktree_outside_what_was_opened_is_found_by_its_project_alone() {
    let mut desk = Desk::new();
    desk.work.settings.is_granted = |folder| folder.ends_with("shop");
    let (shop, there) = (desk.at("shop"), desk.at("beside"));
    let place = there.to_str().unwrap();
    git(&shop, &["worktree", "add", "-qb", "fix/login", place]);
    let found = |asked: &Path, folder: &Path| on_its_branch(desk.work.where_it_ran(asked, folder));
    let below = there.join("deep");
    fs::create_dir(&below).unwrap();
    for folder in [&there, &below] {
        let found = found(&shop, folder).unwrap();
        assert_eq!((&found.repository, &found.top), (&shop, &there));
        assert_eq!(found.branch, "refs/heads/fix/login");
    }
    assert_eq!(found(&there, &there), Err(Refusal::NotGranted));

    let second = desk.at("second");
    let place = second.to_str().unwrap();
    git(&shop, &["worktree", "add", "-qb", "fix/other", place]);
    let entry = fs::read_to_string(there.join(".git")).unwrap();
    fs::copy(second.join(".git"), there.join(".git")).unwrap();
    assert_eq!(found(&shop, &there), Err(Refusal::FolderReplaced));
    fs::write(there.join(".git"), entry).unwrap();
    assert!(found(&shop, &there).is_ok());

    let other = below.join("vendored");
    test_git_settings::repository(&other, &test_git_settings::TESTER);
    assert_eq!(found(&shop, &other), Err(Refusal::FolderGone));
    fs::remove_file(there.join(".git")).unwrap();
    fs::write(
        there.join(".git"),
        format!("gitdir: {}", other.join(".git").display()),
    )
    .unwrap();
    assert_eq!(found(&shop, &there), Err(Refusal::FolderReplaced));
}

#[test]
fn a_worktree_opened_without_its_main_folder_takes_no_task_itself() {
    let mut desk = Desk::new();
    desk.work.settings.is_granted = |folder| folder.ends_with("beside");
    let (shop, there, second) = (desk.at("shop"), desk.at("beside"), desk.at("second"));
    for (branch, folder) in [("fix/login", &there), ("fix/other", &second)] {
        let folder = folder.to_str().unwrap();
        git(&shop, &["worktree", "add", "-qb", branch, folder]);
    }
    let found = |folder: &Path| on_its_branch(desk.work.where_it_ran(&there, folder));
    let own = desk.work.where_it_ran(&there, &there).unwrap();
    assert_eq!(own, WhereItRan::OwnFolder(there.clone()));
    assert_eq!(found(&second).unwrap().repository, there);
    assert!(matches!(found(&shop), Err(Refusal::BranchOpenHere { .. })));
}

#[test]
fn a_start_without_the_right_to_change_the_repository_makes_nothing_of_it() {
    let desk = Desk::new();
    git(&desk.at("shop"), &["branch", "fix/login"]);
    let before = git(&desk.at("shop"), &["worktree", "list"]);
    let ask = Ask {
        own: on("refs/heads/fix/login"),
        ..desk.ask("go on")
    };
    let answer = desk.work.start_in_what_is_there(&ask);
    let why = Refusal::FolderGone;
    assert_eq!(answer, StartAnswer::Refused { why });
    assert_eq!(git(&desk.at("shop"), &["worktree", "list"]), before);
    assert!(desk.work.held().tasks.is_empty(), "no row is left of it");

    let there = desk.at("beside");
    let place = there.to_str().unwrap();
    git(
        &desk.at("shop"),
        &["worktree", "add", "-q", place, "fix/login"],
    );
    let answer = desk.work.start_in_what_is_there(&ask);
    assert!(matches!(answer, StartAnswer::Started { .. }), "{answer:?}");
}

#[test]
fn a_commit_made_before_the_switch_is_on_the_new_branch_and_a_taken_back_one_leaves_it_there() {
    let desk = Desk::new();
    let (shop, trees) = (desk.at("shop"), desk.at("elsewhere/loose"));
    let tree = trees.to_str().unwrap();
    git(&shop, &["worktree", "add", "-q", "--detach", tree]);
    let Ok(WhereItRan::WithoutBranch(seen)) = desk.work.where_it_ran(&shop, &trees) else {
        panic!("it is on no branch")
    };
    git(
        &trees,
        &["commit", "-q", "--allow-empty", "-m", "meanwhile"],
    );
    let commit = git(&trees, &["rev-parse", "HEAD"]);
    let turns = Turns::of_the_app();
    let turn = turns.wait([Claim::repository(&shop)]).unwrap();
    let on_it = desk.work.puts_on_a_branch(&turn, &seen).unwrap();
    let head = || git(&trees, &["rev-parse", "HEAD"]);
    assert_eq!(head(), commit);
    assert_eq!(git(&trees, &["status", "--porcelain"]), "");
    desk.work.takes_off_the_branch(&turn, &seen, &on_it);
    assert_eq!(head(), commit);
    assert_eq!(git(&shop, &["rev-parse", &on_it.branch]), commit);
}

/// Git drops the newest line by itself, as of a commit that was amended and has become old.
#[test]
fn a_worktree_whose_newest_move_is_no_longer_logged_gets_its_branch_at_its_own_commit() {
    let desk = Desk::new();
    let (shop, trees) = (desk.at("shop"), desk.at("elsewhere/loose"));
    let tree = trees.to_str().unwrap();
    git(&shop, &["worktree", "add", "-q", "--detach", tree]);
    git(&trees, &["commit", "-q", "--allow-empty", "-m", "mine"]);
    let commit = git(&trees, &["rev-parse", "HEAD"]);
    git(&trees, &["reflog", "delete", "HEAD@{0}"]);
    let Ok(WhereItRan::WithoutBranch(seen)) = desk.work.where_it_ran(&shop, &trees) else {
        panic!("it is on no branch")
    };
    let turns = Turns::of_the_app();
    let turn = turns.wait([Claim::repository(&shop)]).unwrap();
    let on_it = desk.work.puts_on_a_branch(&turn, &seen).unwrap();
    assert_eq!(git(&trees, &["rev-parse", "HEAD"]), commit);
    assert_eq!(git(&shop, &["rev-parse", &on_it.branch]), commit);
}
