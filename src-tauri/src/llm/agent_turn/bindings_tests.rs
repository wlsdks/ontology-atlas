//! The TypeScript copy of the agent turn's messages is generated from the Rust types by `ts-rs`
//! and committed; this test fails while the two differ. Regenerate with
//! `AGENT_TURN_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml agent_turn::bindings`.

use std::path::Path;

use ts_rs::{Config, TS};

use super::next_step::NEXT_STEP_MAX_CHARS;
use super::protocol::{
    AgentTurnArgs, AgentTurnEvent, AgentTurnEventBody, AgentTurnGateArgs, AgentTurnRequest,
    ApplyHeldArgs, ApplyHeldReply, CitedParagraph, GateAnswer, Grounding, NoticeCode, ProviderName,
    ShownKind, ToolArgs, ToolGate, ToolOutcome, ToolsCloseArgs, TurnErrorCode,
};
use super::rounds::{AGENT_ROUND_CAP, AGENT_TURN_VAULT_CHAR_CAP};

const BINDINGS: &str = "src/shared/lib/llm-connection/agent-turn-protocol.ts";
const WRITE_ENV: &str = "AGENT_TURN_WRITE_BINDINGS";

fn declaration<T: TS>(config: &Config) -> String {
    format!(
        "{}export {}\n",
        T::docs().unwrap_or_default(),
        T::decl(config)
    )
}

fn generated_bindings() -> String {
    let config = Config::new();
    [
        format!(
            "// Generated from `src-tauri/src/llm/agent_turn/` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml agent_turn::bindings`.\n"
        ),
        declaration::<ProviderName>(&config),
        declaration::<AgentTurnRequest>(&config),
        declaration::<AgentTurnArgs>(&config),
        declaration::<GateAnswer>(&config),
        declaration::<AgentTurnGateArgs>(&config),
        declaration::<ApplyHeldArgs>(&config),
        declaration::<ApplyHeldReply>(&config),
        declaration::<ToolsCloseArgs>(&config),
        declaration::<Grounding>(&config),
        declaration::<CitedParagraph>(&config),
        declaration::<ToolOutcome>(&config),
        declaration::<ToolGate>(&config),
        declaration::<ShownKind>(&config),
        declaration::<NoticeCode>(&config),
        declaration::<TurnErrorCode>(&config),
        declaration::<ToolArgs>(&config),
        declaration::<AgentTurnEventBody>(&config),
        declaration::<AgentTurnEvent>(&config),
        format!(
            "/** Rounds an ordinary turn may take. */\nexport const AGENT_ROUND_CAP = {AGENT_ROUND_CAP};\n"
        ),
        format!(
            "/** Folder characters (UTF-16 code units) one turn may send before it stops reading. */\nexport const AGENT_TURN_VAULT_CHAR_CAP = {AGENT_TURN_VAULT_CHAR_CAP};\n"
        ),
        format!(
            "/** How much of a next step fits on one chip, in UTF-16 code units. */\nexport const NEXT_STEP_MAX_CHARS = {NEXT_STEP_MAX_CHARS};\n"
        ),
    ]
    .join("\n")
    .lines()
    .map(|line| format!("{}\n", line.trim_end()))
    .collect()
}

#[test]
fn the_committed_typescript_bindings_match_the_rust_types() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join(BINDINGS);
    let generated = generated_bindings();
    if std::env::var_os(WRITE_ENV).is_some() {
        std::fs::write(&path, &generated).unwrap();
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml agent_turn::bindings`"
    );
}

/// The command arguments read the panel's camelCase and refuse a field they do not know, so a
/// renamed field fails loudly instead of arriving empty.
#[test]
fn command_arguments_read_the_panel_s_fields_and_refuse_unknown_ones() {
    let args: AgentTurnArgs = serde_json::from_str(
        r#"{"requestId":"r1","turn":{"conversationId":"c1","vaultPath":"/vault","provider":"local",
        "baseUrl":"http://127.0.0.1:11434","model":"qwen3:8b","system":"s","question":"q",
        "screenContextBlock":"b","construction":true}}"#,
    )
    .unwrap();
    assert_eq!(args.request_id, "r1");
    assert_eq!(args.turn.provider, ProviderName::Local);
    assert!(args.turn.construction);

    let gate: AgentTurnGateArgs = serde_json::from_str(
        r#"{"requestId":"r1","callId":"call-1","answer":{"kind":"write","apply":false,"mayPreview":true}}"#,
    )
    .unwrap();
    assert_eq!(
        (gate.request_id.as_str(), gate.call_id.as_str(), gate.answer),
        (
            "r1",
            "call-1",
            GateAnswer::Write {
                apply: false,
                may_preview: true
            }
        )
    );

    let held: ApplyHeldArgs = serde_json::from_str(
        r#"{"vaultPath":"/vault","conversationId":"c1","heldId":"call-1-1","agent":null}"#,
    )
    .unwrap();
    assert_eq!(
        (
            held.vault_path.as_str(),
            held.conversation_id.as_str(),
            held.held_id.as_str(),
            held.agent
        ),
        ("/vault", "c1", "call-1-1", None)
    );
    let close: ToolsCloseArgs = serde_json::from_str(r#"{"conversationId":"c1"}"#).unwrap();
    assert_eq!(close.conversation_id, "c1");

    assert!(serde_json::from_str::<ToolsCloseArgs>(r#"{"conversationId":"c1","x":1}"#).is_err());
    assert!(
        serde_json::from_str::<AgentTurnGateArgs>(
            r#"{"requestId":"r1","callId":"c","answer":{"kind":"apply","apply":true}}"#
        )
        .is_err()
    );
}
