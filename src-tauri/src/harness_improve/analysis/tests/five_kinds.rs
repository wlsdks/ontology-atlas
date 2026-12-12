//! The five kinds from before waiting turns and overlap read every fixture as they did: their
//! figures and instances per session fixture, and the findings over those rows and over the
//! four-week ledger, byte for byte against `harness-improve-five-kinds.json`, which the reader
//! wrote before the two kinds existed.

use super::{fixture, read, T0};
use crate::harness_improve::analysis::{findings, DAY_MS, SETTLE_MS};
use crate::harness_improve::contract::{FindingsInput, Kind, Ledger, SessionRow};
use serde_json::{json, Value};

const FIVE: [Kind; 5] = [
    Kind::LongSession,
    Kind::BigOutput,
    Kind::RepeatCommand,
    Kind::WideSubagent,
    Kind::LongCall,
];

const SESSIONS: [&str; 11] = [
    "big-output.jsonl",
    "long-calls.jsonl",
    "long-session-context-over.jsonl",
    "long-session-typed-over.jsonl",
    "long-session-under.jsonl",
    "missing-usage.jsonl",
    "one-turn-three-records.jsonl",
    "planted.jsonl",
    "repeat-command.jsonl",
    "a000000a-1111-4222-8333-00000000000a/subagents/agent-awide0000000001.jsonl",
    "a000000a-1111-4222-8333-00000000000a/subagents/agent-anarrow00000002.jsonl",
];

fn five_of(row: &SessionRow) -> Value {
    let figures: Vec<Value> = row
        .figures
        .iter()
        .filter(|figure| FIVE.contains(&figure.kind))
        .map(|figure| serde_json::to_value(figure).unwrap_or_default())
        .collect();
    let largest: Vec<Value> = row
        .largest
        .iter()
        .filter(|instance| FIVE.contains(&instance.kind))
        .map(|instance| serde_json::to_value(instance).unwrap_or_default())
        .collect();
    json!({ "figures": figures, "largest": largest })
}

fn measured() -> Value {
    let rows: Vec<SessionRow> = SESSIONS.iter().map(|name| read(name)).collect();
    let per_file: Vec<Value> = SESSIONS
        .iter()
        .zip(&rows)
        .map(|(name, row)| json!({ "file": name, "five": five_of(row) }))
        .collect();
    let over_fixtures = findings(&FindingsInput {
        now_ms: T0 + DAY_MS + SETTLE_MS,
        sessions: rows,
        ..FindingsInput::default()
    });
    let text = std::fs::read_to_string(fixture("harness-improve-ledger/four-weeks.json"))
        .unwrap_or_default();
    let ledger: Ledger = serde_json::from_str(&text).unwrap_or_default();
    let last = ledger
        .sessions
        .iter()
        .map(|row| row.changed_at_ms)
        .max()
        .unwrap_or(0);
    let over_ledger = findings(&FindingsInput {
        now_ms: last + DAY_MS,
        sessions: ledger.sessions.clone(),
        keeps: ledger.keeps.clone(),
        ..FindingsInput::default()
    });
    json!({
        "sessions": per_file,
        "findingsOverFixtures": over_fixtures,
        "findingsOverLedger": over_ledger,
    })
}

#[test]
fn the_five_kinds_read_every_fixture_as_before() {
    let path = fixture("harness-improve-five-kinds.json");
    let now = serde_json::to_string_pretty(&measured()).unwrap_or_default() + "\n";
    if std::env::var_os("HARNESS_IMPROVE_WRITE_FIVE_KINDS").is_some() {
        std::fs::write(&path, &now).unwrap_or_default();
    }
    let before = std::fs::read_to_string(&path).unwrap_or_default();
    assert_eq!(now, before);
}
