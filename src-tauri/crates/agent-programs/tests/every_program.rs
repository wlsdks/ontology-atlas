//! [T11] What Atlas counts on of every program it knows, and the page's table of them.

#![expect(
    clippy::disallowed_methods,
    reason = "this test reads and writes a generated source file, which is no vault"
)]

use std::collections::HashSet;
use std::fmt::Write;
use std::path::Path;

use agent_programs::{Mark, ModeNews, OpensIn, PLAIN_AGENTS, PROGRAMS, Program, RunningTurn};
use serde_json::{Value, json};

const GENERATED: &str = "src/shared/contract/agent-programs.ts";
const COMMAND: &str = "ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-programs --test every_program";

/// The part and the case, for each promise a program's file breaks.
fn broken(program: &Program) -> Vec<&'static str> {
    let is_held_by_its_mode = program.opens_in == OpensIn::AskingMode;
    let sign_in = program.sign_in_command.unwrap_or(program.command);
    let mut broken = Vec::new();
    let mut holds = |is_kept: bool, case| {
        if !is_kept {
            broken.push(case);
        }
    };
    holds(
        is_held_by_its_mode || program.settings_make_it_ask,
        "conversation: neither its settings nor its mode make it ask",
    );
    holds(
        sign_in.split(' ').next() == Some(program.command),
        "sign-in: it signs in by another program",
    );
    holds(
        ![
            program.id,
            program.name,
            program.tool,
            program.provider,
            program.command,
            program.asking_mode,
        ]
        .contains(&""),
        "names: one is empty",
    );
    broken
}

#[test]
fn every_program_keeps_what_atlas_counts_on() {
    for program in &PROGRAMS {
        assert_eq!(broken(program), Vec::<&str>::new(), "[T11] {}", program.id);
    }
    let ids: HashSet<_> = PROGRAMS.iter().map(|program| program.id).collect();
    assert_eq!(ids.len(), PROGRAMS.len(), "[T11] one id is two programs");
}

#[test]
fn a_program_that_nothing_makes_ask_is_refused() {
    let mut program = PROGRAMS[0];
    program.settings_make_it_ask = false;
    assert_eq!(broken(&program).len(), 1);
}

fn row(program: &Program) -> Value {
    json!({
        "id": program.id,
        "name": program.name,
        "provider": program.provider,
        "command": program.command,
        "signInCommand": program.sign_in_command,
        "settingsMakeItAsk": program.settings_make_it_ask,
        "readsServersFrom": program.reads_servers_from,
        "askingMode": program.asking_mode,
        "opensInAskingMode": program.opens_in == OpensIn::AskingMode,
        "tellsModeChangesFirst": program.mode_news == ModeNews::BeforeTheAnswer,
        "tool": program.tool,
        "hasItsMark": program.mark == Mark::ItsMakers,
        "taskPicksAccount": program.task_picks_account,
        "asksToTrustHooks": program.asks_to_trust_hooks,
        "asksInARunningTurn": program.running_turn == RunningTurn::AsksFromNowOn,
    })
}

fn page_table() -> String {
    let mut table = format!(
        "// Generated from the crate `agent-programs`; do not edit. Regenerate with\n// `{COMMAND}`.\n\n\
         /** What the page asks of each agent program Atlas has a recording of; no other is in it. */\n\
         export const AGENT_PROGRAMS = [\n"
    );
    for program in &PROGRAMS {
        writeln!(table, "  {},", row(program)).expect("a String takes it");
    }
    table.push_str(
        "] as const;\n\n/** The agents Atlas only starts in a terminal. */\nexport const PLAIN_AGENTS = [\n",
    );
    for agent in &PLAIN_AGENTS {
        let named = json!({ "id": agent.id, "name": agent.name });
        writeln!(table, "  {named},").expect("a String takes it");
    }
    table.push_str("] as const;\n");
    table
}

#[test]
fn the_pages_table_is_written_from_the_programs() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join(GENERATED);
    let generated = page_table();
    if std::env::var_os("ATLAS_WRITE_CONTRACT").is_some() {
        std::fs::write(&path, &generated).expect("the TypeScript file is written");
    }
    let committed = std::fs::read_to_string(&path).unwrap_or_default();
    assert!(
        committed.replace("\r\n", "\n") == generated,
        "[T5] {GENERATED} differs from the programs; run `{COMMAND}`"
    );
}
