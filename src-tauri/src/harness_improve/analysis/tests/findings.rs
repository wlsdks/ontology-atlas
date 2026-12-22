use super::{T0, hook, row, set, showing};
use crate::harness_improve::analysis::raise::{bytes_added, dismiss, shown};
use crate::harness_improve::analysis::verdict::starting_point_for_keep;
use crate::harness_improve::analysis::{DAY_MS, SETTLE_MS, findings};
use crate::harness_improve::contract::{
    DismissMode, Findings, FindingsInput, Kind, Learning, MeasureUnit, Notice, SessionRow,
    SessionStartLoad,
};
use answer_format::number;

const NOW: u64 = T0 + 10 * DAY_MS;

fn check(sessions: Vec<SessionRow>, now_ms: u64, previous: Option<Findings>) -> Findings {
    findings(&FindingsInput {
        now_ms,
        sessions,
        previous,
        ..FindingsInput::default()
    })
}

fn kinds(findings: &Findings) -> Vec<Kind> {
    findings
        .proposals
        .iter()
        .map(|proposal| proposal.kind)
        .collect()
}

fn long_sessions() -> Vec<SessionRow> {
    vec![
        showing(
            "aaaaaaa1",
            NOW - 2 * DAY_MS,
            Kind::LongSession,
            50_000.0,
            500_000.0,
        ),
        showing(
            "aaaaaaa2",
            NOW - DAY_MS,
            Kind::LongSession,
            40_000.0,
            400_000.0,
        ),
    ]
}

#[test]
fn a_pattern_in_one_session_raises_nothing() {
    let sessions = vec![
        showing(
            "aaaaaaa1",
            NOW - 2 * DAY_MS,
            Kind::LongSession,
            50_000.0,
            500_000.0,
        ),
        row("bbbbbbb1", NOW - DAY_MS),
    ];
    assert!(check(sessions, NOW, None).proposals.is_empty());
}

#[test]
fn two_sessions_raise_a_kind_keepable_at_once_while_it_learns() {
    let found = check(long_sessions(), NOW, None);
    assert_eq!(kinds(&found), [Kind::LongSession]);
    let proposal = &found.proposals[0];
    assert_eq!(
        proposal.learning,
        Some(Learning {
            count: 0,
            total: 3,
            after_at_ms: NOW
        }),
        "no session lies outside a trigger window that ends now"
    );
    assert_eq!(proposal.cost.tokens, Some(900_000));
    assert_eq!(proposal.cost.minutes, None);
    assert!((proposal.cost.share - 0.45).abs() < 1e-9);
    assert!(proposal.net_share < proposal.cost.share);
    assert_eq!(proposal.file, "atlas-long-session.md");
    assert!(proposal.bytes_added > 50);
    assert_eq!(proposal.problem.count, Some(2));
    assert_eq!(proposal.problem.total, Some(2));
    assert_eq!(proposal.evidence.len(), 2);
    assert_eq!(proposal.evidence[0].session8, "aaaaaaa1");
}

#[test]
fn learning_counts_the_sessions_after_the_trigger_window_until_three() {
    let first = check(long_sessions(), NOW, None);
    let mut sessions = long_sessions();
    sessions.push(row("ccccccc1", NOW + 3_600_000));
    sessions.push(row("ccccccc2", NOW + 7_200_000));
    let second = check(sessions.clone(), NOW + DAY_MS, Some(first));
    assert_eq!(
        second.proposals[0].learning,
        Some(Learning {
            count: 2,
            total: 3,
            after_at_ms: NOW
        }),
        "the trigger window stays where it first raised the kind"
    );
    sessions.push(row("ccccccc3", NOW + 10_800_000));
    let third = check(sessions.clone(), NOW + 2 * DAY_MS, Some(second));
    assert_eq!(third.proposals[0].learning, None);
    assert_eq!(third.proposals[0].trigger_at_ms, NOW);
    let fourth = check(sessions.clone(), NOW + 3 * DAY_MS, Some(third.clone()));
    assert_eq!(fourth.proposals[0].learning, None);

    // Keep after `third`: the starting point is the three sessions after the trigger window; the
    // two spiking sessions that raised the kind stay out.
    let point = starting_point_for_keep(&sessions, &third.proposals[0], NOW + 2 * DAY_MS + 1);
    assert_eq!(point.sessions, 3);
    assert_eq!(point.mean, 0.0, "no spike session counted as before");
}

