use super::{T0, fixture, row, set};
use crate::harness_improve::analysis::verdict::{starting_point, t_975};
use crate::harness_improve::analysis::{DAY_MS, WEEK_MS, findings};
use crate::harness_improve::contract::{
    FIGURE_RULE, Findings, FindingsInput, Judgment, KeepJudgment, KeepWrite, Kind, KindFigure,
    Ledger, LedgerKeep, SessionRow, StartingPoint, Verdict, WAIT_RULE,
};

const KIND: Kind = Kind::LongSession;
const CYCLE: [f64; 5] = [8.0, 12.0, 10.0, 9.0, 11.0];

fn session(index: usize, started_at_ms: u64, value: f64) -> SessionRow {
    let mut row = row(&format!("{index:08x}"), started_at_ms);
    set(
        &mut row,
        KIND,
        Some(value),
        usize::from(value > 20.0),
        value,
    );
    row
}

fn keep(at_ms: u64, point: StartingPoint) -> LedgerKeep {
    LedgerKeep {
        keep_id: format!("keep-{at_ms}"),
        at_ms,
        kind: KIND,
        starting_point: point,
        write: KeepWrite {
            note_file: KIND.note_file().to_owned(),
            bytes_added: 120,
            ..KeepWrite::default()
        },
        judgment: None,
        undone_at_ms: None,
        wait_rule: WAIT_RULE,
    }
}

fn point(mean: f64, deviation: f64, sessions: usize) -> StartingPoint {
    StartingPoint {
        mean,
        deviation,
        sessions,
    }
}

/// `count` sessions from `from_ms`, two a day, each `value`.
fn after(from_ms: u64, count: usize, value: f64) -> Vec<SessionRow> {
    (0..count)
        .map(|index| {
            session(
                1_000 + index,
                from_ms + 3_600_000 + index as u64 * DAY_MS / 2,
                value,
            )
        })
        .collect()
}

fn judge(sessions: Vec<SessionRow>, keep: LedgerKeep, now_ms: u64) -> Vec<KeepJudgment> {
    findings(&FindingsInput {
        now_ms,
        sessions,
        keeps: vec![keep],
        ..FindingsInput::default()
    })
    .judgments
}

#[test]
fn t_comes_from_the_table_for_2_to_19_degrees_of_freedom() {
    assert_eq!(t_975(2), Some(4.303));
    assert_eq!(t_975(19), Some(2.093));
    assert_eq!(t_975(1), None);
    assert_eq!(t_975(20), None);
}

#[test]
fn a_spiking_trigger_week_then_ordinary_weeks_reads_no_change() {
    let mut sessions: Vec<SessionRow> = (0..28)
        .map(|index| session(index, T0 + index as u64 * DAY_MS / 2, CYCLE[index % 5]))
        .collect();
    let trigger_from = T0 + 14 * DAY_MS;
    sessions.extend((0..10).map(|index| {
        session(
            100 + index,
            trigger_from + 1 + index as u64 * DAY_MS / 2,
            40.0,
        )
    }));
    let keep_at = trigger_from + WEEK_MS;
    let ordinary = starting_point(&sessions, KIND, keep_at, keep_at);
    assert_eq!(ordinary.sessions, 20);
    assert!((ordinary.mean - 10.0).abs() < 1e-9);

    let with_spike = starting_point(&sessions, KIND, keep_at, keep_at - 40 * DAY_MS);
    assert!(
        with_spike.mean > 15.0,
        "counting the trigger week would read Helped"
    );

    sessions.extend((0..15).map(|index| {
        session(
            200 + index,
            keep_at + 1 + index as u64 * DAY_MS / 3,
            CYCLE[index % 5],
        )
    }));
    let judged = judge(sessions, keep(keep_at, ordinary), keep_at + 6 * DAY_MS);
    assert_eq!(judged.len(), 1);
    assert_eq!(judged[0].judgment.kind, Verdict::Same);
    assert_eq!(judged[0].judgment.sessions, 15);
}

