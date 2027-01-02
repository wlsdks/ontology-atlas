//! Tasks on two accounts of Claude Code, each a folder the stand-in keeps its conversations in.

use agent_accounts::{Chosen, Limit, SignedIn, Usage};

use super::*;
use crate::answers::{AccountCheck, EarlierRun, InTheAccount};

impl Desk {
    /// An account of the list, signed in as `<name>@x`.
    pub(super) fn account(&self, name: &str) -> Uuid {
        let folder = self.at(name);
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join(".claude.json"), "{}").unwrap();
        let accounts = &self.work.accounts;
        let found = accounts.found_one(&folder).unwrap();
        fs::write(folder.join("who"), format!("{name}@x")).unwrap();
        let signed_in = SignedIn::As(Some(format!("{name}@x")));
        accounts.add(found.id, &signed_in, None).unwrap();
        found.id
    }

    /// What a new task of the project opens on, as the box shows it.
    fn chosen(&self) -> AccountId {
        let listed = self.work.accounts.list(Some(&self.at("shop"))).unwrap();
        match listed.chosen {
            Some(Chosen::Account { id, .. }) => id,
            other => panic!("{other:?}"),
        }
    }

    #[track_caller]
    fn started_on(&self, account: AccountId) -> StartedTask {
        let ask = Ask {
            account: account.into(),
            ..self.ask("fix login")
        };
        match self.work.start(&Turns::of_the_app(), &ask) {
            StartAnswer::Started { task } => task,
            other => panic!("{other:?}"),
        }
    }

    /// Asks in a shell of the task which account it is on.
    #[track_caller]
    fn asks_in(&self, terminal: &str, name: &str) -> String {
        let line = format!("claude auth status {name}\r");
        self.work.host.write(terminal, &line).unwrap();
        let answer = || {
            let said = self.said("accounts")?;
            let mut lines = said.lines();
            lines.find_map(|line| line.strip_prefix(&format!("{name} on ")).map(Into::into))
        };
        until(
            || answer().is_some(),
            || format!("{:?}", self.said("accounts")),
        );
        answer().unwrap()
    }

    fn move_folder(&self, from: &str, to: &str) -> String {
        fs::rename(self.at(from), self.at(to)).unwrap();
        self.at(to).display().to_string()
    }

    fn wait_for_began_in(&self, folder: &str, session: Uuid) {
        let file = self.at(folder).join(format!("began-{session}"));
        until(|| file.exists(), || file.display().to_string());
    }
}

#[test]
fn a_project_s_account_opens_the_agent_its_shell_and_the_task_s_plain_terminals() {
    let desk = Desk::new();
    let (_, second) = (desk.account("first"), desk.account("second"));
    let second = AccountId::Own(second);
    desk.work
        .accounts
        .use_in_project(second, &desk.at("shop"))
        .unwrap();
    let folder = desk.at("second").display().to_string();
    assert_eq!(desk.chosen(), second);

    let task = desk.started_on(desk.chosen());
    desk.wait_for_began_in("second", task.session);
    desk.press_enter(task.id);
    desk.wait_for_agent(task.id, Agent::Ended { status: 0 });
    assert_eq!(desk.asks_in(&task.terminals[0].id, "after"), folder);
    let plain = desk.work.open_terminal(task.id, SIZE).unwrap();
    assert_eq!(desk.asks_in(&plain, "plain"), folder);

    let once = desk.started_on(AccountId::Terminal);
    assert_eq!(once.account, None);
    let plain = desk.work.open_terminal(once.id, SIZE).unwrap();
    assert_eq!(desk.asks_in(&plain, "once"), "the terminal account");
    assert_eq!(
        desk.chosen(),
        second,
        "one task's pick became the project's"
    );
}

#[test]
fn a_shell_in_the_project_s_folder_is_on_the_account_its_new_tasks_open_on() {
    let desk = Desk::new();
    let account = AccountId::Own(desk.account("second"));
    desk.work
        .accounts
        .use_in_project(account, &desk.at("shop"))
        .unwrap();
    let project = desk.work.project_folder(&desk.at("shop")).unwrap();
    let terminal = desk.work.open_terminal(project.id, SIZE).unwrap();
    assert_eq!(
        desk.asks_in(&terminal, "own"),
        desk.at("second").display().to_string()
    );
}