#[test]
fn a_kind_learned_at_its_first_raise_keeps_its_trigger_window_where_it_was() {
    let mut sessions = long_sessions();
    for (index, days) in [20, 15, 12].into_iter().enumerate() {
        sessions.push(row(&format!("0000000{index}"), NOW - days * DAY_MS));
    }
    let first = check(sessions.clone(), NOW, None);
    assert_eq!(
        first.proposals[0].learning, None,
        "three ordinary sessions before the window"
    );
    assert_eq!(first.proposals[0].trigger_at_ms, NOW);

    sessions.push(row("ccccccc1", NOW + 4 * DAY_MS));
    let later = check(sessions.clone(), NOW + 5 * DAY_MS, Some(first));
    let proposal = &later.proposals[0];
    assert_eq!(
        proposal.trigger_at_ms, NOW,
        "the window does not slide with later checks"
    );
    let point = starting_point_for_keep(&sessions, proposal, NOW + 5 * DAY_MS);
    assert_eq!(
        point.sessions, 4,
        "three before the window and one after it"
    );
    assert_eq!(point.mean, 0.0, "the spike week stays out");
}

#[test]
fn bytes_added_counts_the_longest_language() {
    let english = "- [New task, new session](atlas-long-session.md) — Suggest a new session or /clear when a new task starts in a long session\n";
    assert!(bytes_added(Kind::LongSession) > english.len() as u64);
}

#[test]
fn a_kind_is_withdrawn_when_its_pattern_stops() {
    let first = check(long_sessions(), NOW, None);
    let mut sessions = long_sessions();
    sessions.push(row("ccccccc1", NOW + 6 * DAY_MS));
    let later = check(sessions, NOW + 8 * DAY_MS, Some(first));
    assert!(later.proposals.is_empty());
    assert_eq!(
        later.weekly.rows.len(),
        1,
        "a kind raised once keeps its weekly row"
    );
}

#[test]
fn an_unknown_figure_or_a_gone_file_raises_nothing() {
    let mut unknown = long_sessions();
    set(&mut unknown[1], Kind::LongSession, None, 1, 400_000.0);
    assert!(check(unknown, NOW, None).proposals.is_empty());

    let mut gone = long_sessions();
    gone[1].gone = true;
    assert!(check(gone.clone(), NOW, None).proposals.is_empty());

    gone.push(showing(
        "aaaaaaa3",
        NOW - 3 * DAY_MS,
        Kind::LongSession,
        30_000.0,
        300_000.0,
    ));
    let found = check(gone, NOW, None);
    let evidence: Vec<&str> = found.proposals[0]
        .evidence
        .iter()
        .map(|row| row.session8.as_str())
        .collect();
    assert_eq!(
        evidence,
        ["aaaaaaa1", "aaaaaaa3"],
        "a gone file's evidence expired"
    );
}

#[test]
fn a_session_written_in_the_last_30_minutes_waits() {
    let mut sessions = long_sessions();
    sessions[1].changed_at_ms = NOW - SETTLE_MS + 1;
    assert!(check(sessions, NOW, None).proposals.is_empty());
}

#[test]
fn a_kind_under_2_percent_net_is_not_raised() {
    let sessions = vec![
        showing(
            "aaaaaaa1",
            NOW - 2 * DAY_MS,
            Kind::LongSession,
            1_000.0,
            10_000.0,
        ),
        showing(
            "aaaaaaa2",
            NOW - DAY_MS,
            Kind::LongSession,
            1_000.0,
            10_000.0,
        ),
    ];
    assert!(check(sessions, NOW, None).proposals.is_empty());
}

#[test]
fn every_kind_is_measured_in_order_whether_raised_or_not() {
    let sessions = vec![
        showing(
            "aaaaaaa1",
            NOW - 2 * DAY_MS,
            Kind::LongSession,
            1_000.0,
            10_000.0,
        ),
        showing(
            "aaaaaaa2",
            NOW - DAY_MS,
            Kind::LongSession,
            1_000.0,
            10_000.0,
        ),
    ];
    let found = check(sessions, NOW, None);
    assert!(
        found.proposals.is_empty(),
        "under the bar, nothing is raised"
    );
    let kinds: Vec<Kind> = found.measured.iter().map(|entry| entry.kind).collect();
    assert_eq!(kinds, Kind::ALL);
    let long = &found.measured[0];
    assert!(
        long.share > 0.0 && long.share < 0.02,
        "below the bar but drawn"
    );
    assert_eq!(long.unit, MeasureUnit::Tokens);
    let long_call = found
        .measured
        .iter()
        .find(|entry| entry.kind == Kind::LongCall)
        .expect("measured");
    assert_eq!(long_call.share, 0.0);
    assert_eq!(long_call.unit, MeasureUnit::Minutes);
}

