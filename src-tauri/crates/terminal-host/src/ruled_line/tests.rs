use std::sync::Arc;

use agent_programs::ClaudeCode;
use agent_talk::program::{Attaches, Effort, Mode, ModelName, Settings, Tools};
use agent_talk::{SessionName, TurnLimit};
use uuid::Uuid;

use super::*;
use crate::ruled_run::Servers;

const HOSTILE: &str = "\"; touch /tmp/x; $(id) `id` 'q'";

fn run() -> RuledRun {
    RuledRun {
        program: &ClaudeCode,
        start: RuledStart::Anew(Uuid::nil()),
        message: Some(HOSTILE.into()),
        instructions: None,
        rules: Arc::new(|_| Some(serde_json::Map::new())),
        servers: Servers::default(),
        settings: Settings::ThePersons,
        tools: Tools::TheUsual,
        attaches: Attaches::WhatIsNamed,
        mode: Mode::Asks,
        model: None,
        effort: None,
        atlas_server: None,
        limit: TurnLimit::Follows,
        message_id: Uuid::nil(),
        written_by: None,
        limit_of_talk: TurnLimit::Follows,
        judge: None,
    }
}

fn line(run: &RuledRun) -> String {
    let told = ruled_line(
        Path::new("/bin/zsh"),
        run,
        OnAccount::TheTerminals,
        &AgentMarks::new(),
    )
    .unwrap();
    let (name, message) = told.variable.unwrap();
    assert_eq!(
        (name, message),
        (FIRST_MESSAGE, run.message.clone().unwrap().into())
    );
    told.line
}

#[test]
fn nothing_a_person_wrote_is_in_the_line() {
    let mut asked = run();
    asked.instructions = Some(HOSTILE.into());
    asked.servers.0.insert(
        HOSTILE.into(),
        serde_json::json!({ "env": { "TOKEN": HOSTILE } }),
    );
    let shown = line(&asked);
    assert!(!shown.contains("touch"));
}

#[test]
fn a_run_of_its_rules_alone_reads_no_other_settings() {
    let settings = Settings::TheRulesAlone;
    let alone = line(&RuledRun { settings, ..run() });
    assert!(alone.contains(r#" --setting-sources "" "#));
    assert!(!line(&run()).contains("--setting-sources"));
}

#[test]
fn a_mode_is_named_only_where_the_person_picked_one() {
    let with = |mode: Mode| line(&RuledRun { mode, ..run() });
    assert!(!with(Mode::ThePersons).contains("--permission-mode"));
    for (mode, named) in [
        (Mode::Asks, "default"),
        (Mode::AcceptsEdits, "acceptEdits"),
        (Mode::Plans, "plan"),
        (Mode::Auto, "auto"),
        (Mode::DeniesWhatWouldAsk, "dontAsk"),
        (Mode::BypassesPermissions, "bypassPermissions"),
    ] {
        assert!(with(mode).contains(&format!(" --permission-mode {named} ")));
    }
}

#[test]
fn each_choice_is_one_option_and_only_where_it_was_made() {
    let plain = line(&run());
    for option in [
        "--model",
        "--tools",
        "--strict-mcp-config",
        "CLAUDE_CODE_",
        "--disallowedTools",
        "--setting-sources",
        "--append-system-prompt-file",
        "--resume",
    ] {
        assert!(!plain.contains(option), "{option}");
    }
    let attaches = Attaches::Nothing;
    let of_a_round = line(&RuledRun { attaches, ..run() });
    assert!(of_a_round.contains(" CLAUDE_CODE_DISABLE_ATTACHMENTS=1 'claude' "));
    assert_eq!(of_a_round.matches("CLAUDE_CODE_").count(), 1);
    let mut chosen = run();
    chosen.start = RuledStart::GoesOn(SessionName::read("a-1").unwrap());
    chosen.model = ModelName::read("opus[1m]");
    chosen.effort = Effort::read("xhigh");
    chosen.tools = Tools::None;
    chosen.instructions = Some("x".into());
    let shown = line(&chosen);
    for option in [
        " --resume a-1 ",
        " --model 'opus[1m]' --effort 'xhigh' ",
        r#" --tools "" --strict-mcp-config --disable-slash-commands --disallowedTools "mcp__*" "#,
        r#" --append-system-prompt-file "$atlas_run/instructions.txt" "#,
    ] {
        assert!(shown.contains(option), "{option}");
    }
    assert!(!shown.contains("--session-id"));
}

#[test]
fn a_message_no_program_can_be_started_with_is_refused() {
    for message in ["a\0b".to_owned(), "x".repeat(LONGEST_FIRST_MESSAGE + 1)] {
        let asked = RuledRun {
            message: Some(message),
            ..run()
        };
        let told = ruled_line(
            Path::new("/bin/zsh"),
            &asked,
            OnAccount::TheTerminals,
            &AgentMarks::new(),
        );
        assert!(matches!(told, Err(Refusal::MessageNotCarried)));
    }
}
