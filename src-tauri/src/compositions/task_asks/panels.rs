//! The conversations that panels opened since Atlas began, so that one can be gone on with after its agent ended.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use agent_accounts::Account;
use agent_talk::{KeptSession, TurnLimit};
use confined_files::StoredError;
use started_work::kept_words;
use terminal_host::FileState;
use uuid::Uuid;

use super::kept_talks::{self, KeptTalk};
use super::operations::TalkOpened;
use super::program_of_talk::ProgramOfTalk;
use crate::vault::FoldersInUse;

/// Beside those whose words are still held. The oldest of the others is forgotten first: it is found again by its
/// line, under the id of the conversation and no other.
const MOST_REMEMBERED: usize = 64;
const MOST_OPENINGS_OF_ONE: usize = 256;

#[derive(Default)]
pub(crate) struct Panels {
    talks: Mutex<VecDeque<Arc<PanelTalk>>>,
}

/// One conversation of a panel, in one agent after another.
pub(crate) struct PanelTalk {
    pub(crate) folder: PathBuf,
    pub(crate) run: RunKind,
    pub(crate) program: ProgramOfTalk,
    /// The name of Atlas's server. The agent that goes on finds the same tools by it.
    pub(crate) atlas_server: String,
    lines: Lines,
    now: Mutex<Now>,
    /// One write after another.
    writes: Mutex<()>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum RunKind {
    InTheFolder,
    OnAFix(String),
    /// No panel shows it, nothing of it is kept, and it ends soon after its answer.
    OnNoList,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LineStands {
    /// Or none is due.
    AsItShould,
    /// So the conversation is not found again after Atlas was closed.
    CouldNotBeWritten,
}

/// What its program has that another agent could go on with.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Holds {
    /// No turn of it was heard of.
    Nothing,
    WhatWasSaid,
}

struct Now {
    opened: Vec<(Uuid, TalkOpened)>,
    /// The conversations that went on in this panel before, which was opened under their ids.
    before: Vec<Uuid>,
    terminal: Option<String>,
    /// Whether the agent of `terminal` said which conversation it is in. It may leave that one for another.
    is_named: bool,
    awaits_words: bool,
    holds: Holds,
    /// Its agent was started with no message, and nobody was heard to give it one since.
    awaits_message: bool,
    limit_of_talk: TurnLimit,
    limit_of_message: TurnLimit,
    is_written: IsWritten,
    stands: LineStands,
    /// As the agent that runs was opened.
    in_use: Option<FoldersInUse>,
    /// The file of its session when what is held was last the same.
    file: Option<FileState>,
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
        talks.iter().find(|talk| talk.id() == id).map(Arc::clone)
    }

    /// The one that goes on in `terminal`, for a panel that opened it under `id`: it may have another since.
    pub(crate) fn shown_in(&self, terminal: &str, id: Uuid) -> Option<Arc<PanelTalk>> {
        let talks = locked(&self.talks);
        let is_it = |talk: &&Arc<PanelTalk>| {
            let now = locked(&talk.now);
            now.terminal.as_deref() == Some(terminal)
                && (now.line.id == id || now.before.contains(&id))
        };
        talks.iter().find(is_it).map(Arc::clone)
    }

    pub(crate) fn all(&self) -> Vec<Arc<PanelTalk>> {
        locked(&self.talks).iter().map(Arc::clone).collect()
    }

    pub(crate) fn forget_fix(&self, fix: &str) {
        locked(&self.talks).retain(|talk| !matches!(&talk.run, RunKind::OnAFix(of) if of == fix));
    }

    pub(crate) fn remember(
        &self,
        talk: &Arc<PanelTalk>,
        is_held: impl Fn(&str) -> bool,
    ) -> Arc<PanelTalk> {
        let mut talks = locked(&self.talks);
        let is_it = |one: &&Arc<PanelTalk>| Arc::ptr_eq(one, talk) || one.id() == talk.id();
        if let Some(known) = talks.iter().find(is_it) {
            return Arc::clone(known);
        }
        if talks.len() >= MOST_REMEMBERED {
            let can_go = |one: &Arc<PanelTalk>| !one.terminal().is_some_and(|of| is_held(&of));
            if let Some(oldest) = talks.iter().position(can_go) {
                talks.remove(oldest);
            }
        }
        talks.push_back(Arc::clone(talk));
        Arc::clone(talk)
    }