#[test]
fn two_starting_sessions_read_not_enough_history_for_good() {
    let keep_at = T0;
    let judged = judge(
        after(keep_at, 15, 1.0),
        keep(keep_at, point(10.0, 2.0, 2)),
        keep_at + 9 * DAY_MS,
    );
    assert_eq!(
        judged[0].judgment,
        Judgment {
            kind: Verdict::NotEnough,
            low: None,
            high: None,
            sessions: 15,
        },
        "judged at once, whatever follows"
    );
}

#[test]
fn a_starting_point_with_no_spread_reads_no_spread() {
    let keep_at = T0;
    let judged = judge(
        after(keep_at, 15, 1.0),
        keep(keep_at, point(10.0, 0.0, 5)),
        keep_at + 9 * DAY_MS,
    );
    assert_eq!(judged[0].judgment.kind, Verdict::NoSpread);
}

#[test]
fn a_deviation_lost_in_rounding_reads_no_spread_and_a_large_count_uses_df_19() {
    let keep_at = T0;
    let judged = judge(
        after(keep_at, 15, 1.0),
        keep(keep_at, point(1e6, 1e-6, 5)),
        keep_at + 9 * DAY_MS,
    );
    assert_eq!(judged[0].judgment.kind, Verdict::NoSpread);
    let judged = judge(
        after(keep_at, 15, 10.0),
        keep(keep_at, point(10.0, 2.0, 25)),
        keep_at + 9 * DAY_MS,
    );
    let half = 2.093 * 2.0 * (1.0_f64 / 15.0 + 1.0 / 25.0).sqrt();
    assert!((judged[0].judgment.high.unwrap_or(0.0) - (10.0 + half)).abs() < 1e-9);
}

#[test]
fn a_session_running_into_the_trigger_window_is_not_a_starting_session() {
    let window_end = T0 + 20 * DAY_MS;
    let mut long = session(1, window_end - 9 * DAY_MS, 50.0);
    long.changed_at_ms = window_end - 3 * DAY_MS;
    let sessions = vec![long, session(2, window_end - 10 * DAY_MS, 10.0)];
    let point = starting_point(&sessions, KIND, window_end, window_end);
    assert_eq!((point.sessions, point.mean), (1, 10.0));
}

#[test]
fn three_starting_sessions_use_t_with_2_degrees_of_freedom() {
    let keep_at = T0;
    let judged = judge(
        after(keep_at, 15, 13.0),
        keep(keep_at, point(10.0, 2.0, 3)),
        keep_at + 9 * DAY_MS,
    );
    let half = 4.303 * 2.0 * (1.0_f64 / 15.0 + 1.0 / 3.0).sqrt();
    let judgment = &judged[0].judgment;
    assert_eq!(judgment.kind, Verdict::Same, "t = 2 would have read Worse");
    assert!((judgment.low.unwrap_or(0.0) - (10.0 - half)).abs() < 1e-9);
    assert!((judgment.high.unwrap_or(0.0) - (10.0 + half)).abs() < 1e-9);
    let helped = judge(
        after(keep_at, 15, 1.0),
        keep(keep_at, point(10.0, 2.0, 3)),
        keep_at + 9 * DAY_MS,
    );
    assert_eq!(helped[0].judgment.kind, Verdict::Helped);
    let worse = judge(
        after(keep_at, 15, 30.0),
        keep(keep_at, point(10.0, 2.0, 3)),
        keep_at + 9 * DAY_MS,
    );
    assert_eq!(worse[0].judgment.kind, Verdict::Worse);
}

#[test]
fn fifteen_results_in_one_after_session_do_not_judge() {
    let keep_at = T0;
    let kept = keep(keep_at, point(10.0, 2.0, 5));
    assert!(judge(after(keep_at, 1, 15.0), kept, keep_at + 2 * DAY_MS).is_empty());
}

