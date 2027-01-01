use super::{SALT, T0, figure, fixture, key, read};
use crate::harness_improve::analysis::reader::{MAX_LINE_BYTES, command_hash, read_from};
use crate::harness_improve::analysis::{DAY_MS, Stop, read_session_gated};
use crate::harness_improve::contract::{FsOp, Kind, RecordingConfigFs, SessionFile};
use std::path::PathBuf;

const SUBAGENTS: &str = "a000000a-1111-4222-8333-00000000000a/subagents";

#[test]
fn a_long_session_is_past_150k_context_or_15_typed_messages() {
    let under = read("long-session-under.jsonl");
    assert_eq!(under.typed_messages, 15);
    assert_eq!(under.turns, 16);
    let long = figure(&under, Kind::LongSession);
    assert_eq!((long.count, long.figure, long.cost), (0, Some(0.0), 0.0));

    let context = read("long-session-context-over.jsonl");
    let long = figure(&context, Kind::LongSession);
    assert_eq!(long.count, 1);
    assert_eq!(long.cost, 20_001.0);
    assert_eq!(long.figure, Some(20_001.0 / 3.0));

    let typed = read("long-session-typed-over.jsonl");
    assert_eq!(
        typed.typed_messages, 16,
        "meta, tagged, peer and summary records are not typed"
    );
    assert_eq!(figure(&typed, Kind::LongSession).count, 1);
}

#[test]
fn a_big_output_is_over_15000_characters_and_costs_what_it_kept_in_context() {
    let row = read("big-output.jsonl");
    let big = figure(&row, Kind::BigOutput);
    assert_eq!(
        big.count, 2,
        "15,000 is not over; 15,001 as a string and as text blocks are"
    );
    // Grep's result: a 6,000-token rise carried by 3 turns before the compaction; WebFetch's: 2.
    assert_eq!(big.cost, 6_000.0 * 3.0 + 6_000.0 * 2.0);
    let instances: Vec<(&str, f64)> = row
        .largest
        .iter()
        .filter(|instance| instance.kind == Kind::BigOutput)
        .map(|instance| (instance.name.as_str(), instance.figure))
        .collect();
    assert_eq!(instances, [("Grep", 15_001.0), ("WebFetch", 15_001.0)]);
}

#[test]
fn a_big_output_takes_no_more_of_a_turn_than_the_turn_read() {
    let turn = |id: u32, tokens: u64| {
        format!(
            r#"{{"type":"assistant","timestamp":"2026-12-01T10:00:0{id}.000Z","message":{{"id":"msg_{id}","role":"assistant","content":[{{"type":"tool_use","id":"toolu_{id}","name":"Read","input":{{"file_path":"a.md"}}}}],"usage":{{"input_tokens":{tokens},"output_tokens":1}}}},"sessionId":"a0000004-1111-4222-8333-000000000004"}}"#
        )
    };
    let result = format!(
        r#"{{"type":"user","timestamp":"2026-12-01T10:00:02.000Z","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"toolu_1","content":"{}"}}]}},"sessionId":"a0000004-1111-4222-8333-000000000004"}}"#,
        "a".repeat(15_001)
    );
    // The result added 40,000 tokens; from the third turn on it was dropped without a record.
    let lines = [
        turn(1, 10_000),
        result,
        turn(3, 50_000),
        turn(4, 5_000),
        turn(5, 5_000),
    ]
    .join("\n");
    let file = SessionFile {
        path: PathBuf::from("/nowhere/a0000004-1111-4222-8333-000000000004.jsonl"),
        size: lines.len() as u64,
        changed_at_ms: T0 + DAY_MS,
        subagent: false,
        teammate: false,
    };
    let row = read_from(lines.as_bytes(), &file, &key(1), SALT, None, &mut || true).unwrap();
    assert_eq!(row.context_tokens, 70_000);
    assert_eq!(
        figure(&row, Kind::BigOutput).cost,
        40_000.0 + 5_000.0 + 5_000.0
    );
}

#[test]
fn a_command_repeats_from_its_third_run_in_one_file() {
    let row = read("repeat-command.jsonl");
    let repeat = figure(&row, Kind::RepeatCommand);
    assert_eq!(
        (repeat.count, repeat.figure),
        (1, Some(1.0)),
        "two runs are not a repeat"
    );
    assert_eq!(repeat.cost, 0.5, "the third run took 30 s");
}

#[test]
fn one_command_hashes_differently_under_two_check_keys() {
    let first = command_hash(&key(1), "pnpm test");
    assert_eq!(first, command_hash(&key(1), "pnpm   test"));
    assert_ne!(first, command_hash(&key(2), "pnpm test"));
}

