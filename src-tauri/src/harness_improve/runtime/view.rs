//! Improve's state for one repository, built from the store and the check's progress alone: it
//! never reads a config home, so the page can ask as often as it likes.

use super::super::contract::{
    CheckStatus, DismissMode, Dismissed, ImproveState, KeptRow, Kind, Ledger, LedgerKeep, Proposal,
    ReadSummary, StartingPoint, Status, MAX_PROPOSALS, WATCH_SESSIONS,
};
use super::check::kept_kinds;
use super::progress;
use super::store::{repo_key, Store};
use std::path::Path;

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

/// The proposals that show, by net share as the findings ranked them, and how many wait after.
pub(crate) fn shown_proposals(
    proposals: &[Proposal],
    ledger: &Ledger,
    dismissed: &[Dismissed],
    held: &[Kind],
) -> (Vec<Proposal>, u32) {
    let kept = kept_kinds(ledger);
    let open: Vec<&Proposal> = proposals
        .iter()
        .filter(|proposal| {
            !kept.contains(&proposal.kind)
                && !held.contains(&proposal.kind)
                && !hidden(proposal, dismissed)
        })
        .collect();
    let more = open.len().saturating_sub(MAX_PROPOSALS);
    (
        open.into_iter().take(MAX_PROPOSALS).cloned().collect(),
        u32::try_from(more).unwrap_or(u32::MAX),
    )
}

/// A kind's figure per session: main sessions, or subagent runs for subagent briefs. Each as
/// (start, figure), in ledger order.
pub(crate) fn figures(ledger: &Ledger, kind: Kind) -> Vec<(u64, f64)> {
    let subagent = kind == Kind::WideSubagent;
    ledger
        .sessions
        .iter()
        .filter(|row| row.subagent == subagent)
        .filter_map(|row| {
            row.figures
                .iter()
                .find(|figure| figure.kind == kind)
                .and_then(|figure| figure.figure)
                .map(|figure| (row.started_at_ms, figure))
        })
        .collect()
}