#[test]
fn twenty_eight_days_judge_three_sessions_and_ninety_give_up_on_two() {
    let keep_at = T0;
    let kept = keep(keep_at, point(10.0, 2.0, 5));
    assert!(judge(after(keep_at, 3, 10.0), kept.clone(), keep_at + 27 * DAY_MS).is_empty());
    let judged = judge(after(keep_at, 3, 10.0), kept.clone(), keep_at + 28 * DAY_MS);
    assert_eq!(judged[0].judgment.kind, Verdict::Same);
    assert!(judge(after(keep_at, 2, 10.0), kept.clone(), keep_at + 89 * DAY_MS).is_empty());
    let given_up = judge(after(keep_at, 2, 10.0), kept, keep_at + 90 * DAY_MS);
    assert_eq!(given_up[0].judgment.kind, Verdict::NotEnough);
}

#[test]
fn a_change_is_judged_once() {
    let keep_at = T0;
    let mut kept = keep(keep_at, point(10.0, 2.0, 5));
    let first = findings(&FindingsInput {
        now_ms: keep_at + 9 * DAY_MS,
        sessions: after(keep_at, 15, 1.0),
        keeps: vec![kept.clone()],
        ..FindingsInput::default()
    });
    assert_eq!(first.judgments[0].judgment.kind, Verdict::Helped);
    let again = findings(&FindingsInput {
        now_ms: keep_at + 10 * DAY_MS,
        sessions: after(keep_at, 15, 30.0),
        keeps: vec![kept.clone()],
        previous: Some(first.clone()),
        ..FindingsInput::default()
    });
    assert_eq!(
        again.judgments, first.judgments,
        "an earlier judgment is carried, not redone"
    );
    kept.judgment = Some(first.judgments[0].judgment.clone());
    let frozen = judge(after(keep_at, 15, 30.0), kept, keep_at + 11 * DAY_MS);
    assert!(frozen.is_empty(), "a frozen judgment is the ledger's");
}

#[test]
fn the_weekly_rows_start_at_the_first_checks_backfilled_week() {
    let now = T0 + 7 * DAY_MS;
    let mut sessions = vec![
        session(1, T0 + DAY_MS, 30.0),
        session(2, T0 + 2 * DAY_MS, 50.0),
    ];
    for (row, value) in sessions.iter_mut().zip([30.0, 50.0]) {
        set(row, KIND, Some(value), 1, 1_000_000.0);
    }
    sessions.push(session(3, T0 - DAY_MS, 90.0));
    let first = findings(&FindingsInput {
        now_ms: now,
        sessions: sessions.clone(),
        ..FindingsInput::default()
    });
    let row = &first.weekly.rows[0];
    assert_eq!(row.kind, KIND);
    assert_eq!(
        row.starting_point,
        Some(40.0),
        "the 7 days before the first check"
    );
    assert_eq!(row.weeks.len(), 1);
    assert_eq!((row.weeks[0].week_at_ms, row.weeks[0].value), (now, None));

    sessions.retain(|row| row.started_at_ms > T0 + DAY_MS);
    sessions.push(session(4, now + DAY_MS, 4.0));
    sessions.push(session(5, now + 8 * DAY_MS, 6.0));
    let kept = keep(now + 2 * DAY_MS, point(40.0, 10.0, 2));
    let later = findings(&FindingsInput {
        now_ms: now + 9 * DAY_MS,
        sessions,
        keeps: vec![kept],
        previous: Some(first),
        ..FindingsInput::default()
    });
    let row = &later.weekly.rows[0];
    assert_eq!(row.starting_point, Some(40.0), "frozen at the first check");
    let weeks: Vec<(u64, Option<f64>)> = row
        .weeks
        .iter()
        .map(|cell| (cell.week_at_ms, cell.value))
        .collect();
    assert_eq!(weeks, [(now, Some(4.0)), (now + WEEK_MS, Some(6.0))]);
    assert_eq!(row.ticks.len(), 1);
    assert_eq!(row.ticks[0].at_ms, now + 2 * DAY_MS);
}

