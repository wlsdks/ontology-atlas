//! The contract's wire shapes, round-tripped against the JSON the page reads, and the config-home
//! door. Like every Improve test that drives the runtime or the writes, they run on macOS only.
#![cfg(target_os = "macos")]

use super::*;
use crate::harness_improve::test_support::scratch;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::json;
use std::fmt::Debug;
use std::io::Read;
use std::path::PathBuf;

/// The value serialises to exactly `wire` and reads back unchanged.
fn round_trip<T>(value: &T, wire: serde_json::Value)
where
    T: Serialize + DeserializeOwned + PartialEq + Debug,
{
    assert_eq!(serde_json::to_value(value).expect("serialise"), wire);
    let back: T = serde_json::from_value(wire).expect("deserialise");
    assert_eq!(&back, value);
}

#[test]
fn enums_use_the_contracts_camel_case_strings() {
    round_trip(
        &Kind::ALL.to_vec(),
        json!([
            "longSession",
            "bigOutput",
            "repeatCommand",
            "wideSubagent",
            "longCall",
            "waitTurns",
            "overlap"
        ]),
    );
    round_trip(
        &vec![
            Reason::NotFound,
            Reason::Denied,
            Reason::NotRegular,
            Reason::Unreadable,
        ],
        json!(["notFound", "denied", "notRegular", "unreadable"]),
    );
    round_trip(
        &vec![
            WriteError::ChangedSince,
            WriteError::WriteFailed,
            WriteError::UndoChanged,
            WriteError::NoteEdited,
            WriteError::Managed,
            WriteError::Held,
            WriteError::NoMemoryFolder,
            WriteError::MemoryFolderFound,
        ],
        json!([
            "changedSince",
            "writeFailed",
            "undoChanged",
            "noteEdited",
            "managed",
            "held",
            "noMemoryFolder",
            "memoryFolderFound"
        ]),
    );
    round_trip(
        &vec![
            Retention::D30,
            Retention::D120,
            Retention::D365,
            Retention::Off,
        ],
        json!(["d30", "d120", "d365", "off"]),
    );
    round_trip(
        &vec![
            Verdict::Helped,
            Verdict::Same,
            Verdict::Worse,
            Verdict::NoSpread,
            Verdict::NotEnough,
        ],
        json!(["helped", "same", "worse", "noSpread", "notEnough"]),
    );
    round_trip(
        &vec![
            Status::Never,
            Status::Checked,
            Status::Checking,
            Status::Paused,
            Status::Due,
            Status::Off,
            Status::Nothing,
            Status::Unsupported,
        ],
        json!([
            "never",
            "checked",
            "checking",
            "paused",
            "due",
            "off",
            "nothing",
            "unsupported"
        ]),
    );
    round_trip(
        &vec![DismissMode::NotNow, DismissMode::Never],
        json!(["notNow", "never"]),
    );
}

#[test]
fn each_kind_names_its_rule_and_note() {
    let pairs: Vec<(&str, &str)> = Kind::ALL
        .iter()
        .map(|kind| (kind.rule_key(), kind.note_file()))
        .collect();
    assert_eq!(
        pairs,
        vec![
            ("newSession", "atlas-long-session.md"),
            ("readParts", "atlas-big-output.md"),
            ("reuseOutput", "atlas-repeat-command.md"),
            ("briefSubagents", "atlas-wide-subagent.md"),
            ("backgroundCalls", "atlas-long-call.md"),
            ("waitForNotice", "atlas-wait-turns.md"),
            ("takeTurns", "atlas-overlap.md"),
        ]
    );
    let catalogue: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../../messages/en/harnessImprove.json"
    ))
    .expect("catalogue");
    for kind in Kind::ALL {
        assert!(
            catalogue["rules"][kind.rule_key()]["body"].is_string(),
            "rules.{} is in the catalogue",
            kind.rule_key()
        );
    }
}

#[test]
fn retention_defaults_to_120_days() {
    assert_eq!(Retention::default(), Retention::D120);
    assert_eq!(Retention::D365.days(), Some(365));
    assert_eq!(Retention::Off.days(), None);
}