#[test]
fn a_long_call_is_bash_or_agent_over_180_seconds_in_the_foreground() {
    let row = read("long-calls.jsonl");
    let long = figure(&row, Kind::LongCall);
    // Bash 181 s and Agent 200 s; not Bash 180 s, a background Bash or Agent, a 200 s WebFetch or a
    // 600 s question waiting for the person.
    assert_eq!(long.count, 2);
    let past = (1.0 + 20.0) / 60.0;
    assert!((long.figure.unwrap_or(0.0) - past).abs() < 1e-9);
    assert!((long.cost - past).abs() < 1e-9);
    assert_eq!(row.turn_ms, 30 * 60_000);
}

#[test]
fn one_turn_written_as_three_records_counts_once() {
    let row = read("one-turn-three-records.jsonl");
    assert_eq!(row.turns, 1);
    assert_eq!(row.tool_calls, 2);
    assert_eq!(row.context_tokens, 160_003);
    assert_eq!(figure(&row, Kind::LongSession).count, 1);
}

#[test]
fn a_record_without_usage_leaves_the_long_session_figure_unknown() {
    let row = read("missing-usage.jsonl");
    assert_eq!(row.turns, 2);
    assert_eq!(figure(&row, Kind::LongSession).figure, None);
}

#[test]
fn a_subagent_run_counts_its_calls_and_names_its_type() {
    let wide = read(&format!("{SUBAGENTS}/agent-awide0000000001.jsonl"));
    assert!(wide.subagent);
    assert_eq!(
        wide.session8, "a000000a",
        "a run carries its parent session's short id"
    );
    let brief = figure(&wide, Kind::WideSubagent);
    assert_eq!((brief.count, brief.figure), (1, Some(81.0)));
    assert_eq!(
        brief.cost,
        100_000.0 + 101_000.0,
        "turns after the 80th call"
    );
    assert!(wide.figures.iter().all(|own| own.kind != Kind::LongSession));
    let own = wide
        .largest
        .iter()
        .find(|instance| instance.kind == Kind::WideSubagent)
        .map(|instance| instance.name.as_str());
    assert_eq!(own, Some("code-reviewer"));

    let narrow = read(&format!("{SUBAGENTS}/agent-anarrow00000002.jsonl"));
    assert_eq!(
        figure(&narrow, Kind::WideSubagent).count,
        0,
        "80 calls is not over"
    );
    let own = narrow
        .largest
        .iter()
        .find(|instance| instance.kind == Kind::WideSubagent)
        .map(|instance| instance.name.as_str());
    assert_eq!(own, Some("other"), "a type that is a path becomes other");
    assert_ne!(
        wide.id_hash, narrow.id_hash,
        "the file name keys a run's id hash"
    );
}

#[test]
fn odd_tool_and_hook_names_become_other() {
    let row = read("planted.jsonl");
    let hooks: Vec<(&str, u32, u64)> = row
        .hooks
        .iter()
        .map(|hook| (hook.name.as_str(), hook.runs, hook.total_ms))
        .collect();
    assert_eq!(hooks, [("SessionStart:resume", 5, 9_000), ("other", 1, 10)]);
    assert_eq!(row.tool_calls, 3);
    assert_eq!(row.typed_messages, 2);
}

#[test]
fn no_planted_text_leaves_a_session_row() {
    let row = read("planted.jsonl");
    let wide = read(&format!("{SUBAGENTS}/agent-anarrow00000002.jsonl"));
    for payload in [&row, &wide] {
        let text = serde_json::to_string(payload).expect("a row serialises");
        for planted in [
            "PLANTED",
            "AKIA",
            "sk-",
            "/Users",
            "/tmp",
            ".env",
            "a/b",
            "a0000009-1111",
        ] {
            assert!(!text.contains(planted), "{planted} leaked into {text}");
        }
    }
    assert_eq!(row.session8, "a0000009");
    assert_eq!(row.id_hash.len(), 64);
}

