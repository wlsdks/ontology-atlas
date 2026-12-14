//! These tests drive the real Keep and Undo, which exist on macOS only.
#![cfg(target_os = "macos")]

use super::contract::*;
use serde::de::DeserializeOwned;
use serde::Serialize;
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

fn scratch(name: &str) -> PathBuf {
    let base = std::env::temp_dir().join(format!(
        "harness-improve-contract-{name}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_nanos())
    ));
    std::fs::create_dir_all(&base).expect("scratch folder");
    base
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
        ],
        json!([
            "changedSince",
            "writeFailed",
            "undoChanged",
            "noteEdited",
            "managed",
            "held"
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
    let catalogue: serde_json::Value =
        serde_json::from_str(include_str!("../../../messages/en/harnessImprove.json"))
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
        "cost": { "tokens": 120000, "minutes": null, "share": 0.05 },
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
        "before": 2.5, "after": 2.0, "watching": null,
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
        change_bytes: Some(-120),
        delta_bytes: None,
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
            "changeBytes": -120,
            "deltaBytes": null,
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

/// The runtime against a fake clock, load and memory pressure, with every config-home call
/// logged: criteria 2, 5, 7 and 8 of the spec.
mod runtime_criteria {
    use super::super::contract::*;
    use super::super::memory::index::{Hold, IndexFacts};
    use super::super::memory::writes::Undone;
    use super::super::runtime::check::{folder_name, CheckEnd};
    use super::super::runtime::env::{
        sha256_hex, Clock, ContractParts, Env, Gauge, Parts, Pressure,
    };
    use super::super::runtime::schedule::{HOUR_MS, MINUTE_MS, SESSION_IDLE_MS};
    use super::super::runtime::store::{repo_key, RepoState, Store, FOLDER};
    use super::super::runtime::{actions, progress, view, Runtime};
    use super::scratch;
    use std::collections::{BTreeMap, HashSet};
    use std::io::Read;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, UNIX_EPOCH};

    /// 2027-01-15, so every file time below is in the past of the real clock too.
    const T0: u64 = 1_800_000_000_000;
    const SECOND: u64 = 1000;
    const DAY: u64 = 24 * HOUR_MS;

    type OnSleep = Box<dyn Fn() + Send + Sync>;

    struct FakeClock(AtomicU64, Mutex<Option<OnSleep>>);

    impl FakeClock {
        fn set(&self, ms: u64) {
            self.0.store(ms, Ordering::SeqCst);
        }
        fn advance(&self, ms: u64) {
            self.0.fetch_add(ms, Ordering::SeqCst);
        }
    }

    impl Clock for FakeClock {
        fn now_ms(&self) -> u64 {
            self.0.load(Ordering::SeqCst)
        }
        fn sleep_ms(&self, ms: u64) {
            self.advance(ms);
            if let Some(on_sleep) = self.1.lock().unwrap().as_ref() {
                on_sleep();
            }
        }
    }

    type Reading = (Option<Pressure>, Option<(f64, f64)>);
    type Signal = (u64, String, Option<Status>);

    /// Readings that take effect from a clock time on; 18 logical cores, as measured.
    struct FakeGauge {
        clock: Arc<FakeClock>,
        schedule: Mutex<Vec<(u64, Reading)>>,
    }

    const QUIET: Reading = (Some(Pressure::Normal), Some((1.0, 1.0)));

    impl FakeGauge {
        fn reading(&self) -> Reading {
            let now = self.clock.now_ms();
            self.schedule
                .lock()
                .unwrap()
                .iter()
                .rev()
                .find(|(from, _)| *from <= now)
                .map_or(QUIET, |(_, reading)| *reading)
        }
        /// From now on.
        fn set(&self, reading: Reading) {
            self.at(self.clock.now_ms(), reading);
        }
        fn at(&self, from: u64, reading: Reading) {
            let mut schedule = self.schedule.lock().unwrap();
            schedule.push((from, reading));
            schedule.sort_by_key(|(at, _)| *at);
        }
    }

    impl Gauge for FakeGauge {
        fn pressure(&self) -> Option<Pressure> {
            self.reading().0
        }
        fn load_averages(&self) -> Option<(f64, f64)> {
            self.reading().1
        }
        fn logical_cores(&self) -> u32 {
            18
        }
    }

    /// Reads each file through the door in 8-byte steps, one second of the fake clock each, and
    /// raises one proposal once two main sessions exist. Records every command key it is given.
    struct StepParts {
        clock: Arc<FakeClock>,
        keys: Mutex<Vec<[u8; 32]>>,
        folders: Mutex<Vec<MemoryFolder>>,
        /// Runs once, inside the next session read: a command arriving mid-check.
        during_read: Mutex<Option<OnSleep>>,
        /// Runs once, inside the next memory folder discovery: after every session file is read.
        during_discover: Mutex<Option<OnSleep>>,
        /// A reader that returns what it read when the door refuses, as a careless one might.
        swallow_refusal: AtomicBool,
        /// The index SHA-256 `index_facts` reports for every folder.
        index_sha: Mutex<Option<String>>,
        /// The index SHA-256 each Keep was given.
        kept_over: Mutex<Vec<Option<String>>>,
        held: Mutex<Vec<Kind>>,
        /// Whether organisation-managed settings are in force now.
        managed: AtomicBool,
    }

    impl Parts for StepParts {
        fn read_session(
            &self,
            fs: &dyn ConfigFs,
            file: &SessionFile,
            key: &CommandKey,
            _salt: &[u8],
        ) -> Result<SessionRow, Reason> {
            self.keys.lock().unwrap().push(key.0);
            let during = self.during_read.lock().unwrap().take();
            if let Some(during) = during {
                during();
            }
            let mut reader = fs.open_read(&file.path)?;
            let mut buffer = [0_u8; 8];
            let mut bytes = 0;
            loop {
                self.clock.advance(SECOND);
                match reader.read(&mut buffer) {
                    Ok(0) => break,
                    Ok(read) => bytes += read,
                    Err(_) if self.swallow_refusal.load(Ordering::SeqCst) => break,
                    Err(_) => return Err(Reason::Unreadable),
                }
            }
            let stem = file
                .path
                .file_stem()
                .map(|stem| stem.to_string_lossy().into_owned())
                .unwrap_or_default();
            Ok(SessionRow {
                session8: stem.chars().take(8).collect(),
                started_at_ms: file.changed_at_ms,
                figures: vec![KindFigure {
                    kind: Kind::BigOutput,
                    figure: Some(bytes as f64),
                    count: 1,
                    cost: 0.0,
                }],
                ..SessionRow::default()
            })
        }

        fn findings(&self, input: &FindingsInput) -> Findings {
            let mut evidence: Vec<Evidence> = input
                .sessions
                .iter()
                .filter(|row| !row.subagent)
                .map(|row| Evidence {
                    session8: row.session8.clone(),
                    at_ms: row.started_at_ms,
                    agent: None,
                    figure: 1.0,
                    at_once: None,
                })
                .collect();
            evidence.sort_by(|left, right| left.session8.cmp(&right.session8));
            let proposals = if evidence.len() >= 2 {
                vec![Proposal {
                    kind: Kind::BigOutput,
                    net_share: 0.05,
                    cost: Cost::default(),
                    problem: ProblemArgs {
                        sessions: u32::try_from(evidence.len()).ok(),
                        ..ProblemArgs::default()
                    },
                    evidence,
                    learning: None,
                    trigger_at_ms: 0,
                    file: Kind::BigOutput.note_file().into(),
                    bytes_added: 90,
                }]
            } else {
                Vec::new()
            };
            Findings {
                checked_at_ms: input.now_ms,
                proposals,
                ..Findings::default()
            }
        }

        fn discover(
            &self,
            _fs: &dyn ConfigFs,
            _config_home: &Path,
            _repo_root: &Path,
        ) -> Result<Vec<MemoryFolder>, Reason> {
            let during = self.during_discover.lock().unwrap().take();
            if let Some(during) = during {
                during();
            }
            Ok(self.folders.lock().unwrap().clone())
        }

        fn keep(
            &self,
            memory_folder: &Path,
            _versions: &Path,
            kind: Kind,
            _locale: &str,
            _managed: bool,
            index_sha256: Option<&str>,
        ) -> Result<KeepWrite, WriteError> {
            self.kept_over
                .lock()
                .unwrap()
                .push(index_sha256.map(str::to_string));
            Ok(KeepWrite {
                memory_folder: memory_folder.to_path_buf(),
                note_file: kind.note_file().into(),
                bytes_added: 90,
                ..KeepWrite::default()
            })
        }

        fn undo(&self, _write: &KeepWrite, _versions: &Path) -> Undone {
            Undone {
                result: Ok(()),
                index_left: None,
            }
        }

        fn settle(
            &self,
            _memory_folder: &Path,
            _versions: &Path,
            _kind: Kind,
            _locale: &str,
        ) -> Result<Option<KeepWrite>, WriteError> {
            Ok(None)
        }

        fn index_facts(
            &self,
            _fs: &dyn ConfigFs,
            _memory_folder: &Path,
        ) -> Result<Option<IndexFacts>, Reason> {
            Ok(self
                .index_sha
                .lock()
                .unwrap()
                .clone()
                .map(|sha256| IndexFacts {
                    sha256,
                    ..IndexFacts::default()
                }))
        }

        fn hold(
            &self,
            _fs: &dyn ConfigFs,
            _memory_folder: &Path,
            kind: Kind,
            _locale: &str,
        ) -> Result<Option<Hold>, Reason> {
            Ok(self
                .held
                .lock()
                .unwrap()
                .contains(&kind)
                .then_some(Hold::NoteExists))
        }

        fn managed(&self, _fs: &dyn ConfigFs) -> bool {
            self.managed.load(Ordering::SeqCst)
        }
    }

    /// The real analysis and memory parts, with each command key they are given recorded.
    struct KeyedContractParts {
        keys: Mutex<Vec<[u8; 32]>>,
    }

    impl Parts for KeyedContractParts {
        fn read_session(
            &self,
            fs: &dyn ConfigFs,
            file: &SessionFile,
            key: &CommandKey,
            salt: &[u8],
        ) -> Result<SessionRow, Reason> {
            self.keys.lock().unwrap().push(key.0);
            ContractParts.read_session(fs, file, key, salt)
        }
        fn findings(&self, input: &FindingsInput) -> Findings {
            ContractParts.findings(input)
        }
        fn discover(
            &self,
            fs: &dyn ConfigFs,
            config_home: &Path,
            repo_root: &Path,
        ) -> Result<Vec<MemoryFolder>, Reason> {
            ContractParts.discover(fs, config_home, repo_root)
        }
        fn keep(
            &self,
            memory_folder: &Path,
            versions: &Path,
            kind: Kind,
            locale: &str,
            managed: bool,
            index_sha256: Option<&str>,
        ) -> Result<KeepWrite, WriteError> {
            ContractParts.keep(memory_folder, versions, kind, locale, managed, index_sha256)
        }
        fn undo(&self, write: &KeepWrite, versions: &Path) -> Undone {
            ContractParts.undo(write, versions)
        }
        fn settle(
            &self,
            memory_folder: &Path,
            versions: &Path,
            kind: Kind,
            locale: &str,
        ) -> Result<Option<KeepWrite>, WriteError> {
            ContractParts.settle(memory_folder, versions, kind, locale)
        }
        fn index_facts(
            &self,
            fs: &dyn ConfigFs,
            memory_folder: &Path,
        ) -> Result<Option<IndexFacts>, Reason> {
            ContractParts.index_facts(fs, memory_folder)
        }
        fn hold(
            &self,
            fs: &dyn ConfigFs,
            memory_folder: &Path,
            kind: Kind,
            locale: &str,
        ) -> Result<Option<Hold>, Reason> {
            ContractParts.hold(fs, memory_folder, kind, locale)
        }
        fn instruction_bytes(&self, fs: &dyn ConfigFs, repo_root: &Path) -> Option<u64> {
            ContractParts.instruction_bytes(fs, repo_root)
        }
        fn bytes_added(&self, kind: Kind, locale: &str) -> Option<u64> {
            ContractParts.bytes_added(kind, locale)
        }
        fn managed(&self, fs: &dyn ConfigFs) -> bool {
            ContractParts.managed(fs)
        }
        fn cleanup_days(&self, fs: &dyn ConfigFs, config_home: &Path) -> Option<u32> {
            ContractParts.cleanup_days(fs, config_home)
        }
    }

    /// `StepParts`' sessions and memory folders with the real memory writes, and a second kind
    /// proposed beside its one, so two Keeps can land in one folder.
    struct RealWrites {
        step: Arc<StepParts>,
        /// Runs once, inside the check's next hold read: after it hashed the index.
        during_hold: Mutex<Option<OnSleep>>,
        /// Where the next Keep stops as if the app ended there.
        crash: Mutex<Option<Crash>>,
    }

    #[derive(Clone, Copy)]
    enum Crash {
        /// The note is written, the index line is not.
        AfterNote,
        /// Note and index line are written, the ledger row is not.
        AfterIndex,
    }

    struct EndBetweenNoteAndIndex;

    impl super::super::memory::writes::Pause for EndBetweenNoteAndIndex {
        fn between_note_and_index(&mut self) {
            panic!("the app ends after the note");
        }
    }

    impl Parts for RealWrites {
        fn read_session(
            &self,
            fs: &dyn ConfigFs,
            file: &SessionFile,
            key: &CommandKey,
            salt: &[u8],
        ) -> Result<SessionRow, Reason> {
            self.step.read_session(fs, file, key, salt)
        }
        fn findings(&self, input: &FindingsInput) -> Findings {
            let mut findings = self.step.findings(input);
            if let Some(first) = findings.proposals.first().cloned() {
                findings.proposals.push(Proposal {
                    kind: Kind::LongCall,
                    file: Kind::LongCall.note_file().into(),
                    ..first
                });
            }
            findings
        }
        fn discover(
            &self,
            fs: &dyn ConfigFs,
            config_home: &Path,
            repo_root: &Path,
        ) -> Result<Vec<MemoryFolder>, Reason> {
            self.step.discover(fs, config_home, repo_root)
        }
        fn keep(
            &self,
            memory_folder: &Path,
            versions: &Path,
            kind: Kind,
            locale: &str,
            managed: bool,
            index_sha256: Option<&str>,
        ) -> Result<KeepWrite, WriteError> {
            let crash = self.crash.lock().unwrap().take();
            match crash {
                Some(Crash::AfterNote) => {
                    let _ = super::super::memory::writes::keep_with(
                        memory_folder,
                        versions,
                        kind,
                        locale,
                        managed,
                        index_sha256,
                        &mut EndBetweenNoteAndIndex,
                    );
                    panic!("the app ended before the index line");
                }
                Some(Crash::AfterIndex) => {
                    let _ = ContractParts.keep(
                        memory_folder,
                        versions,
                        kind,
                        locale,
                        managed,
                        index_sha256,
                    );
                    panic!("the app ends before the ledger row");
                }
                None => {
                    ContractParts.keep(memory_folder, versions, kind, locale, managed, index_sha256)
                }
            }
        }
        fn undo(&self, write: &KeepWrite, versions: &Path) -> Undone {
            ContractParts.undo(write, versions)
        }
        fn settle(
            &self,
            memory_folder: &Path,
            versions: &Path,
            kind: Kind,
            locale: &str,
        ) -> Result<Option<KeepWrite>, WriteError> {
            ContractParts.settle(memory_folder, versions, kind, locale)
        }
        fn index_facts(
            &self,
            fs: &dyn ConfigFs,
            memory_folder: &Path,
        ) -> Result<Option<IndexFacts>, Reason> {
            ContractParts.index_facts(fs, memory_folder)
        }
        fn hold(
            &self,
            fs: &dyn ConfigFs,
            memory_folder: &Path,
            kind: Kind,
            locale: &str,
        ) -> Result<Option<Hold>, Reason> {
            let during = self.during_hold.lock().unwrap().take();
            if let Some(during) = during {
                during();
            }
            ContractParts.hold(fs, memory_folder, kind, locale)
        }
        fn managed(&self, fs: &dyn ConfigFs) -> bool {
            self.step.managed(fs)
        }
    }

    struct World {
        base: PathBuf,
        data: PathBuf,
        home: PathBuf,
        repo: PathBuf,
        fs: Arc<RecordingConfigFs>,
        clock: Arc<FakeClock>,
        gauge: Arc<FakeGauge>,
        parts: Arc<StepParts>,
        granted: Arc<Mutex<HashSet<PathBuf>>>,
        /// (clock, key, the check's status then) per changed signal.
        changed: Arc<Mutex<Vec<Signal>>>,
        logs: Arc<Mutex<Vec<String>>>,
    }

    impl World {
        fn new(name: &str) -> Self {
            let base = std::fs::canonicalize(scratch(name)).expect("real scratch");
            let repo = base.join("repo");
            std::fs::create_dir_all(&repo).expect("repo");
            let home = base.join("claude-home");
            std::fs::create_dir_all(home.join("projects")).expect("projects");
            let clock = Arc::new(FakeClock(AtomicU64::new(T0), Mutex::new(None)));
            Self {
                data: base.join("app-data"),
                home,
                repo: repo.clone(),
                fs: Arc::new(RecordingConfigFs::new()),
                gauge: Arc::new(FakeGauge {
                    clock: Arc::clone(&clock),
                    schedule: Mutex::new(Vec::new()),
                }),
                parts: Arc::new(StepParts {
                    clock: Arc::clone(&clock),
                    keys: Mutex::new(Vec::new()),
                    folders: Mutex::new(Vec::new()),
                    during_read: Mutex::new(None),
                    during_discover: Mutex::new(None),
                    swallow_refusal: AtomicBool::new(false),
                    index_sha: Mutex::new(None),
                    kept_over: Mutex::new(Vec::new()),
                    held: Mutex::new(Vec::new()),
                    managed: AtomicBool::new(false),
                }),
                clock,
                granted: Arc::new(Mutex::new(HashSet::from([repo]))),
                changed: Arc::new(Mutex::new(Vec::new())),
                logs: Arc::new(Mutex::new(Vec::new())),
                base,
            }
        }

        fn runtime_with(&self, parts: Arc<dyn Parts>) -> Runtime {
            let granted = Arc::clone(&self.granted);
            let changed = Arc::clone(&self.changed);
            let logs = Arc::clone(&self.logs);
            let clock = Arc::clone(&self.clock);
            let home = self.home.clone();
            Runtime::new(Env {
                data: self.data.clone(),
                homes: Arc::new(move |_: &dyn ConfigFs| vec![home.clone()]),
                fs: Arc::clone(&self.fs) as Arc<dyn ConfigFs>,
                clock: Arc::clone(&self.clock) as Arc<dyn Clock>,
                gauge: Arc::clone(&self.gauge) as Arc<dyn Gauge>,
                parts,
                granted: Arc::new(move |path: &Path| granted.lock().unwrap().contains(path)),
                changed: Arc::new(move |key: &str| {
                    changed.lock().unwrap().push((
                        clock.now_ms(),
                        key.to_string(),
                        progress(key).map(|running| running.kind),
                    ));
                }),
                log: Arc::new(move |line: &str| logs.lock().unwrap().push(line.to_string())),
                opened_at_ms: T0,
                supported: true,
            })
        }

        fn runtime(&self) -> Runtime {
            self.runtime_with(Arc::clone(&self.parts) as Arc<dyn Parts>)
        }

        fn project_folder(&self, repo: &Path) -> PathBuf {
            self.home
                .join("projects")
                .join(folder_name(&repo.to_string_lossy()))
        }

        /// A main session file of `repo` last written at `changed_at_ms`.
        /// A main session file of `repo`, its first record naming `repo` as its `cwd`.
        fn session_of(&self, repo: &Path, id: &str, body: &str, changed_at_ms: u64) -> PathBuf {
            self.session_in(&self.project_folder(repo), repo, id, body, changed_at_ms)
        }

        /// A main session file in `folder` whose first `cwd` is `cwd`.
        fn session_in(
            &self,
            folder: &Path,
            cwd: &Path,
            id: &str,
            body: &str,
            changed_at_ms: u64,
        ) -> PathBuf {
            std::fs::create_dir_all(folder).expect("project folder");
            let path = folder.join(format!("{id}.jsonl"));
            let first = serde_json::json!({ "type": "system", "cwd": cwd.to_string_lossy() });
            std::fs::write(&path, format!("{first}\n{body}")).expect("session");
            set_changed(&path, changed_at_ms);
            path
        }

        fn session(&self, id: &str, changed_at_ms: u64) -> PathBuf {
            self.session_of(
                &self.repo.clone(),
                id,
                "{\"type\":\"user\"}\n{\"type\":\"assistant\"}\n",
                changed_at_ms,
            )
        }

        fn key(&self) -> String {
            repo_key(&self.repo)
        }

        fn store(&self) -> Store {
            Store::new(&self.data)
        }

        fn state(&self) -> ImproveState {
            view::build(&self.store(), &self.repo, true)
        }

        fn rows(&self) -> usize {
            self.store().ledger(&self.key()).sessions.len()
        }
    }

    impl Drop for World {
        fn drop(&mut self) {
            std::fs::remove_dir_all(&self.base).ok();
        }
    }

    fn set_changed(path: &Path, at_ms: u64) {
        let file = std::fs::File::options()
            .write(true)
            .open(path)
            .expect("open to time");
        file.set_modified(UNIX_EPOCH + Duration::from_millis(at_ms))
            .expect("change time");
    }

    fn id(n: u32) -> String {
        format!("{n:08x}-0000-4000-8000-000000000000")
    }

    fn started(ended: &[(String, CheckEnd)]) -> bool {
        ended
            .iter()
            .any(|(_, end)| matches!(end, CheckEnd::Done { .. }))
    }

    // ---- Criterion 2: it runs only when it should ----

    #[test]
    fn no_config_home_file_opens_before_the_notice_renders() {
        let world = World::new("before-notice");
        // Connected from the agent panel's connectSource: a granted source and nothing else.
        world.session("0000000a-0000-4000-8000-000000000000", T0 - 2 * HOUR_MS);
        // Connected before this update: granted, with a store that never saw its notice.
        let earlier = world.base.join("earlier-repo");
        std::fs::create_dir_all(&earlier).expect("earlier repo");
        world.granted.lock().unwrap().insert(earlier.clone());
        world.session_of(&earlier, &id(2), "{}\n", T0 - 3 * HOUR_MS);
        let store = world.store();
        store
            .save_state(&repo_key(&earlier), &RepoState::new(&earlier))
            .expect("earlier state");

        let runtime = world.runtime();
        for day in 0..3 {
            world.clock.set(T0 + day * DAY + 5 * MINUTE_MS);
            assert!(runtime.look().is_empty());
            assert!(!actions::check_now(&runtime, &world.repo));
            assert!(!actions::check_now(&runtime, &earlier));
            assert!(runtime.run_pending().is_empty());
            let _ = view::build(&store, &world.repo, true);
            let _ = view::build(&store, &earlier, true);
        }
        assert_eq!(world.fs.calls(), Vec::new(), "nothing under a config home");
        assert_eq!(world.state().status.kind, Status::Never);
        assert!(!world.state().notice_shown);

        actions::notice_shown(&runtime, &world.repo).expect("notice");
        assert!(started(&runtime.look()));
        assert!(world.fs.touched_below(&world.home));
        let earlier_folder = world.project_folder(&earlier);
        assert!(
            !world
                .fs
                .opened()
                .iter()
                .any(|path| path.starts_with(&earlier_folder)),
            "the repository whose notice never rendered stays unopened"
        );
    }

    #[test]
    fn a_check_starts_only_when_every_condition_holds() {
        let world = World::new("conditions");
        world.session(&id(1), T0 - 2 * HOUR_MS);
        world.session(&id(2), T0 - 3 * HOUR_MS);
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");

        world.clock.set(T0 + MINUTE_MS);
        assert!(runtime.look().is_empty(), "the app is open under 2 minutes");
        assert_eq!(world.fs.calls(), Vec::new());

        world.clock.set(T0 + 2 * MINUTE_MS);
        world.gauge.set((Some(Pressure::Warning), Some((1.0, 1.0))));
        assert!(runtime.look().is_empty(), "pressure Warning");
        assert_eq!(world.state().status.kind, Status::Due);
        assert!(world.fs.opened().is_empty());
        world.gauge.set((Some(Pressure::Normal), Some((9.0, 1.0))));
        assert!(runtime.look().is_empty(), "1-minute load at half the cores");
        world.gauge.set((Some(Pressure::Normal), Some((1.0, 9.0))));
        assert!(runtime.look().is_empty(), "5-minute load at half the cores");
        world.gauge.set(QUIET);
        let check_start = world.clock.now_ms();
        assert!(started(&runtime.look()));
        assert_eq!(world.rows(), 2);
        assert_eq!(world.state().status.kind, Status::Checked);

        world.clock.set(check_start + 5 * HOUR_MS);
        assert!(runtime.look().is_empty(), "within the 6-hour default");
        world.clock.set(check_start + 6 * HOUR_MS);
        let opened = world.fs.opened().len();
        assert!(runtime.look().is_empty(), "nothing new");
        assert_eq!(world.fs.opened().len(), opened, "the look opened no file");

        let now = world.clock.now_ms();
        world.session(&id(3), now - 10 * MINUTE_MS);
        assert!(
            runtime.look().is_empty(),
            "the new session is still being written"
        );

        world.clock.advance(25 * MINUTE_MS);
        let due_at = world.clock.now_ms();
        world
            .gauge
            .set((Some(Pressure::Normal), Some((12.0, 27.0))));
        assert!(runtime.look().is_empty(), "busy before the deadline");
        assert_eq!(world.state().status.kind, Status::Due);
        world.clock.set(due_at + 24 * HOUR_MS - MINUTE_MS);
        assert!(
            runtime.look().is_empty(),
            "still under 24 hours since it first became due"
        );
        world.clock.set(due_at + 24 * HOUR_MS);
        world
            .gauge
            .set((Some(Pressure::Warning), Some((12.0, 27.0))));
        assert!(runtime.look().is_empty(), "pressure holds even overdue");
        world
            .gauge
            .set((Some(Pressure::Normal), Some((12.0, 27.0))));
        assert!(
            started(&runtime.look()),
            "24 hours overdue, load no longer holds it"
        );
        assert_eq!(world.rows(), 3);
    }

    #[test]
    fn each_interval_holds_the_next_check_for_its_hours() {
        for interval in CheckInterval::ALL {
            let world = World::new(&format!("interval-{}", interval.hours()));
            world.session(&id(1), T0 - 2 * HOUR_MS);
            let runtime = world.runtime();
            actions::set_interval(&runtime, interval).expect("interval");
            assert_eq!(actions::settings(&runtime).interval, interval);
            actions::notice_shown(&runtime, &world.repo).expect("notice");
            world.clock.set(T0 + 3 * MINUTE_MS);
            let check_start = world.clock.now_ms();
            assert!(started(&runtime.look()));
            assert_eq!(world.state().read.interval, interval);

            let wait = u64::from(interval.hours()) * HOUR_MS;
            world.session(&id(2), check_start + MINUTE_MS);
            world.clock.set(check_start + wait - MINUTE_MS);
            assert!(runtime.look().is_empty(), "{interval:?} not yet");
            world.clock.set(check_start + wait);
            assert!(started(&runtime.look()), "{interval:?} passed");
            assert_eq!(world.rows(), 2);
        }
    }

    #[test]
    fn switching_from_a_day_to_an_hour_lets_the_next_look_start_a_due_check() {
        let world = World::new("interval-switch");
        world.session(&id(1), T0 - 2 * HOUR_MS);
        let runtime = world.runtime();
        actions::set_interval(&runtime, CheckInterval::H24).expect("a day");
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        world.clock.set(T0 + 3 * MINUTE_MS);
        let check_start = world.clock.now_ms();
        assert!(started(&runtime.look()));
        world.session(&id(2), check_start + MINUTE_MS);
        world.clock.set(check_start + 2 * HOUR_MS);
        assert!(runtime.look().is_empty(), "a day has not passed");
        actions::set_interval(&runtime, CheckInterval::H1).expect("an hour");
        assert!(started(&runtime.look()), "the next look applies the hour");
        assert_eq!(world.rows(), 2);
        let settings: serde_json::Value = serde_json::from_slice(
            &std::fs::read(world.data.join(FOLDER).join("settings.json")).expect("settings"),
        )
        .expect("json");
        assert_eq!(settings["interval"], "h1");
    }

    /// The clock time of the first changed signal that reported `Paused`.
    fn paused_at(world: &World) -> Option<u64> {
        world
            .changed
            .lock()
            .unwrap()
            .iter()
            .find(|(_, _, status)| *status == Some(Status::Paused))
            .map(|(at, _, _)| *at)
    }

    #[test]
    fn a_check_pauses_within_five_seconds_of_load_and_resumes_at_the_next_file() {
        let world = World::new("pause-load");
        let body = "x".repeat(160);
        let newest = world.session_of(&world.repo.clone(), &id(1), &body, T0 - HOUR_MS);
        let middle = world.session_of(&world.repo.clone(), &id(2), &body, T0 - 2 * HOUR_MS);
        let oldest = world.session_of(&world.repo.clone(), &id(3), &body, T0 - 3 * HOUR_MS);
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        world.clock.set(T0 + 3 * MINUTE_MS);
        // A file takes one second of the fake clock per 8 bytes and one for its end; the load
        // rises 7 s into the second file.
        let size = std::fs::metadata(&newest).expect("size").len();
        let per_file = (size.div_ceil(8) + 1) * SECOND;
        let busy_at = T0 + 3 * MINUTE_MS + per_file + 7 * SECOND;
        world
            .gauge
            .at(busy_at, (Some(Pressure::Normal), Some((12.0, 1.0))));
        world.gauge.at(busy_at + 60 * SECOND, QUIET);

        assert!(started(&runtime.look()));
        let paused = paused_at(&world).expect("the check paused");
        assert!(
            paused >= busy_at && paused - busy_at <= 5 * SECOND,
            "{}",
            paused - busy_at
        );
        assert_eq!(
            world.fs.opened(),
            vec![
                newest.clone(),
                middle.clone(),
                oldest.clone(),
                newest,
                middle.clone(),
                middle,
                oldest
            ],
            "each first cwd, then newest first; the file the pause cut is read again"
        );
        assert_eq!(world.rows(), 3);
        assert!(progress(&world.key()).is_none());
    }

    #[test]
    fn an_overdue_check_pauses_on_pressure_but_not_on_load() {
        let world = World::new("pause-overdue");
        let body = "x".repeat(160);
        world.session_of(&world.repo.clone(), &id(1), &body, T0 - HOUR_MS);
        world.session_of(&world.repo.clone(), &id(2), &body, T0 - 2 * HOUR_MS);
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        world.clock.set(T0 + 3 * MINUTE_MS);
        world
            .gauge
            .set((Some(Pressure::Normal), Some((12.0, 27.0))));
        assert!(runtime.look().is_empty(), "first due, held by load");
        world.clock.set(T0 + 3 * MINUTE_MS + 24 * HOUR_MS);
        let busy_at = world.clock.now_ms() + 7 * SECOND;
        world
            .gauge
            .at(busy_at, (Some(Pressure::Warning), Some((12.0, 27.0))));
        world.gauge.at(
            busy_at + 30 * SECOND,
            (Some(Pressure::Normal), Some((12.0, 27.0))),
        );

        assert!(
            started(&runtime.look()),
            "a day overdue, load does not hold it"
        );
        let paused = paused_at(&world).expect("pressure paused it");
        assert!(paused >= busy_at && paused - busy_at <= 5 * SECOND);
        assert_eq!(world.rows(), 2);
    }

    #[test]
    fn switched_off_nothing_under_a_config_home_is_touched() {
        let world = World::new("switched-off");
        world.session(&id(1), T0 - 2 * HOUR_MS);
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        actions::set_enabled(&runtime, false).expect("off");
        for day in 0..3 {
            world.clock.set(T0 + day * DAY + 5 * MINUTE_MS);
            assert!(runtime.look().is_empty());
            assert!(!actions::check_now(&runtime, &world.repo));
            assert!(runtime.run_pending().is_empty());
        }
        assert_eq!(world.fs.calls(), Vec::new());
        assert_eq!(world.state().status.kind, Status::Off);
        assert!(!world.state().read.enabled);

        // Switched off while a check waits out memory pressure: it stops and keeps nothing.
        actions::set_enabled(&runtime, true).expect("on");
        world.gauge.set((Some(Pressure::Warning), None));
        let data = world.data.clone();
        *world.clock.1.lock().unwrap() = Some(Box::new(move || {
            let store = Store::new(&data);
            let mut settings = store.settings();
            settings.enabled = false;
            store.save_settings(&settings).expect("off");
        }));
        assert!(actions::check_now(&runtime, &world.repo));
        let ended = runtime.run_pending();
        assert_eq!(ended, vec![(world.key(), CheckEnd::Off)]);
        assert_eq!(world.rows(), 0);
        assert_eq!(world.state().status.kind, Status::Off);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_check_thread_runs_in_the_background_class() {
        let entered = std::thread::spawn(|| {
            let moved = super::super::runtime::enter_background();
            (
                moved,
                crate::system_calls::macos::current_thread_is_background(),
            )
        })
        .join()
        .expect("thread");
        assert_eq!(entered, (true, true));
        assert!(!crate::system_calls::macos::current_thread_is_background());
    }

    // ---- Criterion 5: numbers only; no write without Keep ----

    const PLANTED: [&str; 8] = [
        "PLANTED-MESSAGE-q8v2",
        "PLANTED-COMMAND-q8v2",
        "127.0.0.1:47913",
        "PLANTED-TOOL-INPUT-q8v2",
        "PLANTED-TOOL-OUTPUT-q8v2",
        "sk-ant-api03-PLANTEDq8v2PLANTEDq8v2PLANTEDq8v2",
        "/Users/planted-q8v2/secret/path.txt",
        "PLANTED-MEMORY-SECRET-q8v2",
    ];

    fn planted_session(n: u32) -> String {
        let id = id(n);
        // Each session starts its commands a second later, so none is a copy of another's.
        let lag = n % 10;
        [
            format!(
                r#"{{"type":"user","sessionId":"{id}","cwd":"/Users/planted-q8v2/secret/path.txt","timestamp":"2027-01-14T10:00:00.000Z","message":{{"role":"user","content":"PLANTED-MESSAGE-q8v2 sk-ant-api03-PLANTEDq8v2PLANTEDq8v2PLANTEDq8v2"}}}}"#
            ),
            format!(
                r#"{{"type":"assistant","sessionId":"{id}","timestamp":"2027-01-14T10:00:05.000Z","message":{{"id":"m1","role":"assistant","usage":{{"input_tokens":10,"output_tokens":5}},"content":[{{"type":"tool_use","id":"t1","name":"Bash","input":{{"command":"PLANTED-COMMAND-q8v2","description":"PLANTED-TOOL-INPUT-q8v2"}}}}]}}}}"#
            ),
            format!(
                r#"{{"type":"user","sessionId":"{id}","timestamp":"2027-01-14T10:00:09.000Z","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"t1","content":"PLANTED-TOOL-OUTPUT-q8v2 /Users/planted-q8v2/secret/path.txt"}}]}}}}"#
            ),
            // Long commands naming a port and a path, run twice: an overlap and a waiting turn.
            format!(
                r#"{{"type":"assistant","sessionId":"{id}","timestamp":"2027-01-14T10:01:0{lag}.000Z","message":{{"id":"m2","role":"assistant","usage":{{"input_tokens":10,"output_tokens":5}},"content":[{{"type":"tool_use","id":"t2","name":"Bash","input":{{"command":"PLANTED-COMMAND-q8v2 --listen 127.0.0.1:47913 /Users/planted-q8v2/secret/path.txt"}}}}]}}}}"#
            ),
            format!(
                r#"{{"type":"user","sessionId":"{id}","timestamp":"2027-01-14T10:01:45.000Z","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"t2","content":"PLANTED-TOOL-OUTPUT-q8v2 127.0.0.1:47913"}}]}}}}"#
            ),
            format!(
                r#"{{"type":"assistant","sessionId":"{id}","timestamp":"2027-01-14T10:02:0{lag}.000Z","message":{{"id":"m3","role":"assistant","usage":{{"input_tokens":10,"output_tokens":5}},"content":[{{"type":"tool_use","id":"t3","name":"Bash","input":{{"command":"PLANTED-COMMAND-q8v2 --listen 127.0.0.1:47913 /Users/planted-q8v2/secret/path.txt"}}}}]}}}}"#
            ),
            format!(
                r#"{{"type":"user","sessionId":"{id}","timestamp":"2027-01-14T10:02:40.000Z","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"t3","content":"PLANTED-TOOL-OUTPUT-q8v2"}}]}}}}"#
            ),
            // A command run once that only waits, probing the planted port and path: a waiting
            // turn by its text, which the count alone keeps.
            format!(
                r#"{{"type":"assistant","sessionId":"{id}","timestamp":"2027-01-14T10:03:0{lag}.000Z","message":{{"id":"m4","role":"assistant","usage":{{"input_tokens":10,"output_tokens":5}},"content":[{{"type":"tool_use","id":"t4","name":"Bash","input":{{"command":"until curl -sf http://127.0.0.1:47913/PLANTED-COMMAND-q8v2/Users/planted-q8v2/secret/path.txt; do sleep 5; done"}}}}]}}}}"#
            ),
            format!(
                r#"{{"type":"user","sessionId":"{id}","timestamp":"2027-01-14T10:03:20.000Z","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"t4","content":"PLANTED-TOOL-OUTPUT-q8v2"}}]}}}}"#
            ),
        ]
        .join("\n")
            + "\n"
    }

    /// Every file below `root` with its SHA-256, skipping `except`.
    fn hashes(root: &Path, except: &Path) -> BTreeMap<PathBuf, String> {
        let mut found = BTreeMap::new();
        let mut stack = vec![root.to_path_buf()];
        while let Some(folder) = stack.pop() {
            for entry in std::fs::read_dir(&folder).expect("list").flatten() {
                let path = entry.path();
                if path.starts_with(except) {
                    continue;
                }
                if entry.file_type().expect("type").is_dir() {
                    stack.push(path);
                } else {
                    let bytes = std::fs::read(&path).expect("read");
                    found.insert(path, sha256_hex(&[&bytes]));
                }
            }
        }
        found
    }

    fn assert_clean(text: &str, place: &str) {
        for planted in PLANTED {
            assert!(!text.contains(planted), "{place} holds {planted}");
        }
    }

    #[test]
    fn no_planted_text_leaves_any_improve_store() {
        let world = World::new("planted");
        let parts = Arc::new(KeyedContractParts {
            keys: Mutex::new(Vec::new()),
        });
        let runtime = world.runtime_with(Arc::clone(&parts) as Arc<dyn Parts>);
        let memory = world.project_folder(&world.repo).join("memory");
        std::fs::create_dir_all(&memory).expect("memory");
        std::fs::write(
            memory.join("MEMORY.md"),
            "- [note](note.md) — PLANTED-MEMORY-SECRET-q8v2\n",
        )
        .expect("index");
        std::fs::write(memory.join("note.md"), "PLANTED-MEMORY-SECRET-q8v2\n").expect("note");
        std::fs::write(world.repo.join("CLAUDE.md"), "Instructions.\n").expect("claude");
        std::fs::write(world.repo.join("AGENTS.md"), "Agents.\n").expect("agents");
        std::fs::write(world.home.join("CLAUDE.md"), "Personal.\n").expect("personal");
        actions::notice_shown(&runtime, &world.repo).expect("notice");

        let mut keys_per_check = Vec::new();
        let mut errors = Vec::new();
        for check in 0..10_u32 {
            world
                .clock
                .set(T0 + u64::from(check) * 21 * HOUR_MS + 3 * MINUTE_MS);
            let now = world.clock.now_ms();
            world.session_of(
                &world.repo.clone(),
                &id(100 + check),
                &planted_session(100 + check),
                now - HOUR_MS,
            );
            let before = hashes(&world.base, &world.data);
            assert!(actions::check_now(&runtime, &world.repo));
            assert!(started(&runtime.run_pending()));
            assert_eq!(
                hashes(&world.base, &world.data),
                before,
                "check {check} changed nothing outside the app's data folder"
            );
            keys_per_check.push(parts.keys.lock().unwrap().last().copied());
            for kind in Kind::ALL {
                if let Err(error) = actions::keep(&runtime, &world.repo, kind, "en") {
                    errors.push(serde_json::to_string(&error).expect("error"));
                }
            }
            if let Err(error) = actions::undo(&runtime, &world.repo, "missing") {
                errors.push(serde_json::to_string(&error).expect("error"));
            }
        }
        assert_eq!(keys_per_check.len(), 10);
        assert_ne!(
            keys_per_check[0], keys_per_check[1],
            "two checks hash one command under different keys"
        );

        let mut stored = 0;
        for (path, _) in hashes(&world.data.join(FOLDER), Path::new("/nonexistent")) {
            stored += 1;
            let bytes = std::fs::read(&path).expect("stored");
            assert_clean(&String::from_utf8_lossy(&bytes), &path.to_string_lossy());
        }
        assert!(stored >= 4, "settings and the ledger, findings and state");
        let ledger: serde_json::Value = serde_json::from_slice(
            &std::fs::read(
                world
                    .data
                    .join(FOLDER)
                    .join(world.key())
                    .join("ledger.json"),
            )
            .expect("ledger"),
        )
        .expect("ledger json");
        let mut intervals = 0;
        for session in ledger["sessions"].as_array().expect("sessions") {
            for interval in session["longCommands"].as_array().expect("long commands") {
                let pair = interval.as_array().expect("a pair");
                assert_eq!(pair.len(), 2);
                assert!(pair.iter().all(serde_json::Value::is_u64), "integers only");
                intervals += 1;
            }
            let overlap = session["figures"]
                .as_array()
                .expect("figures")
                .iter()
                .find(|figure| figure["kind"] == "overlap")
                .expect("an overlap figure");
            assert!(overlap["figure"]
                .as_f64()
                .is_some_and(|minutes| minutes > 0.0));
            let waiting = session["figures"]
                .as_array()
                .expect("figures")
                .iter()
                .find(|figure| figure["kind"] == "waitTurns")
                .expect("a waiting-turns figure");
            assert_eq!(
                waiting["figure"].as_f64(),
                Some(2.0),
                "the rerun and the command that only waits, as one number"
            );
        }
        assert_eq!(intervals, 20, "two long commands in each of ten sessions");
        assert_clean(&world.logs.lock().unwrap().join("\n"), "the log");
        assert_clean(&errors.join("\n"), "an error");
        assert_clean(
            &serde_json::to_string(&world.state()).expect("state"),
            "the page payload",
        );
        assert_clean(
            &serde_json::to_string(&actions::settings(&runtime)).expect("settings"),
            "the settings payload",
        );
        for (_, key, _) in world.changed.lock().unwrap().iter() {
            assert_eq!(
                key,
                &world.key(),
                "a changed signal carries the repository key only"
            );
        }
    }

    // ---- Store shape, retention (criterion 7) and rebuild (criterion 8) ----

    #[cfg(unix)]
    #[test]
    fn settings_are_private_and_each_repository_folder_is_0700() {
        use std::os::unix::fs::PermissionsExt;
        let world = World::new("modes");
        world.session(&id(1), T0 - 2 * HOUR_MS);
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        actions::check_now(&runtime, &world.repo);
        runtime.run_pending();
        let mode =
            |path: &Path| std::fs::metadata(path).expect("meta").permissions().mode() & 0o777;
        let store = world.data.join(FOLDER);
        assert_eq!(mode(&store.join("settings.json")), 0o600);
        assert_eq!(mode(&store), 0o700);
        assert_eq!(mode(&store.join(world.key())), 0o700);
        for name in ["ledger.json", "findings.json", "state.json"] {
            assert_eq!(mode(&store.join(world.key()).join(name)), 0o600, "{name}");
        }
        let settings: serde_json::Value =
            serde_json::from_slice(&std::fs::read(store.join("settings.json")).expect("settings"))
                .expect("json");
        assert_eq!(settings["salt"].as_str().map(str::len), Some(64));
        assert_eq!(settings["retention"], "d120");
        assert_eq!(settings["interval"], "h6");
        assert_eq!(settings["schema"], 1);
    }

    fn check(world: &World, runtime: &Runtime) {
        assert!(actions::check_now(runtime, &world.repo));
        assert!(started(&runtime.run_pending()));
    }

    #[test]
    fn rows_outlive_their_session_file_for_the_chosen_retention_only() {
        let world = World::new("retention");
        let kept = world.session(&id(1), T0 - 2 * HOUR_MS);
        let deleted = world.session(&id(2), T0 - 2 * HOUR_MS);
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);
        assert_eq!(world.rows(), 2);
        assert_eq!(world.state().proposals.len(), 1);

        std::fs::remove_file(&deleted).expect("Claude Code deletes a session");
        world.clock.advance(31 * DAY);
        check(&world, &runtime);
        let ledger = world.store().ledger(&world.key());
        assert_eq!(ledger.sessions.len(), 2, "120 days by default keeps it");
        assert_eq!(ledger.sessions.iter().filter(|row| row.gone).count(), 1);

        actions::set_retention(&runtime, Retention::D365).expect("a year");
        assert_eq!(world.rows(), 2);
        actions::set_retention(&runtime, Retention::D30).expect("30 days");
        assert_eq!(world.rows(), 1, "31 days old goes at 30");
        assert!(kept.exists());

        let again = world.session(&id(3), world.clock.now_ms() - HOUR_MS);
        check(&world, &runtime);
        assert_eq!(world.rows(), 2);
        std::fs::remove_file(&again).expect("delete");
        actions::set_retention(&runtime, Retention::D120).expect("120");
        check(&world, &runtime);
        assert_eq!(world.rows(), 2, "a fresh gone row stays");
        actions::set_retention(&runtime, Retention::Off).expect("off");
        assert_eq!(world.rows(), 1, "Off keeps no row once its file is gone");

        let settings = actions::settings(&runtime);
        assert_eq!(settings.retention, Retention::Off);
        assert_eq!(settings.repo_count, 1);
        assert!(settings.total_bytes > 0);

        actions::delete_history(&runtime).expect("Delete");
        let state = world.state();
        assert!(state.kept.is_empty() && state.proposals.is_empty());
        assert_eq!(state.status.kind, Status::Never);
        assert!(state.notice_shown, "the notice flag survives Delete");
        assert_eq!(world.rows(), 0);
        world.session(&id(4), world.clock.now_ms() - HOUR_MS);
        check(&world, &runtime);
        assert_eq!(
            world.rows(),
            2,
            "proposals come back from the files that remain"
        );
        assert_eq!(world.state().proposals.len(), 1);
    }

    #[test]
    fn deleting_the_store_and_checking_again_rebuilds_the_same_proposals() {
        let world = World::new("rebuild");
        for n in 1..=3 {
            world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
        }
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);
        let first = world.state().proposals;
        assert_eq!(first.len(), 1);

        std::fs::remove_dir_all(world.data.join(FOLDER)).expect("delete the store");
        assert!(world.state().proposals.is_empty());
        actions::notice_shown(&runtime, &world.repo).expect("notice renders again");
        world.clock.advance(MINUTE_MS);
        check(&world, &runtime);
        assert_eq!(world.state().proposals, first);
        for (_, key, _) in world.changed.lock().unwrap().iter() {
            assert_eq!(key, &world.key());
        }
    }

    /// A session that runs `pnpm build` for 170 s from `offset_s` past 10:00 and then checks
    /// `gh run view` eleven times, ten of them only checking again, over 40 minutes of turns.
    fn busy_session(id: &str, offset_s: u32) -> String {
        let at = |second: u32| {
            let total = 10 * 3600 + offset_s + second;
            format!(
                "2027-01-14T{:02}:{:02}:{:02}.000Z",
                total / 3600,
                total / 60 % 60,
                total % 60
            )
        };
        let mut lines = vec![format!(
            r#"{{"type":"user","sessionId":"{id}","timestamp":"{}","message":{{"role":"user","content":"Build it"}}}}"#,
            at(0)
        )];
        let mut call = |n: u32, start: u32, end: u32, command: &str| {
            lines.push(format!(
                r#"{{"type":"assistant","sessionId":"{id}","timestamp":"{}","message":{{"id":"m{n}","role":"assistant","usage":{{"input_tokens":1000,"output_tokens":5}},"content":[{{"type":"tool_use","id":"t{n}","name":"Bash","input":{{"command":"{command}"}}}}]}}}}"#,
                at(start)
            ));
            lines.push(format!(
                r#"{{"type":"user","sessionId":"{id}","timestamp":"{}","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"t{n}","content":"ok"}}]}}}}"#,
                at(end)
            ));
        };
        call(1, 1, 171, "pnpm build");
        // Eleven waiting turns: the first status check only waits, the ten after it run again.
        for n in 2..=12 {
            let start = 180 + n * 20;
            call(n, start, start + 1, "gh run view 1");
        }
        lines.push(r#"{"type":"system","subtype":"turn_duration","durationMs":2400000}"#.into());
        lines.join("\n") + "\n"
    }

    fn figure_of(world: &World, n: u32, kind: Kind) -> Option<f64> {
        let ledger = world.store().ledger(&world.key());
        ledger
            .sessions
            .iter()
            .find(|row| row.session8 == id(n)[..8])
            .and_then(|row| row.figures.iter().find(|figure| figure.kind == kind))
            .and_then(|figure| figure.figure)
    }

    #[test]
    fn a_session_not_read_again_still_overlaps_through_its_kept_times() {
        let world = World::new("kept-times");
        let runtime = world.runtime_with(Arc::new(KeyedContractParts {
            keys: Mutex::new(Vec::new()),
        }));
        world.session_of(
            &world.repo.clone(),
            &id(1),
            &busy_session(&id(1), 0),
            T0 - 2 * HOUR_MS,
        );
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);
        assert_eq!(figure_of(&world, 1, Kind::Overlap), Some(0.0));
        assert_eq!(figure_of(&world, 1, Kind::WaitTurns), Some(11.0));

        world.session_of(
            &world.repo.clone(),
            &id(2),
            &busy_session(&id(2), 60),
            T0 - HOUR_MS,
        );
        world.clock.advance(MINUTE_MS);
        let opened = world.fs.opened().len();
        check(&world, &runtime);
        let read_again: Vec<PathBuf> = world.fs.opened()[opened..]
            .iter()
            .filter(|path| path.extension().is_some_and(|ext| ext == "jsonl"))
            .cloned()
            .collect();
        assert!(
            read_again
                .iter()
                .all(|path| path.to_string_lossy().contains(&id(2))),
            "only the new session is read: {read_again:?}"
        );
        // 10:00:01 to 10:02:51 against 10:01:01 to 10:03:51: 110 s each.
        let shared = 110.0 / 60.0;
        for n in [1, 2] {
            let minutes = figure_of(&world, n, Kind::Overlap).expect("known");
            assert!((minutes - shared).abs() < 1e-9, "session {n}: {minutes}");
        }
    }

    #[test]
    fn a_row_from_before_the_two_kinds_is_read_once_more() {
        let world = World::new("old-row");
        let runtime = world.runtime_with(Arc::new(KeyedContractParts {
            keys: Mutex::new(Vec::new()),
        }));
        let path = world.session_of(
            &world.repo.clone(),
            &id(1),
            &busy_session(&id(1), 0),
            T0 - HOUR_MS,
        );
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);
        // The ledger as a check before this change left it: no waiting figure, no long commands.
        let store = world.store();
        let mut ledger = store.ledger(&world.key());
        for row in &mut ledger.sessions {
            row.figures
                .retain(|figure| !matches!(figure.kind, Kind::WaitTurns | Kind::Overlap));
            row.long_commands = None;
            row.wait_rule = 0;
        }
        store
            .save_ledger(&world.key(), &ledger)
            .expect("old ledger");

        let opened = |world: &World, from: usize| {
            world.fs.opened()[from..]
                .iter()
                .filter(|opened| **opened == path)
                .count()
        };
        let before = world.fs.opened().len();
        world.clock.advance(MINUTE_MS);
        check(&world, &runtime);
        // Its first line once to place it in this repository, then the whole file.
        assert_eq!(opened(&world, before), 2, "the old row is read again");
        assert_eq!(figure_of(&world, 1, Kind::WaitTurns), Some(11.0));
        assert!(world.store().ledger(&world.key()).sessions[0]
            .long_commands
            .is_some());

        let before = world.fs.opened().len();
        world.clock.advance(MINUTE_MS);
        check(&world, &runtime);
        assert_eq!(opened(&world, before), 0, "and only once");
    }

    #[test]
    fn a_row_counted_under_the_earlier_waiting_rule_is_counted_again_once() {
        let world = World::new("earlier-rule");
        let runtime = world.runtime_with(Arc::new(KeyedContractParts {
            keys: Mutex::new(Vec::new()),
        }));
        world.session_of(
            &world.repo.clone(),
            &id(1),
            &busy_session(&id(1), 0),
            T0 - HOUR_MS,
        );
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);
        // The row as the rule before `WAIT_RULE` left it: reruns only, and no rule recorded.
        let store = world.store();
        let mut ledger = store.ledger(&world.key());
        for row in &mut ledger.sessions {
            for figure in &mut row.figures {
                if figure.kind == Kind::WaitTurns {
                    figure.figure = Some(10.0);
                    figure.count = 10;
                }
            }
            row.wait_rule = 0;
        }
        store
            .save_ledger(&world.key(), &ledger)
            .expect("earlier ledger");

        world.clock.advance(MINUTE_MS);
        check(&world, &runtime);
        assert_eq!(figure_of(&world, 1, Kind::WaitTurns), Some(11.0));
        assert_eq!(
            world.store().ledger(&world.key()).sessions[0].wait_rule,
            WAIT_RULE
        );
    }

    #[test]
    fn deleting_the_store_rebuilds_the_waiting_and_overlap_proposals() {
        let world = World::new("rebuild-shared");
        let runtime = world.runtime_with(Arc::new(KeyedContractParts {
            keys: Mutex::new(Vec::new()),
        }));
        for n in 1..=2 {
            world.session_of(
                &world.repo.clone(),
                &id(n),
                &busy_session(&id(n), 5 * n),
                T0 - u64::from(n) * HOUR_MS,
            );
        }
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);
        let first = world.state().proposals;
        let kinds: Vec<Kind> = first.iter().map(|proposal| proposal.kind).collect();
        assert!(kinds.contains(&Kind::WaitTurns), "{kinds:?}");
        assert!(kinds.contains(&Kind::Overlap), "{kinds:?}");

        std::fs::remove_dir_all(world.data.join(FOLDER)).expect("delete the store");
        actions::notice_shown(&runtime, &world.repo).expect("notice renders again");
        check(&world, &runtime);
        assert_eq!(world.state().proposals, first);
    }

    #[test]
    fn keep_freezes_a_short_starting_point_as_not_enough_and_undo_reverses_it() {
        let world = World::new("keep");
        for n in 1..=2 {
            world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
        }
        *world.parts.folders.lock().unwrap() = vec![MemoryFolder {
            id: "m1".into(),
            path: world.base.join("memory").to_string_lossy().into_owned(),
            notes: 2,
            changed_at_ms: Some(T0 - DAY),
            chosen: false,
        }];
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);
        assert_eq!(world.state().badge_count, 1);
        assert_eq!(
            actions::keep(&runtime, &world.repo, Kind::LongCall, "en"),
            Err(WriteError::Held),
            "a kind not proposed is not written"
        );
        let row = actions::keep(&runtime, &world.repo, Kind::BigOutput, "ko").expect("keep");
        assert_eq!(
            row.verdict.map(|judgment| judgment.kind),
            Some(Verdict::NotEnough)
        );
        let state = world.state();
        assert_eq!(state.badge_count, 0, "a kept kind leaves the count");
        assert_eq!(state.kept.len(), 1);
        actions::undo(&runtime, &world.repo, &row.keep_id).expect("undo");
        assert!(world.state().kept.is_empty());
        assert_eq!(world.state().badge_count, 1);
        assert_eq!(
            actions::undo(&runtime, &world.repo, &row.keep_id),
            Err(WriteError::UndoChanged)
        );
    }

    #[test]
    fn not_now_returns_at_half_again_and_a_second_holds_it_to_four_percent() {
        let world = World::new("dismiss");
        for n in 1..=2 {
            world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
        }
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);
        actions::dismiss(&runtime, &world.repo, Kind::BigOutput, DismissMode::NotNow)
            .expect("not now");
        let dismissed = world.store().dismissed(&world.key());
        assert!((dismissed[0].bar.expect("bar") - 0.075).abs() < 1e-9);
        assert_eq!(world.state().badge_count, 0);
        actions::dismiss(&runtime, &world.repo, Kind::BigOutput, DismissMode::NotNow)
            .expect("again");
        let dismissed = world.store().dismissed(&world.key());
        assert_eq!(dismissed.len(), 1);
        assert!((dismissed[0].bar.expect("bar") - 0.075).abs() < 1e-9);
        actions::dismiss(&runtime, &world.repo, Kind::BigOutput, DismissMode::Never)
            .expect("never");
        assert_eq!(world.state().read.dismissed[0].bar, None);
        actions::restore(&runtime, &world.repo, Kind::BigOutput).expect("restore");
        assert_eq!(world.state().badge_count, 1);

        let bar = |kind| {
            world
                .store()
                .dismissed(&world.key())
                .into_iter()
                .find(|entry: &Dismissed| entry.kind == kind)
                .and_then(|entry| entry.bar)
        };
        actions::dismiss(&runtime, &world.repo, Kind::LongCall, DismissMode::NotNow)
            .expect("a small kind");
        assert_eq!(bar(Kind::LongCall), Some(0.0));
        actions::dismiss(&runtime, &world.repo, Kind::LongCall, DismissMode::NotNow)
            .expect("a second Not now");
        assert_eq!(bar(Kind::LongCall), Some(0.04), "doubles the 2% bar");
    }

    #[test]
    fn a_folder_leaving_the_list_forgets_its_repositories_only() {
        let world = World::new("forget");
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        let other = world.base.join("other");
        std::fs::create_dir_all(&other).expect("other");
        actions::notice_shown(&runtime, &other).expect("other notice");
        let forgotten = world.store().forget(&world.repo.join("docs").join("vault"));
        assert_eq!(forgotten, vec![world.key()]);
        assert!(world.store().state(&world.key()).is_none());
        assert!(world.store().state(&repo_key(&other)).is_some());
    }

    // ---- Review round: commands during a check, the session boundary, the memory wiring ----

    /// A world with two checked sessions, a proposal and one memory folder, and a third session
    /// for the next check to read.
    fn checked_world(name: &str) -> (World, Arc<Runtime>) {
        let world = World::new(name);
        for n in 1..=2 {
            world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
        }
        *world.parts.folders.lock().unwrap() = vec![MemoryFolder {
            id: "m1".into(),
            path: world.base.join("memory").to_string_lossy().into_owned(),
            notes: 2,
            changed_at_ms: Some(T0 - DAY),
            chosen: false,
        }];
        let runtime = Arc::new(world.runtime());
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);
        assert_eq!(world.rows(), 2);
        world.clock.advance(HOUR_MS);
        world.session(&id(3), world.clock.now_ms() - HOUR_MS);
        (world, runtime)
    }

    fn during_next_read(world: &World, during: impl Fn() + Send + Sync + 'static) {
        *world.parts.during_read.lock().unwrap() = Some(Box::new(during));
    }

    fn check_now_ends(world: &World, runtime: &Runtime) -> Vec<(String, CheckEnd)> {
        assert!(actions::check_now(runtime, &world.repo));
        runtime.run_pending()
    }

    #[test]
    fn delete_during_a_check_stays_deleted() {
        let (world, runtime) = checked_world("race-delete");
        let during = Arc::clone(&runtime);
        during_next_read(&world, move || {
            actions::delete_history(&during).expect("Delete");
        });
        assert_eq!(
            check_now_ends(&world, &runtime),
            vec![(world.key(), CheckEnd::Skipped)]
        );
        assert_eq!(world.rows(), 0);
        assert_eq!(world.state().status.kind, Status::Never);
        assert!(world.store().findings(&world.key()).is_none());
    }

    #[test]
    fn forget_during_a_check_stays_forgotten() {
        let (world, runtime) = checked_world("race-forget");
        let during = Arc::clone(&runtime);
        let repo = world.repo.clone();
        during_next_read(&world, move || {
            super::super::runtime::forget_with(&during, &repo);
        });
        assert_eq!(
            check_now_ends(&world, &runtime),
            vec![(world.key(), CheckEnd::Skipped)]
        );
        assert!(!world.data.join(FOLDER).join(world.key()).exists());
    }

    #[test]
    fn retention_set_during_a_check_discards_the_check() {
        let (world, runtime) = checked_world("race-retention");
        let during = Arc::clone(&runtime);
        during_next_read(&world, move || {
            actions::set_retention(&during, Retention::Off).expect("Off");
        });
        assert_eq!(
            check_now_ends(&world, &runtime),
            vec![(world.key(), CheckEnd::Skipped)]
        );
        assert_eq!(world.rows(), 2, "the check's third row is not kept");
        assert_eq!(actions::settings(&runtime).retention, Retention::Off);
    }

    #[test]
    fn switching_off_during_a_check_keeps_nothing_it_read() {
        let (world, runtime) = checked_world("race-off");
        let before = world.store().state(&world.key()).expect("state");
        // After the last session file: the memory folders, index and managed reads follow.
        let during = Arc::clone(&runtime);
        *world.parts.during_discover.lock().unwrap() = Some(Box::new(move || {
            actions::set_enabled(&during, false).expect("Off");
        }));
        *world.parts.index_sha.lock().unwrap() = Some("cd".repeat(32));
        let ended = check_now_ends(&world, &runtime);
        assert!(!started(&ended), "{ended:?}");
        let ledger = world.store().ledger(&world.key());
        assert_eq!(ledger.sessions.len(), 2, "the third row is not kept");
        assert_eq!(ledger.checks.len(), 1, "nor the check");
        let after = world.store().state(&world.key()).expect("state");
        assert_eq!(after.checked_at_ms, before.checked_at_ms);
        assert_eq!(after.folder_indexes, before.folder_indexes);
    }

    #[test]
    fn keep_and_undo_during_a_check_both_persist() {
        let (world, runtime) = checked_world("race-keep");
        let during = Arc::clone(&runtime);
        let repo = world.repo.clone();
        during_next_read(&world, move || {
            actions::keep(&during, &repo, Kind::BigOutput, "en").expect("keep");
        });
        assert!(started(&check_now_ends(&world, &runtime)));
        let ledger = world.store().ledger(&world.key());
        assert_eq!(ledger.keeps.len(), 1, "the Keep survives the check's end");
        assert_eq!(
            ledger.keeps[0].wait_rule, WAIT_RULE,
            "a Keep made now is judged under today's waiting rule"
        );
        assert_eq!(ledger.sessions.len(), 3, "and so does the check's read");
        assert_eq!(ledger.checks.len(), 2);

        let keep_id = ledger.keeps[0].keep_id.clone();
        world.clock.advance(HOUR_MS);
        world.session(&id(4), world.clock.now_ms() - HOUR_MS);
        let during = Arc::clone(&runtime);
        let repo = world.repo.clone();
        during_next_read(&world, move || {
            actions::undo(&during, &repo, &keep_id).expect("undo");
        });
        assert!(started(&check_now_ends(&world, &runtime)));
        let ledger = world.store().ledger(&world.key());
        assert!(ledger.keeps[0].undone_at_ms.is_some(), "the Undo survives");
        assert_eq!(ledger.sessions.len(), 4);
    }

    #[test]
    fn concurrent_commands_draw_one_salt() {
        let world = World::new("one-salt");
        let runtime = Arc::new(world.runtime());
        let salts: Vec<String> = (0..8)
            .map(|n| {
                let runtime = Arc::clone(&runtime);
                std::thread::spawn(move || {
                    let interval = CheckInterval::ALL[n % CheckInterval::ALL.len()];
                    actions::set_interval(&runtime, interval).expect("interval");
                    runtime.store.settings().salt
                })
            })
            .collect::<Vec<_>>()
            .into_iter()
            .map(|thread| thread.join().expect("thread"))
            .collect();
        assert_eq!(salts[0].len(), 64);
        assert!(salts.iter().all(|salt| salt == &salts[0]), "{salts:?}");
    }

    #[test]
    fn a_read_the_gate_cut_is_never_kept_even_when_the_reader_returns_ok() {
        let world = World::new("cut-ok");
        world.parts.swallow_refusal.store(true, Ordering::SeqCst);
        let body = "x".repeat(160);
        let first = world.session_of(&world.repo.clone(), &id(1), &body, T0 - HOUR_MS);
        world.session_of(&world.repo.clone(), &id(2), &body, T0 - 2 * HOUR_MS);
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        world.clock.set(T0 + 3 * MINUTE_MS);
        let size = std::fs::metadata(&first).expect("size").len();
        let busy_at = T0 + 3 * MINUTE_MS + (size.div_ceil(8) + 1) * SECOND + 7 * SECOND;
        world
            .gauge
            .at(busy_at, (Some(Pressure::Normal), Some((12.0, 1.0))));
        world.gauge.at(busy_at + 60 * SECOND, QUIET);
        assert!(started(&runtime.look()));
        assert!(paused_at(&world).is_some());
        let ledger = world.store().ledger(&world.key());
        assert_eq!(ledger.sessions.len(), 2);
        for row in &ledger.sessions {
            assert_eq!(
                row.figures[0].figure,
                Some(size as f64),
                "a whole file, never the part before the pause"
            );
        }
    }

    #[test]
    fn a_session_counts_by_its_first_cwd_not_its_folder_name() {
        let world = World::new("boundary");
        // `a-b` and `a_b` encode to one folder name.
        let mine = world.base.join("a-b");
        let other = world.base.join("a_b");
        std::fs::create_dir_all(&mine).expect("mine");
        std::fs::create_dir_all(&other).expect("other");
        let folder = world.project_folder(&mine);
        assert_eq!(folder, world.project_folder(&other));
        world.granted.lock().unwrap().insert(mine.clone());
        let my_session = world.session_in(&folder, &mine.join("src"), &id(1), "{}\n", T0 - HOUR_MS);
        let their_session = world.session_in(&folder, &other, &id(2), "{}\n", T0 - HOUR_MS);
        for (session, n) in [(id(1), 1), (id(2), 2)] {
            let subagents = folder.join(&session).join("subagents");
            std::fs::create_dir_all(&subagents).expect("subagents");
            let agent = subagents.join(format!("agent-{n}.jsonl"));
            std::fs::write(&agent, "{\"type\":\"user\"}\n").expect("agent");
            set_changed(&agent, T0 - HOUR_MS);
        }

        let runtime = world.runtime();
        actions::notice_shown(&runtime, &mine).expect("notice");
        world.clock.set(T0 + 3 * MINUTE_MS);
        assert!(started(&runtime.look()));
        let ledger = world.store().ledger(&repo_key(&mine));
        assert_eq!(ledger.sessions.len(), 2, "my session and its subagent run");
        assert_eq!(ledger.sessions.iter().filter(|row| row.subagent).count(), 1);
        let opened = world.fs.opened();
        let count = |path: &Path| opened.iter().filter(|opened| *opened == path).count();
        assert_eq!(count(&my_session), 2, "its first cwd, then the read");
        assert_eq!(count(&their_session), 1, "closed at its first cwd");
        assert!(!opened.iter().any(|path| path.ends_with("agent-2.jsonl")));
    }

    #[test]
    fn a_session_still_being_written_waits_and_counts_only_inside_the_repository() {
        let world = World::new("waiting");
        let elsewhere = world.base.join("elsewhere");
        std::fs::create_dir_all(&elsewhere).expect("elsewhere");
        let folder = world.project_folder(&world.repo);
        world.session(&id(1), T0 - HOUR_MS);
        world.session(&id(2), T0 - MINUTE_MS);
        let subagents = folder.join(id(2)).join("subagents");
        std::fs::create_dir_all(&subagents).expect("subagents");
        let agent = subagents.join("agent-1.jsonl");
        std::fs::write(&agent, "{\"type\":\"user\"}\n").expect("agent");
        set_changed(&agent, T0 - MINUTE_MS);
        let theirs = world.session_in(&folder, &elsewhere, &id(3), "{}\n", T0 - MINUTE_MS);

        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        world.clock.set(T0 + 3 * MINUTE_MS);
        assert!(started(&runtime.look()));
        let read = world.state().read;
        assert_eq!(
            (read.sessions, read.subagents),
            (1, 0),
            "only the idle session"
        );
        assert_eq!(
            (read.waiting_sessions, read.waiting_subagents),
            (1, 1),
            "the active session and its subagent run wait; the one outside is not counted"
        );
        let opened = world.fs.opened();
        assert_eq!(
            opened.iter().filter(|path| **path == theirs).count(),
            1,
            "closed at its first cwd"
        );

        world.clock.set(T0 + 3 * MINUTE_MS + SESSION_IDLE_MS);
        assert_eq!(check_now_ends(&world, &runtime).len(), 1);
        let read = world.state().read;
        assert_eq!((read.sessions, read.subagents), (2, 1), "idle now, so read");
        assert_eq!((read.waiting_sessions, read.waiting_subagents), (0, 0));
    }

    /// `repo` as a Git checkout whose `.git/worktrees/<name>/gitdir` names `<worktree>/.git`; the
    /// worktree's own `.git` file names the record back when the worktree exists.
    fn list_worktree(repo: &Path, name: &str, worktree: &Path) {
        let record = repo.join(".git").join("worktrees").join(name);
        std::fs::create_dir_all(&record).expect("record");
        let dot_git = worktree.join(".git");
        std::fs::write(record.join("gitdir"), format!("{}\n", dot_git.display())).expect("gitdir");
        if worktree.is_dir() {
            std::fs::write(&dot_git, format!("gitdir: {}\n", record.display())).expect(".git");
        }
    }

    #[test]
    fn a_worktree_outside_the_checkout_counts_and_a_lookalike_repository_does_not() {
        let world = World::new("outside-worktree");
        // `side-wt` is this repository's worktree; `side_wt` is another repository whose path
        // encodes to the same folder name.
        let side = world.base.join("side-wt");
        let lookalike = world.base.join("side_wt");
        std::fs::create_dir_all(&side).expect("side");
        std::fs::create_dir_all(&lookalike).expect("lookalike");
        list_worktree(&world.repo, "side-wt", &side);
        let folder = world.project_folder(&side);
        assert_eq!(folder, world.project_folder(&lookalike));
        assert_ne!(folder, world.project_folder(&world.repo));
        world.session(&id(1), T0 - HOUR_MS);
        let mine = world.session_in(&folder, &side.join("src"), &id(2), "{}\n", T0 - HOUR_MS);
        let theirs = world.session_in(&folder, &lookalike, &id(3), "{}\n", T0 - HOUR_MS);
        let subagents = folder.join(id(2)).join("subagents");
        std::fs::create_dir_all(&subagents).expect("subagents");
        let agent = subagents.join("agent-1.jsonl");
        std::fs::write(&agent, "{\"type\":\"user\"}\n").expect("agent");
        set_changed(&agent, T0 - HOUR_MS);

        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        world.clock.set(T0 + 3 * MINUTE_MS);
        assert!(started(&runtime.look()));
        let ledger = world.store().ledger(&world.key());
        assert_eq!(
            ledger.sessions.len(),
            3,
            "the checkout's session, the worktree's, and its subagent run"
        );
        assert_eq!(ledger.sessions.iter().filter(|row| row.subagent).count(), 1);
        let opened = world.fs.opened();
        let count = |path: &Path| opened.iter().filter(|opened| *opened == path).count();
        assert_eq!(count(&mine), 2, "its first cwd, then the read");
        assert_eq!(count(&theirs), 1, "closed at its first cwd");
    }

    #[test]
    fn a_worktree_record_whose_folder_is_gone_is_skipped() {
        let world = World::new("gone-worktree");
        let gone = world.base.join("gone-wt");
        list_worktree(&world.repo, "gone-wt", &gone);
        // A session folder named after the missing worktree, as one left behind would be.
        let folder = world.project_folder(&gone);
        world.session_in(&folder, &gone, &id(1), "{}\n", T0 - HOUR_MS);
        world.session(&id(2), T0 - HOUR_MS);

        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        world.clock.set(T0 + 3 * MINUTE_MS);
        assert!(started(&runtime.look()));
        assert_eq!(world.store().ledger(&world.key()).sessions.len(), 1);
        assert!(
            !world.fs.touched_below(&folder),
            "its folder is never opened"
        );
    }

    #[test]
    fn worktree_records_past_the_limit_are_not_read() {
        use crate::harness_improve::runtime::roots::{repo_roots, WORKTREE_MAX};
        let base = std::fs::canonicalize(scratch("worktree-limit")).expect("scratch");
        let repo = base.join("repo");
        std::fs::create_dir_all(&repo).expect("repo");
        for n in 0..=WORKTREE_MAX {
            let worktree = base.join(format!("wt-{n:04}"));
            std::fs::create_dir_all(&worktree).expect("worktree");
            list_worktree(&repo, &format!("wt-{n:04}"), &worktree);
        }
        let roots = repo_roots(&RecordingConfigFs::new(), &repo);
        assert_eq!(
            roots.len(),
            1 + WORKTREE_MAX,
            "the checkout and the first records"
        );
        assert!(!roots.contains(&base.join(format!("wt-{WORKTREE_MAX:04}"))));
        std::fs::remove_dir_all(base).ok();
    }

    /// What `repo_roots` finds from `granted` under `base`.
    fn roots_from(base: &Path, granted: &Path) -> Vec<PathBuf> {
        super::super::runtime::roots::repo_roots(&SystemConfigFs, &base.join(granted))
    }

    /// `name` as a linked worktree of `repo`, its record carrying `commondir` as Git writes it.
    fn link_worktree(repo: &Path, name: &str, worktree: &Path) {
        std::fs::create_dir_all(worktree).expect("worktree");
        list_worktree(repo, name, worktree);
        let record = repo.join(".git").join("worktrees").join(name);
        std::fs::write(record.join("commondir"), "../..\n").expect("commondir");
    }

    #[test]
    fn a_granted_submodule_does_not_reach_its_superproject() {
        let base = std::fs::canonicalize(scratch("roots-submodule")).expect("scratch");
        let sub = base.join("super").join("sub");
        std::fs::create_dir_all(base.join("super/.git/modules/sub")).expect("modules");
        std::fs::create_dir_all(&sub).expect("sub");
        std::fs::write(sub.join(".git"), "gitdir: ../.git/modules/sub\n").expect(".git");
        assert_eq!(roots_from(&base, Path::new("super/sub")), vec![sub]);
        std::fs::remove_dir_all(base).ok();
    }

    #[test]
    fn a_planted_git_file_reaches_no_other_folder() {
        let base = std::fs::canonicalize(scratch("roots-planted")).expect("scratch");
        let any = base.join("any");
        std::fs::create_dir_all(any.join(".git/worktrees/none")).expect("any");
        let plain = base.join("plain");
        std::fs::create_dir_all(&plain).expect("plain");
        std::fs::write(
            plain.join(".git"),
            format!("gitdir: {}\n", any.join(".git/worktrees/none").display()),
        )
        .expect(".git");
        assert_eq!(roots_from(&base, Path::new("plain")), vec![plain.clone()]);

        // Another checkout's own `.git` named straight: its worktrees are not this folder's.
        let sibling = base.join("any-wt");
        link_worktree(&any, "any-wt", &sibling);
        std::fs::write(
            plain.join(".git"),
            format!("gitdir: {}\n", any.join(".git").display()),
        )
        .expect(".git");
        assert_eq!(roots_from(&base, Path::new("plain")), vec![plain]);
        std::fs::remove_dir_all(base).ok();
    }

    #[test]
    fn a_planted_git_file_with_commondir_reaches_no_other_checkout() {
        let base = std::fs::canonicalize(scratch("roots-commondir")).expect("scratch");
        let other = base.join("other");
        std::fs::create_dir_all(other.join(".git")).expect("other");
        link_worktree(&other, "other-wt", &base.join("other-wt"));
        let crafted = base.join("crafted");
        std::fs::create_dir_all(crafted.join("adm")).expect("adm");
        std::fs::write(crafted.join(".git"), "gitdir: adm\n").expect(".git");
        std::fs::write(
            crafted.join("adm/commondir"),
            format!("{}\n", other.join(".git").display()),
        )
        .expect("commondir");
        assert_eq!(
            roots_from(&base, Path::new("crafted")),
            vec![crafted.clone()]
        );

        // A record of the other checkout's named as this folder's: it does not name it back.
        std::fs::write(
            crafted.join(".git"),
            format!(
                "gitdir: {}\n",
                other.join(".git/worktrees/other-wt").display()
            ),
        )
        .expect(".git");
        assert_eq!(roots_from(&base, Path::new("crafted")), vec![crafted]);
        std::fs::remove_dir_all(base).ok();
    }

    #[test]
    fn a_granted_linked_worktree_finds_its_checkout_and_siblings() {
        let base = std::fs::canonicalize(scratch("roots-linked")).expect("scratch");
        let main = base.join("main");
        std::fs::create_dir_all(main.join(".git")).expect("main");
        link_worktree(&main, "a-wt", &base.join("a-wt"));
        link_worktree(&main, "b-wt", &base.join("b-wt"));
        assert_eq!(
            roots_from(&base, Path::new("a-wt")),
            vec![base.join("a-wt"), main.clone(), base.join("b-wt")]
        );
        assert_eq!(
            roots_from(&base, Path::new("main")),
            vec![main, base.join("a-wt"), base.join("b-wt")]
        );
        std::fs::remove_dir_all(base).ok();
    }

    #[test]
    fn due_clears_when_switched_off_and_when_nothing_is_new() {
        let world = World::new("due-clears");
        world.session(&id(1), T0 - 2 * HOUR_MS);
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        world.clock.set(T0 + 3 * MINUTE_MS);
        world
            .gauge
            .set((Some(Pressure::Normal), Some((12.0, 12.0))));
        let due = || {
            world
                .store()
                .state(&world.key())
                .and_then(|state| state.due_at_ms)
        };
        assert!(runtime.look().is_empty());
        assert!(due().is_some());
        actions::set_enabled(&runtime, false).expect("off");
        assert_eq!(due(), None);
        actions::set_enabled(&runtime, true).expect("on");

        world.gauge.set(QUIET);
        assert!(started(&runtime.look()));
        world.clock.advance(7 * HOUR_MS);
        let late = world.session(&id(2), world.clock.now_ms() - HOUR_MS);
        world
            .gauge
            .set((Some(Pressure::Normal), Some((12.0, 12.0))));
        assert!(runtime.look().is_empty());
        assert!(due().is_some());
        std::fs::remove_file(late).expect("the new session goes");
        assert!(runtime.look().is_empty());
        assert_eq!(due(), None, "nothing new is not due");
    }

    #[test]
    fn keep_writes_over_the_index_the_check_read_in_a_catalogue_language_only() {
        let world = World::new("keep-wiring");
        for n in 1..=2 {
            world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
        }
        *world.parts.folders.lock().unwrap() = vec![MemoryFolder {
            id: "m1".into(),
            path: world.base.join("memory").to_string_lossy().into_owned(),
            notes: 2,
            changed_at_ms: Some(T0 - DAY),
            chosen: false,
        }];
        *world.parts.index_sha.lock().unwrap() = Some("ab".repeat(32));
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);

        assert_eq!(
            actions::keep(&runtime, &world.repo, Kind::BigOutput, "fr"),
            Err(WriteError::WriteFailed)
        );
        assert!(world.parts.kept_over.lock().unwrap().is_empty());
        actions::keep(&runtime, &world.repo, Kind::BigOutput, "ja").expect("keep");
        assert_eq!(
            *world.parts.kept_over.lock().unwrap(),
            vec![Some("ab".repeat(32))]
        );
    }

    #[test]
    fn keep_refuses_under_managed_settings_that_arrived_after_the_check() {
        let (world, runtime) = checked_world("managed-late");
        assert!(!world.state().managed);
        world.parts.managed.store(true, Ordering::SeqCst);
        assert_eq!(
            actions::keep(&runtime, &world.repo, Kind::BigOutput, "en"),
            Err(WriteError::Managed)
        );
        assert!(world.parts.kept_over.lock().unwrap().is_empty());
        assert!(world.state().managed, "the page offers Copy from now on");
    }

    /// Two proposals, checked, over a real memory folder whose index the person wrote.
    fn real_write_world(name: &str) -> (World, Arc<Runtime>, Arc<RealWrites>, PathBuf) {
        let world = World::new(name);
        for n in 1..=2 {
            world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
        }
        let memory = world.base.join("memory");
        std::fs::create_dir_all(&memory).expect("memory");
        std::fs::write(
            memory.join("MEMORY.md"),
            "- [Mine](mine.md) — the person's\n",
        )
        .expect("index");
        *world.parts.folders.lock().unwrap() = vec![MemoryFolder {
            id: "m1".into(),
            path: memory.to_string_lossy().into_owned(),
            ..MemoryFolder::default()
        }];
        let parts = Arc::new(RealWrites {
            step: Arc::clone(&world.parts),
            during_hold: Mutex::new(None),
            crash: Mutex::new(None),
        });
        let runtime = Arc::new(world.runtime_with(Arc::clone(&parts) as Arc<dyn Parts>));
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);
        assert_eq!(world.state().badge_count, 2);
        (world, runtime, parts, memory)
    }

    #[test]
    fn a_second_keep_writes_over_the_index_atlass_first_left() {
        let (world, runtime, _, _) = real_write_world("keep-twice");
        let first = actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").expect("A");
        actions::keep(&runtime, &world.repo, Kind::LongCall, "en").expect("B over A's index");
        actions::undo(&runtime, &world.repo, &first.keep_id).expect("undo A");
        actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").expect("A over Undo's index");
    }

    #[test]
    fn a_person_s_edit_between_two_keeps_still_refuses_the_second() {
        let (world, runtime, _, memory) = real_write_world("keep-edit-between");
        actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").expect("A");
        let index = memory.join("MEMORY.md");
        let mut text = std::fs::read_to_string(&index).expect("index");
        text.push_str("- [Later](later.md) — written by hand\n");
        std::fs::write(&index, text).expect("edit");
        assert_eq!(
            actions::keep(&runtime, &world.repo, Kind::LongCall, "en"),
            Err(WriteError::ChangedSince)
        );
    }

    #[test]
    fn a_check_that_read_the_index_before_a_keep_does_not_put_its_hash_back() {
        let (world, runtime, parts, _) = real_write_world("keep-during-hash");
        world.clock.advance(HOUR_MS);
        world.session(&id(3), world.clock.now_ms() - HOUR_MS);
        let during = Arc::clone(&runtime);
        let repo = world.repo.clone();
        *parts.during_hold.lock().unwrap() = Some(Box::new(move || {
            actions::keep(&during, &repo, Kind::BigOutput, "en").expect("A");
        }));
        assert!(started(&check_now_ends(&world, &runtime)));
        actions::keep(&runtime, &world.repo, Kind::LongCall, "en").expect("B after the check");
    }

    /// A Keep the app ends inside at `crash`.
    fn keep_ending_at(world: &World, runtime: &Runtime, parts: &RealWrites, crash: Crash) {
        *parts.crash.lock().unwrap() = Some(crash);
        let ended = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            actions::keep(runtime, &world.repo, Kind::BigOutput, "en")
        }));
        assert!(ended.is_err(), "the app ended inside the Keep");
    }

    const PERSONS_INDEX: &str = "- [Mine](mine.md) — the person's\n";

    #[test]
    fn a_keep_the_app_ended_before_its_index_line_leaves_no_note_behind() {
        let (world, runtime, parts, memory) = real_write_world("crash-after-note");
        keep_ending_at(&world, &runtime, &parts, Crash::AfterNote);
        let note = memory.join(Kind::BigOutput.note_file());
        assert!(note.exists(), "the note was written");
        assert!(world.store().ledger(&world.key()).keeps.is_empty());

        world.clock.advance(MINUTE_MS);
        runtime.look();
        assert!(!note.exists(), "the next look takes the note away");
        assert_eq!(
            std::fs::read_to_string(memory.join("MEMORY.md")).expect("index"),
            PERSONS_INDEX
        );
        let state = world.store().state(&world.key()).expect("state");
        assert!(state.pending_keep.is_none());
        assert!(world.store().ledger(&world.key()).keeps.is_empty());
        actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").expect("Keep again");
    }

    #[test]
    fn a_keep_the_app_ended_before_its_ledger_row_can_still_be_undone() {
        let (world, runtime, parts, memory) = real_write_world("crash-after-index");
        keep_ending_at(&world, &runtime, &parts, Crash::AfterIndex);
        let note = memory.join(Kind::BigOutput.note_file());
        assert!(note.exists());
        assert!(world.store().ledger(&world.key()).keeps.is_empty());

        check_now_ends(&world, &runtime);
        let ledger = world.store().ledger(&world.key());
        assert_eq!(ledger.keeps.len(), 1, "the next check completes the row");
        assert_eq!(ledger.keeps[0].kind, Kind::BigOutput);
        assert!(world
            .store()
            .state(&world.key())
            .is_some_and(|state| state.pending_keep.is_none()));
        actions::undo(&runtime, &world.repo, &ledger.keeps[0].keep_id).expect("undo");
        assert!(!note.exists());
        assert_eq!(
            std::fs::read_to_string(memory.join("MEMORY.md")).expect("index"),
            PERSONS_INDEX
        );
    }

    #[test]
    fn deleting_history_after_an_ended_keep_leaves_no_note_behind() {
        let (world, runtime, parts, memory) = real_write_world("crash-then-delete");
        keep_ending_at(&world, &runtime, &parts, Crash::AfterNote);
        let note = memory.join(Kind::BigOutput.note_file());
        assert!(note.exists(), "the note was written");

        actions::delete_history(&runtime).expect("Delete");
        assert!(!note.exists(), "Delete settles the ended Keep first");
        assert_eq!(
            std::fs::read_to_string(memory.join("MEMORY.md")).expect("index"),
            PERSONS_INDEX
        );
        let state = world.store().state(&world.key()).expect("state");
        assert!(state.pending_keep.is_none());
    }

    #[test]
    fn forgetting_a_folder_after_an_ended_keep_leaves_no_note_behind() {
        let (world, runtime, parts, memory) = real_write_world("crash-then-forget");
        keep_ending_at(&world, &runtime, &parts, Crash::AfterNote);
        let note = memory.join(Kind::BigOutput.note_file());
        assert!(note.exists(), "the note was written");

        super::super::runtime::forget_with(&runtime, &world.repo);
        assert!(!note.exists(), "forgetting settles the ended Keep first");
        assert_eq!(
            std::fs::read_to_string(memory.join("MEMORY.md")).expect("index"),
            PERSONS_INDEX
        );
        assert!(world.store().state(&world.key()).is_none());
    }

    #[test]
    fn a_held_kind_neither_shows_nor_keeps() {
        let world = World::new("held");
        for n in 1..=2 {
            world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
        }
        *world.parts.folders.lock().unwrap() = vec![MemoryFolder {
            id: "m1".into(),
            path: world.base.join("memory").to_string_lossy().into_owned(),
            ..MemoryFolder::default()
        }];
        *world.parts.held.lock().unwrap() = vec![Kind::BigOutput];
        let runtime = world.runtime();
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        check(&world, &runtime);
        assert_eq!(world.state().badge_count, 0);
        assert_eq!(
            actions::keep(&runtime, &world.repo, Kind::BigOutput, "en"),
            Err(WriteError::Held)
        );
    }
}
