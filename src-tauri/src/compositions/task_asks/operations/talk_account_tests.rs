//! Conversations on two accounts of Claude Code, each a folder the stand-in keeps its conversations in.

#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a test fails by panicking"
)]

use std::fs;
use std::time::Duration;

use agent_accounts::{AccountId, SignedIn};
use serde_json::{Value, json};
use uuid::Uuid;

use super::*;
use crate::compositions::task_asks::tests::{
    panel::{GIT_IS_SILENT, PanelDesk},
    until,
};

fn address(name: &str) -> String {
    format!("{name}@x")
}

impl PanelDesk {
    /// On the list, and signed in as `<name>@x`.
    fn account(&self, name: &str) -> Uuid {
        let folder = self.at(name);
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join(".claude.json"), "{}").unwrap();
        fs::write(folder.join("who"), address(name)).unwrap();
        let found = self.accounts.found_one(&folder).unwrap();
        let signed_in = SignedIn::As(Some(address(name)));
        self.accounts.add(found.id, &signed_in, None).unwrap();
        found.id
    }

    fn opens_new_on(&self, account: Uuid) {
        self.accounts
            .open_new_tasks_on(AccountId::Own(account))
            .unwrap();
    }

    /// The folder that the run was told to take for its account. `Null` for the terminal's own.
    fn ran_on(&self, run: usize) -> Value {
        self.seen(run)["env"]["CLAUDE_CONFIG_DIR"].clone()
    }

    fn answers(&self, opened: Option<&Value>) -> Value {
        let input = json!({ "of": self.of(None), "opened": opened });
        let input = serde_json::from_value(input).unwrap();
        let budget = Budget::of(Duration::from_secs(5));
        let told = Fetches::<TalkAccount>::fetch(&self.reads, input, &budget).unwrap();
        serde_json::to_value(told).unwrap()["account"].clone()
    }

    fn refused(&self, asked: &Value) -> String {
        self.opens(asked).unwrap_err()
    }
}

fn of_the_list(name: &str) -> Value {
    json!({ "kind": "of-the-list", "name": address(name) })
}

#[test]
fn a_new_conversation_opens_on_the_account_of_a_new_task_of_its_project() {
    let desk = PanelDesk::new();
    assert_eq!(desk.answers(None), Value::Null, "there is one alone");
    let (first, second) = (desk.account("first"), desk.account("second"));
    desk.opens(&desk.new_talk()).unwrap();
    assert_eq!(desk.ran_on(0), Value::Null);
    let of_the_terminal = |name: Option<&str>| json!({ "kind": "the-terminals", "name": name });
    assert_eq!(desk.answers(None), of_the_terminal(None));
    let terminal = AccountId::Terminal;
    desk.accounts.rename(terminal, "Home").unwrap();
    assert_eq!(desk.answers(None), of_the_terminal(Some("Home")));
    desk.accounts.rename(terminal, "").unwrap();
    assert_eq!(desk.answers(None), of_the_terminal(None));

    desk.opens_new_on(first);
    desk.opens(&desk.new_talk()).unwrap();
    assert_eq!(desk.ran_on(1), json!(desk.at("first")));
    assert_eq!(desk.answers(None), of_the_list("first"));

    let second = AccountId::Own(second);
    desk.accounts.use_in_project(second, &desk.vault()).unwrap();
    let mut unseen = desk.new_talk();
    unseen["run"] = json!({ "kind": "without-tools" });
    for asked in [desk.new_talk(), unseen] {
        let run = 2 + usize::from(asked["run"]["kind"] == "without-tools");
        desk.opens(&asked).unwrap();
        assert_eq!(desk.ran_on(run), json!(desk.at("second")));
    }
    assert_eq!(desk.answers(None), of_the_list("second"));
}

#[test]
fn a_conversation_keeps_the_account_it_began_on_whatever_becomes_of_the_list() {
    let mut desk = PanelDesk::new();
    let of_the_terminal = desk.new_talk();
    desk.said(&of_the_terminal);
    let (first, second) = (desk.account("first"), desk.account("second"));
    desk.opens_new_on(first);
    let of_the_first = desk.new_talk();
    desk.said(&of_the_first);

    desk.opens_new_on(second);
    desk.said(&desk.going_on(&of_the_terminal));
    assert_eq!(desk.ran_on(2), Value::Null);
    desk.said(&desk.going_on(&of_the_first));
    assert_eq!(desk.ran_on(3), json!(desk.at("first")));

    desk.accounts.take_off(first).unwrap();
    desk.starts_again();
    let id = &of_the_first["id"];
    assert_eq!(desk.answers(Some(id)), of_the_list("first"));
    assert_eq!(desk.answers(None), of_the_list("second"));
    let terminal = desk.said(&desk.going_on(&of_the_first));
    assert_eq!(desk.ran_on(4), json!(desk.at("first")));

    // What is said after a clear is another conversation of the same agent.
    let clears = [
        json!({ "hook_event_name": "SessionEnd" }),
        json!({ "hook_event_name": "SessionStart", "source": "clear", "session_id": "s-2" }),
        json!({ "hook_event_name": "UserPromptSubmit", "prompt": "anew" }),
        json!({ "hook_event_name": "Stop", "last_assistant_message": "b", "background_tasks": [] }),
    ];
    desk.reports(4, &clears);
    until("the line of the second one", || {
        desk.list(&desk.of(None))
            .iter()
            .any(|line| line["words"] == "anew")
    });
    desk.said(&desk.going_on_in(&of_the_first, &terminal));
    assert_eq!(desk.ran_on(5), json!(desk.at("first")));
}

