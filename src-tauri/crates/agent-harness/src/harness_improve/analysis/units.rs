//! Ledger rows as the sessions a kind is counted in. New task, new session counts main sessions;
//! subagent briefs count subagent runs; the other three count a main session together with the
//! subagent runs it started, grouped by the short session id they share.

use super::{OVERLAP_MINUTES, WAIT_TURNS};
use crate::harness_improve::contract::{Instance, Kind, SessionRow, WAIT_RULE};
use answer_format::number;
use std::collections::BTreeMap;

/// One session or run as one kind counts it.
#[derive(Debug, Clone)]
pub(super) struct Unit<'a> {
    pub kind: Kind,
    pub session8: &'a str,
    /// When its session began, also for a subagent run: a kept note is read as a session starts, so
    /// this and not the run's own start says which side of a Keep, and which week, it stands on.
    pub session_began_at_ms: u64,
    pub changed_at_ms: u64,
    /// `None` when any of its files left the figure unknown: such a unit raises nothing.
    pub figure: Option<f64>,
    pub count: usize,
    pub cost: f64,
    pub typed_messages: u32,
    /// The first file's tool calls: for a subagent brief, one file being the unit, its run's.
    pub tool_calls: u32,
    pub max_context: f64,
    /// The kind's instances, each with the subagent it happened in.
    pub instances: Vec<(&'a Instance, Option<&'a str>)>,
}

impl Unit<'_> {
    /// Known and over the kind's threshold: an instance in it, or for the two kinds measured per
    /// session, a figure at their bar.
    pub fn shows(&self) -> bool {
        match (self.kind, self.figure) {
            (_, None) => false,
            (Kind::WaitTurns, Some(turns)) => turns >= f64::from(WAIT_TURNS),
            (Kind::Overlap, Some(minutes)) => minutes >= OVERLAP_MINUTES,
            _ => self.count > 0,
        }
    }
}

/// A subagent run's type: the name its own instance carries.
fn agent(row: &SessionRow) -> Option<&str> {
    if !row.subagent {
        return None;
    }
    row.largest
        .iter()
        .find(|instance| instance.kind == Kind::WideSubagent)
        .map(|instance| instance.name.as_str())
}

fn own_context(row: &SessionRow) -> f64 {
    row.largest
        .iter()
        .filter(|instance| instance.kind == Kind::LongSession)
        .map(|instance| instance.figure)
        .fold(0.0, f64::max)
}

/// When each session began: its earliest file, a subagent run being a file of its session.
/// O(rows log rows).
pub(super) fn session_starts<'a>(rows: &[&'a SessionRow]) -> BTreeMap<&'a str, u64> {
    let mut starts: BTreeMap<&str, u64> = BTreeMap::new();
    for row in rows {
        let start = starts
            .entry(row.session8.as_str())
            .or_insert(row.started_at_ms);
        *start = (*start).min(row.started_at_ms);
    }
    starts
}

pub(super) fn units<'a>(rows: &[&'a SessionRow], kind: Kind) -> Vec<Unit<'a>> {
    let starts = session_starts(rows);
    let unit = |members: &[&'a SessionRow]| unit(kind, members, &starts);
    match kind {
        Kind::LongSession => rows
            .iter()
            .filter(|row| !row.subagent)
            .map(|row| unit(&[*row]))
            .collect(),
        Kind::WideSubagent => rows
            .iter()
            .filter(|row| row.subagent && !row.teammate)
            .map(|row| unit(&[*row]))
            .collect(),
        _ => {
            let mut groups: BTreeMap<&str, Vec<&SessionRow>> = BTreeMap::new();
            for row in rows {
                groups.entry(row.session8.as_str()).or_default().push(row);
            }
            groups.values().map(|members| unit(members)).collect()
        }
    }
}

fn unit<'a>(kind: Kind, members: &[&'a SessionRow], starts: &BTreeMap<&str, u64>) -> Unit<'a> {
    let mut figure = Some(0.0);
    let mut count: usize = 0;
    let mut cost = 0.0;
    let mut instances = Vec::new();
    for row in members {
        // A gone file's row from an earlier rule cannot be read again: its waiting figure is unknown.
        let earlier_rule = kind == Kind::WaitTurns && row.wait_rule < WAIT_RULE;
        match row.figures.iter().find(|figure| figure.kind == kind) {
            Some(own) if !earlier_rule => {
                figure = figure.zip(own.figure).map(|(sum, value)| sum + value);
                count = count.saturating_add(own.count);
                cost += own.cost;
            }
            _ => figure = None,
        }
        let agent = agent(row);
        instances.extend(
            row.largest
                .iter()
                .filter(|instance| instance.kind == kind)
                .map(|instance| (instance, agent)),
        );
    }
    let main = members.iter().find(|row| !row.subagent);
    let session8 = members.first().map_or("", |row| row.session8.as_str());
    Unit {
        kind,
        session8,
        session_began_at_ms: starts.get(session8).copied().unwrap_or(0),
        changed_at_ms: members
            .iter()
            .map(|row| row.changed_at_ms)
            .max()
            .unwrap_or(0),
        figure,
        count,
        cost,
        typed_messages: main.map_or(0, |row| row.typed_messages),
        tool_calls: members.first().map_or(0, |row| row.tool_calls),
        max_context: members
            .iter()
            .map(|row| own_context(row))
            .fold(0.0, f64::max),
        instances,
    }
}

/// Mean of the known figures, `None` with none.
pub(crate) fn mean(values: &[f64]) -> Option<f64> {
    (!values.is_empty()).then(|| values.iter().sum::<f64>() / number::of_count(values.len()))
}
