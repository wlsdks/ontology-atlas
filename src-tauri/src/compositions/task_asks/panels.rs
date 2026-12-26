//! The conversations that panels opened since Atlas began, so that one can be gone on with after its agent ended.

use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use agent_talk::{SessionName, TurnLimit};
use uuid::Uuid;

use super::operations::TalkOpened;

/// The oldest is forgotten first, and its next message begins a new conversation.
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
    now: Mutex<Now>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum RunKind {
    InTheFolder,
    OnAFix(String),
    WithoutTools,
}

#[derive(Default)]
struct Now {
    opened: Vec<(Uuid, TalkOpened)>,
    terminal: Option<String>,
    session: Option<SessionName>,
    limit: TurnLimit,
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

    /// Remembers it from its first opening that stands.
    pub(crate) fn opened(&self, talk: &Arc<PanelTalk>, opening: Uuid, told: TalkOpened) {
        let is_first = {
            let opened = &mut locked(&talk.now).opened;
            let is_first = opened.is_empty();
            if opened.len() == MOST_OPENINGS_OF_ONE {
                opened.remove(0);
            }
            opened.push((opening, told));
            is_first
        };
        if is_first {
            let mut talks = locked(&self.talks);
            if talks.len() == MOST_REMEMBERED {
                talks.pop_front();
            }
            talks.push_back(Arc::clone(talk));
        }
    }
}

impl PanelTalk {
    pub(crate) fn new(id: Uuid, folder: PathBuf, run: RunKind, atlas_server: String) -> Self {
        Self {
            id,
            folder,
            run,
            atlas_server,
            now: Mutex::default(),
        }
    }

    pub(crate) fn is_held_to(&self, limit: TurnLimit) {
        locked(&self.now).limit = limit;
    }

    pub(crate) fn terminal(&self) -> Option<String> {
        locked(&self.now).terminal.clone()
    }

    /// `None` where nothing was said that another agent could go on with.
    pub(crate) fn session(&self) -> Option<SessionName> {
        locked(&self.now).session.clone()
    }

    pub(crate) fn is_in(&self, terminal: &str) -> bool {
        locked(&self.now).terminal.as_deref() == Some(terminal)
    }

    /// Says in which terminal it was before.
    pub(crate) fn moves_to(&self, terminal: Option<String>) -> Option<String> {
        std::mem::replace(&mut locked(&self.now).terminal, terminal)
    }

    /// An agent before may still be heard of, and says nothing of the one that goes on.
    pub(crate) fn goes_on_as(&self, terminal: &str, session: Option<&SessionName>) {
        let mut now = locked(&self.now);
        if now.terminal.as_deref() == Some(terminal) {
            now.session = session.cloned();
        }
    }
}
