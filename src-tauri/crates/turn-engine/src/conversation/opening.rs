//! How a conversation opens on a program that just started: which one, with which model, and in which
//! mode. Nothing is sent before the mode is known.

use atlas_contract::Moment;
use std::cmp::Reverse;
use std::time::Instant;

use turn_judge::Asking;

use super::choices::{Offers, listed_modes};
use super::effect::{Effect, EndBecause, LogNote, Memory, Remembered};
use super::ended_early::{EndedRequest, marked};
use super::history::{History, Loading, Screen};
use super::modes::{Chat, ModesBefore, is_known};
use super::remark::{HolderRemark, Remark};
use super::rows::{RowBody, RowChange};
use super::trouble::Trouble;
use super::view::{Change, Past, PastConversation, Phase};
use super::{Conversation, Waiting};
use crate::protocol::client::{CallFailure, OpenedSession, Opening, Reply};
use agent_programs::OpensIn;
use agent_protocol::{ClientInfo, ModeId, ModelId, SessionId, SessionRow};

/// What a conversation opens with.
#[derive(Debug, Clone)]
pub struct Beginning {
    pub client_info: ClientInfo,
    pub opening: Opening,
    pub resume: Resume,
    pub asking: Asking,
    pub modes_before: ModesBefore,
    /// Set where the program offers it.
    pub kept_model: Option<ModelId>,
    /// The mode in which Atlas's own work runs its commands in the program's sandbox.
    pub work_mode: Option<ModeId>,
    /// Of every conversation this may open.
    pub remembered: Vec<Remembered>,
    /// What its holder has to say of the program as it opens.
    pub remarks: Vec<HolderRemark>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Resume {
    New,
    /// This one, or a new one where the program cannot load it.
    Session(SessionId),
    /// `first` where the program lists it, else the newest it lists, else a new one.
    Latest {
        first: Option<SessionId>,
        /// Conversations of work that stands apart, which are nobody's newest.
        apart: Vec<SessionId>,
    },
}

/// A program runs already.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AlreadyRuns;

#[derive(Debug)]
pub(super) struct Start {
    pub(super) beginning: Beginning,
    pub(super) stage: Stage,
    pub(super) chat: Chat,
    pub(super) work_mode: WorkMode,
}

#[derive(Debug)]
pub(super) enum Stage {
    Greeting,
    Listing,
    Loading(SessionId),
    /// `instead_of` a conversation that could not be loaded.
    Making {
        instead_of: Option<SessionId>,
    },
    SettingModel(ModelId),
    SettingMode(ModeId),
    SettingWorkMode(ModeId),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum WorkMode {
    NotSet,
    Set,
}

impl Conversation {
    /// Speaks to a program that just started. The conversation's own rows stay where they are.
    pub fn open(&mut self, beginning: Beginning, now: Instant) -> Result<(), AlreadyRuns> {
        if !self.has_no_program() {
            return Err(AlreadyRuns);
        }
        self.client.starts_again();
        self.modes.begin(beginning.asking, beginning.modes_before);
        for says in &beginning.remarks {
            self.remark(says.clone());
        }
        self.publish(Change::Phase {
            phase: Phase::Starting,
        });
        let call = self.client.initialize(beginning.client_info.clone(), now);
        self.waiting.push((call, Waiting::Opening));
        self.start = Some(Start {
            beginning,
            stage: Stage::Greeting,
            chat: Chat::New,
            work_mode: WorkMode::NotSet,
        });
        self.settle(now);
        Ok(())
    }

    /// The program is being fetched, which is no silence: every open call gets its whole time again.
    pub fn is_fetching(&mut self, now: Instant) {
        self.client.extend_deadlines(now);
    }