#[test]
fn a_raised_kind_is_measured_at_its_proposal_share() {
    let found = check(long_sessions(), NOW, None);
    let proposal = &found.proposals[0];
    let measured = found
        .measured
        .iter()
        .find(|entry| entry.kind == proposal.kind)
        .expect("measured");
    assert_eq!(measured.share, proposal.cost.share);
}

fn four_kinds() -> Vec<SessionRow> {
    vec![
        showing(
            "1111111a",
            NOW - DAY_MS,
            Kind::LongSession,
            40_000.0,
            400_000.0,
        ),
        showing(
            "1111111b",
            NOW - DAY_MS,
            Kind::LongSession,
            40_000.0,
            400_000.0,
        ),
        showing("2222222a", NOW - DAY_MS, Kind::BigOutput, 2.0, 300_000.0),
        showing("2222222b", NOW - DAY_MS, Kind::BigOutput, 2.0, 300_000.0),
        showing(
            "3333333a",
            NOW - DAY_MS,
            Kind::WideSubagent,
            90.0,
            200_000.0,
        ),
        showing(
            "3333333b",
            NOW - DAY_MS,
            Kind::WideSubagent,
            95.0,
            200_000.0,
        ),
        showing("4444444a", NOW - DAY_MS, Kind::LongCall, 1.5, 1.5),
        showing("4444444b", NOW - DAY_MS, Kind::LongCall, 1.5, 1.5),
    ]
}

#[test]
fn four_kinds_rank_by_net_share_and_three_show() {
    let found = check(four_kinds(), NOW, None);
    assert_eq!(
        kinds(&found),
        [
            Kind::LongSession,
            Kind::BigOutput,
            Kind::WideSubagent,
            Kind::LongCall
        ]
    );
    let long_call = &found.proposals[3];
    assert_eq!(long_call.cost.minutes, Some(3.0));
    assert!((long_call.cost.share - 3.0 / 80.0).abs() < 1e-9);
    assert_eq!(long_call.problem.minutes, Some(3.0 + 6.0));
    let wide = &found.proposals[2];
    assert_eq!(wide.problem.calls, Some(95));
    let (showing_now, more) = shown(&found.proposals, &[]);
    assert_eq!(showing_now.len(), 3);
    assert_eq!(more, 1);
}

#[test]
fn an_index_at_its_limit_holds_every_kind_with_a_notice() {
    let full = findings(&FindingsInput {
        now_ms: NOW,
        sessions: long_sessions(),
        load: SessionStartLoad {
            index_lines: 199,
            index_bytes: 9_000,
            ..SessionStartLoad::default()
        },
        ..FindingsInput::default()
    });
    assert!(full.proposals.is_empty());
    assert_eq!(
        full.notices,
        [Notice::OverLimit {
            line_limit: 200,
            byte_limit: 25_000,
            line: 200
        }]
    );
    let room = findings(&FindingsInput {
        now_ms: NOW,
        sessions: long_sessions(),
        load: SessionStartLoad {
            index_lines: 198,
            index_bytes: 9_000,
            ..SessionStartLoad::default()
        },
        ..FindingsInput::default()
    });
    assert_eq!(kinds(&room), [Kind::LongSession]);
    assert!(room.notices.is_empty());
}

#[test]
fn a_hook_averaging_over_200_ms_over_5_runs_is_noticed() {
    let mut sessions = vec![row("aaaaaaa1", NOW - DAY_MS)];
    sessions[0].hooks = vec![
        hook("SessionStart:resume", 5, 9_000),
        hook("PreToolUse:Bash", 4, 4_000),
        hook("Stop", 10, 1_000),
    ];
    let found = check(sessions, NOW, None);
    let [
        Notice::SlowHook {
            hook,
            average_ms,
            runs,
            share,
        },
    ] = found.notices.as_slice()
    else {
        panic!("one slow hook, got {:?}", found.notices);
    };
    assert_eq!(
        (hook.as_str(), *average_ms, *runs),
        ("SessionStart:resume", 1_800, 5)
    );
    assert!(
        (share - 14_000.0 / 600_000.0).abs() < 1e-12,
        "all hooks over turn time"
    );
}

