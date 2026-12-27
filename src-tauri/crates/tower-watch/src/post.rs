use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use atlas_contract::Moment;
use control_tower::{Agent, AgentId, Answer, Doing, NotRead, Source, Tower};
use session_signals::{Asked, Turns};

use crate::projects::Projects;

#[cfg(test)]
mod tests;

/// A wait that stood for less was not the person's to answer: a hook answers one in a third of a
/// second.
const STANDS: Duration = Duration::from_secs(1);
/// Between looks that nothing asked for. One finds what no notice tells of: a folder the person chose,
/// an account they added, a first session where none ever ran. Where no session left a file it only
/// lists a folder or two, and starts no program.
const NOW_AND_THEN: Duration = Duration::from_mins(5);
/// Between looks once sessions were seen to change with no notice of it, and while the list of one
/// settings folder cannot be read: the others go on at their own pace.
const EVERY_MINUTE: Duration = Duration::from_mins(1);
/// One change without a notice may be a notice that was lost.
const UNTOLD_LOOKS: u32 = 2;

/// What the list of one settings folder said.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToldHome {
    pub settings: PathBuf,
    /// `None`: its list could not be read.
    pub sessions: Option<Vec<ToldSession>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToldSession {
    pub process: u32,
    pub started_at_ms: i64,
    pub folder: PathBuf,
    /// `Unclear` where it runs in words we do not know. It may wait.
    pub doing: Doing,
    /// It runs in no window or terminal.
    pub is_in_background: bool,
}

/// Why no list was asked for, so that nothing is known.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotAsked {
    /// Nobody said yet whether the person has the read of the lists on.
    NotToldYet,
    /// The person has it off.
    SwitchedOff,
    /// The person chose no folder in Atlas yet, and only sessions of such folders count.
    NoFolder,
}

/// One look at every list.
#[derive(Debug)]
pub(crate) struct Look {
    pub(crate) homes: Result<Vec<ToldHome>, NotAsked>,
    pub(crate) projects: Projects,
}

impl Look {
    pub(crate) fn of_nothing(why: NotAsked) -> Self {
        Self {
            homes: Err(why),
            projects: Projects::default(),
        }
    }

    /// None unless every list was read.
    pub(crate) fn sessions(&self) -> Option<Vec<(PathBuf, Doing)>> {
        let homes = self.homes.as_ref().ok()?.iter();
        let read: Option<Vec<_>> = homes.map(|home| home.sessions.as_ref()).collect();
        let sessions = read?.into_iter().flatten();
        Some(
            sessions
                .map(|session| (session.folder.clone(), session.doing))
                .collect(),
        )
    }
}

/// The tower, when its next look is due and what was told of each session. It keeps no clock.
#[derive(Debug)]
pub(crate) struct Post {
    tower: Tower,
    /// Those of the last look that asked, or else those to name as lost should none ever succeed.
    sources: Vec<Source>,
    /// The folders that counted at that look.
    counted: Projects,
    /// When that look ended.
    looked_at: Option<Moment>,
    turns: Turns,
    /// No list may be asked for, so no look is due until something else changes than a session.
    rests: bool,
    /// A look that no change asks for. None while no list may be asked for.
    beside: Option<Instant>,
    /// When each session was told of last.
    told: HashMap<u32, Instant>,
    /// The look before this one.
    before: Option<Seen>,
    /// Sessions the last look saw changed that no notice told of. One may still be on its way.
    untold: HashSet<u32>,
    untold_looks: u32,
}

/// What a look saw each session do, by its process and when that began.
#[derive(Debug)]
struct Seen {
    since: Instant,
    does: HashMap<(u32, i64), Doing>,
}

impl Post {
    /// `settings` are the folders to name as lost should no look ever succeed.
    pub(crate) fn new(settings: &[PathBuf], now: Instant) -> Self {
        let sources: Vec<Source> = settings.iter().map(|folder| source_of(folder)).collect();
        let mut tower = Tower::default();
        tower.ask(sources.iter().cloned());
        Self {
            tower,
            sources,
            counted: Projects::default(),
            looked_at: None,
            turns: Turns::from(now),
            rests: false,
            beside: None,
            told: HashMap::new(),
            before: None,
            untold: HashSet::new(),
            untold_looks: 0,
        }
    }

    pub(crate) fn due_at(&self) -> Option<Instant> {
        if self.rests {
            return None;
        }
        [self.turns.due_at(), self.beside]
            .into_iter()
            .flatten()
            .min()
    }

    pub(crate) fn answer(&self) -> Answer {
        self.tower.answer()
    }

    /// The session of this process changed at `at`.
    pub(crate) fn session_changed(&mut self, process: u32, at: Instant) {
        self.untold.remove(&process);
        self.told.insert(process, at);
        // Notices come after all.
        self.untold_looks = 0;
        self.turns.changed(at);
    }

    /// Something changed at `at`, and it is not known what.
    pub(crate) fn anything_changed(&mut self, at: Instant) {
        self.untold.clear();
        self.before = None;
        if std::mem::take(&mut self.rests) {
            // Nothing was asked for, so there is nothing to keep apart from.
            self.turns = Turns::from(at);
        } else {
            self.turns.changed(at);
        }
    }

    /// The person asked for a look: it waits for no rest that failed ones left.
    pub(crate) fn pressed(&mut self, at: Instant) {
        self.anything_changed(at);
        self.beside = Some(at);
    }

