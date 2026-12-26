use std::cmp::Reverse;
use std::collections::BTreeMap;

use atlas_contract::{Count, Moment, wire};

use crate::answer::{Answer, Gap, IconState, Kind, Missing, Project, Row, Sentence, Standing};

/// A source that failed this many times in a row is lost.
const LOST_AFTER: u32 = 2;

/// Where a reading of agents comes from. Each is read, fails and is lost by itself.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum Source {
    /// Claude Code's own list of its sessions, tasks of Atlas included. It has one list for each of
    /// its settings folders, named here in any way that tells them apart; the name goes nowhere.
    Sessions { settings: String },
    /// The chats inside Atlas, which it knows without a reading.
    Chats,
}

impl Source {
    fn kind(&self) -> Kind {
        match self {
            Self::Sessions { .. } => Kind::Session,
            Self::Chats => Kind::Chat,
        }
    }
}

/// Names one agent among those of its kind, whichever source lists it, for as long as it runs. It
/// reaches the page, so it is never Claude Code's own session id, which two runs can share besides:
/// a process and its start.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct AgentId(pub String);

/// The key tells two projects of one name apart.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct ProjectId {
    pub name: String,
    pub key: String,
}

/// In the order in which a person has to know of it.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Doing {
    /// It stopped to ask whether it may do something.
    WaitsForLeave,
    /// It stopped with a question.
    WaitsForAnswer,
    /// It runs, and its source did not say what it does in words we know. It may wait.
    Unclear,
    Failed,
    Works,
    /// It ended its turn.
    Replied,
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
    pub project: ProjectId,
    /// What it was asked, or its session's name.
    pub title: Option<String>,
    /// The name of the worktree or folder of its project where it runs.
    pub place: String,
    pub doing: Doing,
    /// It runs in no window or terminal.
    pub is_in_background: bool,
    /// It ran at the reading before, which did not count its project: it may have done this for hours.
    pub is_from_before: bool,
}

/// The source did not say.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NotRead;

#[derive(Debug)]
struct Seen {
    agent: Agent,
    since_at: Option<Moment>,
}

#[derive(Debug, Default)]
struct Held {
    agents: BTreeMap<AgentId, Seen>,
    last_read_at: Option<Moment>,
    failures: u32,
}

impl Held {
    fn missing(&self) -> Option<Missing> {
        let last_read_at = self.last_read_at;
        if self.failures >= LOST_AFTER {
            Some(Missing::Lost { last_read_at })
        } else if last_read_at.is_none() {
            Some(Missing::NotReadYet)
        } else {
            None
        }
    }

    /// An agent named twice in one reading is one agent, in the state a person has to know of most.
    fn take(&mut self, agents: Vec<Agent>, now: Moment) {
        // What changed while the source was lost may have changed at any time of it.
        let is_first_look = self.missing().is_some();
        let before = std::mem::take(&mut self.agents);
        for agent in agents {
            let named = self.agents.get(&agent.id);
            if named.is_some_and(|seen| seen.agent.doing <= agent.doing) {
                continue;
            }
            let same = before.get(&agent.id);
            let same = same.filter(|seen| seen.agent.doing == agent.doing);
            let begins = (!is_first_look && !agent.is_from_before).then_some(now);
            let since_at = same.map_or(begins, |seen| seen.since_at);
            self.agents
                .insert(agent.id.clone(), Seen { agent, since_at });
        }
        self.last_read_at = Some(now);
        self.failures = 0;
    }

    /// How its agents stand. `None` where nothing was ever read, and so no agent is held.
    fn standing(&self) -> Option<Standing> {
        let at = self.last_read_at?;
        Some(match self.missing() {
            Some(_) => Standing::LastSeen { at },
            None => Standing::Now,
        })
    }
}

/// The last word of each source that is asked.
#[derive(Debug, Default)]
pub struct Tower {
    sources: BTreeMap<Source, Held>,
}

impl Tower {
    /// Says which sources are asked from now on. A new one counts as not read yet, and one that is
    /// asked no more goes with its agents. While none is asked, nothing is known.
    pub fn ask(&mut self, sources: impl IntoIterator<Item = Source>) {
        let mut before = std::mem::take(&mut self.sources);
        let asked = sources.into_iter().map(|source| {
            let held = before.remove(&source).unwrap_or_default();
            (source, held)
        });
        self.sources = asked.collect();
    }

    /// Takes one whole reading: an agent it does not name has ended. A late one, of a source that is
    /// asked no more, is dropped.
    ///
    /// The tower cannot tell silence from calm. A source that gave no answer by its deadline has to
    /// be told here as `NotRead`, or its last word is believed for ever.
    pub fn read(&mut self, source: &Source, said: Result<Vec<Agent>, NotRead>, now: Moment) {
        let Some(held) = self.sources.get_mut(source) else {
            return;
        };
        match said {
            Ok(agents) => held.take(agents, now),
            Err(NotRead) => held.failures = held.failures.saturating_add(1),
        }
    }