fn proposal() -> Proposal {
    Proposal {
        kind: Kind::BigOutput,
        net_share: 0.04,
        cost: Cost {
            tokens: Some(120_000),
            minutes: None,
            share: 0.05,
        },
        problem: ProblemArgs {
            count: Some(4),
            sessions: Some(2),
            size_chars: Some(41_000),
            tool: Some("Read".into()),
            ..ProblemArgs::default()
        },
        evidence: vec![Evidence {
            session8: "0123abcd".into(),
            at_ms: 1_000,
            agent: None,
            figure: 41_000.0,
            at_once: None,
        }],
        learning: Some(Learning {
            count: 1,
            total: 3,
            after_at_ms: 2_000,
        }),
        trigger_at_ms: 2_000,
        file: Kind::BigOutput.note_file().into(),
        bytes_added: 96,
    }
}

fn proposal_wire() -> serde_json::Value {
    json!({
        "kind": "bigOutput",
        "netShare": 0.04,
        "cost": { "tokens": 120_000, "minutes": null, "share": 0.05 },
        "problem": {
            "count": 4, "total": null, "sessions": 2, "messages": null, "calls": null,
            "contextTokens": null, "sizeChars": 41000, "tool": "Read", "minutes": null,
            "longestMinutes": null
        },
        "evidence": [{ "session8": "0123abcd", "atMs": 1000, "agent": null, "figure": 41000.0 }],
        "learning": { "count": 1, "total": 3, "afterAtMs": 2000 },
        "triggerAtMs": 2000,
        "file": "atlas-big-output.md",
        "bytesAdded": 96
    })
}

fn judgment() -> Judgment {
    Judgment {
        kind: Verdict::Same,
        low: Some(1.5),
        high: Some(3.5),
        sessions: 15,
    }
}

fn kept_row() -> KeptRow {
    KeptRow {
        keep_id: "k1".into(),
        at_ms: 3_000,
        kind: Kind::LongCall,
        file: Kind::LongCall.note_file().into(),
        before: Some(2.5),
        before_sessions: 12,
        after: Some(2.0),
        watching: None,
        verdict: Some(judgment()),
        edited: true,
        bytes_added: 154,
    }
}

fn kept_row_wire() -> serde_json::Value {
    json!({
        "keepId": "k1", "atMs": 3000, "kind": "longCall", "file": "atlas-long-call.md",
        "before": 2.5, "beforeSessions": 12, "after": 2.0, "watching": null,
        "verdict": { "kind": "same", "low": 1.5, "high": 3.5, "sessions": 15 },
        "edited": true, "bytesAdded": 154
    })
}

fn load() -> SessionStartLoad {
    SessionStartLoad {
        index_bytes: 4_000,
        index_lines: 40,
        instruction_bytes: 30_000,
        codex_bytes: None,
    }
}

fn load_wire() -> serde_json::Value {
    json!({ "indexBytes": 4000, "indexLines": 40, "instructionBytes": 30000, "codexBytes": null })
}

fn weekly() -> Weekly {
    Weekly {
        rows: vec![WeeklyRow {
            kind: Kind::LongSession,
            starting_point: Some(12.0),
            weeks: vec![WeekCell {
                week_at_ms: 7_000,
                value: None,
            }],
            ticks: vec![Tick {
                at_ms: 8_000,
                kind: Kind::LongSession,
            }],
        }],
        starting_sessions: Some(4),
        week_sessions: vec![2],
        this_week_early: true,
        figure_rule: 1,
    }
}

fn weekly_wire() -> serde_json::Value {
    json!({ "rows": [{
        "kind": "longSession", "startingPoint": 12.0,
        "weeks": [{ "weekAtMs": 7000, "value": null }],
        "ticks": [{ "atMs": 8000, "kind": "longSession" }]
    }], "startingSessions": 4, "weekSessions": [2], "thisWeekEarly": true, "figureRule": 1 })
}

fn notices() -> Vec<Notice> {
    vec![
        Notice::SlowHook {
            hook: "PreToolUse".into(),
            average_ms: 240,
            runs: 6,
            share: 0.03,
        },
        Notice::OverLimit {
            line_limit: 200,
            byte_limit: 25_000,
            line: 201,
        },
    ]
}