    /// The person switched the lists off: a look is due now, which asks for none and lets go of all
    /// that is held.
    pub(crate) fn switched_off(&mut self, at: Instant) {
        self.beside = Some(at);
    }

    pub(crate) fn begins(&mut self, now: Instant) {
        self.turns.begins(now);
    }

    /// No look was to be had.
    pub(crate) fn failed(&mut self, at: Moment, now: Instant) {
        self.tower.ask(self.sources.iter().cloned());
        for source in &self.sources {
            self.tower.read(source, Err(NotRead), at);
        }
        self.turns.ended(Asked::Failed, now);
        self.beside = None;
    }

    /// Takes a look that began at `began` and ends now. With none asked for, nothing is known,
    /// and nothing said before is kept.
    pub(crate) fn looked(&mut self, look: &Look, at: Moment, began: Instant, now: Instant) {
        let Ok(homes) = &look.homes else {
            self.tower.ask([]);
            self.counted = Projects::default();
            self.looked_at = None;
            self.before = None;
            self.told.clear();
            self.untold.clear();
            self.beside = None;
            self.turns.ended(Asked::NoneRuns, now);
            self.rests = true;
            return;
        };
        self.count_untold(homes, began);
        self.sources = homes.iter().map(|home| source_of(&home.settings)).collect();
        self.tower.ask(self.sources.iter().cloned());
        let how = how_it_went(homes);
        for home in homes {
            let source = source_of(&home.settings);
            let sessions = home.sessions.as_ref();
            let agents = sessions.map(|sessions| self.agents(sessions, &look.projects, began));
            self.tower.read(&source, agents.ok_or(NotRead), at);
        }
        self.counted = look.projects.clone();
        self.looked_at = Some(at);
        self.turns.ended(how, now);
        let some_failed = homes.iter().any(|home| home.sessions.is_none());
        let every = if some_failed || self.untold_looks >= UNTOLD_LOOKS {
            EVERY_MINUTE
        } else {
            NOW_AND_THEN
        };
        self.beside = Some(now + every);
    }

    /// Whether Claude Code still tells of its changes is seen only here: a look finds a session in
    /// another state, and no notice of it came, not even until the look after.
    fn count_untold(&mut self, homes: &[ToldHome], began: Instant) {
        if !std::mem::take(&mut self.untold).is_empty() {
            self.untold_looks = self.untold_looks.saturating_add(1);
        }
        let sessions = || homes.iter().flat_map(|home| home.sessions.iter().flatten());
        let does: HashMap<_, _> = sessions()
            .map(|session| ((session.process, session.started_at_ms), session.doing))
            .collect();
        // A list that failed says nothing of its sessions, so the next look has nothing to compare.
        let is_whole = homes.iter().all(|home| home.sessions.is_some());
        if let Some(before) = &self.before {
            let changed = does
                .iter()
                .filter(|(id, doing)| before.does.get(id) != Some(doing));
            let was_told = |process: &u32| {
                self.told
                    .get(process)
                    .is_some_and(|told| *told >= before.since)
            };
            self.untold = changed
                .map(|((process, _), _)| *process)
                .filter(|process| !was_told(process))
                .collect();
        }
        let runs: HashSet<u32> = does.keys().map(|(process, _)| *process).collect();
        self.told
            .retain(|process, told| runs.contains(process) || *told >= began);
        self.before = is_whole.then_some(Seen { since: began, does });
    }

    /// A task runs in a folder made for it, which no look before could count.
    fn began_since(&self, session: &ToldSession) -> bool {
        self.looked_at
            .is_some_and(|last| session.started_at_ms > last.epoch_ms())
    }

    fn agents(&self, sessions: &[ToldSession], projects: &Projects, began: Instant) -> Vec<Agent> {
        let is_settled = |process: &u32| {
            let told = self.told.get(process);
            told.is_none_or(|told| *told + STANDS <= began)
        };
        let agents = sessions.iter().filter_map(|session| {
            let doing = match session.doing {
                // `Turns` keeps a change that had not settled, so the next look asks about it again.
                Doing::WaitsForLeave | Doing::WaitsForAnswer if !is_settled(&session.process) => {
                    Doing::Works
                }
                doing => doing,
            };
            let (project, place) = projects.place_of(&session.folder)?;
            Some(Agent {
                id: id_of(session),
                project: project.clone(),
                title: None,
                place,
                doing,
                is_in_background: session.is_in_background,
                is_from_before: self.counted.holding(&session.folder).is_none()
                    && !self.began_since(session),
            })
        });
        agents.collect()
    }
}

fn id_of(session: &ToldSession) -> AgentId {
    AgentId(format!("{}-{}", session.process, session.started_at_ms))
}

/// The process of the session that [`id_of`] named so, and when it started.
pub(crate) fn run_of(id: &str) -> Option<(u32, i64)> {
    let (process, started_at_ms) = id.split_once('-')?;
    Some((process.parse().ok()?, started_at_ms.parse().ok()?))
}

fn source_of(settings: &Path) -> Source {
    Source::Sessions {
        settings: settings.to_string_lossy().into_owned(),
    }
}

fn how_it_went(homes: &[ToldHome]) -> Asked {
    let mut read = homes.iter().filter_map(|home| home.sessions.as_ref());
    if read.clone().any(|sessions| !sessions.is_empty()) {
        Asked::SomeRun
    } else if read.next().is_some() || homes.is_empty() {
        Asked::NoneRuns
    } else {
        Asked::Failed
    }
}