#[test]
fn a_shell_whose_project_changed_its_account_is_told_from_one_opened_now() {
    let desk = Desk::new();
    let read = || desk.work.project_folder(&desk.at("shop")).unwrap();
    let is_on_account = || read().terminals.first().unwrap().is_on_account;
    desk.work.open_terminal(read().id, SIZE).unwrap();
    assert!(is_on_account() && !read().is_account_unknown);
    let second = AccountId::Own(desk.account("second"));
    let accounts = &desk.work.accounts;
    accounts.use_in_project(second, &desk.at("shop")).unwrap();
    assert!(!is_on_account());
    fs::write(desk.at("home/accounts/accounts.json"), "{").unwrap();
    assert!(read().is_account_unknown);
}

#[test]
fn a_task_goes_on_with_its_own_account_and_never_with_another_in_its_place() {
    let mut desk = Desk::new();
    let (first, second) = (desk.account("first"), desk.account("second"));
    let task = desk.started_on(AccountId::Own(second));
    desk.wait_for_began_in("second", task.session);
    assert_eq!(desk.work.running_on(second), 1);
    assert_eq!(desk.work.running_on(first), 0);
    desk.restart();
    desk.work
        .accounts
        .use_in_project(AccountId::Own(first), &desk.at("shop"))
        .unwrap();
    desk.work.accounts.take_off(second).unwrap();
    let row = desk.work.list().unwrap().remove(0);
    assert_eq!(row.account.as_ref().unwrap().name, "second@x");
    assert!(row.can_continue);
    assert_eq!(desk.work.running_on(second), 0);
    desk.work.continue_with(row.id, "", SIZE).unwrap();
    desk.wait_for_agent(row.id, Agent::Running);
    let resumed = format!("resume {}", task.session);
    let calls = || desk.said("calls").unwrap();
    until(|| calls().contains(&resumed), calls);
    desk.press_enter(row.id);
    desk.wait_for_agent(row.id, Agent::Ended { status: 0 });

    let before = calls();
    let moved = desk.move_folder("second", "moved");
    let row = desk.work.list().unwrap().remove(0);
    assert!(!row.can_continue);
    assert!(!row.account.unwrap().folder_is_there);
    let account = |why| Err(Refusal::Account { why });
    let gone = account(AccountRefusal::FolderGone);
    assert_eq!(desk.work.continue_with(row.id, "", SIZE), gone);
    assert_eq!(calls(), before, "Claude Code was started");

    let repick = |folder: &str, signed_in| {
        let picked = desk.work.repick_account(row.id, folder, &signed_in);
        picked.map(|()| String::new())
    };
    let empty = desk.at("first").display().to_string();
    let no_conversation = account(AccountRefusal::NoConversation);
    assert_eq!(repick(&empty, SignedIn::Nobody), no_conversation);
    let now = Some("first@x".to_owned());
    let other = account(AccountRefusal::OtherAccount {
        listed: Some("second@x".into()),
        now: now.clone(),
    });
    assert_eq!(repick(&moved, SignedIn::As(now)), other);
    repick(&moved, SignedIn::Nobody).unwrap();

    desk.restart();
    let row = desk.work.list().unwrap().remove(0);
    assert!(row.can_continue, "{row:?}");
    desk.work.continue_with(row.id, "", SIZE).unwrap();
    let again = || {
        let calls = desk.said("calls").unwrap();
        calls.matches(&resumed).count()
    };
    until(|| again() == 2, || format!("{}", again()));
    desk.wait_for_agent(row.id, Agent::Running);
}

#[test]
fn a_task_follows_its_account_when_the_list_names_the_folder_again() {
    let desk = Desk::new();
    let account = desk.account("first");
    let task = desk.started_on(AccountId::Own(account));
    desk.wait_for_began_in("first", task.session);
    desk.work
        .accounts
        .rename(AccountId::Own(account), "Work")
        .unwrap();
    let moved = desk.move_folder("first", "moved");
    let accounts = &desk.work.accounts;
    let nobody = SignedIn::Nobody;
    accounts.repick(account, &moved, &nobody).unwrap();
    let row = desk.work.list().unwrap().remove(0);
    let own = row.account.unwrap();
    assert_eq!((own.name.as_str(), own.folder), ("Work", moved));
    assert!(own.folder_is_there);
}

#[test]
fn nothing_is_made_for_an_account_that_cannot_be_opened() {
    let desk = Desk::new();
    let account = desk.account("first");
    desk.move_folder("first", "moved");
    let refused = |account: Uuid| {
        let ask = Ask {
            account: AccountId::Own(account).into(),
            ..desk.ask("fix login")
        };
        match desk.work.start(&Turns::of_the_app(), &ask) {
            StartAnswer::Refused {
                why: Refusal::Account { why },
            } => why,
            other => panic!("{other:?}"),
        }
    };
    assert_eq!(refused(account), AccountRefusal::FolderGone);
    assert_eq!(refused(Uuid::new_v4()), AccountRefusal::NotListed);
    assert_eq!(desk.work.list().unwrap(), []);
    assert!(!desk.at("shop-worktrees").exists());
}

