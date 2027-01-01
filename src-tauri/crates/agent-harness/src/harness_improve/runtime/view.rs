//! Improve's state for one repository, built from the store and the check's progress alone: it
//! never reads a config home, so the page can ask as often as it likes.

use super::super::analysis::largest_allowed;
use super::super::analysis::raise::shown;
use super::super::analysis::units::mean;
use super::super::contract::{
    CheckStatus, Dismissed, Findings, FolderQuestion, ImproveState, KeptRow, Kind, Ledger,
    LedgerKeep, MemoryFolder, OffReason, Proposal, ReadSummary, Status, WATCH_SESSIONS,
};
use super::check::kept_kinds;
use super::progress;
use super::store::{Store, repo_key};
use confined_files::Kept;
use std::io;
use std::path::Path;

/// The proposals that show, by net share as the findings ranked them, each with its kind's limit,
/// and how many wait after.
pub(crate) fn shown_proposals(
    proposals: &[Proposal],
    ledger: &Ledger,
    dismissed: &[Dismissed],
    held: &[Kind],
) -> (Vec<Proposal>, u32) {
    let kept = kept_kinds(ledger);
    let (mut open, more) = shown(
        proposals
            .iter()
            .filter(|proposal| !kept.contains(&proposal.kind) && !held.contains(&proposal.kind)),
        dismissed,
    );
    for proposal in &mut open {
        proposal.problem.limit = largest_allowed(proposal.kind);
    }
    (open, more)
}

/// A kind's figure per session: main sessions, or subagent runs for subagent briefs, which no
/// teammate's run is. Each as (start, figure), in ledger order.
pub(crate) fn figures(ledger: &Ledger, kind: Kind) -> Vec<(u64, f64)> {
    let subagent = kind == Kind::WideSubagent;
    ledger
        .sessions
        .iter()
        .filter(|row| row.subagent == subagent && !(subagent && row.teammate))
        .filter_map(|row| {
            row.figures
                .iter()
                .find(|figure| figure.kind == kind)
                .and_then(|figure| figure.figure)
                .map(|figure| (row.started_at_ms, figure))
        })
        .collect()
}