    pub fn answer(&self) -> Answer {
        let agents = self.agents();
        let known = agents
            .values()
            .filter(|told| told.standing == Standing::Now);
        let doing: Vec<Doing> = known.map(|told| told.seen.agent.doing).collect();
        let count = |is: fn(Doing) -> bool| {
            let agents = doing.iter().filter(|doing| is(**doing)).count();
            (agents > 0).then(|| Count::of(agents as u64))
        };
        let gaps = self.gaps();
        // One that was never read comes before any other.
        let lost = gaps.iter().filter_map(|gap| match gap.missing {
            Missing::Lost { last_read_at } => Some(last_read_at),
            Missing::NotReadYet => None,
        });
        let sentence = if let Some(count) = count(Doing::waits) {
            Sentence::Waits { count }
        } else if let Some(last_read_at) = lost.min() {
            Sentence::Lost { last_read_at }
        } else if let Some(count) = count(|doing| doing == Doing::Unclear) {
            Sentence::Unclear { count }
        } else if self.sources.is_empty() || !gaps.is_empty() {
            Sentence::NotReadYet
        } else if let Some(count) = count(|doing| doing == Doing::Failed) {
            Sentence::Failed { count }
        } else if let Some(count) = count(|doing| doing == Doing::Works) {
            Sentence::Works { count }
        } else {
            Sentence::Quiet
        };
        let icon = match sentence {
            Sentence::Waits { count } => IconState::NeedsYou { waits: count },
            Sentence::Lost { .. } | Sentence::Unclear { .. } | Sentence::Failed { .. } => {
                IconState::Trouble
            }
            // What is known already is shown while the rest is still to come.
            Sentence::NotReadYet if doing.contains(&Doing::Failed) => IconState::Trouble,
            Sentence::NotReadYet if doing.contains(&Doing::Works) => IconState::Working,
            Sentence::NotReadYet => IconState::NotReadYet,
            Sentence::Works { .. } => IconState::Working,
            Sentence::Quiet => IconState::Quiet,
        };
        Answer {
            icon,
            sentence,
            gaps,
            projects: projects(&agents),
        }
    }

    fn gaps(&self) -> Vec<Gap> {
        let sources = self.sources.iter();
        let gaps = sources.filter_map(|(source, held)| {
            Some(Gap {
                kind: source.kind(),
                missing: held.missing()?,
            })
        });
        gaps.collect()
    }

    /// Every agent once, though two settings folders list it: as a source that is not lost has it, and
    /// of two such in the state a person has to know of most.
    fn agents(&self) -> BTreeMap<(Kind, &AgentId), Told<'_>> {
        let mut agents: BTreeMap<(Kind, &AgentId), Told<'_>> = BTreeMap::new();
        for (source, held) in &self.sources {
            let Some(standing) = held.standing() else {
                continue;
            };
            for (id, seen) in &held.agents {
                let told = Told { seen, standing };
                let kept = agents.entry((source.kind(), id)).or_insert(told);
                if told.weight() < kept.weight() {
                    *kept = told;
                }
            }
        }
        agents
    }
}

/// An agent and how far its state can be trusted.
#[derive(Debug, Clone, Copy)]
struct Told<'a> {
    seen: &'a Seen,
    standing: Standing,
}

impl Told<'_> {
    /// The least is believed.
    fn weight(&self) -> (bool, Doing, Option<Moment>) {
        let Seen { agent, since_at } = self.seen;
        (self.standing != Standing::Now, agent.doing, *since_at)
    }
}

fn projects(agents: &BTreeMap<(Kind, &AgentId), Told<'_>>) -> Vec<Project> {
    let mut rows_of: BTreeMap<&ProjectId, Vec<Row>> = BTreeMap::new();
    for ((kind, id), Told { seen, standing }) in agents {
        let Seen { agent, since_at } = seen;
        rows_of.entry(&agent.project).or_default().push(Row {
            kind: *kind,
            agent: id.0.clone(),
            title: agent.title.clone(),
            place: agent.place.clone(),
            doing: agent.doing,
            is_in_background: agent.is_in_background,
            since_at: *since_at,
            standing: *standing,
        });
    }
    let projects = rows_of.into_iter().map(|(project, mut rows)| {
        // Sorting keeps the order of equals, which is that of their ids.
        rows.sort_by_key(|row| Reverse(row.since_at));
        rows.sort_by_key(longest_wait_first);
        Project {
            key: project.key.clone(),
            name: project.name.clone(),
            rows,
        }
    });
    let mut projects: Vec<Project> = projects.collect();
    projects.sort_by_key(|project| project.rows.iter().map(longest_wait_first).min());
    projects
}

/// A wait from before the first look counts as the longest.
fn longest_wait_first(row: &Row) -> (Urgency, Option<Moment>) {
    match urgency(row) {
        Urgency::None => (Urgency::None, None),
        waits => (waits, row.since_at),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Urgency {
    WaitsNow,
    WaitedWhenLastSeen,
    None,
}

fn urgency(row: &Row) -> Urgency {
    match row.standing {
        _ if !row.doing.waits() => Urgency::None,
        Standing::Now => Urgency::WaitsNow,
        Standing::LastSeen { .. } => Urgency::WaitedWhenLastSeen,
    }
}