#[test]
fn a_folder_that_is_gone_is_refused_until_it_is_chosen_again() {
    let mut desk = PanelDesk::new();
    let first = desk.account("first");
    desk.opens_new_on(first);
    let talk = desk.new_talk();
    desk.said(&talk);
    desk.starts_again();
    fs::rename(desk.at("first"), desk.at("moved")).unwrap();
    for asked in [desk.new_talk(), desk.going_on(&talk)] {
        assert_eq!(desk.refused(&asked), "talk-open-account-folder-gone");
    }
    // Which one it is stays known, and nobody takes the conversation for lost.
    for opened in [None, Some(&talk["id"])] {
        assert_eq!(desk.answers(opened), of_the_list("first"));
    }
    assert_eq!(desk.list(&desk.of(None))[0]["goesOn"], "may-go-on");

    let moved = desk.at("moved");
    let signed_in = SignedIn::As(Some(address("first")));
    let folder = moved.to_str().unwrap();
    desk.accounts.repick(first, folder, &signed_in).unwrap();
    desk.said(&desk.going_on(&talk));
    assert_eq!(desk.ran_on(1), json!(moved));
}

#[test]
fn no_other_account_opens_in_the_place_of_the_one_that_was_chosen() {
    let desk = PanelDesk::new();
    let (first, second) = (desk.account("first"), desk.account("second"));
    desk.opens_new_on(first);
    let talk = desk.new_talk();
    let runs = desk.said(&talk);

    fs::write(desk.at("first/who"), address("kim")).unwrap();
    for asked in [desk.new_talk(), desk.going_on(&talk)] {
        assert_eq!(desk.refused(&asked), "talk-open-account-is-another");
    }
    let own = AccountId::Own(second);
    desk.accounts.use_in_project(own, &desk.vault()).unwrap();
    desk.accounts.take_off(second).unwrap();
    assert_eq!(
        desk.refused(&desk.new_talk()),
        "talk-open-account-not-listed"
    );
    fs::write(desk.at("accounts/accounts.json"), "{").unwrap();
    assert_eq!(
        desk.refused(&desk.new_talk()),
        "talk-open-account-list-unreadable"
    );
    assert!(
        desk.runs(&runs),
        "what was refused ended the agent that runs"
    );
    assert!(!desk.has(1, "seen"), "an agent was started");
}

#[test]
fn an_account_whose_sign_in_the_person_accepted_goes_on_under_its_new_name() {
    let desk = PanelDesk::new();
    let first = desk.account("first");
    desk.opens_new_on(first);
    let talk = desk.new_talk();
    desk.said(&talk);

    fs::write(desk.at("first/who"), address("kim")).unwrap();
    let kim = SignedIn::As(Some(address("kim")));
    desk.accounts.told(AccountId::Own(first), &kim).unwrap();
    let accepted = desk.accounts.accept(AccountId::Own(first), &address("kim"));
    accepted.unwrap();
    for opened in [None, Some(&talk["id"])] {
        assert_eq!(desk.answers(opened), of_the_list("kim"));
    }
    desk.said(&desk.going_on(&talk));
    assert_eq!(desk.ran_on(1), json!(desk.at("first")));
}

#[test]
fn a_conversation_whose_account_left_the_list_says_so_where_it_cannot_go_on() {
    let desk = PanelDesk::new();
    let first = desk.account("first");
    desk.opens_new_on(first);
    let talk = desk.new_talk();
    desk.said(&talk);
    desk.accounts.take_off(first).unwrap();

    fs::write(desk.at("first/who"), address("kim")).unwrap();
    let refused = desk.refused(&desk.going_on(&talk));
    assert_eq!(refused, "talk-open-account-left-is-another");
    fs::rename(desk.at("first"), desk.at("moved")).unwrap();
    let refused = desk.refused(&desk.going_on(&talk));
    assert_eq!(refused, "talk-open-account-left-folder-gone");
}

#[test]
fn a_project_git_does_not_name_is_refused_only_where_one_has_an_account_of_its_own() {
    let desk = PanelDesk::new();
    let first = desk.account("first");
    desk.opens_new_on(first);
    fs::write(desk.at(GIT_IS_SILENT), "").unwrap();
    desk.opens(&desk.new_talk()).unwrap();
    assert_eq!(desk.ran_on(0), json!(desk.at("first")));

    let own = AccountId::Own(first);
    desk.accounts.use_in_project(own, &desk.vault()).unwrap();
    let refused = desk.refused(&desk.new_talk());
    assert_eq!(refused, "talk-open-project-not-told");
    fs::remove_file(desk.at(GIT_IS_SILENT)).unwrap();
    desk.opens(&desk.new_talk()).unwrap();
}
