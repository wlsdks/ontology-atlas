//! Tasks on two accounts of Claude Code, each a folder the stand-in keeps its conversations in.

use agent_accounts::{Chosen, Limit, Refusal as AccountRefusal, SignedIn, Usage};

use super::*;

impl Desk {
    /// An account of the list, signed in as `<name>@x`.
    fn account(&self, name: &str) -> Uuid {
        let folder = self.at(name);
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join(".claude.json"), "{}").unwrap();
        let accounts = &self.work.accounts;
        let found = accounts.found_one(&folder).unwrap();
        let signed_in = SignedIn::As(Some(format!("{name}@x")));
        accounts.add(found.id, &signed_in).unwrap();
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
            account,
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
    desk.work.continue_task(row.id, SIZE).unwrap();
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
    assert_eq!(desk.work.continue_task(row.id, SIZE), gone);
    assert_eq!(calls(), before, "Claude Code was started");

    let repick = |folder: &str, signed_in| {
        let picked = desk.work.repick_account(row.id, folder, &signed_in);
        picked.map(|()| String::new())
    };
    let empty = desk.at("first").display().to_string();
    let no_conversation = account(AccountRefusal::NoConversation);
    assert_eq!(repick(&empty, SignedIn::Nobody), no_conversation);
    let now = Some("first@x".to_owned());
    let other = account(AccountRefusal::OtherAccount { now: now.clone() });
    assert_eq!(repick(&moved, SignedIn::As(now)), other);
    repick(&moved, SignedIn::Nobody).unwrap();

    desk.restart();
    let row = desk.work.list().unwrap().remove(0);
    assert!(row.can_continue, "{row:?}");
    desk.work.continue_task(row.id, SIZE).unwrap();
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
    desk.work.accounts.rename(account, "Work").unwrap();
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
            account: AccountId::Own(account),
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

/// Hands the status line of its settings what `<account's folder>.usage` holds, once `answer` is there.
const TELLS_USAGE: &str = r#"#!/bin/sh
for one; do case $one in --sett*=*) settings=${one#*=} ;; esac; done
until [ -e "$HOME/answer" ]; do sleep 0.01; done
[ -z "$settings" ] || /bin/cat "$CLAUDE_CONFIG_DIR.usage" | /bin/sh -c "$(/usr/bin/plutil -extract statusLine.command raw -o - "$settings")" >> "$HOME/said/lines"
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
        let usage = format!(
            r#"{{"rate_limits":{{"five_hour":{{"used_percentage":{percent},"resets_at":{resets_at}}}}}}}"#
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
    desk.work.settings.have_begun = <[Uuid]>::to_vec;
    assert_eq!(usage(&desk), Usage::NotGiven);
}
