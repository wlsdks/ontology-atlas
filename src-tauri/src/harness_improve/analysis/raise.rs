//! Raising, ranking and dismissing: a kind is raised when its pattern shows in two sessions of the
//! last 7 days and its net share reaches 2%; at most three show; Not now and Never hold a kind.

use super::units::{units, Unit};
use super::verdict::{starting_units, MIN_SESSIONS};
use super::{RAISE_BAR, WEEK_MS};
use crate::harness_improve::contract::{
    Cost, DismissMode, Dismissed, Evidence, Findings, Kind, Learning, Notice, ProblemArgs,
    Proposal, SessionRow, SessionStartLoad, MAX_PROPOSALS,
};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};
use std::sync::OnceLock;

/// Sessions a pattern must show in, within the last 7 days.
pub const MIN_PATTERN_SESSIONS: usize = 2;
/// Not now shows a kind again once its net share reaches this many times its share then.
pub const NOT_NOW_FACTOR: f64 = 1.5;
/// Claude Code loads the index up to this many lines or bytes.
pub const INDEX_LINE_LIMIT: u32 = 200;
pub const INDEX_BYTE_LIMIT: u64 = 25_000;
const SLOW_HOOK_MS: f64 = 200.0;
const SLOW_HOOK_RUNS: u32 = 5;
const EVIDENCE_ROWS: usize = 5;

#[derive(Deserialize)]
struct Catalogue {
    rules: HashMap<String, Rule>,
}

#[derive(Deserialize)]
struct Rule {
    name: String,
    description: String,
}

/// The index line Keep appends, in English, as `memory` writes it.
fn index_line(kind: Kind) -> String {
    static CATALOGUE: OnceLock<Option<Catalogue>> = OnceLock::new();
    let catalogue = CATALOGUE.get_or_init(|| {
        serde_json::from_str(include_str!("../../../../messages/en/harnessImprove.json")).ok()
    });
    let rule = catalogue
        .as_ref()
        .and_then(|catalogue| catalogue.rules.get(kind.rule_key()));
    let (name, description) = rule.map_or(("", ""), |rule| {
        (rule.name.as_str(), rule.description.as_str())
    });
    format!("- [{name}]({}) — {description}\n", kind.note_file())
}

/// Bytes the habit note's index line adds at every session start.
pub fn bytes_added(kind: Kind) -> u64 {
    index_line(kind).len() as u64
}

/// The last 7 days' totals every share divides by.
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct Week {
    pub context_tokens: u64,
    pub turns: u64,
    pub turn_minutes: f64,
}

impl Week {
    pub fn of(rows: &[&SessionRow]) -> Self {
        Week {
            context_tokens: rows.iter().map(|row| row.context_tokens).sum(),
            turns: rows.iter().map(|row| u64::from(row.turns)).sum(),
            turn_minutes: rows.iter().map(|row| row.turn_ms as f64).sum::<f64>() / 60_000.0,
        }
    }

    /// The share of the week's context the index line takes: its bytes ÷ 4 per turn.
    fn note_share(&self, bytes: u64) -> f64 {
        if self.context_tokens == 0 {
            return 0.0;
        }
        bytes as f64 / 4.0 * self.turns as f64 / self.context_tokens as f64
    }
}

fn in_tokens(kind: Kind) -> bool {
    matches!(
        kind,
        Kind::LongSession | Kind::BigOutput | Kind::WideSubagent
    )
}

