//! Which agent of a started task asks the person, and which session of the lists that is. The two are
//! matched by the terminal: the list names a session's program, and the system which programs run there.
//! Where two sessions run in one, nothing tells which of them asks, and none is taken for it.

use std::collections::{BTreeMap, BTreeSet};
use std::time::{Duration, Instant};

use tower_watch::Standing;

use crate::app_shell::asks_of_tasks::Request;

/// A list read sooner after an answer may still have the session wait.
const LIST_FOLLOWS_WITHIN: Duration = Duration::from_secs(1);
/// Between looks at whether a newer list was read, which tells nothing where it reads the same.
const LOOKS_AGAIN: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(in crate::app_shell) struct Asking {
    /// The first asked first.
    pub(crate) requests: Vec<Request>,
    /// By its terminal, each session whose agent asks, or asked in this terminal before.
    pub(crate) sessions: BTreeMap<String, String>,
    /// Sessions that got their answer after the lists were read.
    pub(crate) answered: BTreeSet<String>,
}

#[derive(Debug, Default)]
pub(super) struct WhoAsks {
    requests: Vec<Request>,
    terminals: BTreeSet<String>,
    answered: BTreeMap<String, Instant>,
}

impl WhoAsks {
    pub(super) fn hears(&mut self, requests: Vec<Request>) {
        let terminals = requests.iter().map(|one| one.terminal.clone());
        self.terminals.extend(terminals);
        self.requests = requests;
    }

    pub(super) fn was_answered(&mut self, terminal: String, now: Instant) {
        self.answered.insert(terminal, now);
    }

    /// When to ask anew, while an answer is newer than the lists.
    pub(super) fn due_at(&self, now: Instant) -> Option<Instant> {
        (!self.answered.is_empty()).then(|| now + LOOKS_AGAIN)
    }

    pub(super) fn known(
        &mut self,
        standing: &Standing,
        last_look_began: Option<Instant>,
        programs_in: impl Fn(&str) -> Vec<u32>,
    ) -> Asking {
        self.answered
            .retain(|_, at| last_look_began.is_none_or(|began| began < *at + LIST_FOLLOWS_WITHIN));
        let rows = standing.answer.projects.iter().flat_map(|one| &one.rows);
        let listed: Vec<(u32, &str)> = rows
            .filter_map(|row| Some((Standing::process_of(row)?, row.agent.as_str())))
            .collect();
        let mut sessions = BTreeMap::new();
        let requests = &self.requests;
        self.terminals.retain(|terminal| {
            let programs = programs_in(terminal);
            let there = listed
                .iter()
                .filter(|(process, _)| programs.contains(process));
            let there: BTreeSet<&str> = there.map(|(_, agent)| *agent).collect();
            if let (Some(agent), 1) = (there.first(), there.len()) {
                sessions.insert(terminal.clone(), (*agent).to_owned());
            }
            !programs.is_empty() || requests.iter().any(|one| one.terminal == *terminal)
        });
        // Of one that no list names, no list says that it waits.
        self.answered
            .retain(|terminal, _| sessions.contains_key(terminal));
        let answered = self.answered.keys();
        let answered = answered.filter_map(|terminal| sessions.get(terminal).cloned());
        Asking {
            answered: answered.collect(),
            requests: self.requests.clone(),
            sessions,
        }
    }
}

#[cfg(test)]
#[path = "who_asks_tests.rs"]
mod tests;
