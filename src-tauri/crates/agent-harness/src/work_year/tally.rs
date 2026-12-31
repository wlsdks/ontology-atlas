//! The sums of every code folder, by how long ago: today and the week that holds it first.

use std::collections::BTreeMap;

use atlas_contract::{Count, Millis, Moment};

use super::calendar::Calendar;
use super::history::{DayCommits, History};
use super::named_agent::NamedAgent;
use super::so_far::DaysSoFar;
use super::{
    CommitGap, CommitWeek, DAYS, DayAgent, ProjectWeek, SessionGap, SessionWeek, WEEKS, WorkDay,
    WorkWeek, WorkYear,
};
use crate::harness_improve::analysis::past_sessions::{Habits, PastSession};
use crate::harness_improve::runtime::past::Past;

pub(super) struct Tally {
    days: Vec<DaySums>,
    commit_weeks: Vec<Option<CommitSums>>,
    session_weeks: Vec<SessionSums>,
    project_weeks: Vec<Option<ProjectSums>>,
    /// By their short id: the ledgers of two worktrees of one repository hold the same ones.
    sessions: BTreeMap<String, PastSession>,
    oldest_session_ms: Option<u64>,
    checked_at_ms: Option<u64>,
    commit_gaps: Vec<CommitGap>,
    session_gaps: Vec<SessionGap>,
}

#[derive(Clone, Default)]
struct DaySums {
    commits: DayCommits,
    sessions: u64,
}

#[derive(Clone, Default)]
struct CommitSums {
    commits: u64,
    parts: u64,
}

#[derive(Clone, Default)]
struct ProjectSums {
    concepts: Option<u64>,
    agent_guides: u64,
}

#[derive(Clone, Default)]
struct SessionSums {
    sessions: u64,
    typed_messages: u64,
    main_tool_calls: u64,
    run_tool_calls: u64,
    subagent_runs: u64,
    teammate_runs: u64,
    turn_ms: u64,
    longest_turn_ms: u64,
    timed: u64,
    judged: u64,
    without_habit: u64,
}

impl Default for Tally {
    fn default() -> Self {
        Self {
            days: vec![DaySums::default(); DAYS],
            commit_weeks: vec![None; WEEKS],
            session_weeks: vec![SessionSums::default(); WEEKS],
            project_weeks: vec![None; WEEKS],
            sessions: BTreeMap::new(),
            oldest_session_ms: None,
            checked_at_ms: None,
            commit_gaps: Vec::new(),
            session_gaps: Vec::new(),
        }
    }
}

impl Tally {
    pub(super) fn miss_commits(&mut self, gap: CommitGap) {
        if !self.commit_gaps.contains(&gap) {
            self.commit_gaps.push(gap);
        }
    }

    pub(super) fn miss_sessions(&mut self, gap: SessionGap) {
        if !self.session_gaps.contains(&gap) {
            self.session_gaps.push(gap);
        }
    }

    pub(super) fn add_history(&mut self, history: History, calendar: &Calendar) {
        for gap in history.gaps {
            self.miss_commits(gap);
        }
        for (sums, held) in self.project_weeks.iter_mut().zip(history.standing) {
            let Some(held) = held else { continue };
            let sums = sums.get_or_insert_default();
            sums.agent_guides += count(held.agent_guides);
            if let Some(concepts) = held.concepts {
                *sums.concepts.get_or_insert(0) += count(concepts);
            }
        }
        let Some(own) = history.own else { return };
        for (day, commits) in self.days.iter_mut().zip(&own.days) {
            day.commits += commits;
        }
        // A week the history begins in is told in part, and one before it not at all.
        let known = calendar.week_of(history.days_known) + 1;
        let weeks = self.commit_weeks.iter_mut().zip(own.parts).take(known);
        for (week, (sums, parts)) in weeks.enumerate() {
            let sums = sums.get_or_insert_default();
            let days = own.days.get(calendar.days_of(week)).unwrap_or_default();
            sums.commits += days.iter().map(|day| day.all).sum::<u64>();
            sums.parts += count(parts.len());
        }
    }

    pub(super) fn add_past(&mut self, past: Past) {
        for gap in past.gaps {
            self.miss_sessions(gap.into());
        }
        // Of several folders the one checked longest ago: until then all are counted.
        self.checked_at_ms = earlier(self.checked_at_ms, past.checked_at_ms);
        for session in past.sessions {
            // One ledger may have been checked while the session was still being written.
            let held = self.sessions.get(&session.session8);
            if held.is_none_or(|held| fullness(held) < fullness(&session)) {
                self.sessions.insert(session.session8.clone(), session);
            }
        }
    }

    /// What the days hold before the next history.
    pub(super) fn days_so_far(&self, calendar: &Calendar) -> DaySumsSoFar {
        let mut days = self.days.clone();
        for session in self.sessions.values().filter(|session| session.has_main) {
            let ago = calendar.days_ago(seconds(session.began_at_ms));
            if let Some(day) = ago.and_then(|ago| days.get_mut(ago)) {
                day.sessions += 1;
            }
        }
        DaySumsSoFar(days)
    }

    fn add_sessions(&mut self, calendar: &Calendar) {
        for session in std::mem::take(&mut self.sessions).values() {
            self.oldest_session_ms = earlier(self.oldest_session_ms, Some(session.began_at_ms));
            let Some(ago) = calendar.days_ago(seconds(session.began_at_ms)) else {
                continue;
            };
            if let Some(day) = self.days.get_mut(ago) {
                day.sessions += u64::from(session.has_main);
            }
            if let Some(week) = self.session_weeks.get_mut(calendar.week_of(ago)) {
                week.add(session);
            }
        }
    }