/// The Keep row the page shows for `keep`. The after mean averages every session since the Keep,
/// unlike the verdict's judged set.
pub(crate) fn kept_row(keep: &LedgerKeep, ledger: &Ledger, edited: &[String]) -> KeptRow {
    let after: Vec<f64> = figures(ledger, keep.kind)
        .into_iter()
        .filter(|(started, _)| *started > keep.at_ms)
        .map(|(_, figure)| figure)
        .collect();
    KeptRow {
        keep_id: keep.keep_id.clone(),
        at_ms: keep.at_ms,
        kind: keep.kind,
        file: keep.write.note_file.clone(),
        before: (keep.starting_point.sessions > 0).then_some(keep.starting_point.mean),
        before_sessions: keep.starting_point.sessions,
        after: keep.judgment.as_ref().and_then(|_| mean(&after)),
        watching: keep
            .judgment
            .is_none()
            .then_some(after.len().min(WATCH_SESSIONS)),
        verdict: keep.judgment.clone(),
        edited: edited.contains(&keep.keep_id),
        bytes_added: keep.write.bytes_added,
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Improve's state for `root` from the store under `store`. Fails while a file of it cannot be read,
/// as its history is then not known to be empty.
pub(crate) fn build(store: &Store, root: &Path, supported: bool) -> io::Result<ImproveState> {
    let key = repo_key(root);
    let settings = store.settings();
    let keeps_for_newer = store.keeps_for_newer_atlas(&key)?;
    let (repo, ledger, findings, dismissed) = if keeps_for_newer {
        (None, Ledger::default(), Findings::default(), Vec::new())
    } else {
        (
            store.state(&key)?,
            store.ledger(&key)?.into_inner(),
            store.findings(&key)?.map_or_default(Kept::into_inner),
            store.dismissed(&key)?.into_inner().dismissed,
        )
    };
    let held = repo.as_ref().map_or_default(|state| state.held.clone());
    let (proposals, more_count) = shown_proposals(&findings.proposals, &ledger, &dismissed, &held);
    let checked_at_ms = repo.as_ref().and_then(|state| state.checked_at_ms);

    let status = if !supported {
        CheckStatus {
            kind: Status::Unsupported,
            ..CheckStatus::default()
        }
    } else if keeps_for_newer {
        CheckStatus {
            kind: Status::Off,
            off_reason: Some(OffReason::NewerHistory),
            ..CheckStatus::default()
        }
    } else if !settings.shown_on() {
        CheckStatus {
            kind: Status::Off,
            checked_at_ms,
            off_reason: settings.off_reason(),
            ..CheckStatus::default()
        }
    } else if let Some(running) = progress(&key) {
        CheckStatus {
            kind: running.kind,
            done: running.done,
            total: running.total,
            checked_at_ms,
            off_reason: None,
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

    let edited = repo.as_ref().map_or_default(|state| state.edited.clone());
    let kept: Vec<KeptRow> = ledger
        .keeps
        .iter()
        .filter(|keep| keep.undone_at_ms.is_none())
        .map(|keep| kept_row(keep, &ledger, &edited))
        .collect();
    let load = ledger
        .checks
        .last()
        .map_or_default(|check| check.load.clone());
    let loaded = |check_load: &super::super::contract::SessionStartLoad| {
        check_load.index_bytes + check_load.instruction_bytes
    };
    let loaded_bytes = loaded(&load);

    let sessions: Vec<_> = ledger.sessions.iter().filter(|row| !row.subagent).collect();
    let subagents = ledger.sessions.len() - sessions.len();
    let memory_folders = repo
        .as_ref()
        .map_or_default(|state| state.folders_for_a_keep());
    let chosen = memory_folders.iter().find(|folder| folder.chosen).cloned();
    let chose_one = repo
        .as_ref()
        .is_some_and(|state| state.chosen_folder.is_some());
    let waiting = repo.as_ref().map_or_default(|state| state.waiting);
    let read = ReadSummary {
        sessions: u32::try_from(sessions.len()).unwrap_or(u32::MAX),
        subagents: u32::try_from(subagents).unwrap_or(u32::MAX),
        waiting_sessions: waiting.sessions,
        waiting_subagents: waiting.subagents,
        from_at_ms: ledger.sessions.iter().map(|row| row.started_at_ms).min(),
        to_at_ms: ledger.sessions.iter().map(|row| row.started_at_ms).max(),
        folders: repo.as_ref().map_or_default(|state| state.folders.clone()),
        notes: chosen.as_ref().map_or(0, |folder| folder.notes),
        memory_path: chosen.map(|folder| folder.path),
        enabled: settings.shown_on(),
        retention: settings.retention(),
        interval: settings.interval(),
        dismissed,
        skipped_long_commands: ledger
            .sessions
            .iter()
            .filter(|row| !row.gone)
            .map(|row| row.long_commands_skipped)
            .fold(0, usize::saturating_add),
    };

    Ok(ImproveState {
        status,
        notice_shown: keeps_for_newer
            || repo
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
        read,
        folder_question: folder_question(&memory_folders, chose_one),
        memory_folders,
        partial: repo.map_or_default(|state| state.into_inner().partial),
        measured: findings.measured,
    })
}

fn folder_question(folders: &[MemoryFolder], chose_one: bool) -> Option<FolderQuestion> {
    if folders.is_empty() || folders.iter().any(|folder| folder.chosen) {
        return None;
    }
    Some(match folders {
        _ if chose_one => FolderQuestion::ChosenNotFound,
        [_] => FolderQuestion::OthersUnread,
        _ => FolderQuestion::Several,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness_improve::contract::{Cost, DismissMode, ProblemArgs};

    fn proposal(kind: Kind, net_share: f64) -> Proposal {
        Proposal {
            kind,
            net_share,
            cost: Cost::default(),
            problem: ProblemArgs::default(),
            evidence: Vec::new(),
            learning: None,
            trigger_at_ms: 0,
            file: kind.note_file().into(),
            bytes_added: 0,
        }
    }

    #[test]
    fn a_shown_proposal_carries_the_limit_its_kind_is_raised_from() {
        let limit = |kind: Kind| {
            shown_proposals(&[proposal(kind, 0.1)], &Ledger::default(), &[], &[]).0[0]
                .problem
                .limit
        };
        assert_eq!(
            Kind::ALL.map(limit),
            Kind::ALL.map(|kind| match kind {
                Kind::LongSession => Some(150_000.0),
                Kind::BigOutput => Some(15_000.0),
                Kind::WideSubagent => Some(80.0),
                Kind::LongCall => Some(3.0),
                Kind::WaitTurns => Some(10.0),
                Kind::RepeatCommand | Kind::Overlap => None,
            })
        );
    }

    #[test]
    fn three_show_the_rest_count_and_dismissals_hide_by_mode() {
        let all: Vec<Proposal> = Kind::ALL
            .iter()
            .enumerate()
            .map(|(rank, kind)| proposal(*kind, 0.1 - answer_format::number::of_count(rank) * 0.01))
            .collect();
        let (shown, more) = shown_proposals(&all, &Ledger::default(), &[], &[]);
        assert_eq!(shown.len(), 3);
        // Wait for one notice ranks below its twin, Reuse a command's output, so it is neither
        // shown nor counted among those waiting below.
        assert_eq!(more as usize, Kind::ALL.len() - 3 - 1);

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
        assert_eq!(more as usize, Kind::ALL.len() - 5 - 1);

        let never_repeat = vec![Dismissed {
            kind: Kind::RepeatCommand,
            mode: DismissMode::Never,
            at_ms: 0,
            bar: None,
        }];
        let twins = vec![
            proposal(Kind::RepeatCommand, 0.3),
            proposal(Kind::WaitTurns, 0.2),
        ];
        let kinds = |dismissed: &[Dismissed], held: &[Kind]| {
            shown_proposals(&twins, &Ledger::default(), dismissed, held)
                .0
                .iter()
                .map(|p| p.kind)
                .collect::<Vec<_>>()
        };
        assert_eq!(kinds(&[], &[]), vec![Kind::RepeatCommand]);
        assert_eq!(kinds(&never_repeat, &[]), vec![Kind::WaitTurns]);
        assert_eq!(kinds(&[], &[Kind::RepeatCommand]), vec![Kind::WaitTurns]);
        let grown = vec![proposal(Kind::BigOutput, 0.2)];
        assert_eq!(
            shown_proposals(&grown, &Ledger::default(), &dismissed, &[])
                .0
                .len(),
            1
        );
    }
}