#[test]
fn an_undone_keep_draws_no_weekly_tick() {
    let now = T0 + 7 * DAY_MS;
    let sessions = vec![
        session(1, T0 + DAY_MS, 30.0),
        session(2, T0 + 2 * DAY_MS, 50.0),
    ];
    let kept = keep(T0 + 3 * DAY_MS, point(40.0, 10.0, 2));
    let mut undone = keep(T0 + 4 * DAY_MS, point(40.0, 10.0, 2));
    undone.undone_at_ms = Some(T0 + 5 * DAY_MS);
    let found = findings(&FindingsInput {
        now_ms: now,
        sessions,
        keeps: vec![kept, undone],
        ..FindingsInput::default()
    });
    let ticks: Vec<u64> = found
        .weekly
        .rows
        .iter()
        .flat_map(|row| &row.ticks)
        .map(|tick| tick.at_ms)
        .collect();
    assert_eq!(ticks, [T0 + 3 * DAY_MS], "only the change still kept");
}

fn four_weeks() -> (serde_json::Value, Ledger) {
    let path = fixture("harness-improve-ledger/four-weeks.json");
    let text = std::fs::read_to_string(path).expect("the fixture exists");
    let value: serde_json::Value = serde_json::from_str(&text).expect("JSON");
    let ledger: Ledger = serde_json::from_str(&text).expect("a ledger");
    (value, ledger)
}

fn time_keys(value: &serde_json::Value, keys: &mut Vec<String>) {
    match value {
        serde_json::Value::Object(map) => {
            for (key, inner) in map {
                if key.starts_with("at") || key.contains("At") {
                    keys.push(key.clone());
                }
                time_keys(inner, keys);
            }
        }
        serde_json::Value::Array(items) => items.iter().for_each(|item| time_keys(item, keys)),
        _ => {}
    }
}

#[test]
fn the_four_week_ledger_reaches_helped_and_no_change() {
    let (value, ledger) = four_weeks();
    let mut keys = Vec::new();
    time_keys(&value, &mut keys);
    assert!(!keys.is_empty());
    assert!(
        keys.iter()
            .all(|key| key == "atMs" || key.ends_with("AtMs")),
        "{keys:?}"
    );
    assert_eq!(ledger.keeps.len(), 2);
    for kept in &ledger.keeps {
        let recomputed = starting_point(&ledger.sessions, kept.kind, kept.at_ms, kept.at_ms);
        assert_eq!(recomputed.sessions, kept.starting_point.sessions);
        assert!((recomputed.mean - kept.starting_point.mean).abs() < 1e-6);
        assert!((recomputed.deviation - kept.starting_point.deviation).abs() < 1e-6);
    }
    let last = ledger
        .sessions
        .iter()
        .map(|row| row.changed_at_ms)
        .max()
        .unwrap_or(0);
    let found: Findings = findings(&FindingsInput {
        now_ms: last + DAY_MS,
        sessions: ledger.sessions.clone(),
        keeps: ledger.keeps,
        ..FindingsInput::default()
    });
    let verdicts: Vec<(&str, Verdict)> = found
        .judgments
        .iter()
        .map(|judged| (judged.keep_id.as_str(), judged.judgment.kind))
        .collect();
    assert_eq!(
        verdicts,
        [
            ("keep-long-session", Verdict::Helped),
            ("keep-big-output", Verdict::Same)
        ]
    );
    let rows: Vec<Kind> = found.weekly.rows.iter().map(|row| row.kind).collect();
    assert!(rows.contains(&Kind::LongSession) && rows.contains(&Kind::BigOutput));
}