    /// Whether the ledger reaches back to `week`.
    fn has_sessions(&self, week: usize, calendar: &Calendar) -> bool {
        self.oldest_session_ms
            .is_some_and(|oldest| week <= calendar.week_of(calendar.days_since(seconds(oldest))))
    }

    pub(super) fn told(mut self, calendar: &Calendar) -> WorkYear {
        self.add_sessions(calendar);
        let weeks = (0..WEEKS).rev().map(|week| self.week(week, calendar));
        WorkYear {
            first_date: calendar.date(calendar.day_count() - 1),
            last_date: calendar.date(0),
            days: recorded(&self.days, calendar),
            weeks: weeks.collect(),
            sessions_from_date: self
                .oldest_session_ms
                .and_then(|oldest| calendar.date_of(seconds(oldest))),
            sessions_checked_at: self
                .checked_at_ms
                .and_then(|at| Moment::at_epoch_ms(i64::try_from(at).ok()?)),
            commit_gaps: self.commit_gaps.clone(),
            session_gaps: self.session_gaps.clone(),
        }
    }

    fn week(&self, week: usize, calendar: &Calendar) -> WorkWeek {
        let days = self.days.get(calendar.days_of(week)).unwrap_or_default();
        let (first_date, last_date) = calendar.week_dates(week);
        let days_with = |has: fn(&DaySums) -> bool| {
            Count::of(count(days.iter().filter(|day| has(day)).count()))
        };
        let sums_of = |weeks: &[Option<CommitSums>]| weeks.get(week).cloned().flatten();
        WorkWeek {
            first_date,
            last_date,
            commits: sums_of(&self.commit_weeks).map(|sums| CommitWeek {
                commits: Count::of(sums.commits),
                days: days_with(|day| day.commits.all > 0),
                parts: Count::of(sums.parts),
            }),
            sessions: self
                .session_weeks
                .get(week)
                .filter(|_| self.has_sessions(week, calendar))
                .map(|sums| sums.told(days_with(|day| day.sessions > 0))),
            project: self
                .project_weeks
                .get(week)
                .and_then(Option::as_ref)
                .map(|sums| ProjectWeek {
                    concept_documents: sums.concepts.map(Count::of),
                    agent_guides: Count::of(sums.agent_guides),
                }),
        }
    }
}

/// The days as they stood when a history began to be read.
pub(super) struct DaySumsSoFar(Vec<DaySums>);

impl DaySumsSoFar {
    pub(super) fn with(
        &self,
        own: &[DayCommits],
        calendar: &Calendar,
        are_all_known: bool,
    ) -> DaysSoFar {
        let mut days = self.0.clone();
        for (day, commits) in days.iter_mut().zip(own) {
            day.commits += commits;
        }
        DaysSoFar {
            last_date: calendar.date(0),
            days: recorded(&days, calendar),
            are_all_known,
        }
    }
}

/// The days with a commit or a session, oldest first.
fn recorded(days: &[DaySums], calendar: &Calendar) -> Vec<WorkDay> {
    let days = days.iter().enumerate().rev();
    days.filter(|(_, sums)| sums.commits.all + sums.sessions > 0)
        .map(|(ago, sums)| WorkDay {
            date: calendar.date(ago),
            commits: Count::of(sums.commits.all),
            agents: agents_of(&sums.commits),
            sessions: Count::of(sums.sessions),
        })
        .collect()
}

impl SessionSums {
    fn add(&mut self, session: &PastSession) {
        self.typed_messages += session.typed_messages;
        self.main_tool_calls += session.main_tool_calls;
        self.run_tool_calls += session.run_tool_calls;
        self.subagent_runs += session.subagent_runs;
        self.teammate_runs += session.teammate_runs;
        self.turn_ms = self.turn_ms.saturating_add(session.turn_ms);
        self.longest_turn_ms = self.longest_turn_ms.max(session.turn_ms);
        if session.has_main {
            self.sessions += 1;
            self.timed += u64::from(session.turn_ms > 0);
            self.judged += u64::from(session.habits != Habits::NotKnown);
            self.without_habit += u64::from(session.habits == Habits::NoneShown);
        }
    }

    fn told(&self, days: Count) -> SessionWeek {
        SessionWeek {
            sessions: Count::of(self.sessions),
            days,
            typed_messages: Count::of(self.typed_messages),
            main_tool_calls: Count::of(self.main_tool_calls),
            run_tool_calls: Count::of(self.run_tool_calls),
            subagent_runs: Count::of(self.subagent_runs),
            teammate_runs: Count::of(self.teammate_runs),
            turn_ms: Millis::of(self.turn_ms),
            longest_session_turn_ms: Millis::of(self.longest_turn_ms),
            timed_sessions: Count::of(self.timed),
            sessions_judged: Count::of(self.judged),
            sessions_without_habit: Count::of(self.without_habit),
        }
    }
}

fn agents_of(commits: &DayCommits) -> Vec<DayAgent> {
    let counted = NamedAgent::ALL.into_iter().zip(commits.by_agent);
    counted
        .filter(|(_, commits)| *commits > 0)
        .map(|(agent, commits)| DayAgent {
            agent,
            commits: Count::of(commits),
        })
        .collect()
}

/// The greater of two readings of one session tells more of it.
fn fullness(session: &PastSession) -> (bool, u64, u64) {
    let tool_calls = session.main_tool_calls + session.run_tool_calls;
    (session.has_main, session.turn_ms, tool_calls)
}

fn count(items: usize) -> u64 {
    u64::try_from(items).unwrap_or(u64::MAX)
}

fn seconds(ms: u64) -> i64 {
    i64::try_from(ms / 1000).unwrap_or(i64::MAX)
}

fn earlier(one: Option<u64>, other: Option<u64>) -> Option<u64> {
    one.into_iter().chain(other).min()
}
