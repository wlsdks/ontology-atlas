//! Waiting turns and overlapping long commands (`docs/specs/2026-12-12-shared-machine-resources.md`,
//! criteria 2, 3 and 5): session files built line by line, read by the real reader, and rows
//! compared across files by the overlap sweep.

use super::{SALT, T0, figure, key, row};
use crate::harness_improve::analysis::overlap::apply;
use crate::harness_improve::analysis::raise::{dismiss, shown};
use crate::harness_improve::analysis::reader::read_from;
use crate::harness_improve::analysis::{DAY_MS, MAX_LONG_COMMANDS, findings};
use crate::harness_improve::contract::{
    DismissMode, Dismissed, Findings, FindingsInput, Kind, KindFigure, SessionFile, SessionRow,
};
use answer_format::number;
use std::path::PathBuf;

const SESSION_ID: &str = "c0000001-1111-4222-8333-000000000001";

/// `2026-12-01T10:00:00Z` plus `seconds`.
fn at(seconds: u64) -> String {
    let total = 10 * 3600 + seconds;
    format!(
        "2026-12-01T{:02}:{:02}:{:02}.000Z",
        total / 3600,
        total / 60 % 60,
        total % 60
    )
}

/// A session file written one record at a time; each turn is one assistant message.
#[derive(Default)]
struct Session {
    lines: Vec<String>,
    turns: u32,
    calls: u32,
}

/// One tool call in a turn: its name, a Bash command and whether it runs in the background.
struct Call<'a>(&'a str, Option<&'a str>, bool);

impl Session {
    fn typed(&mut self, second: u64) -> &mut Self {
        self.lines.push(format!(
            r#"{{"type":"user","timestamp":"{}","origin":{{"kind":"human"}},"message":{{"role":"user","content":"Go on"}},"sessionId":"{SESSION_ID}"}}"#,
            at(second)
        ));
        self
    }