#[test]
fn a_subagent_run_of_last_weeks_session_puts_no_figure_in_a_week_without_sessions() {
    let first = T0 + 7 * DAY_MS;
    let brief = |started_at_ms: u64| {
        let mut run = session(1, started_at_ms, 10.0);
        run.subagent = true;
        run.figures = vec![KindFigure {
            kind: Kind::WideSubagent,
            figure: Some(4_000.0),
            count: 1,
            cost: 10.0,
        }];
        run
    };
    let kept = LedgerKeep {
        kind: Kind::WideSubagent,
        ..keep(T0 + 3 * DAY_MS, point(40.0, 10.0, 2))
    };
    let mut sessions = vec![session(1, T0 + DAY_MS, 30.0), brief(T0 + DAY_MS)];
    let before = findings(&FindingsInput {
        now_ms: first,
        sessions: sessions.clone(),
        keeps: vec![kept.clone()],
        ..FindingsInput::default()
    });
    sessions.push(brief(first + DAY_MS));
    let found = findings(&FindingsInput {
        now_ms: first + 2 * DAY_MS,
        sessions,
        keeps: vec![kept],
        previous: Some(before),
        ..FindingsInput::default()
    });
    let row = found
        .weekly
        .rows
        .iter()
        .find(|row| row.kind == Kind::WideSubagent)
        .expect("the kept kind has a row");
    assert_eq!(row.starting_point, Some(4_000.0));
    for (cell, sessions) in row.weeks.iter().zip(&found.weekly.week_sessions) {
        assert_eq!(cell.value.is_some(), *sessions > 0, "{cell:?}");
    }
}

#[test]
fn a_run_of_a_session_begun_before_the_keep_is_no_run_after_it() {
    let kept_at = T0 + 7 * DAY_MS;
    let runs = |began_at_ms: u64| -> Vec<SessionRow> {
        (1..=15)
            .flat_map(|index| {
                let mut run = session(index, kept_at + DAY_MS, 10.0);
                run.subagent = true;
                run.figures = vec![KindFigure {
                    kind: Kind::WideSubagent,
                    figure: Some(4_000.0),
                    count: 1,
                    cost: 10.0,
                }];
                [session(index, began_at_ms, 30.0), run]
            })
            .collect()
    };
    let kept = LedgerKeep {
        kind: Kind::WideSubagent,
        ..keep(kept_at, point(9_000.0, 100.0, 5))
    };
    let judged = |began_at_ms| judge(runs(began_at_ms), kept.clone(), kept_at + 3 * DAY_MS);
    assert!(judged(kept_at - DAY_MS).is_empty());
    assert_eq!(judged(kept_at + DAY_MS)[0].judgment.kind, Verdict::Helped);
}

#[test]
fn weekly_counts_each_weeks_sessions_and_calls_a_thin_week_early() {
    let first = T0 + 7 * DAY_MS;
    let subagent_of = |index: usize, started_at_ms: u64| {
        let mut run = session(index, started_at_ms, 10.0);
        run.subagent = true;
        run
    };
    let earlier = vec![
        session(1, T0 + DAY_MS, 30.0),
        session(2, T0 + 2 * DAY_MS, 50.0),
        subagent_of(1, T0 + DAY_MS),
        subagent_of(3, T0 + DAY_MS),
    ];
    let kept = vec![keep(T0 + 3 * DAY_MS, point(40.0, 10.0, 2))];
    let before = findings(&FindingsInput {
        now_ms: first,
        sessions: earlier.clone(),
        keeps: kept.clone(),
        ..FindingsInput::default()
    });
    assert_eq!(
        before.weekly.starting_sessions,
        Some(3),
        "a subagent run counts as its session, read even while that session runs"
    );
    assert_eq!(before.weekly.week_sessions, [0]);
    assert!(before.weekly.this_week_early, "no session yet this week");

    let mut sessions = earlier;
    sessions.push(subagent_of(1, first + DAY_MS));
    sessions.extend((4..7).map(|index| session(index, first + DAY_MS, 30.0)));
    let after = findings(&FindingsInput {
        now_ms: first + 2 * DAY_MS,
        sessions,
        keeps: kept,
        previous: Some(before),
        ..FindingsInput::default()
    });
    assert_eq!(after.weekly.starting_sessions, Some(3));
    assert_eq!(after.weekly.week_sessions, [3]);
    assert!(
        !after.weekly.this_week_early,
        "three sessions are enough to read the week"
    );
}