fn mean(values: &[f64]) -> Option<f64> {
    (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
}

/// The starting point a Keep freezes: up to 20 sessions before it, within 30 days, outside the
/// kind's trigger window (the 7 days before it was first raised).
pub(crate) fn starting_point(
    ledger: &Ledger,
    kind: Kind,
    keep_at_ms: u64,
    raised_at_ms: Option<u64>,
) -> StartingPoint {
    const DAY_MS: u64 = 24 * 60 * 60 * 1000;
    let window = raised_at_ms.map(|raised| (raised.saturating_sub(7 * DAY_MS), raised));
    let mut before: Vec<(u64, f64)> = figures(ledger, kind)
        .into_iter()
        .filter(|(started, _)| {
            *started < keep_at_ms
                && keep_at_ms.saturating_sub(*started) <= 30 * DAY_MS
                && !window.is_some_and(|(from, to)| *started >= from && *started <= to)
        })
        .collect();
    before.sort_by_key(|entry| std::cmp::Reverse(entry.0));
    before.truncate(20);
    let values: Vec<f64> = before.into_iter().map(|(_, figure)| figure).collect();
    let Some(average) = mean(&values) else {
        return StartingPoint::default();
    };
    let deviation = if values.len() < 2 {
        0.0
    } else {
        let squares: f64 = values.iter().map(|value| (value - average).powi(2)).sum();
        (squares / (values.len() - 1) as f64).sqrt()
    };
    StartingPoint {
        mean: average,
        deviation,
        sessions: u32::try_from(values.len()).unwrap_or(u32::MAX),
    }
}

fn kept_row(keep: &LedgerKeep, ledger: &Ledger, edited: &[String]) -> KeptRow {
    let after: Vec<f64> = figures(ledger, keep.kind)
        .into_iter()
        .filter(|(started, _)| *started > keep.at_ms)
        .map(|(_, figure)| figure)
        .collect();
    let after_count = u32::try_from(after.len()).unwrap_or(u32::MAX);
    KeptRow {
        keep_id: keep.keep_id.clone(),
        at_ms: keep.at_ms,
        kind: keep.kind,
        file: keep.write.note_file.clone(),
        before: (keep.starting_point.sessions > 0).then_some(keep.starting_point.mean),
        after: keep.judgment.as_ref().and_then(|_| mean(&after)),
        watching: keep
            .judgment
            .is_none()
            .then_some(after_count.min(WATCH_SESSIONS)),
        verdict: keep.judgment.clone(),
        edited: edited.contains(&keep.keep_id),
    }
}

/// The Keep row the page shows for `keep`.
pub(crate) fn row_for(store: &Store, key: &str, keep: &LedgerKeep) -> KeptRow {
    let ledger = store.ledger(key);
    let edited = store
        .state(key)
        .map(|state| state.edited)
        .unwrap_or_default();
    kept_row(keep, &ledger, &edited)
}

/// Improve's state for `root` from the store under `store`.
pub(crate) fn build(store: &Store, root: &Path, supported: bool) -> ImproveState {
    let key = repo_key(root);
    let settings = store.settings();
    let repo = store.state(&key);
    let ledger = store.ledger(&key);
    let findings = store.findings(&key).unwrap_or_default();
    let dismissed = store.dismissed(&key);
    let held = repo
        .as_ref()
        .map(|state| state.held.clone())
        .unwrap_or_default();
    let (proposals, more_count) = shown_proposals(&findings.proposals, &ledger, &dismissed, &held);
    let checked_at_ms = repo.as_ref().and_then(|state| state.checked_at_ms);

    let status = if !supported {
        CheckStatus {
            kind: Status::Unsupported,
            ..CheckStatus::default()
        }
    } else if !settings.enabled {
        CheckStatus {
            kind: Status::Off,
            checked_at_ms,
            ..CheckStatus::default()
        }
    } else if let Some(running) = progress(&key) {
        CheckStatus {
            kind: running.kind,
            done: running.done,
            total: running.total,
            checked_at_ms,
        }
    } else {
        CheckStatus {
            kind: match (checked_at_ms, proposals.is_empty()) {
                (None, _) => Status::Never,
                (Some(_), true) => Status::Nothing,
                (Some(_), false) => Status::Checked,
            },
            checked_at_ms,
            ..CheckStatus::default()
        }
    };

    let edited = repo
        .as_ref()
        .map(|state| state.edited.clone())
        .unwrap_or_default();
    let kept: Vec<KeptRow> = ledger
        .keeps
        .iter()
        .filter(|keep| keep.undone_at_ms.is_none())
        .map(|keep| kept_row(keep, &ledger, &edited))
        .collect();
    let load = ledger
        .checks
        .last()
        .map(|check| check.load.clone())
        .unwrap_or_default();
    let loaded = |check_load: &super::super::contract::SessionStartLoad| {
        check_load.index_bytes + check_load.instruction_bytes
    };
    let loaded_bytes = loaded(&load);
    let change = ledger
        .checks
        .first()
        .map(|first| loaded_bytes as i64 - loaded(&first.load) as i64);
    let delta: i64 = ledger
        .keeps
        .iter()
        .filter(|keep| keep.undone_at_ms.is_none())
        .map(|keep| keep.write.bytes_added as i64)
        .sum();

    let sessions: Vec<_> = ledger.sessions.iter().filter(|row| !row.subagent).collect();
    let subagents = ledger.sessions.len() - sessions.len();
    let chosen = repo.as_ref().and_then(|state| {
        state
            .memory_folders
            .iter()
            .find(|folder| folder.chosen)
            .cloned()
    });
    let read = ReadSummary {
        sessions: u32::try_from(sessions.len()).unwrap_or(u32::MAX),
        subagents: u32::try_from(subagents).unwrap_or(u32::MAX),
        from_at_ms: ledger.sessions.iter().map(|row| row.started_at_ms).min(),
        to_at_ms: ledger.sessions.iter().map(|row| row.started_at_ms).max(),
        folders: repo
            .as_ref()
            .map(|state| state.folders.clone())
            .unwrap_or_default(),
        notes: chosen.as_ref().map_or(0, |folder| folder.notes),
        memory_path: chosen.map(|folder| folder.path),
        enabled: settings.enabled,
        retention: settings.retention,
        interval: settings.interval,
        dismissed,
    };

    ImproveState {
        status,
        notice_shown: repo
            .as_ref()
            .is_some_and(|state| state.notice_shown_at_ms.is_some()),
        managed: repo.as_ref().is_some_and(|state| state.managed),
        badge_count: u32::try_from(proposals.len()).unwrap_or(u32::MAX),
        proposals,
        more_count,
        notices: findings.notices,
        weekly: findings.weekly,
        kept,
        loaded_bytes,
        load,
        change_bytes: change.filter(|change| *change < 0),
        delta_bytes: Some(delta).filter(|delta| *delta < 0),
        read,
        memory_folders: repo
            .as_ref()
            .map(|state| state.memory_folders.clone())
            .unwrap_or_default(),
        partial: repo.map(|state| state.partial).unwrap_or_default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness_improve::contract::{Cost, KindFigure, ProblemArgs, SessionRow};

    fn proposal(kind: Kind, net_share: f64) -> Proposal {
        Proposal {
            kind,
            net_share,
            cost: Cost::default(),
            problem: ProblemArgs::default(),
            evidence: Vec::new(),
            learning: None,
            file: kind.note_file().into(),
            bytes_added: 0,
        }
    }

    #[test]
    fn three_show_the_rest_count_and_dismissals_hide_by_mode() {
        let all: Vec<Proposal> = Kind::ALL
            .iter()
            .enumerate()
            .map(|(rank, kind)| proposal(*kind, 0.1 - rank as f64 * 0.01))
            .collect();
        let (shown, more) = shown_proposals(&all, &Ledger::default(), &[], &[]);
        assert_eq!(shown.len(), 3);
        assert_eq!(more, 2);

        let dismissed = vec![
            Dismissed {
                kind: Kind::LongSession,
                mode: DismissMode::Never,
                at_ms: 0,
                bar: None,
            },
            Dismissed {
                kind: Kind::BigOutput,
                mode: DismissMode::NotNow,
                at_ms: 0,
                bar: Some(0.2),
            },
        ];
        let (shown, more) = shown_proposals(&all, &Ledger::default(), &dismissed, &[]);
        assert_eq!(
            shown.iter().map(|p| p.kind).collect::<Vec<_>>(),
            vec![Kind::RepeatCommand, Kind::WideSubagent, Kind::LongCall]
        );
        assert_eq!(more, 0);
        let grown = vec![proposal(Kind::BigOutput, 0.2)];
        assert_eq!(
            shown_proposals(&grown, &Ledger::default(), &dismissed, &[])
                .0
                .len(),
            1
        );
    }

    fn session(started_at_ms: u64, figure: f64) -> SessionRow {
        SessionRow {
            started_at_ms,
            figures: vec![KindFigure {
                kind: Kind::LongCall,
                figure: Some(figure),
                count: 0,
                cost: 0.0,
            }],
            ..SessionRow::default()
        }
    }

    #[test]
    fn the_starting_point_leaves_out_the_trigger_window_and_older_than_30_days() {
        const DAY: u64 = 24 * 60 * 60 * 1000;
        let keep_at = 100 * DAY;
        let ledger = Ledger {
            sessions: vec![
                session(keep_at - 40 * DAY, 100.0),
                session(keep_at - 20 * DAY, 2.0),
                session(keep_at - 15 * DAY, 4.0),
                session(keep_at - 3 * DAY, 50.0),
                session(keep_at + DAY, 1.0),
            ],
            ..Ledger::default()
        };
        let point = starting_point(&ledger, Kind::LongCall, keep_at, Some(keep_at - DAY));
        assert_eq!(point.sessions, 2);
        assert!((point.mean - 3.0).abs() < 1e-9);
        assert!((point.deviation - 2.0_f64.sqrt()).abs() < 1e-9);
        assert_eq!(
            starting_point(&Ledger::default(), Kind::LongCall, keep_at, None),
            StartingPoint::default()
        );
    }
}