#[test]
fn a_line_over_4_mib_is_skipped_and_counted() {
    let mut bytes =
        br#"{"type":"user","timestamp":"2026-12-01T10:00:00.000Z","message":{"content":"hi"}}"#
            .to_vec();
    bytes.push(b'\n');
    bytes.extend(br#"{"type":"user","message":{"content":""#);
    bytes.extend(std::iter::repeat_n(b'x', MAX_LINE_BYTES));
    bytes.extend(b"\"}}\n");
    bytes.extend(
        br#"{"type":"user","timestamp":"2026-12-01T10:00:01.000Z","message":{"content":"again"}}"#,
    );
    let file = SessionFile {
        path: PathBuf::from("generated.jsonl"),
        size: bytes.len() as u64,
        changed_at_ms: T0,
        subagent: false,
        teammate: false,
    };
    let row = read_from(bytes.as_slice(), &file, &key(1), SALT, None, &mut || true)
        .expect("reads from memory");
    assert_eq!(row.skipped_lines, 1);
    assert_eq!(
        row.typed_messages, 2,
        "the lines on either side still count"
    );
    assert_eq!(row.started_at_ms, T0 + 10 * 3_600_000);
    assert_eq!(row.day_at_ms, T0);
}

/// Claude Code cuts a text at a UTF-16 unit, which leaves `\ud83d` of an emoji.
#[test]
fn a_message_holding_half_an_emoji_is_still_a_typed_message() {
    let typed = |text: &str| {
        format!(
            r#"{{"type":"user","timestamp":"2026-12-01T00:00:00.000Z","message":{{"role":"user","content":"{text}"}}}}"#
        )
    };
    let lines = [typed("whole"), typed(r"cut \ud83d")].join("\n") + "\n";
    let file = SessionFile {
        path: PathBuf::from("cut.jsonl"),
        size: lines.len() as u64,
        changed_at_ms: T0,
        subagent: false,
        teammate: false,
    };
    let row = read_from(lines.as_bytes(), &file, &key(1), SALT, None, &mut || true).unwrap();
    assert_eq!(row.typed_messages, 2);
}

#[test]
fn a_closed_gate_pauses_a_large_file() {
    let line = br#"{"type":"system","subtype":"turn_duration","durationMs":1000}"#;
    let mut bytes = Vec::new();
    while bytes.len() < 5 * 1024 * 1024 {
        bytes.extend_from_slice(line);
        bytes.push(b'\n');
    }
    let file = SessionFile {
        path: PathBuf::from("large.jsonl"),
        size: bytes.len() as u64,
        changed_at_ms: T0,
        subagent: false,
        teammate: false,
    };
    let mut asked = 0;
    let stopped = read_from(bytes.as_slice(), &file, &key(1), SALT, None, &mut || {
        asked += 1;
        false
    });
    assert_eq!(stopped, Err(Stop::Paused));
    assert_eq!(asked, 1);
}

#[test]
fn a_subagent_read_opens_its_run_and_meta_only() {
    let path = fixture("harness-improve-sessions")
        .join(SUBAGENTS)
        .join("agent-awide0000000001.jsonl");
    let file = SessionFile {
        path: path.clone(),
        size: 0,
        changed_at_ms: T0 + DAY_MS,
        subagent: true,
        teammate: false,
    };
    let fs = RecordingConfigFs::new();
    read_session_gated(&fs, &file, &key(3), SALT, &mut || true).expect("reads");
    assert_eq!(fs.opened(), [path.with_extension("meta.json"), path]);
    assert!(fs.calls().iter().all(|call| call.op == FsOp::OpenRead));
}

#[test]
fn a_missing_file_names_its_reason() {
    let file = SessionFile {
        path: fixture("harness-improve-sessions").join("absent.jsonl"),
        size: 0,
        changed_at_ms: T0,
        subagent: false,
        teammate: false,
    };
    let fs = RecordingConfigFs::new();
    let failed = crate::harness_improve::analysis::read_session(&fs, &file, &key(1), SALT);
    assert_eq!(
        failed,
        Err(crate::harness_improve::contract::Reason::NotFound)
    );
}

#[test]
fn numbers_from_a_file_are_clamped_and_summed_without_overflow() {
    let line = br#"{"type":"system","subtype":"turn_duration","durationMs":1e19}"#;
    let mut bytes = line.to_vec();
    bytes.push(b'\n');
    bytes.extend_from_slice(line);
    bytes.extend(
        br#"
{"type":"system","subtype":"turn_duration","durationMs":-5}"#,
    );
    let file = SessionFile {
        path: PathBuf::from("huge.jsonl"),
        size: bytes.len() as u64,
        changed_at_ms: T0,
        subagent: false,
        teammate: false,
    };
    let row = read_from(bytes.as_slice(), &file, &key(1), SALT, None, &mut || true)
        .expect("reads from memory");
    assert_eq!(
        row.turn_ms,
        2 * (1_u64 << 53),
        "each clamped to 2^53, a negative to 0"
    );
}
