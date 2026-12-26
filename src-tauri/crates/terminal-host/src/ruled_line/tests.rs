use std::sync::Arc;

use agent_talk::SessionName;
use uuid::Uuid;

use super::*;
use crate::ruled_run::{ModelName, Servers};

const HOSTILE: &str = "\"; touch /tmp/x; $(id) `id` 'q'";

fn run() -> RuledRun {
    RuledRun {
        start: RuledStart::Anew(Uuid::nil()),
        message: HOSTILE.into(),
        instructions: None,
        rules: Arc::new(|_| Some(serde_json::Map::new())),
        servers: Servers::default(),
        tools: Tools::TheUsual,
        settings: OwnSettings::AreRead,
        mode: Mode::Asks,
        model: None,
        atlas_server: None,
        lets_go: None,
    }
}

fn line(run: &RuledRun) -> String {
    let told = ruled_line(Path::new("/bin/zsh"), run, &AgentMarks::new()).unwrap();
    let (name, message) = told.variable.unwrap();
    assert_eq!((name, message), (FIRST_MESSAGE, run.message.clone().into()));
    told.line
}

#[test]
fn nothing_a_person_wrote_is_in_the_line_and_the_mode_is_always_named() {
    let mut asked = run();
    asked.instructions = Some(HOSTILE.into());
    asked.servers.0.insert(
        HOSTILE.into(),
        serde_json::json!({ "env": { "TOKEN": HOSTILE } }),
    );
    let shown = line(&asked);
    assert!(!shown.contains("touch"));
    assert!(shown.contains(" --permission-mode default "));
    asked.mode = Mode::Plans;
    assert!(line(&asked).contains(" --permission-mode plan "));
}

#[test]
fn each_choice_is_one_option_and_only_where_it_was_made() {
    let plain = line(&run());
    for option in [
        "--model",
        "--tools",
        "--disallowedTools",
        "--setting-sources",
        "--append-system-prompt-file",
        "--resume",
    ] {
        assert!(!plain.contains(option), "{option}");
    }
    let mut chosen = run();
    chosen.start = RuledStart::GoesOn(SessionName::read("a-1").unwrap());
    chosen.model = ModelName::read("opus[1m]");
    chosen.tools = Tools::None;
    chosen.settings = OwnSettings::AreLeftOut;
    chosen.instructions = Some("x".into());
    let shown = line(&chosen);
    for option in [
        " --resume a-1 ",
        " --model 'opus[1m]' ",
        r#" --tools "" --disallowedTools "mcp__*" "#,
        r#" --setting-sources "" "#,
        r#" --append-system-prompt-file "$atlas_run/instructions.txt" "#,
    ] {
        assert!(shown.contains(option), "{option}");
    }
    assert!(!shown.contains("--session-id"));
}

#[test]
fn a_message_no_program_can_be_started_with_is_refused() {
    for message in ["a\0b".to_owned(), "x".repeat(LONGEST_FIRST_MESSAGE + 1)] {
        let asked = RuledRun { message, ..run() };
        let told = ruled_line(Path::new("/bin/zsh"), &asked, &AgentMarks::new());
        assert!(matches!(told, Err(Refusal::MessageNotCarried)));
    }
}
