use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap};

use atlas_contract::{Count, Moment, wire};

use crate::answer::{Answer, IconState, Project, Row, Sentence, Standing};

/// A reading that failed this many times in a row is lost.
const LOST_AFTER: u32 = 2;

/// Where a reading of agents comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Source {
    /// Claude Code's own list of its sessions, tasks of Atlas included.
    Sessions,
    /// The chats inside Atlas, which it knows without a reading.
    Chats,
}

/// Names one agent of a source for as long as it runs.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct AgentId(pub String);

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Doing {
    /// It stopped to ask whether it may do something.
    WaitsForLeave,
    /// It stopped with a question.
    WaitsForAnswer,
    Works,
    /// It ended its turn.
    Replied,
    Failed,
}

impl Doing {
    fn waits(self) -> bool {
        matches!(self, Self::WaitsForLeave | Self::WaitsForAnswer)
    }
}

/// One agent, as one reading has it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Agent {
    pub id: AgentId,
    pub project: String,
    /// What it was asked, or its session's name.
    pub title: Option<String>,
    pub doing: Doing,
}

/// The source did not say.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NotRead;

#[derive(Debug)]
struct Seen {
    agent: Agent,
    since: Moment,
}

#[derive(Debug, Default)]
struct Held {
    agents: Vec<Seen>,
    last_read_at: Option<Moment>,
    failures: u32,
}

impl Held {
    fn is_lost(&self) -> bool {
        self.failures >= LOST_AFTER
    }

    fn take(&mut self, agents: Vec<Agent>, now: Moment) {
        let mut before: HashMap<AgentId, (Doing, Moment)> = self
            .agents
            .drain(..)
            .map(|seen| (seen.agent.id, (seen.agent.doing, seen.since)))
            .collect();
        let seen = agents.into_iter().map(|agent| Seen {
            since: match before.remove(&agent.id) {
                Some((doing, since)) if doing == agent.doing => since,
                _ => now,
            },
            agent,
        });
        self.agents = seen.collect();
        self.last_read_at = Some(now);
        self.failures = 0;
    }

    /// How its agents stand. `None` where nothing was ever read, and so no agent is held.
    fn standing(&self) -> Option<Standing> {
        let at = self.last_read_at?;
        Some(if self.is_lost() {
            Standing::LastSeen { at }
        } else {
            Standing::Now
        })
    }
}

/// The last word of each source it was made for.
#[derive(Debug)]
pub struct Tower {
    sources: BTreeMap<Source, Held>,
}

impl Tower {
    /// Nothing is told to wait or to be quiet before each of `sources` was read once.
    pub fn of(sources: impl IntoIterator<Item = Source>) -> Self {
        let held = sources.into_iter().map(|source| (source, Held::default()));
        Self {
            sources: held.collect(),
        }
    }

    /// Takes one whole reading: an agent it does not name has ended.
    pub fn read(&mut self, source: Source, said: Result<Vec<Agent>, NotRead>, now: Moment) {
        let held = self.sources.entry(source).or_default();
        match said {
            Ok(agents) => held.take(agents, now),
            Err(NotRead) => held.failures = held.failures.saturating_add(1),
        }
    }

    pub fn answer(&self) -> Answer {
        let count = |is: fn(Doing) -> bool| {
            let known = self.sources.values().filter(|held| !held.is_lost());
            let agents = known.flat_map(|held| &held.agents);
            Count::of(agents.filter(|seen| is(seen.agent.doing)).count() as u64)
        };
        let waits = count(Doing::waits);
        let works = count(|doing| doing == Doing::Works);
        let failed = count(|doing| doing == Doing::Failed);
        let none = Count::of(0);
        let lost = self.sources.values().filter(|held| held.is_lost());
        // The one lost for longest; one that was never read comes before any other.
        let lost = lost.map(|held| held.last_read_at).min();
        let is_unread = |held: &Held| held.last_read_at.is_none();
        Answer {
            icon: if waits != none {
                IconState::NeedsYou { waits }
            } else if lost.is_some() || failed != none {
                IconState::Trouble
            } else if works != none {
                IconState::Working
            } else {
                IconState::Quiet
            },
            sentence: if waits != none {
                Sentence::Waits { count: waits }
            } else if let Some(last_read_at) = lost {
                Sentence::Lost { last_read_at }
            } else if self.sources.values().any(is_unread) {
                Sentence::NotReadYet
            } else if failed != none {
                Sentence::Failed { count: failed }
            } else if works != none {
                Sentence::Works { count: works }
            } else {
                Sentence::Quiet
            },
            projects: self.projects(),
        }
    }

    fn projects(&self) -> Vec<Project> {
        let mut by_name: BTreeMap<&str, Vec<Row>> = BTreeMap::new();
        for held in self.sources.values() {
            let Some(standing) = held.standing() else {
                continue;
            };
            for Seen { agent, since } in &held.agents {
                by_name.entry(&agent.project).or_default().push(Row {
                    agent: agent.id.0.clone(),
                    title: agent.title.clone(),
                    doing: agent.doing,
                    since_at: *since,
                    standing,
                });
            }
        }
        let mut projects: Vec<Project> = by_name
            .into_iter()
            .map(|(name, mut rows)| {
                rows.sort_by_key(|row| Reverse(row.since_at));
                let (mut waiting, others): (Vec<Row>, Vec<Row>) =
                    rows.into_iter().partition(|row| row.doing.waits());
                waiting.reverse();
                waiting.extend(others);
                Project {
                    name: name.to_string(),
                    rows: waiting,
                }
            })
            .collect();
        projects.sort_by_key(|project| !project.rows.iter().any(|row| row.doing.waits()));
        projects
    }
}