#[test]
fn a_first_check_that_found_nothing_leaves_no_count_to_the_first_one_that_did() {
    let empty = findings(&FindingsInput {
        now_ms: T0,
        ..FindingsInput::default()
    });
    assert!(empty.weekly.rows.is_empty());
    let first = findings(&FindingsInput {
        now_ms: T0 + 7 * DAY_MS,
        sessions: vec![
            session(1, T0 + DAY_MS, 30.0),
            session(2, T0 + 2 * DAY_MS, 50.0),
        ],
        keeps: vec![keep(T0 + 3 * DAY_MS, point(40.0, 10.0, 2))],
        previous: Some(empty),
        ..FindingsInput::default()
    });
    assert_eq!(first.weekly.rows[0].starting_point, Some(40.0));
    assert_eq!(first.weekly.starting_sessions, Some(2));
}

/// `after(..)` as main sessions waiting `turns` turns each, counted under `rule`.
fn waiting_after(from_ms: u64, count: usize, turns: usize, rule: u32) -> Vec<SessionRow> {
    let mut rows = after(from_ms, count, 0.0);
    for row in &mut rows {
        row.figures.push(KindFigure {
            kind: Kind::WaitTurns,
            figure: Some(answer_format::number::of_count(turns)),
            count: turns,
            cost: 0.0,
        });
        row.wait_rule = rule;
    }
    rows
}

fn waiting_keep(at_ms: u64, rule: u32) -> LedgerKeep {
    LedgerKeep {
        kind: Kind::WaitTurns,
        wait_rule: rule,
        ..keep(at_ms, point(10.0, 2.0, 3))
    }
}

#[test]
fn a_waiting_starting_point_from_the_earlier_rule_reads_not_enough_history() {
    let keep_at = T0;
    let now = keep_at + 9 * DAY_MS;
    let earlier = judge(
        waiting_after(keep_at, 15, 30, WAIT_RULE),
        waiting_keep(keep_at, 0),
        now,
    );
    assert_eq!(
        earlier[0].judgment.kind,
        Verdict::NotEnough,
        "a baseline counted by fewer rules would read Worse"
    );
    let current = judge(
        waiting_after(keep_at, 15, 30, WAIT_RULE),
        waiting_keep(keep_at, WAIT_RULE),
        now,
    );
    assert_eq!(current[0].judgment.kind, Verdict::Worse);
}

#[test]
fn a_gone_row_from_the_earlier_rule_leaves_its_waiting_figure_unknown() {
    let keep_at = T0;
    let mut sessions = waiting_after(keep_at, 15, 30, 0);
    for row in &mut sessions {
        row.gone = true;
    }
    let judged = judge(
        sessions,
        waiting_keep(keep_at, WAIT_RULE),
        keep_at + 9 * DAY_MS,
    );
    assert!(judged.is_empty(), "no session after the Keep is known yet");
}

#[test]
fn a_starting_point_counted_under_an_earlier_rule_is_counted_again() {
    let first = T0 + 7 * DAY_MS;
    let sessions = vec![
        session(1, T0 + DAY_MS, 30.0),
        session(2, T0 + 2 * DAY_MS, 50.0),
    ];
    let check = |previous: Option<Findings>, now_ms: u64| {
        findings(&FindingsInput {
            now_ms,
            sessions: sessions.clone(),
            keeps: vec![keep(T0 + 3 * DAY_MS, point(40.0, 10.0, 2))],
            previous,
            ..FindingsInput::default()
        })
    };
    let mut earlier = check(None, first);
    earlier.weekly.rows[0].starting_point = Some(900.0);
    let frozen = check(Some(earlier.clone()), first + DAY_MS);
    assert_eq!(frozen.weekly.rows[0].starting_point, Some(900.0));
    earlier.weekly.figure_rule = 0;
    let again = check(Some(earlier), first + DAY_MS);
    assert_eq!(again.weekly.rows[0].starting_point, Some(40.0));
    assert_eq!(again.weekly.figure_rule, FIGURE_RULE);
}