fn notices_wire() -> serde_json::Value {
    json!([
        { "kind": "slowHook", "hook": "PreToolUse", "averageMs": 240, "runs": 6, "share": 0.03 },
        { "kind": "overLimit", "lineLimit": 200, "byteLimit": 25000, "line": 201 }
    ])
}

#[test]
fn improve_state_round_trips_with_camel_case_names() {
    let state = ImproveState {
        status: CheckStatus {
            kind: Status::Checking,
            done: 3,
            total: 9,
            checked_at_ms: Some(500),
            off_reason: None,
        },
        notice_shown: true,
        managed: false,
        proposals: vec![proposal()],
        more_count: 1,
        badge_count: 1,
        notices: notices(),
        weekly: weekly(),
        kept: vec![kept_row()],
        loaded_bytes: 34_000,
        load: load(),
        read: ReadSummary {
            sessions: 12,
            subagents: 4,
            waiting_sessions: 3,
            waiting_subagents: 1,
            from_at_ms: Some(100),
            to_at_ms: Some(900),
            folders: vec!["~/.claude/projects/x".into()],
            notes: 7,
            memory_path: Some("~/.claude/projects/x/memory".into()),
            enabled: true,
            retention: Retention::D120,
            interval: CheckInterval::H6,
            dismissed: vec![Dismissed {
                kind: Kind::RepeatCommand,
                mode: DismissMode::NotNow,
                at_ms: 600,
                bar: Some(0.06),
            }],
            skipped_long_commands: 2,
        },
        memory_folders: vec![MemoryFolder {
            id: "f1".into(),
            path: "~/.claude/projects/x/memory".into(),
            notes: 7,
            changed_at_ms: Some(400),
            chosen: true,
        }],
        folder_question: Some(FolderQuestion::ChosenNotFound),
        partial: vec![Reason::Denied],
        measured: vec![Measured {
            kind: Kind::WideSubagent,
            share: 0.5,
            unit: MeasureUnit::Tokens,
        }],
    };
    round_trip(
        &state,
        json!({
            "status": { "kind": "checking", "done": 3, "total": 9, "checkedAtMs": 500 },
            "noticeShown": true,
            "managed": false,
            "proposals": [proposal_wire()],
            "moreCount": 1,
            "badgeCount": 1,
            "notices": notices_wire(),
            "weekly": weekly_wire(),
            "kept": [kept_row_wire()],
            "loadedBytes": 34000,
            "load": load_wire(),
            "read": {
                "sessions": 12, "subagents": 4, "waitingSessions": 3, "waitingSubagents": 1,
                "fromAtMs": 100, "toAtMs": 900,
                "folders": ["~/.claude/projects/x"], "notes": 7,
                "memoryPath": "~/.claude/projects/x/memory", "enabled": true, "retention": "d120", "interval": "h6",
                "dismissed": [{ "kind": "repeatCommand", "mode": "notNow", "atMs": 600, "bar": 0.06 }],
                "skippedLongCommands": 2
            },
            "memoryFolders": [{
                "id": "f1", "path": "~/.claude/projects/x/memory", "notes": 7,
                "changedAtMs": 400, "chosen": true
            }],
            "folderQuestion": "chosenNotFound",
            "partial": ["denied"],
            "measured": [{ "kind": "wideSubagent", "share": 0.5, "unit": "tokens" }]
        }),
    );
}

#[test]
fn kept_row_round_trips_as_keep_returns_it() {
    round_trip(&kept_row(), kept_row_wire());
}

#[test]
fn settings_round_trip_with_camel_case_names() {
    round_trip(
        &ImproveSettings {
            enabled: true,
            retention: Retention::D365,
            interval: CheckInterval::H24,
            total_bytes: 2_048,
            repo_count: 2,
            claude_cleanup_days: None,
        },
        json!({
            "enabled": true, "retention": "d365", "interval": "h24", "totalBytes": 2048, "repoCount": 2,
            "claudeCleanupDays": null
        }),
    );
}