    pub(super) fn opening_answered(&mut self, answer: Result<Reply, CallFailure>, now: Instant) {
        let Some(mut start) = self.start.take() else {
            return;
        };
        let stage = std::mem::replace(&mut start.stage, Stage::Greeting);
        match (stage, answer) {
            (Stage::Greeting, Ok(_)) => self.greeted(start, now),
            (Stage::Listing, answer) => {
                self.past_answered(answer);
                let session = self.newest(&start.beginning.resume);
                self.load_or_make(start, session, now);
            }
            (Stage::Loading(asked), Ok(Reply::Opened(opened))) => {
                self.loaded(start, &asked, &opened, now);
            }
            (Stage::Loading(asked), Err(failure)) => self.not_loaded(start, asked, failure, now),
            (Stage::Making { instead_of }, Ok(Reply::Opened(opened))) => {
                if instead_of.is_some() {
                    self.add_remark(Remark::NotReopened);
                }
                self.adopt(start, &opened, now);
            }
            (Stage::SettingModel(model), answer) => {
                match answer {
                    Ok(_) => self.publish(Change::Model { model: Some(model) }),
                    Err(failure) => self.log(LogNote::ModelNotSet(failure)),
                }
                self.set_opening_mode(start, now);
            }
            (Stage::SettingMode(mode), answer) => {
                if is_known(&answer) && self.may_hold(&mode) {
                    self.set_work_mode(start, now);
                } else {
                    self.fail_mode(mode, &start);
                }
            }
            (Stage::SettingWorkMode(mode), answer) => {
                if is_known(&answer) {
                    start.work_mode = WorkMode::Set;
                    self.opened(start, now);
                } else if self.adapter.opens_in == OpensIn::AskingMode {
                    self.opened(start, now);
                } else {
                    // It might approve for itself, so it does not open.
                    self.fail_mode(mode, &start);
                }
            }
            (_, Err(failure)) => self.fail_opening(failure.into()),
            (_, Ok(_)) => self.fail_opening(Trouble::Unnamed),
        }
    }

    fn greeted(&mut self, start: Start, now: Instant) {
        match start.beginning.resume.clone() {
            Resume::New => self.load_or_make(start, None, now),
            Resume::Session(session) => self.load_or_make(start, Some(session), now),
            Resume::Latest { .. } => {
                let cwd = start.beginning.opening.cwd.clone();
                let call = self.client.list(cwd, now);
                self.opening_waits(call, start, Stage::Listing);
            }
        }
    }

    pub(super) fn opening_waits(&mut self, call: super::CallId, mut start: Start, stage: Stage) {
        start.stage = stage;
        self.waiting.push((call, Waiting::Opening));
        self.start = Some(start);
    }

    fn newest(&self, resume: &Resume) -> Option<SessionId> {
        let Past::Listed {
            conversations: rows,
        } = &self.view().past
        else {
            return None;
        };
        let Resume::Latest { first, apart } = resume else {
            return None;
        };
        let asked = rows.iter().find(|row| Some(&row.session) == first.as_ref());
        let newest = || rows.iter().find(|row| !apart.contains(&row.session));
        Some(asked.or_else(newest)?.session.clone())
    }

    fn load_or_make(&mut self, start: Start, session: Option<SessionId>, now: Instant) {
        let opening = start.beginning.opening.clone();
        let Some(session) = session else {
            return self.make(start, None, now);
        };
        let holds_it = self.view().session.as_ref() == Some(&session) && self.has_rows();
        let screen = if holds_it {
            Screen::HoldsIt
        } else {
            Screen::Empty
        };
        self.history = Some(History::new(session.clone(), screen));
        let call = self.client.reopen(session.clone(), opening, now);
        self.opening_waits(call, start, Stage::Loading(session));
    }

    fn make(&mut self, start: Start, instead_of: Option<SessionId>, now: Instant) {
        let call = self.client.open(start.beginning.opening.clone(), now);
        self.opening_waits(call, start, Stage::Making { instead_of });
    }

    /// What came of the history stays, also when the new conversation does not open either.
    fn not_loaded(&mut self, start: Start, asked: SessionId, failure: CallFailure, now: Instant) {
        self.log(LogNote::NotLoaded(failure));
        let is_shown = self.keep_history_told();
        self.make(start, (!is_shown).then_some(asked), now);
    }

    /// Shows what was told of a conversation whose load goes no further. Whether there was any.
    pub(super) fn keep_history_told(&mut self) -> bool {
        let is_loading = |history: &mut History| history.stage != Loading::Answered;
        let told = self.history.take_if(is_loading);
        let mut told = told.map_or_default(|history| history.rows.into_vec());
        if told.is_empty() {
            return false;
        }
        told.push(self.row_ids.row(RowBody::Remark {
            remark: Remark::HistoryCutShort,
        }));
        self.show_history(told);
        true
    }

