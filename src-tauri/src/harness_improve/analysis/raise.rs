//! Raising, ranking and dismissing: a kind is raised when its pattern shows in two sessions of the
//! last 7 days and its net share reaches 2%; at most three show; Not now and Never hold a kind.

use super::units::{Unit, units};
use super::verdict::{MIN_SESSIONS, starting_units};
use super::{RAISE_BAR, WEEK_MS};
use crate::harness_improve::contract::{
    Cost, DismissMode, Dismissed, Evidence, Findings, Kind, Learning, MAX_PROPOSALS, MeasureUnit,
    Measured, Notice, ProblemArgs, Proposal, SessionRow, SessionStartLoad,
};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};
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

/// The four catalogues a habit note can be written from, as `memory` builds its text.
const CATALOGUES: [&str; 4] = [
    include_str!("../../../../messages/en/harnessImprove.json"),
    include_str!("../../../../messages/ko/harnessImprove.json"),
    include_str!("../../../../messages/ja/harnessImprove.json"),
    include_str!("../../../../messages/zh/harnessImprove.json"),
];

/// The index line Keep appends in one catalogue's language.
fn index_line(catalogue: &Catalogue, kind: Kind) -> String {
    let rule = catalogue.rules.get(kind.rule_key());
    let (name, description) = rule.map_or(("", ""), |rule| {
        (rule.name.as_str(), rule.description.as_str())
    });
    format!("- [{name}]({}) — {description}\n", kind.note_file())
}

/// Bytes the habit note's index line adds at every session start: the longest of the four
/// languages, so a hold at the index limit never counts short whatever language Keep writes in.
pub fn bytes_added(kind: Kind) -> u64 {
    static PARSED: OnceLock<Vec<Catalogue>> = OnceLock::new();
    let catalogues = PARSED.get_or_init(|| {
        CATALOGUES
            .iter()
            .filter_map(|text| serde_json::from_str(text).ok())
            .collect()
    });
    catalogues
        .iter()
        .map(|catalogue| index_line(catalogue, kind).len() as u64)
        .max()
        .unwrap_or(0)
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
        Self {
            context_tokens: rows
                .iter()
                .map(|row| row.context_tokens)
                .fold(0, u64::saturating_add),
            turns: rows
                .iter()
                .map(|row| u64::from(row.turns))
                .fold(0, u64::saturating_add),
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
        Kind::LongSession | Kind::BigOutput | Kind::WideSubagent | Kind::WaitTurns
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
                at_once: instance.at_once,
            })
        })
        .collect();
    rows.sort_by(|left, right| {
        right
            .figure
            .total_cmp(&left.figure)
            .then(left.at_ms.cmp(&right.at_ms))
    });
    // Each session's largest row first, so one busy session cannot fill the table alone.
    let mut seen = BTreeSet::new();
    let (firsts, rest): (Vec<Evidence>, Vec<Evidence>) = rows
        .into_iter()
        .partition(|row| seen.insert(row.session8.clone()));
    let mut kept: Vec<Evidence> = firsts.into_iter().take(EVIDENCE_ROWS).collect();
    kept.extend(rest.into_iter().take(EVIDENCE_ROWS - kept.len()));
    kept.sort_by(|left, right| {
        right
            .figure
            .total_cmp(&left.figure)
            .then(left.at_ms.cmp(&right.at_ms))
    });
    kept
}

fn problem(kind: Kind, recent: &[Unit<'_>], shown: &[&Unit<'_>]) -> ProblemArgs {
    let count = shown
        .iter()
        .map(|unit| unit.count)
        .fold(0_u32, u32::saturating_add);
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
                sessions,
                count: Some(count),
                calls: largest
                    .and_then(|unit| unit.figure)
                    .map(|calls| calls as u32),
                context_tokens: largest.map(|unit| unit.max_context as u64),
                ..ProblemArgs::default()
            }
        }
        Kind::LongCall => ProblemArgs {
            sessions,
            count: Some(count),
            minutes: Some(cost + 3.0 * f64::from(count)),
            longest_minutes: largest_instance.map(|(instance, _)| instance.figure),
            ..ProblemArgs::default()
        },
        Kind::WaitTurns => {
            let turns = |unit: &&Unit<'_>| unit.figure.unwrap_or(0.0) as u32;
            ProblemArgs {
                sessions,
                turns: Some(shown.iter().map(turns).fold(0, u32::saturating_add)),
                largest: shown.iter().map(turns).max(),
                context_tokens: Some(cost as u64),
                ..ProblemArgs::default()
            }
        }
        Kind::Overlap => ProblemArgs {
            sessions,
            minutes: Some(cost),
            ..ProblemArgs::default()
        },
    }
}

/// What raising needs beside the rows.
pub(super) struct Context<'a> {
    pub now_ms: u64,
    pub week: Week,
    pub previous: Option<&'a Findings>,
    /// The overlap sweep's peak over the last 7 days (`overlap::apply`).
    pub overlap_peak: u32,
}