fn evidence(units: &[&Unit<'_>]) -> Vec<Evidence> {
    let mut rows: Vec<Evidence> = units
        .iter()
        .flat_map(|unit| {
            unit.instances.iter().map(|(instance, agent)| Evidence {
                session8: unit.session8.to_owned(),
                at_ms: instance.at_ms,
                agent: agent.map(str::to_owned),
                figure: instance.figure,
            })
        })
        .collect();
    rows.sort_by(|left, right| {
        right
            .figure
            .total_cmp(&left.figure)
            .then(left.at_ms.cmp(&right.at_ms))
    });
    rows.truncate(EVIDENCE_ROWS);
    rows
}

fn problem(kind: Kind, recent: &[Unit<'_>], shown: &[&Unit<'_>]) -> ProblemArgs {
    let count: u32 = shown.iter().map(|unit| unit.count).sum();
    let sessions = Some(shown.len() as u32);
    let largest_instance = shown
        .iter()
        .flat_map(|unit| unit.instances.iter())
        .max_by(|left, right| left.0.figure.total_cmp(&right.0.figure));
    let cost: f64 = shown.iter().map(|unit| unit.cost).sum();
    match kind {
        Kind::LongSession => {
            let largest = shown
                .iter()
                .max_by(|left, right| left.max_context.total_cmp(&right.max_context));
            ProblemArgs {
                count: sessions,
                total: Some(recent.len() as u32),
                context_tokens: largest.map(|unit| unit.max_context as u64),
                messages: largest.map(|unit| unit.typed_messages),
                ..ProblemArgs::default()
            }
        }
        Kind::BigOutput => ProblemArgs {
            count: Some(count),
            sessions,
            size_chars: largest_instance.map(|(instance, _)| instance.figure as u64),
            tool: largest_instance.map(|(instance, _)| instance.name.clone()),
            ..ProblemArgs::default()
        },
        Kind::RepeatCommand => ProblemArgs {
            sessions,
            minutes: Some(cost),
            ..ProblemArgs::default()
        },
        Kind::WideSubagent => {
            let largest = shown.iter().max_by(|left, right| {
                left.figure
                    .unwrap_or(0.0)
                    .total_cmp(&right.figure.unwrap_or(0.0))
            });
            ProblemArgs {
                count: Some(count),
                calls: largest
                    .and_then(|unit| unit.figure)
                    .map(|calls| calls as u32),
                context_tokens: largest.map(|unit| unit.max_context as u64),
                ..ProblemArgs::default()
            }
        }
        Kind::LongCall => ProblemArgs {
            count: Some(count),
            minutes: Some(cost + 3.0 * f64::from(count)),
            longest_minutes: largest_instance.map(|(instance, _)| instance.figure),
            ..ProblemArgs::default()
        },
    }
}

/// What raising needs beside the rows.
pub(super) struct Context<'a> {
    pub now_ms: u64,
    pub week: Week,
    pub previous: Option<&'a Findings>,
}

/// The kind's proposal from the last 7 days' live rows, or `None` when it is not raised.
/// `settled` (gone rows included) feeds the learning count.
pub(super) fn proposal(
    kind: Kind,
    recent_rows: &[&SessionRow],
    settled_rows: &[&SessionRow],
    context: &Context<'_>,
) -> Option<Proposal> {
    let recent = units(recent_rows, kind);
    let shown: Vec<&Unit<'_>> = recent.iter().filter(|unit| unit.shows()).collect();
    if shown.len() < MIN_PATTERN_SESSIONS {
        return None;
    }
    let cost: f64 = shown.iter().map(|unit| unit.cost).sum();
    let denominator = if in_tokens(kind) {
        context.week.context_tokens as f64
    } else {
        context.week.turn_minutes
    };
    let share = if denominator > 0.0 {
        cost / denominator
    } else {
        0.0
    };
    let bytes = bytes_added(kind);
    let net_share = share - context.week.note_share(bytes);
    if net_share < RAISE_BAR {
        return None;
    }
    let earlier = context
        .previous
        .and_then(|findings| findings.proposals.iter().find(|p| p.kind == kind));
    let learning = match earlier {
        Some(earlier) if earlier.learning.is_none() => None,
        _ => {
            let trigger_end = earlier
                .and_then(|earlier| earlier.learning.as_ref())
                .map_or(context.now_ms, |learning| learning.after_at_ms);
            let all = units(settled_rows, kind);
            let count = starting_units(&all, context.now_ms, trigger_end).len() as u32;
            (count < MIN_SESSIONS).then_some(Learning {
                count,
                total: MIN_SESSIONS,
                after_at_ms: trigger_end,
            })
        }
    };
    Some(Proposal {
        kind,
        net_share,
        cost: Cost {
            tokens: in_tokens(kind).then_some(cost as u64),
            minutes: (!in_tokens(kind)).then_some(cost),
            share,
        },
        problem: problem(kind, &recent, &shown),
        evidence: evidence(&shown),
        learning,
        file: kind.note_file().to_owned(),
        bytes_added: bytes,
    })
}

/// Ranks by net share, the kind's order breaking a tie.
pub(super) fn rank(proposals: &mut [Proposal]) {
    proposals.sort_by(|left, right| {
        right
            .net_share
            .total_cmp(&left.net_share)
            .then(left.kind.cmp(&right.kind))
    });
}