#[test]
fn changed_event_carries_only_the_repo_key() {
    assert_eq!(CHANGED_EVENT, "harness-improve-changed");
    round_trip(
        &ChangedEvent {
            repo_key: "ab12".into(),
        },
        json!({ "repoKey": "ab12" }),
    );
}

#[test]
fn ledger_round_trips_with_camel_case_names() {
    let ledger = Ledger {
        schema: SCHEMA,
        sessions: vec![SessionRow {
            id_hash: "ff".into(),
            session8: "0123abcd".into(),
            subagent: false,
            teammate: false,
            size: 10,
            changed_at_ms: 20,
            started_at_ms: 15,
            day_at_ms: 0,
            turns: 3,
            typed_messages: 2,
            tool_calls: 5,
            context_tokens: 90_000,
            turn_ms: 4_000,
            context_buckets: vec![1, 2],
            figures: vec![KindFigure {
                kind: Kind::LongSession,
                figure: None,
                count: 0,
                cost: 0.0,
            }],
            largest: vec![Instance {
                kind: Kind::BigOutput,
                name: "other".into(),
                at_ms: 16,
                figure: 20_000.0,
                at_once: None,
            }],
            hooks: vec![HookTiming {
                name: "Stop".into(),
                runs: 2,
                total_ms: 300,
            }],
            skipped_lines: 1,
            gone: false,
            long_commands: None,
            long_commands_skipped: 0,
            wait_rule: 1,
        }],
        checks: vec![CheckRow {
            at_ms: 30,
            files_read: 1,
            load: load(),
        }],
        keeps: vec![LedgerKeep {
            keep_id: "k1".into(),
            at_ms: 40,
            kind: Kind::LongCall,
            starting_point: StartingPoint {
                mean: 2.5,
                deviation: 0.5,
                sessions: 4,
            },
            write: KeepWrite {
                memory_folder: PathBuf::from("/m"),
                note_file: "atlas-long-call.md".into(),
                note_sha256: "aa".into(),
                index_line: "- [x](atlas-long-call.md) — y".into(),
                index_version: "MEMORY.md.1".into(),
                bytes_added: 30,
                index_sha256: "bb".into(),
            },
            judgment: Some(judgment()),
            undone_at_ms: None,
            wait_rule: 1,
        }],
    };
    round_trip(
        &ledger,
        json!({
            "schema": 1,
            "sessions": [{
                "idHash": "ff", "session8": "0123abcd", "subagent": false, "size": 10,
                "changedAtMs": 20, "startedAtMs": 15, "dayAtMs": 0, "turns": 3,
                "typedMessages": 2, "toolCalls": 5, "contextTokens": 90000, "turnMs": 4000,
                "contextBuckets": [1, 2],
                "figures": [{ "kind": "longSession", "figure": null, "count": 0, "cost": 0.0 }],
                "largest": [{ "kind": "bigOutput", "name": "other", "atMs": 16, "figure": 20000.0 }],
                "hooks": [{ "name": "Stop", "runs": 2, "totalMs": 300 }],
                "skippedLines": 1, "gone": false, "waitRule": 1
            }],
            "checks": [{ "atMs": 30, "filesRead": 1, "load": load_wire() }],
            "keeps": [{
                "keepId": "k1", "atMs": 40, "kind": "longCall",
                "startingPoint": { "mean": 2.5, "deviation": 0.5, "sessions": 4 },
                "write": {
                    "memoryFolder": "/m", "noteFile": "atlas-long-call.md", "noteSha256": "aa",
                    "indexLine": "- [x](atlas-long-call.md) — y", "indexVersion": "MEMORY.md.1",
                    "bytesAdded": 30,
                    "indexSha256": "bb"
                },
                "judgment": { "kind": "same", "low": 1.5, "high": 3.5, "sessions": 15 },
                "undoneAtMs": null,
                "waitRule": 1
            }]
        }),
    );
}