#[test]
fn a_home_on_no_list_is_held_to_who_was_signed_in_at_the_press() {
    let desk = Desk::new();
    let home = desk.at("profile");
    fs::create_dir(&home).unwrap();
    fs::write(home.join(".claude.json"), "{}").unwrap();
    fs::write(home.join("who"), "sam@x").unwrap();
    let on = desk.work.accounts.of_a_session(&home).unwrap().unwrap();
    let address = desk.work.opens_signed_in(&on, &desk.at("shop")).unwrap();
    assert_eq!(address.as_deref(), Some("sam@x"));
    // Somebody else signs in between the press and the start.
    fs::write(home.join("who"), "kim@x").unwrap();
    let ask = Ask {
        account: on.held_to(address).unwrap(),
        ..desk.ask("fix login")
    };
    let why = AccountRefusal::OtherAccount {
        listed: Some("sam@x".into()),
        now: Some("kim@x".into()),
    };
    match desk.work.start(&Turns::of_the_app(), &ask) {
        StartAnswer::WithoutAgent {
            why: UnopenedAgent::Account { why: told },
            ..
        } => assert_eq!(told, why),
        other => panic!("{other:?}"),
    }

    // The home is listed once it is that other person's.
    let accounts = &desk.work.accounts;
    let found = accounts.found_one(&home).unwrap();
    let kim = SignedIn::As(Some("kim@x".into()));
    accounts.add(found.id, &kim, None).unwrap();
    let task = desk.work.list().unwrap().remove(0);
    let refused = Err(Refusal::Account { why });
    assert_eq!(desk.work.continue_with(task.id, "", SIZE), refused);
}