#[test]
fn not_now_returns_at_half_again_a_second_doubles_the_bar_and_never_stops() {
    let found = check(long_sessions(), NOW, None);
    let net = found.proposals[0].net_share;
    let not_now = dismiss(Kind::LongSession, DismissMode::NotNow, NOW, net, &[]);
    assert_eq!(not_now.bar, Some(1.5 * net));
    assert!(
        shown(&found.proposals, std::slice::from_ref(&not_now))
            .0
            .is_empty()
    );

    let mut grown = found.clone();
    grown.proposals[0].net_share = 1.5 * net;
    assert_eq!(
        shown(&grown.proposals, std::slice::from_ref(&not_now))
            .0
            .len(),
        1
    );

    let second = dismiss(
        Kind::LongSession,
        DismissMode::NotNow,
        NOW,
        0.021,
        &[not_now],
    );
    assert_eq!(second.bar, Some(0.04));

    let never = dismiss(Kind::LongSession, DismissMode::Never, NOW, net, &[]);
    assert_eq!(never.bar, None);
    let mut huge = found;
    huge.proposals[0].net_share = 1.0;
    assert!(shown(&huge.proposals, &[never]).0.is_empty());
    assert_eq!(
        shown(&huge.proposals, &[]).0.len(),
        1,
        "Restore removes the entry"
    );
}

#[test]
fn findings_carry_the_check_time_and_schema() {
    let found = check(Vec::new(), NOW, None);
    assert_eq!(found.checked_at_ms, NOW);
    assert_eq!(found.schema, 1);
    assert!(found.weekly.rows.is_empty());
    assert!(found.judgments.is_empty());
}

#[test]
fn no_planted_text_leaves_the_findings() {
    let names = [
        "planted.jsonl",
        "a000000a-1111-4222-8333-00000000000a/subagents/agent-anarrow00000002.jsonl",
    ];
    let mut sessions: Vec<SessionRow> = names.iter().map(|name| super::read(name)).collect();
    for row in &mut sessions {
        row.changed_at_ms = T0;
    }
    let found = check(sessions, T0 + DAY_MS, None);
    let text = serde_json::to_string(&found).expect("findings serialise");
    for planted in ["PLANTED", "AKIA", "sk-", "/Users", ".env", "a/b"] {
        assert!(!text.contains(planted), "{planted} leaked into {text}");
    }
}

fn wide(session8: &str, started_at_ms: u64, calls: f64) -> SessionRow {
    showing(
        session8,
        started_at_ms,
        Kind::WideSubagent,
        calls,
        500_000.0,
    )
}

#[test]
fn wide_subagents_of_one_session_raise_nothing() {
    let sessions = vec![
        wide("aaaaaaa1", NOW - 2 * DAY_MS, 300.0),
        wide("aaaaaaa1", NOW - DAY_MS, 200.0),
    ];
    assert!(check(sessions, NOW, None).proposals.is_empty());
}

#[test]
fn a_finding_counts_every_session_though_its_evidence_lists_five() {
    let sessions: Vec<SessionRow> = (0..7)
        .map(|index| {
            wide(
                &format!("aaaaaaa{index}"),
                NOW - 2 * DAY_MS + index * 60_000,
                300.0,
            )
        })
        .collect();
    let found = check(sessions, NOW, None);
    assert_eq!(found.proposals[0].evidence.len(), 5);
    assert_eq!(found.proposals[0].problem.sessions, Some(7));
}

#[test]
fn evidence_shows_each_sessions_largest_before_a_sessions_second() {
    let mut sessions: Vec<SessionRow> = (0..6)
        .map(|index| {
            wide(
                "aaaaaaa1",
                NOW - 2 * DAY_MS + index * 60_000,
                400.0 - number::nearest(index),
            )
        })
        .collect();
    sessions.push(wide("bbbbbbb2", NOW - DAY_MS, 120.0));
    let found = check(sessions, NOW, None);
    let shown: Vec<(&str, f64)> = found.proposals[0]
        .evidence
        .iter()
        .map(|row| (row.session8.as_str(), row.figure))
        .collect();
    assert_eq!(shown.len(), 5);
    assert!(
        shown.contains(&("bbbbbbb2", 120.0)),
        "the second session shows: {shown:?}"
    );
    assert_eq!(shown[0], ("aaaaaaa1", 400.0), "rows stay largest first");
}
