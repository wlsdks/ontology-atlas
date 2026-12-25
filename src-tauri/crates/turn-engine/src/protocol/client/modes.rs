//! Which mode each conversation is known to be in. A program that is not known to be in a mode that
//! asks counts as one that may write unasked.

use std::collections::HashMap;

use super::ModeMove;
use crate::protocol::wire::{
    ConfigCategory, ConfigOption, ConfigOptions, ModeChoice, ModeId, Opened, SessionId,
    SessionUpdate,
};

/// What only the adapter of a program knows of its modes.
#[derive(Debug, Clone, Copy)]
pub struct ModeHabits {
    pub news: ModeNews,
    /// Whether the program asks before every write in this mode, judged on the list it offered: a
    /// mode that is not on it, or that nobody has checked, may not.
    pub asks: fn(offered: &[ModeChoice], mode: &ModeId) -> bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModeNews {
    /// It tells each change before it answers the call for it, so its answer alone confirms none.
    BeforeTheAnswer,
    /// It may tell nothing of a change Atlas asked for.
    MaybeNone,
}

#[derive(Debug)]
pub(super) struct ModesTold {
    habits: ModeHabits,
    /// The words told so far, so that a call sees which came during it.
    words: u64,
    sessions: HashMap<SessionId, Session>,
}

#[derive(Debug, Default)]
struct Session {
    offered: Vec<ModeChoice>,
    known: Option<Known>,
}

#[derive(Debug)]
struct Known {
    mode: ModeId,
    word: u64,
}

/// A mode Atlas asked for, and how things stood then.
#[derive(Debug)]
pub(super) struct WantedMode {
    session_id: SessionId,
    mode: ModeId,
    since: u64,
    was_in_it: bool,
}

impl ModesTold {
    pub(super) fn new(habits: ModeHabits) -> Self {
        Self {
            habits,
            words: 0,
            sessions: HashMap::new(),
        }
    }

    pub(super) const fn words(&self) -> u64 {
        self.words
    }

    pub(super) fn of(&self, session: &SessionId) -> Option<&ModeId> {
        let known = self.sessions.get(session)?.known.as_ref()?;
        Some(&known.mode)
    }

    pub(super) fn hear(&mut self, session: &SessionId, update: &SessionUpdate) {
        match update {
            SessionUpdate::CurrentModeUpdate(moved) => {
                if let Some(mode) = moved.current_mode_id.as_ref().and_then(named) {
                    self.note(session, mode);
                }
            }
            SessionUpdate::ConfigOptionUpdate(told) => self.hear_options(session, told),
            _ => {}
        }
    }

    /// The program's settings, whole. Some tell a move to another mode only here.
    pub(super) fn hear_options(&mut self, session: &SessionId, told: &ConfigOptions) {
        let stated = modes_among(told.config_options.iter().flatten()).collect();
        if let Some(mode) = self.least_asking(self.offered(session), stated) {
            self.note(session, mode);
        }
    }

    /// The answer that opened a conversation, with a mode told while it opened counted in.
    pub(super) fn opened(
        &mut self,
        session: &SessionId,
        opened: &Opened,
        since: u64,
    ) -> Option<ModeId> {
        let modes = opened.modes.as_ref();
        let offered = modes.and_then(|modes| modes.available_modes.clone());
        let offered = offered.unwrap_or_default();
        let current = modes.and_then(|modes| modes.current_mode_id.clone());
        let among = modes_among(opened.config_options.iter().flatten());
        let meanwhile = self.word_since(session, since).cloned();
        let stated = current.into_iter().chain(among).chain(meanwhile).collect();
        let mode = self.least_asking(&offered, stated);
        self.sessions.entry(session.clone()).or_default().offered = offered;
        if let Some(mode) = mode.clone() {
            self.note(session, mode);
        }
        mode
    }

    pub(super) fn before(&self, session: &SessionId, mode: &ModeId) -> WantedMode {
        WantedMode {
            session_id: session.clone(),
            mode: mode.clone(),
            since: self.words,
            was_in_it: self.of(session) == Some(mode),
        }
    }

    pub(super) fn is_in(&self, wanted: &WantedMode) -> bool {
        self.of(&wanted.session_id) == Some(&wanted.mode)
    }

    /// The program answered that it changed.
    pub(super) fn moved(&mut self, wanted: WantedMode) -> ModeMove {
        let told = self.word_since(&wanted.session_id, wanted.since).is_some();
        if told || wanted.was_in_it {
            return if self.is_in(&wanted) {
                ModeMove::Known
            } else {
                ModeMove::NotKnown
            };
        }
        match self.habits.news {
            ModeNews::BeforeTheAnswer => ModeMove::NotKnown,
            ModeNews::MaybeNone => {
                self.note(&wanted.session_id, wanted.mode);
                ModeMove::Known
            }
        }
    }

    fn offered(&self, session: &SessionId) -> &[ModeChoice] {
        self.sessions
            .get(session)
            .map_or(&[], |session| &session.offered)
    }

    fn word_since(&self, session: &SessionId, since: u64) -> Option<&ModeId> {
        let known = self.sessions.get(session)?.known.as_ref()?;
        (known.word > since).then_some(&known.mode)
    }

    /// Of a mode stated more than once, one that may not ask counts first.
    fn least_asking(&self, offered: &[ModeChoice], stated: Vec<ModeId>) -> Option<ModeId> {
        let may_not_ask = |mode: &ModeId| !(self.habits.asks)(offered, mode);
        let first = stated.iter().position(may_not_ask).unwrap_or(0);
        stated.into_iter().nth(first)
    }

    fn note(&mut self, session: &SessionId, mode: ModeId) {
        self.words += 1;
        let word = self.words;
        let session = self.sessions.entry(session.clone()).or_default();
        session.known = Some(Known { mode, word });
    }
}

/// The modes the program's own settings say it is in.
fn modes_among<'a>(
    options: impl Iterator<Item = &'a ConfigOption>,
) -> impl Iterator<Item = ModeId> {
    let of_mode = options.filter(|option| {
        option.category == Some(ConfigCategory::Mode) || option.id.as_str() == "mode"
    });
    of_mode.filter_map(|option| named(&ModeId::new(option.current_value.as_ref()?.as_str())))
}

fn named(mode: &ModeId) -> Option<ModeId> {
    let name = mode.as_str().trim();
    (!name.is_empty()).then(|| ModeId::new(name))
}