#[test]
fn findings_round_trip_with_camel_case_names() {
    let findings = Findings {
        schema: SCHEMA,
        checked_at_ms: 50,
        proposals: vec![proposal()],
        notices: notices(),
        weekly: weekly(),
        judgments: vec![KeepJudgment {
            keep_id: "k1".into(),
            judgment: judgment(),
        }],
        measured: vec![Measured {
            kind: Kind::LongCall,
            share: 0.25,
            unit: MeasureUnit::Minutes,
        }],
    };
    round_trip(
        &findings,
        json!({
            "schema": 1,
            "checkedAtMs": 50,
            "proposals": [proposal_wire()],
            "notices": notices_wire(),
            "weekly": weekly_wire(),
            "judgments": [{
                "keepId": "k1",
                "judgment": { "kind": "same", "low": 1.5, "high": 3.5, "sessions": 15 }
            }],
            "measured": [{ "kind": "longCall", "share": 0.25, "unit": "minutes" }]
        }),
    );
}

#[test]
fn system_config_fs_reads_a_file_and_refuses_a_link_and_a_folder() {
    let base = scratch("system");
    std::fs::write(base.join("note.md"), "hello").expect("note");
    std::fs::create_dir(base.join("folder")).expect("folder");
    let fs = SystemConfigFs;

    let mut text = String::new();
    fs.open_read(&base.join("note.md"))
        .expect("open")
        .read_to_string(&mut text)
        .expect("read");
    assert_eq!(text, "hello");
    assert_eq!(
        fs.open_read(&base.join("missing.md")).err(),
        Some(Reason::NotFound)
    );
    assert_eq!(
        fs.open_read(&base.join("folder")).err(),
        Some(Reason::NotRegular)
    );
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(base.join("note.md"), base.join("link.md")).expect("link");
        assert_eq!(
            fs.open_read(&base.join("link.md")).err(),
            Some(Reason::NotRegular)
        );
        assert_eq!(
            fs.metadata(&base.join("link.md")).map(|meta| meta.kind),
            Ok(EntryKind::Link)
        );
    }
    let names: Vec<_> = fs
        .read_dir(&base)
        .expect("list")
        .into_iter()
        .filter(|entry| entry.kind != EntryKind::Link)
        .map(|entry| (entry.name.to_string_lossy().into_owned(), entry.kind))
        .collect();
    assert_eq!(
        names,
        vec![
            ("folder".to_string(), EntryKind::Dir),
            ("note.md".to_string(), EntryKind::File)
        ]
    );
    assert_eq!(
        fs.metadata(&base.join("note.md")).map(|meta| meta.size),
        Ok(5)
    );
    std::fs::remove_dir_all(base).ok();
}

#[test]
fn recording_config_fs_logs_every_call_in_order() {
    let base = scratch("recording");
    std::fs::write(base.join("a.jsonl"), "{}").expect("file");
    let fs = RecordingConfigFs::new();
    assert!(!fs.touched_below(&base));

    fs.metadata(&base).expect("meta");
    fs.read_dir(&base).expect("list");
    fs.open_read(&base.join("a.jsonl")).expect("open");
    let _ = fs.open_read(&base.join("missing"));

    assert_eq!(
        fs.calls(),
        [
            (FsOp::Metadata, base.clone()),
            (FsOp::ReadDir, base.clone()),
            (FsOp::OpenRead, base.join("a.jsonl")),
            (FsOp::OpenRead, base.join("missing")),
        ]
        .into_iter()
        .map(|(op, path)| FsCall { op, path })
        .collect::<Vec<_>>()
    );
    assert_eq!(
        fs.opened(),
        vec![base.join("a.jsonl"), base.join("missing")]
    );
    assert!(fs.touched_below(&base));
    std::fs::remove_dir_all(base).ok();
}

#[test]
fn the_check_interval_defaults_to_six_hours_and_names_its_hours() {
    assert_eq!(CheckInterval::default(), CheckInterval::H6);
    let hours: Vec<u32> = CheckInterval::ALL
        .iter()
        .map(|interval| interval.hours())
        .collect();
    assert_eq!(hours, vec![1, 3, 6, 9, 12, 24]);
    assert_eq!(
        serde_json::to_value(CheckInterval::H12).unwrap(),
        json!("h12")
    );
}
