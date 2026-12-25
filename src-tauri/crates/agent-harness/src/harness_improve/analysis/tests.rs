//! Analysis tests: the reader over `tests/fixtures/harness-improve-sessions/`, raising and ranking
//! over synthetic rows, and verdicts and the weekly rows, also over the four-week ledger fixture.

mod findings;
mod five_kinds;
mod reader;
mod shared_machine;
mod verdict;
mod waits;

use super::DAY_MS;
use crate::harness_improve::contract::{
    CommandKey, HookTiming, Instance, Kind, KindFigure, RecordingConfigFs, SessionFile, SessionRow,
    WAIT_RULE,
};
use std::path::PathBuf;

pub(super) const SALT: &[u8] = b"install-salt";
/// 2026-12-01T00:00:00Z.
pub(super) const T0: u64 = 1_796_083_200_000;

pub(super) fn fixture(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../tests/fixtures")
        .join(name)
}

pub(super) fn key(byte: u8) -> CommandKey {
    CommandKey([byte; 32])
}

/// Reads a session fixture through the recording door.
pub(super) fn read(name: &str) -> SessionRow {
    let path = fixture("harness-improve-sessions").join(name);
    let file = SessionFile {
        size: std::fs::metadata(&path).map_or(0, |meta| meta.len()),
        path,
        changed_at_ms: T0 + DAY_MS,
        subagent: name.contains("/subagents/"),
        teammate: false,
    };
    let fs = RecordingConfigFs::new();
    super::read_session(&fs, &file, &key(7), SALT).expect("fixture reads")
}

pub(super) fn figure(row: &SessionRow, kind: Kind) -> &KindFigure {
    row.figures
        .iter()
        .find(|figure| figure.kind == kind)
        .expect("the kind has a figure")
}

/// A settled main-session row with every main kind at zero; `turns` 10 over 1M context tokens and
/// 10 minutes of turn time.
pub(super) fn row(session8: &str, started_at_ms: u64) -> SessionRow {
    SessionRow {
        id_hash: format!("hash-{session8}"),
        session8: session8.to_owned(),
        subagent: false,
        teammate: false,
        size: 1_000,
        changed_at_ms: started_at_ms + 3_600_000,
        started_at_ms,
        day_at_ms: started_at_ms / DAY_MS * DAY_MS,
        turns: 10,
        typed_messages: 3,
        tool_calls: 20,
        context_tokens: 1_000_000,
        turn_ms: 600_000,
        context_buckets: vec![0, 0, 0, 10],
        figures: [
            Kind::LongSession,
            Kind::BigOutput,
            Kind::RepeatCommand,
            Kind::LongCall,
        ]
        .into_iter()
        .map(|kind| KindFigure {
            kind,
            figure: Some(0.0),
            count: 0,
            cost: 0.0,
        })
        .collect(),
        largest: Vec::new(),
        hooks: Vec::new(),
        skipped_lines: 0,
        gone: false,
        long_commands: Some(Vec::new()),
        long_commands_skipped: 0,
        wait_rule: WAIT_RULE,
    }
}

/// `row` with `kind` showing: figure, count and cost set, and one instance of `figure`.
pub(super) fn showing(
    session8: &str,
    started_at_ms: u64,
    kind: Kind,
    figure: f64,
    cost: f64,
) -> SessionRow {
    let mut row = row(session8, started_at_ms);
    if kind == Kind::WideSubagent {
        row.subagent = true;
        row.tool_calls = u32::try_from(super::records::whole(figure)).unwrap();
        row.figures.retain(|own| own.kind != Kind::LongSession);
        row.figures.push(KindFigure {
            kind,
            figure: Some(0.0),
            count: 0,
            cost: 0.0,
        });
    }
    set(&mut row, kind, Some(figure), 1, cost);
    row.largest.push(Instance {
        kind,
        name: "Read".to_owned(),
        at_ms: started_at_ms + 60_000,
        figure,
        at_once: None,
    });
    row
}

pub(super) fn set(row: &mut SessionRow, kind: Kind, figure: Option<f64>, count: usize, cost: f64) {
    if let Some(own) = row.figures.iter_mut().find(|own| own.kind == kind) {
        own.figure = figure;
        own.count = count;
        own.cost = cost;
    }
}

pub(super) fn hook(name: &str, runs: u32, total_ms: u64) -> HookTiming {
    HookTiming {
        name: name.to_owned(),
        runs,
        total_ms,
    }
}