    fn loaded(
        &mut self,
        mut start: Start,
        asked: &SessionId,
        opened: &OpenedSession,
        now: Instant,
    ) {
        start.chat = Chat::Begun;
        if let Some(history) = &mut self.history {
            history.stage = Loading::Answered;
            let told = std::mem::take(&mut history.rows).into_vec();
            let ended = start
                .beginning
                .remembered
                .iter()
                .filter_map(|one| match &one.what {
                    Memory::EndedEarly(ended) if one.session == *asked => Some(ended.clone()),
                    _ => None,
                });
            let ended: Vec<EndedRequest> = ended.collect();
            let told = marked(told, &ended, &mut self.row_ids);
            self.show_history(told);
        }
        if opened.session_id != *asked {
            self.history = None;
            if !self.has_rows() {
                self.add_remark(Remark::NotReopened);
            }
        }
        self.adopt(start, opened, now);
    }

    /// The program neither ends nor asks again for a call an interruption left open.
    fn show_history(&mut self, told: Vec<super::Row>) {
        if !told.is_empty() {
            self.publish(Change::Row {
                change: RowChange::Told { rows: told },
            });
        }
        self.interrupt_calls(super::Told::InHistory, super::RowId(0));
    }

    fn adopt(&mut self, start: Start, opened: &OpenedSession, now: Instant) {
        self.listed_modes = listed_modes(opened).to_vec();
        self.publish(Change::Session {
            session: opened.session_id.clone(),
        });
        let offers = Offers::read(opened, &self.adapter);
        let models = opened.opened.models.as_ref();
        let current = models.and_then(|models| models.current_model_id.clone());
        let kept = start.beginning.kept_model.clone().filter(|kept| {
            let is_offered = offers.models.iter().any(|model| model.id == *kept);
            is_offered && current.as_ref() != Some(kept)
        });
        self.publish(Change::Offers { offers });
        self.publish(Change::Model { model: current });
        self.publish(Change::Mode {
            mode: opened.mode.clone(),
        });
        // Before the mode, so the mode is the last thing this start sets.
        if let Some(model) = kept {
            let session = opened.session_id.clone();
            let call = self.client.set_model(session, model.clone(), now);
            return self.opening_waits(call, start, Stage::SettingModel(model));
        }
        self.set_opening_mode(start, now);
    }

    pub(super) fn opened(&mut self, start: Start, now: Instant) {
        let seen = self.seen_mode(&start).filter(|_| start.chat == Chat::Begun);
        self.show_known_mode();
        let mode = self.view().mode.clone();
        self.modes.has_opened(start.chat);
        self.publish(Change::Phase {
            phase: Phase::Ready,
        });
        if let Some(mode) = mode {
            let left = seen.filter(|seen| *seen != mode);
            let is_offered = self.mode_kind(&mode).is_offered();
            let is_work_mode = start.work_mode == WorkMode::Set;
            if is_offered {
                self.remember_seen_mode(mode.clone());
            }
            if !is_offered && !is_work_mode {
                self.remark_move(left, mode);
            } else if let Some(left) = left {
                self.remark_opened_in(left, mode);
            }
        }
        if start.beginning.work_mode.is_some() && start.work_mode == WorkMode::NotSet {
            self.add_remark(Remark::CommandsAsk);
        }
        self.hold_asking_mode(now);
        let call = self.client.list(start.beginning.opening.cwd, now);
        self.waiting.push((call, Waiting::Past));
    }

    pub(super) fn past_answered(&mut self, answer: Result<Reply, CallFailure>) {
        match answer {
            Ok(Reply::Listed(rows)) => self.publish(Change::Past {
                past: Past::Listed {
                    conversations: newest_first(&rows),
                },
            }),
            Ok(_) => {}
            Err(failure) => {
                self.log(LogNote::NotListed(failure));
                self.publish(Change::Past {
                    past: Past::Unreadable,
                });
            }
        }
    }

    pub(super) fn fail_opening(&mut self, trouble: Trouble) {
        self.start = None;
        self.history = None;
        self.waiting.clear();
        self.publish(Change::Phase {
            phase: Phase::Broken { trouble },
        });
        self.effects
            .push_back(Effect::EndProgram(EndBecause::NotOpened));
    }
}

/// A row without a readable time stays below the dated ones, in the program's own order.
fn newest_first(rows: &[SessionRow]) -> Vec<PastConversation> {
    let read = |row: &SessionRow| PastConversation {
        session: row.session_id.clone(),
        title: row.title.clone(),
        updated_at: row.updated_at.as_deref().and_then(told_moment),
    };
    let mut past: Vec<_> = rows.iter().map(read).collect();
    past.sort_by_key(|conversation| Reverse(conversation.updated_at));
    past
}

fn told_moment(text: &str) -> Option<Moment> {
    iso_time::parse_iso(text).and_then(Moment::at_epoch_ms)
}