    /// Remembers it from its first opening that stands.
    pub(crate) fn opened(
        &self,
        talk: &Arc<PanelTalk>,
        opening: Uuid,
        told: TalkOpened,
        is_held: impl Fn(&str) -> bool,
    ) {
        {
            let opened = &mut locked(&talk.now).opened;
            if opened.len() == MOST_OPENINGS_OF_ONE {
                opened.remove(0);
            }
            opened.push((opening, told));
        }
        self.remember(talk, is_held);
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
            folder,
            run,
            program: line.program,
            atlas_server: line.atlas_server.clone(),
            lines,
            now: Mutex::new(Now {
                opened: Vec::new(),
                before: Vec::new(),
                terminal: None,
                is_named: false,
                awaits_words: false,
                holds: Holds::WhatWasSaid,
                awaits_message: false,
                limit_of_talk: TurnLimit::Follows,
                limit_of_message: TurnLimit::Follows,
                is_written,
                stands: LineStands::AsItShould,
                in_use: None,
                file: None,
                line,
            }),
            writes: Mutex::default(),
        }
    }

    /// That of its first opening, which names its line and its undo. After it was cleared another begins.
    pub(crate) fn id(&self) -> Uuid {
        locked(&self.now).line.id
    }

    pub(crate) fn is_held_to(&self, limit: TurnLimit) {
        locked(&self.now).limit_of_talk = limit;
    }

    /// One that comes while a turn runs loosens nothing for it.
    pub(crate) fn takes_message(&self, limit: TurnLimit, is_at_rest: bool) {
        let mut now = locked(&self.now);
        now.awaits_message = false;
        now.limit_of_message = if is_at_rest {
            limit
        } else {
            limit.max(now.limit_of_message)
        };
    }

    /// An agent is about to be started for it, `with` this message.
    pub(crate) fn opens(&self, with: Option<&str>) {
        let mut now = locked(&self.now);
        now.awaits_message = with.is_none();
        if now.line.session().is_some() {
            return;
        }
        now.line.words = with.map_or_default(kept_words);
        now.awaits_words = with.is_none();
        now.holds = Holds::Nothing;
    }

    /// On the account that a conversation which begins now is on.
    pub(crate) fn begins_anew(&self, account: Option<Account>) {
        let line = &mut locked(&self.now).line;
        line.account = account;
        line.plans = None;
    }

    pub(crate) fn is_blank(&self) -> bool {
        let now = locked(&self.now);
        now.holds == Holds::Nothing && now.line.session().is_none()
    }

    pub(crate) fn awaits_message(&self) -> bool {
        locked(&self.now).awaits_message
    }

    /// A turn began in the terminal, whoever began it.
    pub(crate) fn works(&self, terminal: &str) {
        let mut now = locked(&self.now);
        if now.terminal.as_deref() == Some(terminal) {
            now.awaits_message = false;
            now.holds = Holds::WhatWasSaid;
        }
    }

    /// Nothing is heard of the agent in the terminal, so nobody knows what is said there.
    pub(crate) fn tells_nothing(&self, terminal: &str) {
        let mut now = locked(&self.now);
        if now.terminal.as_deref() == Some(terminal) {
            now.holds = Holds::WhatWasSaid;
        }
    }

    /// What the turn that runs may do at most.
    pub(crate) fn limit(&self) -> TurnLimit {
        let now = locked(&self.now);
        now.limit_of_talk.max(now.limit_of_message)
    }

    pub(crate) fn line_stands(&self) -> LineStands {
        locked(&self.now).stands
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

    /// An agent is about to be started for it in these folders.
    pub(crate) fn works_in(&self, in_use: FoldersInUse) {
        locked(&self.now).in_use = Some(in_use);
    }

    /// Whether the person took one of its folders off the list since its agent was opened.
    pub(crate) fn has_lost_its_folder(&self) -> bool {
        let in_use = locked(&self.now).in_use.clone();
        in_use.is_some_and(|folders| folders.one_left_the_list())
    }

    pub(crate) fn terminal(&self) -> Option<String> {
        locked(&self.now).terminal.clone()
    }

    pub(crate) fn line(&self) -> KeptTalk {
        locked(&self.now).line.clone()
    }

    pub(crate) fn follows_its_account(&self, now: Account) {
        locked(&self.now).line.follows_its_account(now);
    }

    /// `None` where nothing was said that another agent could go on with.
    pub(crate) fn session(&self) -> Option<KeptSession> {
        locked(&self.now).line.session()
    }

    /// What is held of it is what its file says in this state.
    pub(crate) fn is_as_its_file(&self, file: Option<FileState>) {
        locked(&self.now).file = file;
    }

    /// Whether its session went on somewhere else since. Not where nobody knows how its file was.
    pub(crate) fn went_on_since(&self, file: Option<FileState>) -> bool {
        let before = locked(&self.now).file;
        before.is_some() && file.is_some() && before != file
    }

    pub(crate) fn is_in(&self, terminal: &str) -> bool {
        locked(&self.now).terminal.as_deref() == Some(terminal)
    }

    /// Says in which terminal it was before.
    pub(crate) fn moves_to(&self, terminal: Option<String>) -> Option<String> {
        let mut now = locked(&self.now);
        now.is_named = false;
        std::mem::replace(&mut now.terminal, terminal)
    }

    /// An agent before may still be heard of, and says nothing of the one that goes on. One that was cleared, or
    /// left for another in the terminal, stays as its line has it, and what is said from here on is another.
    pub(crate) fn goes_on_as(&self, terminal: &str, session: Option<&KeptSession>) {
        {
            let mut now = locked(&self.now);
            if now.terminal.as_deref() != Some(terminal) {
                return;
            }
            let before = now.line.session().map(|before| before.name);
            let is_left = before.is_some() && before.as_ref() != session.map(|one| &one.name);
            if is_left && now.is_named {
                let next = now.line.next();
                let left = std::mem::replace(&mut now.line, next);
                now.before.push(left.id);
                now.is_written = IsWritten::No;
                now.awaits_words = true;
                now.holds = Holds::Nothing;
                now.file = None;
            }
            now.is_named = true;
            let Some(session) = session else {
                return;
            };
            now.line.goes_on_as(session);
        }
        self.write_line();
    }

    /// The words of the person, of which the first of a conversation begin its line.
    pub(crate) fn says(&self, terminal: &str, text: &str) {
        {
            let mut now = locked(&self.now);
            if !now.awaits_words || now.terminal.as_deref() != Some(terminal) {
                return;
            }
            now.awaits_words = false;
            now.line.words = kept_words(text);
        }
        self.write_line();
    }

    pub(crate) fn runs_in(&self, terminal: &str, plans: bool) {
        {
            let mut now = locked(&self.now);
            if now.terminal.as_deref() != Some(terminal) || now.line.plans == Some(plans) {
                return;
            }
            now.line.plans = Some(plans);
        }
        self.write_line();
    }

    pub(crate) fn rests(&self) {
        locked(&self.now).line.rests();
        self.write_line();
    }

    /// One that nobody could go on with has no line. A conversation goes on also where its line cannot be written.
    fn write_line(&self) {
        let _one_at_a_time = locked(&self.writes);
        let (line, is_written) = {
            let now = locked(&self.now);
            (now.line.clone(), now.is_written)
        };
        if line.session().is_none() || self.run == RunKind::OnNoList {
            return;
        }
        let (lines_for, write): (_, WriteLine) = match is_written {
            IsWritten::Yes => (LinesFor::Reading, kept_talks::go_on),
            IsWritten::No => (LinesFor::Writing, kept_talks::begin),
        };
        let stands = match (self.lines)(lines_for).map(|folder| write(&folder, &line)) {
            Some(Ok(())) => LineStands::AsItShould,
            None => LineStands::CouldNotBeWritten,
            Some(Err(why)) => {
                log::warn!("the line of a conversation could not be written: {why}");
                LineStands::CouldNotBeWritten
            }
        };
        let mut now = locked(&self.now);
        if now.line.id == line.id {
            now.stands = stands;
            if stands == LineStands::AsItShould {
                now.is_written = IsWritten::Yes;
            }
        }
    }
}