/// The kind's cost over the last 7 days and that cost's share of the week, from the units that
/// show its pattern, whether or not it is raised.
fn week_cost(kind: Kind, shown: &[&Unit<'_>], week: &Week) -> (f64, f64) {
    let cost: f64 = shown.iter().map(|unit| unit.cost).sum();
    let denominator = if in_tokens(kind) {
        week.context_tokens as f64
    } else {
        week.turn_minutes
    };
    let share = if denominator > 0.0 {
        cost / denominator
    } else {
        0.0
    };
    (cost, share)
}

/// Every kind's share of the last 7 days' live rows, in `Kind::ALL` order: the board's bars.
pub(super) fn measured(recent_rows: &[&SessionRow], week: &Week) -> Vec<Measured> {
    Kind::ALL
        .iter()
        .map(|kind| {
            let recent = units(recent_rows, *kind);
            let shown: Vec<&Unit<'_>> = recent.iter().filter(|unit| unit.shows()).collect();
            let share = week_cost(*kind, &shown, week).1;
            Measured {
                kind: *kind,
                // An empty sum is -0.0; the page reads a plain zero.
                share: if share > 0.0 { share } else { 0.0 },
                unit: if in_tokens(*kind) {
                    MeasureUnit::Tokens
                } else {
                    MeasureUnit::Minutes
                },
            }
        })
        .collect()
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
    let sessions: BTreeSet<&str> = shown.iter().map(|unit| unit.session8).collect();
    if sessions.len() < MIN_PATTERN_SESSIONS {
        return None;
    }
    let (cost, share) = week_cost(kind, &shown, &context.week);
    let bytes = bytes_added(kind);
    let net_share = share - context.week.note_share(bytes);
    if net_share < RAISE_BAR {
        return None;
    }
    let earlier = context
        .previous
        .and_then(|findings| findings.proposals.iter().find(|p| p.kind == kind));
    let trigger_at_ms = earlier.map_or(context.now_ms, |earlier| earlier.trigger_at_ms);
    let all = units(settled_rows, kind);
    let count = starting_units(&all, context.now_ms, trigger_at_ms).len() as u32;
    let learning = (count < MIN_SESSIONS).then_some(Learning {
        count,
        total: MIN_SESSIONS,
        after_at_ms: trigger_at_ms,
    });
    Some(Proposal {
        kind,
        net_share,
        cost: Cost {
            tokens: in_tokens(kind).then_some(cost as u64),
            minutes: (!in_tokens(kind)).then_some(cost),
            share,
        },
        problem: ProblemArgs {
            peak: (kind == Kind::Overlap).then_some(context.overlap_peak),
            ..problem(kind, &recent, &shown)
        },
        evidence: evidence(&shown),
        learning,
        trigger_at_ms,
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

/// Keeps only the higher ranked of two kinds that share a cause (`Kind::same_cause`). It runs on
/// what is left to show, after dismissals and holds, so Never on one does not hide the other.
fn one_per_cause(proposals: &mut Vec<&Proposal>) {
    let mut seen: Vec<Kind> = Vec::new();
    proposals.retain(|proposal| {
        let twin = proposal.kind.same_cause();
        let keep = twin.is_none_or(|twin| !seen.contains(&twin));
        seen.push(proposal.kind);
        keep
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
        entry.0 = entry.0.saturating_add(hook.runs);
        entry.1 = entry.1.saturating_add(hook.total_ms);
    }
    let all_ms = hooks
        .values()
        .map(|(_, ms)| *ms)
        .fold(0, u64::saturating_add);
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

/// The proposals among `proposals` that show and how many more wait: Never hides a kind, Not now
/// until its net share reaches the bar; at most `MAX_PROPOSALS` show.
pub fn shown<'a>(
    proposals: impl IntoIterator<Item = &'a Proposal>,
    dismissed: &[Dismissed],
) -> (Vec<Proposal>, u32) {
    let mut open: Vec<&Proposal> = proposals
        .into_iter()
        .filter(|proposal| !hidden(proposal, dismissed))
        .collect();
    one_per_cause(&mut open);
    let more = open.len().saturating_sub(MAX_PROPOSALS);
    (
        open.into_iter().take(MAX_PROPOSALS).cloned().collect(),
        u32::try_from(more).unwrap_or(u32::MAX),
    )
}

/// A dismissed kind stays hidden: Never for good, Not now until its net share reaches the bar.
fn hidden(proposal: &Proposal, dismissed: &[Dismissed]) -> bool {
    dismissed
        .iter()
        .filter(|entry| entry.kind == proposal.kind)
        .any(|entry| match entry.mode {
            DismissMode::Never => true,
            DismissMode::NotNow => entry.bar.is_none_or(|bar| proposal.net_share < bar),
        })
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
