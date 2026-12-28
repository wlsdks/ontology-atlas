//! Ledger rows as whole sessions: a main session's file with those of the runs it started.

use super::units::{session_starts, units};
use crate::harness_improve::contract::{Kind, SessionRow};
use std::collections::BTreeMap;

/// What one session did, its subagents' and teammates' files with it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct PastSession {
    /// The short id the ledger names it by; it never leaves Rust.
    pub(crate) session8: String,
    pub(crate) began_at_ms: u64,
    /// False where only a run's row is kept, as while its main session is still being written.
    pub(crate) has_main: bool,
    /// Of the main session alone: what a run was given, an agent wrote.
    pub(crate) typed_messages: u64,
    pub(crate) main_tool_calls: u64,
    /// Of subagents and teammates.
    pub(crate) run_tool_calls: u64,
    /// Of the main session alone, while its runs work beside it.
    pub(crate) turn_ms: u64,
    pub(crate) subagent_runs: u64,
    pub(crate) teammate_runs: u64,
    pub(crate) habits: Habits,
}

/// Whether the session shows one of the habits Improve can raise, by Improve's own thresholds.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) enum Habits {
    #[default]
    NoneShown,
    /// None shows, and a figure that could have shown one is not known.
    NotKnown,
    Shown,
}

/// O(rows log rows).
pub(crate) fn past_sessions(rows: &[SessionRow]) -> Vec<PastSession> {
    let rows: Vec<&SessionRow> = rows.iter().collect();
    let begun = |(name, began_at_ms)| {
        let session = PastSession {
            session8: String::from(name),
            began_at_ms,
            ..PastSession::default()
        };
        (name, session)
    };
    let mut sessions: BTreeMap<&str, PastSession> =
        session_starts(&rows).into_iter().map(begun).collect();
    for row in &rows {
        let Some(session) = sessions.get_mut(row.session8.as_str()) else {
            continue;
        };
        if row.subagent {
            session.run_tool_calls += u64::from(row.tool_calls);
            session.teammate_runs += u64::from(row.teammate);
            session.subagent_runs += u64::from(!row.teammate);
        } else {
            session.has_main = true;
            session.typed_messages += u64::from(row.typed_messages);
            session.main_tool_calls += u64::from(row.tool_calls);
            session.turn_ms = session.turn_ms.saturating_add(row.turn_ms);
        }
    }
    for kind in Kind::ALL {
        for unit in units(&rows, kind) {
            let Some(session) = sessions.get_mut(unit.session8) else {
                continue;
            };
            if unit.shows() {
                session.habits = Habits::Shown;
            } else if unit.figure.is_none() && session.habits == Habits::NoneShown {
                session.habits = Habits::NotKnown;
            }
        }
    }
    sessions.into_values().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness_improve::contract::{KindFigure, WAIT_RULE};

    fn row(session8: &str, started_at_ms: u64, subagent: bool) -> SessionRow {
        SessionRow {
            session8: session8.into(),
            started_at_ms,
            subagent,
            typed_messages: 3,
            tool_calls: 10,
            turn_ms: 1_000,
            wait_rule: WAIT_RULE,
            figures: Kind::ALL
                .into_iter()
                .filter(|kind| (*kind == Kind::WideSubagent) <= subagent)
                .filter(|kind| (*kind != Kind::LongSession) || !subagent)
                .map(|kind| KindFigure {
                    kind,
                    figure: Some(0.0),
                    count: 0,
                    cost: 0.0,
                })
                .collect(),
            ..SessionRow::default()
        }
    }

    #[test]
    fn a_run_adds_its_calls_and_not_its_brief_and_a_habit_of_either_is_the_sessions() {
        let mut teammate = row("a", 7, true);
        teammate.teammate = true;
        let mut wide = row("b", 9, true);
        wide.figures[0].count = 1;
        let mut unknown = row("c", 5, false);
        unknown.figures[1].figure = None;
        let rows = [
            row("a", 5, false),
            row("a", 6, true),
            teammate,
            row("b", 8, false),
            wide,
            unknown,
            row("d", 4, true),
        ];
        let sessions = past_sessions(&rows);
        assert_eq!(
            sessions[0],
            PastSession {
                session8: "a".into(),
                began_at_ms: 5,
                has_main: true,
                typed_messages: 3,
                main_tool_calls: 10,
                run_tool_calls: 20,
                turn_ms: 1_000,
                subagent_runs: 1,
                teammate_runs: 1,
                habits: Habits::NoneShown,
            }
        );
        assert_eq!(sessions[1].habits, Habits::Shown);
        assert_eq!(sessions[2].habits, Habits::NotKnown);
        assert!(!sessions[3].has_main);
    }
}