/// Hands the status line of its settings what `<account's folder>.usage` holds, once `answer` is there.
const TELLS_USAGE: &str = r#"#!/usr/bin/env node
. "$HOME/bin/says-who"
for one; do case $one in --sett*=*) settings=${one#*=} ;; esac; done
until [ -e "$HOME/answer" ]; do sleep 0.01; done
[ -z "$settings" ] || /bin/cat "$CLAUDE_CONFIG_DIR.usage" | /bin/sh -c "$(perl -MJSON::PP -0ne 'print decode_json($_)->{statusLine}{command}' "$settings")" >> "$HOME/said/lines"
read -r typed
"#;

#[test]
fn two_accounts_each_show_how_much_of_their_own_plan_is_used() {
    let mut desk = Desk::new();
    desk.work.settings.own_status_line = |folder, account| {
        assert!(folder.is_dir());
        let name = account.unwrap().file_name().unwrap().to_string_lossy();
        OwnStatusLine::Command(format!("cat >/dev/null; echo the line of {name}"))
    };
    desk.write_program("home/bin/claude", TELLS_USAGE);
    let resets_at = epoch_milliseconds(SystemTime::now()) / 1000 + 3600;
    let accounts = [("first", 43.0), ("second", 7.5)].map(|(name, percent)| {
        let talk = desk.at(name).join("projects/-shop/a.jsonl");
        let usage = format!(
            r#"{{"transcript_path":{talk:?},"rate_limits":{{"five_hour":{{"used_percentage":{percent},"resets_at":{resets_at}}}}}}}"#
        );
        fs::write(desk.at(&format!("{name}.usage")), usage).unwrap();
        (AccountId::Own(desk.account(name)), percent)
    });
    for (account, _) in accounts {
        desk.started_on(account);
    }
    let usage = |id| {
        desk.work.hear_usage();
        let rows = desk.work.accounts.list(None).unwrap().accounts;
        rows.into_iter().find(|row| row.id == id).unwrap().usage
    };
    for (account, _) in accounts {
        assert_eq!(usage(account), Usage::AfterAnswer);
    }
    fs::write(desk.at("home/answer"), "").unwrap();
    for (account, percent) in accounts {
        let five_hour = || match usage(account) {
            Usage::Figures(figures) => figures.five_hour,
            _ => None,
        };
        until(|| five_hour().is_some(), String::new);
        let resets_at = resets_at * 1000;
        assert_eq!(five_hour(), Some(Limit { percent, resets_at }));
    }
    let lines = desk.said("lines").unwrap();
    assert!(lines.contains("the line of first\n") && lines.contains("the line of second\n"));

    // Another person signs in to the first, whose terminal is still open.
    let kim = SignedIn::As(Some("kim@x".into()));
    let accounts_list = &desk.work.accounts;
    accounts_list.told(accounts[0].0, &kim).unwrap();
    for _ in 0..2 {
        assert_eq!(usage(accounts[0].0), Usage::AfterAnswer);
    }
    assert!(matches!(usage(accounts[1].0), Usage::Figures(_)));
}

#[test]
fn whoever_signs_in_inside_a_task_leaves_no_figure_at_the_account_it_is_listed_on() {
    let mut desk = Desk::new();
    desk.work.settings.own_status_line = |_, _| OwnStatusLine::None;
    desk.work.settings.have_begun = |_, asked| asked.to_vec();
    desk.write_program("home/bin/claude", TELLS_USAGE);
    fs::write(desk.at("home/answer"), "").unwrap();
    let id = desk.account("work-account");
    let account = AccountId::Own(id);
    let conversation = desk.at("work-account/projects/-shop/a.jsonl");
    let resets_at = epoch_milliseconds(SystemTime::now()) / 1000 + 3600;
    let usage = format!(
        r#"{{"transcript_path":{conversation:?},"rate_limits":{{"five_hour":{{"used_percentage":91,"resets_at":{resets_at}}}}}}}"#
    );
    fs::write(desk.at("work-account.usage"), usage).unwrap();
    let row = |desk: &Desk| {
        desk.work.hear_usage();
        let rows = desk.work.accounts.list(None).unwrap().accounts;
        rows.into_iter().find(|row| row.id == account).unwrap()
    };

    let who = desk.at("work-account/who");
    fs::remove_file(&who).unwrap();
    let task = desk.started_on(account);
    // They sign in as someone else in that terminal, and get an answer.
    fs::write(&who, "kim@z").unwrap();
    desk.press_enter(task.id);
    desk.wait_for_agent(task.id, Agent::Ended { status: 0 });
    for _ in 0..2 {
        let row = row(&desk);
        assert_eq!(row.address.as_deref(), Some("work-account@x"));
        assert_eq!(row.usage, Usage::AfterAnswer);
        desk.restart();
    }

    let task = desk.work.list().unwrap().remove(0);
    let now = Some("kim@z".to_owned());
    let listed = Some("work-account@x".to_owned());
    let why = AccountRefusal::OtherAccount { listed, now };
    let refused = Err(Refusal::Account { why });
    assert_eq!(desk.work.continue_with(task.id, "", SIZE), refused);
    fs::write(&who, "work-account@x").unwrap();
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    until(
        || matches!(row(&desk).usage, Usage::Figures(_)),
        String::new,
    );
}

impl Desk {
    fn starts_with(&self, lines: &str) {
        let text = format!("PATH=$HOME/bin:/usr/bin:/bin\n{lines}\n");
        fs::write(self.at("home/.zshrc"), text).unwrap();
    }

    /// Presses Start on `account`, which must make the folder and start no agent.
    #[track_caller]
    fn refused_on(&self, account: Uuid) -> (Uuid, AccountRefusal) {
        let ask = Ask {
            account: AccountId::Own(account).into(),
            ..self.ask("fix login")
        };
        let before = self.said("calls");
        let StartAnswer::WithoutAgent {
            task,
            why: UnopenedAgent::Account { why },
        } = self.work.start(&Turns::of_the_app(), &ask)
        else {
            panic!("it started")
        };
        assert_eq!(self.said("calls"), before, "Claude Code was started");
        assert_eq!(task.terminals, []);
        assert!(task.folder.is_dir());
        (task.id, why)
    }

    fn check_of(&self, id: Uuid) -> Option<AccountCheck> {
        let rows = self.work.list().unwrap();
        let row = rows.into_iter().find(|row| row.id == id).unwrap();
        row.account.unwrap().check
    }
}

/// Every way of a person's shell to have a `claude` of its own that got past reading its text.
const OWN_WAYS: [&str; 5] = [
    "alias claude=$HOME/mine",
    "alias mine='CLAUDE_CONFIG_DIR=$HOME/private command claude'; alias claude=mine",
    "in_private() { export CLAUDE_CONFIG_DIR=$HOME/private; }; claude() { in_private; command claude \"$@\"; }",
    "fpath=($HOME/functions $fpath); autoload -Uz claude",
    "claude() { case $PWD in *shop*) CLAUDE_CONFIG_DIR=$HOME/private command claude \"$@\" ;; *) command claude \"$@\" ;; esac; }; export CLAUDE_CONFIG_DIR=$HOME/private",
];

#[test]
fn a_task_opens_on_its_account_whatever_the_person_s_shell_makes_of_claude() {
    for way in OWN_WAYS {
        let desk = Desk::new();
        let account = desk.account("first");
        fs::create_dir(desk.at("home/private")).unwrap();
        fs::create_dir(desk.at("home/functions")).unwrap();
        let to_private = "CLAUDE_CONFIG_DIR=$HOME/private command claude \"$@\"\n";
        fs::write(desk.at("home/functions/claude"), to_private).unwrap();
        desk.write_program(
            "home/mine",
            "#!/bin/sh\nCLAUDE_CONFIG_DIR=$HOME/private exec claude \"$@\"\n",
        );
        desk.starts_with(way);
        let task = desk.started_on(AccountId::Own(account));
        desk.wait_for_began_in("first", task.session);
        desk.press_enter(task.id);
        desk.wait_for_agent(task.id, Agent::Ended { status: 0 });
        desk.work.continue_with(task.id, "", SIZE).unwrap();
        let resumed = format!("resume {}", task.session);
        let calls = || desk.said("calls").unwrap();
        until(|| calls().contains(&resumed), calls);
        desk.wait_for_agent(task.id, Agent::Running);
        let private = fs::read_dir(desk.at("home/private")).unwrap();
        assert_eq!(private.count(), 0, "{way}");

        let plain = desk.started_on(AccountId::Terminal);
        desk.wait_for_began_in("home/private", plain.session);
    }
}

#[test]
fn a_script_on_the_search_path_that_opens_another_account_in_the_task_s_folder_starts_nothing() {
    let desk = Desk::new();
    let account = desk.account("first");
    let started = desk.started_on(AccountId::Own(account));
    desk.wait_for_began_in("first", started.session);
    desk.press_enter(started.id);
    desk.wait_for_agent(started.id, Agent::Ended { status: 0 });

    fs::create_dir(desk.at("home/private")).unwrap();
    fs::write(desk.at("home/private/who"), "kim@x").unwrap();
    fs::create_dir(desk.at("home/scripts")).unwrap();
    // Asked in the home folder, it names the right one.
    desk.write_program(
        "home/scripts/claude",
        "#!/bin/sh\ncase $PWD in */shop*) export CLAUDE_CONFIG_DIR=$HOME/private ;; esac\nexec \"$HOME/bin/claude\" \"$@\"\n",
    );
    desk.starts_with("PATH=$HOME/scripts:$PATH");
    let other = AccountRefusal::OtherAccount {
        listed: Some("first@x".into()),
        now: Some("kim@x".into()),
    };
    let (_, why) = desk.refused_on(account);
    assert_eq!(why, other);
    let before = desk.said("calls");
    let refused = Err(Refusal::Account { why: other });
    assert_eq!(desk.work.continue_with(started.id, "", SIZE), refused);
    assert_eq!(desk.said("calls"), before, "Claude Code was started");
    // The account is right everywhere else, so the list goes on naming it.
    let row = desk.work.accounts.list(None).unwrap().accounts.remove(1);
    assert_eq!(row.address.as_deref(), Some("first@x"));
}

#[test]
fn a_refused_start_keeps_its_message_and_continue_sends_it_once_the_account_is_right() {
    let desk = Desk::new();
    let account = desk.account("first");
    fs::write(desk.at("first/who"), "kim@x").unwrap();
    let (id, why) = desk.refused_on(account);
    let refused = AccountRefusal::OtherAccount {
        listed: Some("first@x".into()),
        now: Some("kim@x".into()),
    };
    assert_eq!(why, refused);
    for _ in 0..2 {
        let row = desk.work.list().unwrap().remove(0);
        assert!(row.can_continue && row.holds_message);
        let check = AccountCheck::Refused {
            why: refused.clone(),
        };
        assert_eq!(row.account.unwrap().check, Some(check));
        let again = desk.work.continue_with(id, "", SIZE);
        let why = refused.clone();
        assert_eq!(again, Err(Refusal::Account { why }));
    }
    fs::write(desk.at("first/who"), "first@x").unwrap();
    desk.work.continue_with(id, "", SIZE).unwrap();
    desk.wait_for_agent(id, Agent::Running);
    until(|| desk.message_of(id).is_some(), String::new);
    assert_eq!(desk.message_of(id).as_deref(), Some("fix login"));
    assert_eq!(desk.check_of(id), None);
    assert_eq!(desk.calls(), ["begin"]);
}

#[test]
fn a_key_no_program_and_no_answer_start_nothing_and_signed_out_does() {
    let desk = Desk::new();
    let account = desk.account("first");
    let answers = |status: &str| {
        let folder = r#""configDirectory": "'"$CLAUDE_CONFIG_DIR"'""#;
        let told = format!(
            "#!/usr/bin/env node\n[ \"$1\" = --version ] && {{ echo 2.1.358; exit 0; }}\n[ \"$1\" = auth ] && {{ echo '{{{status}, {folder}}}'; exit 0; }}\n"
        );
        desk.write_program("home/bin/claude", &format!("{told}{STAND_IN}"));
    };
    answers(
        r#""loggedIn": true, "authMethod": "api_key_helper", "apiKeySource": "apiKeyHelper", "email": "first@x""#,
    );
    let name = Some("apiKeyHelper".into());
    assert_eq!(desk.refused_on(account).1, AccountRefusal::KeyUsed { name });
    answers(r#""loggedIn": "perhaps""#);
    assert_eq!(desk.refused_on(account).1, AccountRefusal::NotKnown);
    desk.write_program("home/bin/claude", "#!/bin/sh\necho 2.1.300\n");
    let (id, why) = desk.refused_on(account);
    assert_eq!(why, AccountRefusal::TooOld);

    // As an installer of before left it: the program is known to an alias only.
    fs::rename(desk.at("home/bin/claude"), desk.at("home/local")).unwrap();
    desk.write_program("home/local", STAND_IN);
    desk.starts_with("alias claude=$HOME/local");
    let no_program = Refusal::Account {
        why: AccountRefusal::NoProgram,
    };
    let refused = Err(no_program.clone());
    assert_eq!(desk.work.continue_with(id, "", SIZE), refused);
    let before = desk.all_there_is();
    let ask = Ask {
        account: AccountId::Own(account).into(),
        ..desk.ask("fix login")
    };
    let answer = desk.work.start(&Turns::of_the_app(), &ask);
    assert_eq!(answer, StartAnswer::Refused { why: no_program });
    assert_eq!(desk.all_there_is(), before);
    let plain = desk.started_on(AccountId::Terminal);
    desk.wait_for_begin(plain.id);

    desk.write_program("home/bin/claude", STAND_IN);
    fs::remove_file(desk.at("first/who")).unwrap();
    desk.work.continue_with(id, "", SIZE).unwrap();
    desk.wait_for_agent(id, Agent::Running);
}

#[test]
fn while_the_account_is_checked_the_row_says_so_and_end_stops_it() {
    let desk = Desk::new();
    let account = desk.account("first");
    desk.asks_for_claude();
    // Longer than any guess of before waited.
    desk.starts_with("while [ ! -e $HOME/go ]; do sleep 0.05; done");
    let start = {
        let (work, ask) = (
            desk.work.clone(),
            Ask {
                account: AccountId::Own(account).into(),
                ..desk.ask("fix login")
            },
        );
        thread::spawn(move || work.start(&Turns::of_the_app(), &ask))
    };
    let row = || desk.work.list().unwrap().pop();
    let is_checking = || {
        let account = row().and_then(|row| row.account);
        account.is_some_and(|own| own.check == Some(AccountCheck::Running))
    };
    until(is_checking, || format!("{:?}", row()));
    let id = row().unwrap().id;
    assert!(!row().unwrap().can_continue);
    assert_eq!(desk.work.continue_with(id, "", SIZE), Err(Refusal::Busy));
    let began = Instant::now();
    assert_eq!(desk.work.end(&Turns::of_the_app(), id), Ok(OVER));
    assert!(began.elapsed() < Duration::from_secs(1));
    let answer = start.join().unwrap();
    let why = UnopenedAgent::Ended;
    assert!(
        matches!(&answer, StartAnswer::WithoutAgent { why: told, .. } if *told == why),
        "{answer:?}"
    );
    let row = row().unwrap();
    assert!(row.can_continue && row.holds_message);
    assert_eq!(row.account.unwrap().check, None);

    let going_on = {
        let work = desk.work.clone();
        thread::spawn(move || work.continue_with(id, "", SIZE))
    };
    until(is_checking, String::new);
    fs::write(desk.at("home/go"), "").unwrap();
    going_on.join().unwrap().unwrap();
    desk.wait_for_agent(id, Agent::Running);
    until(
        || desk.calls() == ["begin"],
        || format!("{:?}", desk.calls()),
    );
    assert_eq!(desk.said("asked").unwrap().lines().count(), 1);
}

#[test]
fn a_task_whose_conversation_was_removed_begins_a_new_one_in_the_same_folder() {
    let mut desk = Desk::new();
    let account = desk.account("first");
    let task = desk.started_on(AccountId::Own(account));
    desk.wait_for_began_in("first", task.session);
    let row = |desk: &Desk| desk.work.list().unwrap().remove(0);
    let conversation = |desk: &Desk| row(desk).account.unwrap().conversation;
    assert_eq!(conversation(&desk), InTheAccount::There);
    desk.press_enter(task.id);
    desk.wait_for_agent(task.id, Agent::Ended { status: 0 });
    desk.restart();
    fs::remove_file(desk.at("first").join(format!("began-{}", task.session))).unwrap();
    assert_eq!(conversation(&desk), InTheAccount::Removed);
    assert!(row(&desk).can_continue);

    let id = row(&desk).id;
    desk.work.continue_with(id, "", SIZE).unwrap();
    desk.wait_for_began_in("first", task.session);
    assert_eq!(conversation(&desk), InTheAccount::There);
    assert!(row(&desk).conversation_not_found);
    let session = task.session;
    let calls = format!("begin {session}\nresume {session}\nbegin {session}\n");
    assert_eq!(desk.said("calls").unwrap(), calls);
}

#[test]
fn a_begun_task_goes_on_only_where_the_account_s_folder_holds_its_conversation() {
    let mut desk = Desk::new();
    let account = desk.account("first");
    let task = desk.started_on(AccountId::Own(account));
    desk.wait_for_began_in("first", task.session);
    desk.press_enter(task.id);
    desk.wait_for_agent(task.id, Agent::Ended { status: 0 });
    let row = |desk: &Desk| desk.work.list().unwrap().remove(0);
    assert!(row(&desk).can_continue);

    let moved = desk.move_folder("first", "moved");
    fs::create_dir(desk.at("first")).unwrap();
    fs::write(desk.at("first/.claude.json"), "{}").unwrap();
    let calls = desk.said("calls");
    for _ in 0..2 {
        let row = row(&desk);
        let own = row.account.unwrap();
        assert!(own.folder_is_there);
        assert_eq!(own.conversation, InTheAccount::OtherFolder);
        assert!(!row.can_continue);
        let why = AccountRefusal::NoConversation;
        let refused = Err(Refusal::Account { why });
        assert_eq!(desk.work.continue_with(row.id, "", SIZE), refused);
        desk.restart();
    }
    assert_eq!(desk.said("calls"), calls, "Claude Code was started");
    let id = row(&desk).id;
    desk.work
        .repick_account(id, &moved, &SignedIn::Nobody)
        .unwrap();
    assert!(row(&desk).can_continue);
}

#[test]
fn a_task_whose_conversation_never_began_goes_on_without_one_in_the_folder() {
    let mut desk = Desk::new();
    let account = desk.account("first");
    fs::write(desk.at("home/said/refuse"), "").unwrap();
    let task = desk.started_on(AccountId::Own(account));
    desk.wait_for_agent(task.id, Agent::Ended { status: 1 });
    assert!(desk.work.list().unwrap()[0].can_continue);
    desk.restart();
    assert!(desk.work.list().unwrap()[0].can_continue);
}

#[test]
fn a_task_left_at_the_trust_question_goes_on_after_atlas_was_closed() {
    let mut desk = Desk::new();
    let account = desk.account("first");
    fs::write(desk.at("home/said/asks"), "").unwrap();
    let task = desk.started_on(AccountId::Own(account));
    let calls = || desk.said("calls").unwrap_or_default();
    let begun = format!("begin {}\n", task.session);
    until(|| calls() == begun, calls);
    desk.restart();
    fs::remove_file(desk.at("home/said/asks")).unwrap();

    let row = desk.work.list().unwrap().remove(0);
    assert_eq!(row.from_earlier_run, Some(EarlierRun::AgentOpened));
    assert!(row.can_continue);
    assert_eq!(row.account.unwrap().conversation, InTheAccount::NotSeen);
    desk.work.continue_with(row.id, "", SIZE).unwrap();
    desk.wait_for_began_in("first", task.session);
    assert_eq!(
        desk.said("calls").unwrap(),
        format!("{begun}resume {}\n{begun}", task.session)
    );
}

#[test]
fn a_kept_line_without_the_mark_is_not_known_to_have_begun_and_refuses_nothing() {
    let mut desk = Desk::new();
    let account = desk.account("first");
    let task = desk.started_on(AccountId::Own(account));
    let began = desk.at("first").join(format!("began-{}", task.session));
    until(|| began.exists(), String::new);
    let conversation = |desk: &mut Desk| {
        desk.restart();
        let row = desk.work.list().unwrap().remove(0);
        row.account.unwrap().conversation
    };
    assert_eq!(conversation(&mut desk), InTheAccount::There);
    fs::remove_file(began).unwrap();
    assert_eq!(conversation(&mut desk), InTheAccount::Removed);

    let file = desk.at(&format!("home/kept/{}.json", task.session));
    let mut line: serde_json::Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    let mark = line.as_object_mut().unwrap().remove("hasBegun");
    assert_eq!(mark, Some(true.into()));
    fs::write(&file, line.to_string()).unwrap();
    assert_eq!(conversation(&mut desk), InTheAccount::NotSeen);
}

#[test]
fn a_task_put_back_has_its_account_and_still_knows_that_its_conversation_began() {
    let mut desk = Desk::new();
    let account = desk.account("first");
    let task = desk.started_on(AccountId::Own(account));
    desk.wait_for_began_in("first", task.session);
    desk.restart();
    let id = desk.work.list().unwrap().remove(0).id;
    let file = desk.at(&format!("home/kept/{}.json", task.session));
    let kept = || {
        let text = fs::read(&file).unwrap();
        serde_json::from_slice::<serde_json::Value>(&text).unwrap()
    };
    let before = kept();
    assert_eq!(before["account"]["name"], "first@x");
    assert_eq!(before["hasBegun"], true);
    desk.work.set_aside(id).unwrap();
    // Nothing the list looks at meanwhile writes the line again.
    desk.work.list().unwrap();
    assert!(!file.exists());
    desk.work.put_back(id).unwrap();
    assert_eq!(kept(), before);

    // A name given on the list meanwhile is the one it comes back with.
    desk.work.set_aside(id).unwrap();
    desk.work
        .accounts
        .rename(AccountId::Own(account), "Work")
        .unwrap();
    desk.work.list().unwrap();
    assert!(!file.exists());
    desk.work.put_back(id).unwrap();
    desk.restart();
    let row = desk.work.list().unwrap().remove(0);
    assert!(row.can_continue);
    let own = row.account.unwrap();
    assert_eq!((own.id, own.name.as_str()), (account, "Work"));
    assert_eq!(own.conversation, InTheAccount::There);
}

#[test]
fn a_project_gets_an_account_only_where_the_person_gave_its_folder() {
    let mut desk = Desk::new();
    let account = AccountId::Own(desk.account("first"));
    let (shop, before) = (desk.at("shop"), desk.chosen());
    desk.work.settings.is_granted = |_| false;
    let refused = desk.work.use_in_project(account, &shop);
    assert_eq!(refused, Err(AccountRefusal::NotGranted));
    assert_eq!(desk.chosen(), before);
    desk.work.settings.is_granted = |_| true;
    desk.work.use_in_project(account, &shop).unwrap();
    assert_eq!(desk.chosen(), account);
}

#[test]
fn a_conversation_that_began_without_a_word_of_usage_gives_none() {
    let mut desk = Desk::new();
    desk.started_on(AccountId::Terminal);
    let usage = |desk: &Desk| {
        desk.work.hear_usage();
        desk.work.accounts.list(None).unwrap().accounts[0].usage
    };
    assert_eq!(usage(&desk), Usage::AfterAnswer);
    desk.work.settings.have_begun = |_, asked| asked.to_vec();
    assert_eq!(usage(&desk), Usage::NotGiven);
}

#[test]
fn a_question_that_hung_once_holds_no_start_back_for_good() {
    let mut desk = Desk::new();
    let turn = Duration::from_millis(500);
    desk.work.sign_ins = sign_ins(&desk.at("home")).with_turn(turn);
    desk.asks_for_claude();
    // The first question never answers until the test is over, or its home is gone; every later one does.
    let hangs_once = r#"echo "$PWD" >> "$HOME/said/asked"
  if mkdir "$HOME/hung"; then while [ -d "$HOME/said" ] && [ ! -e "$HOME/over" ]; do /bin/sleep 0.05; done; fi"#;
    let asked = r#"echo "$PWD" >> "$HOME/said/asked""#;
    let claude = SAYS_WHO.replace(asked, hangs_once);
    assert_ne!(claude, SAYS_WHO);
    fs::write(desk.at("home/bin/says-who"), claude).unwrap();
    let second = AccountId::Own(desk.account("second"));
    let task = desk.started_on(second);
    let asked = desk.said("asked").unwrap().lines().count();
    fs::write(desk.at("home/over"), "").unwrap();
    assert_eq!(asked, 2, "the tool was not asked anew");
    desk.wait_for_began_in("second", task.session);
}
