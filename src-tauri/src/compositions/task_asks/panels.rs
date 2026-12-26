//! The conversations that panels opened since Atlas began, so that one can be gone on with after its agent ended.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use agent_talk::{KeptSession, TurnLimit};
use confined_files::StoredError;
use uuid::Uuid;

use super::kept_talks::{self, KeptTalk};
use super::operations::TalkOpened;

/// The oldest is forgotten first. It is found again by its line.
const MOST_REMEMBERED: usize = 64;
const MOST_OPENINGS_OF_ONE: usize = 256;

#[derive(Default)]
pub(crate) struct Panels {
    talks: Mutex<VecDeque<Arc<PanelTalk>>>,
}

/// One conversation of a panel, in one agent after another.
pub(crate) struct PanelTalk {
    /// That of its first opening.
    pub(crate) id: Uuid,
    pub(crate) folder: PathBuf,
    pub(crate) run: RunKind,
    /// The name of Atlas's server. The agent that goes on finds the same tools by it.
    pub(crate) atlas_server: String,
    lines: Lines,
    now: Mutex<Now>,
    /// One write after another.
    writes: Mutex<IsWritten>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum RunKind {
    InTheFolder,
    OnAFix(String),
    WithoutTools,
}

type WriteLine = fn(&Path, &KeptTalk) -> Result<(), StoredError>;
/// The folder in which the line of the conversation stands.
pub(crate) type Lines = Box<dyn Fn(LinesFor) -> Option<PathBuf> + Send + Sync>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LinesFor {
    Reading,
    /// It is made where it is not there.
    Writing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum IsWritten {
    No,
    Yes,
}

struct Now {
    opened: Vec<(Uuid, TalkOpened)>,
    terminal: Option<String>,
    /// After it was cleared the line still leads to what was said before.
    can_go_on: bool,
    limit: TurnLimit,
    line: KeptTalk,
}

fn locked<T>(one: &Mutex<T>) -> MutexGuard<'_, T> {
    one.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Panels {
    /// The conversation that this opening is of, and what it was told.
    pub(crate) fn find(&self, opening: Uuid) -> Option<(Arc<PanelTalk>, TalkOpened)> {
        let talks = locked(&self.talks);
        talks.iter().find_map(|talk| {
            let now = locked(&talk.now);
            let mut opened = now.opened.iter();
            let (_, told) = opened.find(|(id, _)| *id == opening)?;
            Some((Arc::clone(talk), told.clone()))
        })
    }

    /// By its own id, also where nobody opened it since Atlas began.
    pub(crate) fn of(&self, id: Uuid) -> Option<Arc<PanelTalk>> {
        let talks = locked(&self.talks);
        talks.iter().find(|talk| talk.id == id).map(Arc::clone)
    }

    pub(crate) fn all(&self) -> Vec<Arc<PanelTalk>> {
        locked(&self.talks).iter().map(Arc::clone).collect()
    }

    pub(crate) fn forget_fix(&self, fix: &str) {
        locked(&self.talks).retain(|talk| !matches!(&talk.run, RunKind::OnAFix(of) if of == fix));
    }

    pub(crate) fn remember(&self, talk: &Arc<PanelTalk>) -> Arc<PanelTalk> {
        let mut talks = locked(&self.talks);
        if let Some(known) = talks.iter().find(|one| one.id == talk.id) {
            return Arc::clone(known);
        }
        if talks.len() == MOST_REMEMBERED {
            talks.pop_front();
        }
        talks.push_back(Arc::clone(talk));
        Arc::clone(talk)
    }

    /// Remembers it from its first opening that stands.
    pub(crate) fn opened(&self, talk: &Arc<PanelTalk>, opening: Uuid, told: TalkOpened) {
        {
            let opened = &mut locked(&talk.now).opened;
            if opened.len() == MOST_OPENINGS_OF_ONE {
                opened.remove(0);
            }
            opened.push((opening, told));
        }
        self.remember(talk);
    }
}

impl PanelTalk {
    pub(crate) fn new(folder: PathBuf, run: RunKind, line: KeptTalk, lines: Lines) -> Self {
        Self::of(folder, run, line, lines, IsWritten::No)
    }

    pub(crate) fn kept(folder: PathBuf, run: RunKind, line: KeptTalk, lines: Lines) -> Self {
        Self::of(folder, run, line, lines, IsWritten::Yes)
    }

    fn of(
        folder: PathBuf,
        run: RunKind,
        line: KeptTalk,
        lines: Lines,
        is_written: IsWritten,
    ) -> Self {
        Self {
            id: line.id,
            folder,
            run,
            atlas_server: line.atlas_server.clone(),
            lines,
            now: Mutex::new(Now {
                opened: Vec::new(),
                terminal: None,
                can_go_on: line.session().is_some(),
                limit: TurnLimit::Follows,
                line,
            }),
            writes: Mutex::new(is_written),
        }
    }

    pub(crate) fn is_held_to(&self, limit: TurnLimit) {
        locked(&self.now).limit = limit;
    }

    /// Whether it asks before each write from here on, whatever the settings say later.
    pub(crate) fn keeps_asking(&self, keeps_asking: bool) {
        let is_news = {
            let line = &mut locked(&self.now).line;
            std::mem::replace(&mut line.keeps_asking, keeps_asking) != keeps_asking
        };
        if is_news {
            self.write_line();
        }
    }

    pub(crate) fn terminal(&self) -> Option<String> {
        locked(&self.now).terminal.clone()
    }

    pub(crate) fn line(&self) -> KeptTalk {
        locked(&self.now).line.clone()
    }

    /// `None` where nothing was said that another agent could go on with.
    pub(crate) fn session(&self) -> Option<KeptSession> {
        let now = locked(&self.now);
        now.can_go_on.then(|| now.line.session()).flatten()
    }

    pub(crate) fn is_in(&self, terminal: &str) -> bool {
        locked(&self.now).terminal.as_deref() == Some(terminal)
    }

    /// Says in which terminal it was before.
    pub(crate) fn moves_to(&self, terminal: Option<String>) -> Option<String> {
        std::mem::replace(&mut locked(&self.now).terminal, terminal)
    }

    /// An agent before may still be heard of, and says nothing of the one that goes on.
    pub(crate) fn goes_on_as(&self, terminal: &str, session: Option<&KeptSession>) {
        {
            let mut now = locked(&self.now);
            if now.terminal.as_deref() != Some(terminal) {
                return;
            }
            now.can_go_on = session.is_some();
            let Some(session) = session else {
                return;
            };
            now.line.goes_on_as(session);
        }
        self.write_line();
    }

    pub(crate) fn rests(&self) {
        locked(&self.now).line.rests();
        self.write_line();
    }

    /// One that nobody could go on with has no line. A conversation goes on also where its line cannot be written.
    fn write_line(&self) {
        let mut writes = locked(&self.writes);
        let line = self.line();
        if line.session().is_none() || self.run == RunKind::WithoutTools {
            return;
        }
        let (lines_for, write): (_, WriteLine) = match *writes {
            IsWritten::Yes => (LinesFor::Reading, kept_talks::go_on),
            IsWritten::No => (LinesFor::Writing, kept_talks::begin),
        };
        let Some(folder) = (self.lines)(lines_for) else {
            return;
        };
        let written = write(&folder, &line);
        match written {
            Ok(()) => *writes = IsWritten::Yes,
            Err(why) => log::warn!("the line of a conversation could not be written: {why}"),
        }
    }
}
