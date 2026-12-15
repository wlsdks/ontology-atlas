//! A kept change's starting point and its one judgment: the sessions before the Keep, outside the
//! trigger window and within 30 days, against the sessions after it.

use super::units::{mean, units, Unit};
use super::{DAY_MS, WEEK_MS};
use crate::harness_improve::contract::{
    Judgment, KeptRow, Kind, LedgerKeep, Proposal, SessionRow, StartingPoint, Verdict, WAIT_RULE,
    WATCH_SESSIONS,
};

/// Sessions on each side a judgment needs at least.
pub const MIN_SESSIONS: u32 = 3;
/// The starting point keeps at most this many sessions, the latest.
pub const STARTING_SESSIONS: usize = 20;
const STARTING_DAYS: u64 = 30;
const JUDGE_DAYS: u64 = 28;
const GIVE_UP_DAYS: u64 = 90;

/// Student's t at 0.975 for 2 to 19 degrees of freedom: a starting point holds 3 to 20 sessions.
const T_975: [f64; 18] = [
    4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145,
    2.131, 2.120, 2.110, 2.101, 2.093,
];

/// t₀.₉₇₅ for `df` degrees of freedom, `None` outside 2..=19.
pub fn t_975(df: u32) -> Option<f64> {
    T_975
        .get(usize::try_from(df).ok()?.checked_sub(2)?)
        .copied()
}

/// The sessions a starting point measured at `at_ms` would hold: known figures, started before
/// `at_ms` and within 30 days of it, and not running at any time in the 7 days ending at
/// `trigger_end_ms` (a session that began before the window and was written inside it is out);
/// the latest 20.
pub(super) fn starting_units<'a>(
    units: &[Unit<'a>],
    at_ms: u64,
    trigger_end_ms: u64,
) -> Vec<Unit<'a>> {
    let from = at_ms.saturating_sub(STARTING_DAYS * DAY_MS);
    let trigger_from = trigger_end_ms.saturating_sub(WEEK_MS);
    let mut chosen: Vec<Unit<'a>> = units
        .iter()
        .filter(|unit| unit.figure.is_some())
        .filter(|unit| unit.started_at_ms < at_ms && unit.started_at_ms >= from)
        .filter(|unit| {
            !(unit.changed_at_ms >= trigger_from && unit.started_at_ms <= trigger_end_ms)
        })
        .cloned()
        .collect();
    chosen.sort_by_key(|unit| std::cmp::Reverse(unit.started_at_ms));
    chosen.truncate(STARTING_SESSIONS);
    chosen
}

/// The starting point a Keep at `keep_at_ms` freezes. `trigger_end_ms` is where the kind's
/// trigger window ends.
pub fn starting_point(
    sessions: &[SessionRow],
    kind: Kind,
    keep_at_ms: u64,
    trigger_end_ms: u64,
) -> StartingPoint {
    let rows: Vec<&SessionRow> = sessions.iter().collect();
    let all = units(&rows, kind);
    let values: Vec<f64> = starting_units(&all, keep_at_ms, trigger_end_ms)
        .iter()
        .filter_map(|unit| unit.figure)
        .collect();
    let mean = mean(&values).unwrap_or(0.0);
    StartingPoint {
        mean,
        deviation: deviation(&values, mean),
        sessions: values.len() as u32,
    }
}

/// The starting point for keeping `proposal` at `keep_at_ms`, outside the trigger window that
/// ends where the check that first raised the kind ran.
pub fn starting_point_for_keep(
    sessions: &[SessionRow],
    proposal: &Proposal,
    keep_at_ms: u64,
) -> StartingPoint {
    starting_point(sessions, proposal.kind, keep_at_ms, proposal.trigger_at_ms)
}

/// A deviation this small next to the mean is no spread: rounding, not variation.
fn no_spread(point: &StartingPoint) -> bool {
    point.deviation <= 1e-9 * point.mean.abs().max(1.0)
}

