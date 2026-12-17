//! The TypeScript copy of the Compile turn's messages and limits, generated from the Rust types
//! and committed; this test fails while the two differ. Regenerate with
//! `AGENT_TURN_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml agent_turn::compile::bindings`.

use std::path::Path;

use ts_rs::{Config, TS};

use super::protocol::{
    CompilePage, CompileSource, CompileSourceRefusal, CompileTurnArgs, CompileTurnEnd,
    CompileTurnRequest, PageSnapshot, ProposalProblem, ProposalSection, UnreadSource,
    WikiPageProposal,
};
use super::source_text::{PARSER_FORMATS, READABLE_FORMATS};
use super::{COMPILE_PAGES_PER_TURN, COMPILE_ROUND_CAP};

const BINDINGS: &str = "src/features/vault-agent/model/compile/compile-turn-protocol.ts";
const WRITE_ENV: &str = "AGENT_TURN_WRITE_BINDINGS";

fn declaration<T: TS>(config: &Config) -> String {
    format!(
        "{}export {}\n",
        T::docs().unwrap_or_default(),
        T::decl(config)
    )
}

fn format_list(name: &str, doc: &str, formats: &[&str]) -> String {
    let lines: String = formats
        .iter()
        .map(|format| format!("  '{format}',\n"))
        .collect();
    format!("/** {doc} */\nexport const {name}: readonly string[] = [\n{lines}];\n")
}

fn generated_bindings() -> String {
    let config = Config::new();
    [
        format!(
            "// Generated from `src-tauri/src/llm/agent_turn/compile/` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml agent_turn::compile::bindings`.\n\nimport type {{ TurnErrorCode }} from '@/shared/lib/llm-connection/agent-turn-protocol';\n"
        ),
        declaration::<CompileSource>(&config),
        declaration::<CompilePage>(&config),
        declaration::<CompileTurnRequest>(&config),
        declaration::<CompileTurnArgs>(&config),
        declaration::<CompileSourceRefusal>(&config),
        declaration::<PageSnapshot>(&config),
        declaration::<ProposalProblem>(&config),
        declaration::<ProposalSection>(&config),
        declaration::<UnreadSource>(&config),
        declaration::<WikiPageProposal>(&config),
        declaration::<CompileTurnEnd>(&config),
        format!(
            "/** Pages one turn may propose, and sources its prompt names. */\nexport const COMPILE_SOURCES_PER_TURN = {COMPILE_PAGES_PER_TURN};\n"
        ),
        format!(
            "/** Round trips one turn may make before it is asked to wrap up. */\nexport const COMPILE_ROUND_CAP = {COMPILE_ROUND_CAP};\n"
        ),
        format_list(
            "READABLE_SOURCE_FORMATS",
            "Formats the local model reads as text.",
            &READABLE_FORMATS,
        ),
        format_list(
            "PARSER_SOURCE_FORMATS",
            "Formats the local model is refused by name, because they need a parser.",
            &PARSER_FORMATS,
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
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml agent_turn::compile::bindings`"
    );
}

#[test]
fn the_command_reads_the_library_s_fields_and_refuses_unknown_ones() {
    let text = r#"{"requestId":"r1","turn":{"vaultPath":"/vault","baseUrl":"http://127.0.0.1:11434",
        "model":"qwen3:8b","brief":"b","targets":["sources/a.md"],"reviewPages":["wiki/a"],
        "sources":[{"path":"sources/a.md","format":"md"}],"pages":[{"slug":"wiki/a","title":"A"}]}}"#;
    let args: CompileTurnArgs = serde_json::from_str(text).unwrap();
    assert_eq!(args.request_id, "r1");
    assert_eq!(args.turn.sources[0].format, "md");
    assert_eq!(args.turn.pages[0].slug, "wiki/a");
    let planted = text.replace(r#""title":"A""#, r#""title":"A","text":"planted""#);
    assert!(serde_json::from_str::<CompileTurnArgs>(&planted).is_err());
}
