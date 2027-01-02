//! An agent that Atlas only starts, by a stand-in whose words are made up. No agent of a person runs here.

use agent_programs::{PLAIN_WITH_STATUS, plain_agent};

use super::*;
use crate::{BlockedBy, PlainStart, ProgramState, ToldByAgent};

const SHELLS: [&str; 2] = ["/bin/zsh", "/bin/bash"];

fn starts(id: &str, goes_on: bool, message: &str) -> Program {
    let start = PlainStart {
        session: Uuid::nil(),
        goes_on,
        message: message.into(),
    };
    Program::Plain(plain_agent(id).unwrap(), start)
}

fn told(desk: &Desk, id: &str) -> ToldByAgent {
    desk.listed(id).told.expect("it is a plain agent")
}

#[track_caller]
fn stands(desk: &Desk, id: &str, state: Option<ProgramState>) {
    let is_so = || told(desk, id).state == state;
    until(&format!("{state:?}"), is_so, || {
        format!("{:?}", told(desk, id))
    });
}

#[test]
fn it_gets_the_message_whole_and_what_it_says_of_itself_is_told() {
    for shell in SHELLS {
        let desk = Desk::with(shell);
        desk.program("copilot", PLAIN_WITH_STATUS);
        let message = "--help \"; echo $(id)\nsecond line";
        let id = desk.open(starts("copilot", false, message));
        let screen = desk.watch(&id);
        let text = screen.wait_for("understood");
        assert!(
            text.contains("given=[--session-id]\r\ngiven=[00000000-0000-0000-0000-000000000000]"),
            "{text:?}"
        );
        assert!(
            text.contains("given=[--interactive=--help \"; echo $(id)\r\nsecond line]"),
            "{text}"
        );
        assert_eq!(desk.listed(&id).kind, Kind::Agent);
        let blocked = |by| Some(ProgramState::Blocked(Some(by)));
        for (line, state) in [
            ("state=working", Some(ProgramState::Working)),
            (
                "state=blocked:kind=permission",
                blocked(BlockedBy::Permission),
            ),
            ("state=blocked:kind=question", blocked(BlockedBy::Question)),
            ("state=done", Some(ProgramState::Done)),
        ] {
            desk.run(&id, line);
            stands(&desk, &id, state);
        }
        desk.run(&id, "state=working");
        stands(&desk, &id, Some(ProgramState::Working));
        desk.run(&id, "quit 3");
        until(
            "its end",
            || desk.listed(&id).agent == Some(Agent::Left(3)),
            || screen.text(),
        );
        stands(&desk, &id, None);
        screen.wait_for("ready> ");
        desk.run(&id, r"printf '\033]7501;state=done\007'; echo sa''id");
        screen.wait_for("said\r\n");
        assert_eq!(told(&desk, &id).state, None, "a shell speaks for no agent");
    }
}

#[test]
fn a_later_start_goes_on_and_sends_nothing() {
    let desk = Desk::with("/bin/zsh");
    desk.program("agy", PLAIN_WITH_STATUS);
    let id = desk.open(starts("antigravity", true, ""));
    let text = desk.watch(&id).wait_for("understood");
    assert!(text.contains("given=[--continue]\r\n\x1b]7501"), "{text}");
    assert_eq!(told(&desk, &id).state, None);
}

#[test]
fn one_that_is_not_there_is_told_as_none_started() {
    let desk = Desk::with("/bin/zsh");
    let id = desk.open(starts("opencode", false, "look"));
    let left = || desk.listed(&id).agent == Some(Agent::Left(127));
    until("no program", left, String::new);
    assert_eq!(told(&desk, &id).state, None);
}

#[test]
fn a_program_that_repeats_all_it_reads_is_answered_once() {
    let desk = Desk::with("/bin/zsh");
    desk.program(
        "copilot",
        "#!/bin/sh\nstty raw -echo\nprintf '\\033]7501;?\\007'\nexec cat\n",
    );
    let id = desk.open(starts("copilot", false, ""));
    let screen = desk.watch(&id);
    screen.wait_for("7501;?:states");
    thread::sleep(Duration::from_millis(300));
    assert_eq!(screen.text().matches("7501;?:states").count(), 1);
}