/// Sample deviation (n − 1); zero below two values.
fn deviation(values: &[f64], mean: f64) -> f64 {
    if values.len() < 2 {
        return 0.0;
    }
    let squares: f64 = values.iter().map(|value| (value - mean).powi(2)).sum();
    (squares / (values.len() - 1) as f64).sqrt()
}

/// Sessions started after the Keep with a known figure, earliest first.
fn after_values(units: &[Unit<'_>], keep_at_ms: u64) -> Vec<f64> {
    let mut after: Vec<&Unit<'_>> = units
        .iter()
        .filter(|unit| unit.started_at_ms > keep_at_ms && unit.figure.is_some())
        .collect();
    after.sort_by_key(|unit| unit.started_at_ms);
    after.iter().filter_map(|unit| unit.figure).collect()
}

/// The judgment a check at `now_ms` gives `keep`, or `None` while it is still watching. A
/// starting point under 3 sessions, or a waiting-turn starting point counted under an earlier
/// `WAIT_RULE`, reads Not enough history at once and for good.
pub(super) fn judge(keep: &LedgerKeep, units: &[Unit<'_>], now_ms: u64) -> Option<Judgment> {
    let after = after_values(units, keep.at_ms);
    let na = after.len() as u32;
    let point = &keep.starting_point;
    let not_enough = Judgment {
        kind: Verdict::NotEnough,
        low: None,
        high: None,
        sessions: na,
    };
    let earlier_rule = keep.kind == Kind::WaitTurns && keep.wait_rule < WAIT_RULE;
    if point.sessions < MIN_SESSIONS || earlier_rule {
        return Some(not_enough);
    }
    let age = now_ms.saturating_sub(keep.at_ms);
    let due = na >= WATCH_SESSIONS || (age >= JUDGE_DAYS * DAY_MS && na >= MIN_SESSIONS);
    if !due {
        return (age >= GIVE_UP_DAYS * DAY_MS).then_some(not_enough);
    }
    if no_spread(point) {
        return Some(Judgment {
            kind: Verdict::NoSpread,
            low: Some(point.mean),
            high: Some(point.mean),
            sessions: na,
        });
    }
    // A starting point holds at most 20 sessions; a larger count from elsewhere uses df 19.
    let t = t_975(point.sessions.saturating_sub(1).min(19))?;
    let half = t * point.deviation * (1.0 / f64::from(na) + 1.0 / f64::from(point.sessions)).sqrt();
    let (low, high) = (point.mean - half, point.mean + half);
    let after_mean = mean(&after)?;
    let kind = if after_mean < low {
        Verdict::Helped
    } else if after_mean > high {
        Verdict::Worse
    } else {
        Verdict::Same
    };
    Some(Judgment {
        kind,
        low: Some(low),
        high: Some(high),
        sessions: na,
    })
}

/// A Keep as the kept table shows it: its starting point's mean, the after mean once judged, and
/// the after count while watching. `edited` comes from the memory folder.
#[cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "the page builds its row in `runtime::view::kept_row`, which averages every \
                  session after the Keep; which after mean the page shows is still undecided"
    )
)]
pub fn kept_row(keep: &LedgerKeep, sessions: &[SessionRow], edited: bool) -> KeptRow {
    let rows: Vec<&SessionRow> = sessions.iter().collect();
    let all = units(&rows, keep.kind);
    let after = after_values(&all, keep.at_ms);
    let judged = keep.judgment.clone();
    KeptRow {
        keep_id: keep.keep_id.clone(),
        at_ms: keep.at_ms,
        kind: keep.kind,
        file: keep.write.note_file.clone(),
        before: (keep.starting_point.sessions > 0).then_some(keep.starting_point.mean),
        after: judged.as_ref().and_then(|judgment| {
            let judged_on = usize::try_from(judgment.sessions).unwrap_or(usize::MAX);
            mean(after.get(..judged_on.min(after.len())).unwrap_or_default())
        }),
        watching: judged
            .is_none()
            .then(|| (after.len() as u32).min(WATCH_SESSIONS)),
        verdict: judged,
        edited,
        bytes_added: keep.write.bytes_added,
    }
}