/// Whether the index has room for one more line of `bytes`.
pub(super) fn index_has_room(load: &SessionStartLoad, bytes: u64) -> bool {
    load.index_lines + 1 < INDEX_LINE_LIMIT && load.index_bytes + bytes < INDEX_BYTE_LIMIT
}

pub(super) fn over_limit(load: &SessionStartLoad) -> Notice {
    Notice::OverLimit {
        line_limit: INDEX_LINE_LIMIT,
        byte_limit: INDEX_BYTE_LIMIT,
        line: load.index_lines.min(INDEX_LINE_LIMIT) + 1,
    }
}

/// Hooks averaging over 200 ms over 5 runs or more in the last 7 days, slowest first. `share` is
/// every hook's time over the week's turn time.
pub(super) fn slow_hooks(rows: &[&SessionRow], week: &Week) -> Vec<Notice> {
    let mut hooks: BTreeMap<&str, (u32, u64)> = BTreeMap::new();
    for hook in rows.iter().flat_map(|row| &row.hooks) {
        let entry = hooks.entry(hook.name.as_str()).or_insert((0, 0));
        entry.0 += hook.runs;
        entry.1 += hook.total_ms;
    }
    let all_ms: u64 = hooks.values().map(|(_, ms)| ms).sum();
    let share = if week.turn_minutes > 0.0 {
        all_ms as f64 / 60_000.0 / week.turn_minutes
    } else {
        0.0
    };
    let mut slow: Vec<(f64, Notice)> = hooks
        .into_iter()
        .filter(|(_, (runs, ms))| {
            *runs >= SLOW_HOOK_RUNS && *ms as f64 / f64::from(*runs) > SLOW_HOOK_MS
        })
        .map(|(name, (runs, ms))| {
            let average = ms as f64 / f64::from(runs);
            (
                average,
                Notice::SlowHook {
                    hook: name.to_owned(),
                    average_ms: average.round() as u64,
                    runs,
                    share,
                },
            )
        })
        .collect();
    slow.sort_by(|left, right| right.0.total_cmp(&left.0));
    slow.into_iter().map(|(_, notice)| notice).collect()
}

/// The proposals that show and how many more wait: Never hides a kind, Not now until its net share
/// reaches the bar; at most `MAX_PROPOSALS` show.
pub fn shown(findings: &Findings, dismissed: &[Dismissed]) -> (Vec<Proposal>, u32) {
    let open: Vec<&Proposal> = findings
        .proposals
        .iter()
        .filter(|proposal| {
            dismissed
                .iter()
                .filter(|entry| entry.kind == proposal.kind)
                .all(|entry| match entry.mode {
                    DismissMode::Never => false,
                    DismissMode::NotNow => entry.bar.is_some_and(|bar| proposal.net_share >= bar),
                })
        })
        .collect();
    let more = open.len().saturating_sub(MAX_PROPOSALS) as u32;
    (
        open.into_iter().take(MAX_PROPOSALS).cloned().collect(),
        more,
    )
}

/// The entry Dismiss records. Not now's bar is 1.5 times the net share now; a second Not now on
/// the kind also doubles its raising bar, to 4%. Never has no bar.
pub fn dismiss(
    kind: Kind,
    mode: DismissMode,
    at_ms: u64,
    net_share: f64,
    earlier: &[Dismissed],
) -> Dismissed {
    let bar = match mode {
        DismissMode::Never => None,
        DismissMode::NotNow => {
            let again = earlier
                .iter()
                .any(|entry| entry.kind == kind && entry.mode == DismissMode::NotNow);
            let bar = NOT_NOW_FACTOR * net_share;
            Some(if again { bar.max(2.0 * RAISE_BAR) } else { bar })
        }
    };
    Dismissed {
        kind,
        mode,
        at_ms,
        bar,
    }
}

/// Rows within the last 7 days of `now_ms`.
pub(super) fn last_week<'a>(rows: &[&'a SessionRow], now_ms: u64) -> Vec<&'a SessionRow> {
    let from = now_ms.saturating_sub(WEEK_MS);
    rows.iter()
        .filter(|row| row.changed_at_ms >= from)
        .copied()
        .collect()
}