    /// A turn at `second` making `calls`, each answered `seconds` later. Returns the call ids.
    fn turn(&mut self, second: u64, calls: &[Call<'_>], seconds: u64) -> &mut Self {
        self.turns += 1;
        let mut blocks = Vec::new();
        let mut ids = Vec::new();
        for Call(name, command, background) in calls {
            self.calls += 1;
            let id = format!("toolu_{}", self.calls);
            let input = match command {
                Some(command) => {
                    format!(r#"{{"command":"{command}","run_in_background":{background}}}"#)
                }
                None => "{}".to_owned(),
            };
            blocks.push(format!(
                r#"{{"type":"tool_use","id":"{id}","name":"{name}","input":{input}}}"#
            ));
            ids.push(id);
        }
        self.lines.push(format!(
            r#"{{"type":"assistant","timestamp":"{}","message":{{"id":"msg_{}","role":"assistant","content":[{}],"usage":{{"input_tokens":10,"cache_read_input_tokens":1000,"output_tokens":5}}}},"sessionId":"{SESSION_ID}"}}"#,
            at(second),
            self.turns,
            blocks.join(",")
        ));
        for id in ids {
            self.lines.push(format!(
                r#"{{"type":"user","timestamp":"{}","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"{id}","content":"done"}}]}},"sessionId":"{SESSION_ID}"}}"#,
                at(second + seconds)
            ));
        }
        self
    }

    fn read(&self) -> SessionRow {
        let text = self.lines.join("\n") + "\n";
        let file = SessionFile {
            path: PathBuf::from("/nowhere/c0000001-1111-4222-8333-000000000001.jsonl"),
            size: text.len() as u64,
            changed_at_ms: T0 + DAY_MS,
            subagent: false,
            teammate: false,
        };
        read_from(text.as_bytes(), &file, &key(3), SALT, None, &mut || true)
            .unwrap_or_else(|_| panic!("the session reads"))
    }
}

fn bash(command: &str) -> Call<'_> {
    Call("Bash", Some(command), false)
}

fn waiting(session: &Session) -> Option<f64> {
    figure(&session.read(), Kind::WaitTurns).figure
}

// ---- Criterion 2: waiting turns, counted right ----

#[test]
fn a_rerun_with_no_edit_between_counts_and_one_after_an_edit_does_not() {
    let mut rerun = Session::default();
    rerun
        .typed(0)
        .turn(1, &[bash("gh run view 7")], 2)
        .turn(10, &[bash("gh run view 7")], 2)
        .turn(20, &[bash("gh  run view 7")], 2);
    assert_eq!(waiting(&rerun), Some(2.0), "whitespace runs read as one");

    let mut edited = Session::default();
    edited
        .typed(0)
        .turn(1, &[bash("pnpm test")], 2)
        .turn(10, &[Call("Edit", None, false)], 1)
        .turn(20, &[bash("pnpm test")], 2);
    assert_eq!(
        waiting(&edited),
        Some(0.0),
        "an edit can change what it shows"
    );
}

#[test]
fn a_rerun_after_a_subagent_does_not_count() {
    for agent in ["Agent", "Task"] {
        let mut session = Session::default();
        session
            .typed(0)
            .turn(1, &[bash("pnpm test")], 2)
            .turn(10, &[Call(agent, None, false)], 60)
            .turn(80, &[bash("pnpm test")], 2);
        assert_eq!(
            waiting(&session),
            Some(0.0),
            "{agent} may have changed files"
        );
    }
}

#[test]
fn a_status_call_counts_and_a_turn_with_any_other_tool_does_not() {
    let mut status = Session::default();
    status
        .typed(0)
        .turn(1, &[Call("Bash", Some("pnpm build"), true)], 1)
        .turn(10, &[Call("TaskOutput", None, false)], 1)
        .turn(20, &[Call("BashOutput", None, false)], 1);
    assert_eq!(waiting(&status), Some(2.0));

    let mut mixed = Session::default();
    mixed
        .typed(0)
        .turn(1, &[bash("git status")], 1)
        .turn(10, &[bash("git status"), Call("Read", None, false)], 1)
        .turn(20, &[Call("TaskOutput", None, false), bash("ls")], 1);
    assert_eq!(waiting(&mixed), Some(0.0));
}

#[test]
fn a_first_run_that_only_waits_counts_and_one_that_works_does_not() {
    let mut waiting_once = Session::default();
    waiting_once
        .typed(0)
        .turn(1, &[Call("Bash", Some("pnpm build"), true)], 1)
        .turn(10, &[bash("sleep 30")], 30)
        .turn(50, &[bash("gh run view 41 --json status")], 2)
        .turn(
            60,
            &[bash("gh run view 42 --json status"), bash("sleep 5")],
            5,
        );
    assert_eq!(waiting(&waiting_once), Some(3.0), "each command ran once");

    let mut working = Session::default();
    working
        .typed(0)
        .turn(1, &[bash("git status")], 1)
        .turn(10, &[bash("sleep 30 && pnpm test")], 40)
        .turn(60, &[bash("sleep 5"), Call("Read", None, false)], 5)
        .turn(70, &[bash("gh pr merge 42")], 5);
    assert_eq!(waiting(&working), Some(0.0));
}

#[test]
fn a_typed_message_ends_a_run_of_waiting_turns() {
    let mut session = Session::default();
    session
        .typed(0)
        .turn(1, &[bash("gh pr checks")], 1)
        .turn(10, &[bash("gh pr checks")], 1)
        .typed(15)
        .turn(20, &[bash("gh pr checks")], 1)
        .turn(30, &[bash("gh pr checks")], 1);
    let row = session.read();
    assert_eq!(figure(&row, Kind::WaitTurns).figure, Some(2.0));
    assert_eq!(
        figure(&row, Kind::WaitTurns).cost,
        2.0 * 1_010.0,
        "the context the waiting turns re-read"
    );
}

/// A main session showing `turns` waiting turns that re-read `tokens`.
fn waiting_row(session8: &str, started_at_ms: u64, turns: usize, tokens: f64) -> SessionRow {
    let mut own = row(session8, started_at_ms);
    own.figures.push(KindFigure {
        kind: Kind::WaitTurns,
        figure: Some(number::of_count(turns)),
        count: turns,
        cost: tokens,
    });
    own
}

fn check(sessions: Vec<SessionRow>, now_ms: u64) -> Findings {
    findings(&FindingsInput {
        now_ms,
        sessions,
        ..FindingsInput::default()
    })
}

/// A check as the runtime makes it: one sweep sets the rows' overlap and gives the peak.
fn check_swept(mut sessions: Vec<SessionRow>, now_ms: u64) -> Findings {
    let overlap_peak = apply(&mut sessions, now_ms);
    findings(&FindingsInput {
        now_ms,
        sessions,
        overlap_peak,
        ..FindingsInput::default()
    })
}

fn kinds(found: &Findings) -> Vec<Kind> {
    found
        .proposals
        .iter()
        .map(|proposal| proposal.kind)
        .collect()
}

const NOW: u64 = T0 + 10 * DAY_MS;

#[test]
fn nine_waiting_turns_raise_nothing_and_ten_do() {
    let nine = vec![
        waiting_row("aaaaaaa1", NOW - 2 * DAY_MS, 9, 300_000.0),
        waiting_row("aaaaaaa2", NOW - DAY_MS, 9, 300_000.0),
    ];
    assert!(check(nine, NOW).proposals.is_empty());

    let ten = vec![
        waiting_row("aaaaaaa1", NOW - 2 * DAY_MS, 10, 300_000.0),
        waiting_row("aaaaaaa2", NOW - DAY_MS, 12, 300_000.0),
    ];
    let found = check(ten, NOW);
    assert_eq!(kinds(&found), [Kind::WaitTurns]);
    let problem = &found.proposals[0].problem;
    assert_eq!(
        (problem.sessions, problem.turns, problem.largest),
        (Some(2), Some(22), Some(12))
    );
    assert_eq!(found.proposals[0].cost.tokens, Some(600_000));
}

// ---- Criterion 5: one cause, one proposal ----

#[test]
fn reuse_and_wait_over_the_bar_show_only_the_higher() {
    let mut sessions = vec![
        waiting_row("aaaaaaa1", NOW - 2 * DAY_MS, 10, 300_000.0),
        waiting_row("aaaaaaa2", NOW - DAY_MS, 10, 300_000.0),
    ];
    for own in &mut sessions {
        if let Some(repeat) = own
            .figures
            .iter_mut()
            .find(|figure| figure.kind == Kind::RepeatCommand)
        {
            *repeat = KindFigure {
                kind: Kind::RepeatCommand,
                figure: Some(3.0),
                count: 3,
                cost: 4.0,
            };
        }
    }
    let showing = |found: &Findings, dismissed: &[Dismissed]| -> Vec<Kind> {
        shown(&found.proposals, dismissed)
            .0
            .iter()
            .map(|proposal| proposal.kind)
            .collect()
    };
    // Waiting re-reads 30% of the week's context; the reruns took 40% of its turn time.
    let found = check(sessions.clone(), NOW);
    assert_eq!(kinds(&found), [Kind::RepeatCommand, Kind::WaitTurns]);
    assert_eq!(showing(&found, &[]), [Kind::RepeatCommand]);
    let never = dismiss(Kind::RepeatCommand, DismissMode::Never, NOW, 0.4, &[]);
    assert_eq!(
        showing(&found, &[never]),
        [Kind::WaitTurns],
        "Never on the higher leaves the other to show"
    );
    for own in &mut sessions {
        if let Some(wait) = own
            .figures
            .iter_mut()
            .find(|figure| figure.kind == Kind::WaitTurns)
        {
            wait.cost = 900_000.0;
        }
    }
    assert_eq!(showing(&check(sessions, NOW), &[]), [Kind::WaitTurns]);
}

// ---- Criterion 3: overlap, counted right ----

const MINUTE: u64 = 60_000;

fn commands(session8: &str, intervals: &[[u64; 2]]) -> SessionRow {
    let mut own = row(session8, T0);
    own.long_commands = Some(intervals.to_vec());
    own
}

fn overlap_of(rows: &[SessionRow], index: usize) -> Option<f64> {
    figure(&rows[index], Kind::Overlap).figure
}

#[test]
fn two_files_sharing_30_seconds_of_60_second_commands_overlap_half_a_minute_each() {
    let mut rows = vec![
        commands("aaaaaaa1", &[[T0, T0 + MINUTE]]),
        commands("aaaaaaa2", &[[T0 + 30_000, T0 + 90_000]]),
    ];
    apply(&mut rows, T0 + DAY_MS);
    assert_eq!(overlap_of(&rows, 0), Some(0.5));
    assert_eq!(overlap_of(&rows, 1), Some(0.5));
    let instance = rows[0]
        .largest
        .iter()
        .find(|instance| instance.kind == Kind::Overlap)
        .expect("an overlapped command");
    assert_eq!((instance.figure, instance.at_once), (0.5, Some(2)));
}

#[test]
fn short_and_background_commands_count_nothing_and_30_seconds_counts() {
    let mut session = Session::default();
    session
        .typed(0)
        .turn(1, &[bash("pnpm lint")], 29)
        .turn(40, &[Call("Bash", Some("pnpm build"), true)], 120)
        .turn(200, &[bash("pnpm test")], 30);
    let start = T0 + (10 * 3600 + 200) * 1000;
    assert_eq!(
        session.read().long_commands,
        Some(vec![[start, start + 30_000]])
    );
}

#[test]
fn a_bash_result_without_its_time_leaves_the_sessions_overlap_unknown() {
    let mut session = Session::default();
    session
        .typed(0)
        .turn(1, &[bash("pnpm build")], 60)
        .turn(100, &[bash("pnpm test")], 45);
    let answered = session.lines.pop().unwrap_or_default();
    let stamp = format!(r#""timestamp":"{}","#, at(145));
    session.lines.push(answered.replacen(&stamp, "", 1));
    let mut rows = vec![
        session.read(),
        commands("bbbbbbb1", &[[T0, T0 + 2 * MINUTE]]),
    ];
    assert_eq!(
        rows[0].long_commands, None,
        "spec Flow 7: unknown, not short"
    );
    apply(&mut rows, T0 + DAY_MS);
    assert_eq!(overlap_of(&rows, 0), None);
}

#[test]
fn two_calls_in_one_file_never_overlap() {
    let mut rows = vec![
        commands("aaaaaaa1", &[[T0, T0 + MINUTE], [T0, T0 + MINUTE]]),
        commands("aaaaaaa2", &[[T0 + 2 * MINUTE, T0 + 3 * MINUTE]]),
    ];
    apply(&mut rows, T0 + DAY_MS);
    assert_eq!(overlap_of(&rows, 0), Some(0.0));
    assert_eq!(overlap_of(&rows, 1), Some(0.0));
}

#[test]
fn a_call_without_its_times_leaves_the_files_overlap_unknown() {
    let mut rows = vec![
        commands("aaaaaaa1", &[[T0, T0 + MINUTE]]),
        commands("aaaaaaa2", &[]),
    ];
    rows[1].long_commands = None;
    apply(&mut rows, T0 + DAY_MS);
    assert_eq!(overlap_of(&rows, 0), Some(0.0));
    assert_eq!(overlap_of(&rows, 1), None);
}

#[test]
fn three_files_at_once_give_peak_three() {
    let rows = [
        commands("aaaaaaa1", &[[T0, T0 + 3 * MINUTE]]),
        commands("aaaaaaa2", &[[T0 + MINUTE, T0 + 4 * MINUTE]]),
        commands("aaaaaaa3", &[[T0 + 2 * MINUTE, T0 + 5 * MINUTE]]),
        commands("aaaaaaa4", &[[T0 + 4 * MINUTE + 1, T0 + 6 * MINUTE]]),
    ];
    let mut rows = rows.to_vec();
    assert_eq!(apply(&mut rows, T0 + DAY_MS), 3);
}

#[test]
fn the_peak_counts_only_the_last_7_days() {
    let old = T0;
    let now = T0 + 9 * DAY_MS;
    let mut rows = vec![
        commands(
            "aaaaaaa1",
            &[[old, old + MINUTE], [now - DAY_MS, now - DAY_MS + MINUTE]],
        ),
        commands(
            "aaaaaaa2",
            &[
                [old, old + 2 * MINUTE],
                [now - DAY_MS, now - DAY_MS + MINUTE + 1],
            ],
        ),
        commands("aaaaaaa3", &[[old + 1, old + MINUTE]]),
    ];
    assert_eq!(
        apply(&mut rows, now),
        2,
        "three at once nine days ago is outside"
    );
    let at_once = |row: &SessionRow, at_ms: u64| {
        row.largest
            .iter()
            .find(|instance| instance.kind == Kind::Overlap && instance.at_ms == at_ms)
            .map(|instance| instance.at_once)
    };
    assert_eq!(
        at_once(&rows[0], old),
        Some(None),
        "overlapped, but before the window"
    );
    assert_eq!(at_once(&rows[0], now - DAY_MS), Some(Some(2)));
}

#[test]
fn a_command_copied_into_a_resumed_session_counts_once() {
    let mut rows = vec![
        commands("aaaaaaa1", &[[T0, T0 + MINUTE]]),
        commands(
            "aaaaaaa2",
            &[[T0, T0 + MINUTE], [T0 + 2 * MINUTE, T0 + 3 * MINUTE]],
        ),
        commands("bbbbbbb1", &[[T0 + 30_000, T0 + 90_000]]),
    ];
    rows[1].started_at_ms = T0 + 2 * MINUTE;
    assert_eq!(
        apply(&mut rows, T0 + DAY_MS),
        2,
        "the copy is not a third command"
    );
    assert_eq!(overlap_of(&rows, 0), Some(0.5));
    assert_eq!(
        overlap_of(&rows, 1),
        Some(0.0),
        "the copy stays with the session it came from"
    );
    assert_eq!(overlap_of(&rows, 2), Some(0.5));
}

#[test]
fn a_gone_session_counts_in_the_peak_as_in_at_once() {
    let at = NOW - DAY_MS;
    let mut rows = vec![
        commands("aaaaaaa1", &[[at, at + 3 * MINUTE]]),
        commands("aaaaaaa2", &[[at + 1_000, at + 3 * MINUTE]]),
        commands("ccccccc1", &[[at + 2_000, at + 3 * MINUTE]]),
    ];
    for own in &mut rows {
        own.started_at_ms = at;
        own.changed_at_ms = at + 3_600_000;
    }
    rows[2].gone = true;
    let found = check_swept(rows, NOW);
    assert_eq!(kinds(&found), [Kind::Overlap]);
    let proposal = &found.proposals[0];
    let most = proposal.evidence.iter().filter_map(|row| row.at_once).max();
    assert_eq!(proposal.problem.peak, Some(3));
    assert_eq!(most, proposal.problem.peak, "the card's two numbers agree");
}

#[test]
fn the_201st_long_command_keeps_the_newest_200() {
    let mut session = Session::default();
    session.typed(0);
    for index in 0..=MAX_LONG_COMMANDS as u64 {
        session.turn(1 + index * 40, &[bash("pnpm test")], 30);
    }
    let row = session.read();
    assert_eq!(
        row.long_commands_skipped, 1,
        "What this read counts the one dropped"
    );
    let kept = row.long_commands.expect("known");
    assert_eq!(kept.len(), MAX_LONG_COMMANDS);
    let first = T0 + (10 * 3600 + 41) * 1000;
    assert_eq!(kept[0], [first, first + 30_000], "the oldest went");
}

#[test]
fn overlap_raises_from_two_minutes_in_two_sessions_with_peak_and_evidence() {
    let at = NOW - DAY_MS;
    let mut rows = vec![
        commands("aaaaaaa1", &[[at, at + 3 * MINUTE]]),
        commands("aaaaaaa2", &[[at, at + 4 * MINUTE]]),
        commands("aaaaaaa3", &[[at + MINUTE, at + 2 * MINUTE]]),
    ];
    for own in &mut rows {
        own.started_at_ms = at;
        own.changed_at_ms = at + 3_600_000;
    }
    let found = check_swept(rows.clone(), NOW);
    assert_eq!(kinds(&found), [Kind::Overlap]);
    let proposal = &found.proposals[0];
    assert_eq!(
        proposal.problem.sessions,
        Some(2),
        "one minute is under the bar"
    );
    assert_eq!(proposal.problem.peak, Some(3));
    assert_eq!(proposal.problem.minutes, Some(6.0));
    assert_eq!(proposal.cost.minutes, Some(6.0));
    assert!(
        proposal
            .evidence
            .iter()
            .all(|row| row.at_once == Some(3) && row.figure == 3.0)
    );

    assert!(
        check_swept(rows[..1].to_vec(), NOW).proposals.is_empty(),
        "one session at a time overlaps nothing"
    );
}

#[test]
fn a_sessions_parallel_subagents_count_its_overlap_once_on_the_clock() {
    let at = NOW - DAY_MS;
    let second = 1_000;
    let mut rows: Vec<SessionRow> = (0..4)
        .map(|index| {
            let mut own = commands(
                "aaaaaaa1",
                &[[at + index * second, at + 10 * MINUTE + index * second]],
            );
            own.subagent = index > 0;
            own.id_hash = format!("hash-a1-{index}");
            if own.subagent {
                own.turn_ms = 0;
            }
            own
        })
        .collect();
    rows.push(commands(
        "aaaaaaa2",
        &[[at + 4 * second, at + 10 * MINUTE + 4 * second]],
    ));
    for own in &mut rows {
        own.started_at_ms = at;
        own.changed_at_ms = at + 3_600_000;
    }
    let found = check_swept(rows, NOW);
    let proposal = &found.proposals[0];
    assert_eq!(proposal.kind, Kind::Overlap);
    // The first session overlaps from its first subagent's start to its last one's end; the
    // second until that end, its last second alone.
    let clock =
        number::nearest(10 * MINUTE + 2 * second + 10 * MINUTE - second) / number::nearest(MINUTE);
    let minutes = proposal.cost.minutes.unwrap_or_default();
    assert!(
        (minutes - clock).abs() < 1e-9,
        "{minutes} minutes, not {clock}"
    );
    assert!(proposal.cost.share <= 1.01, "share {}", proposal.cost.share);
}
