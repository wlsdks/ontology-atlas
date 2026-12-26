//! The mode the program is in. Atlas judges only what it is asked, so while every write must ask, the
//! program has to be in a mode that asks: one that leaves it is set back once in a request, and a
//! turn that goes on in another is stopped.

use std::time::Instant;

use turn_judge::Asking;

use super::effect::{Effect, LogNote, Memory, NextProgram, Remembered};
use super::remark::{MovedInto, Remark};
use super::rows::{RowChange, RowId};
use super::trouble::{ModeAdvice, Trouble};
use super::view::{Change, Phase};
use super::{Conversation, Waiting};
use crate::protocol::client::{CallFailure, ModeMove, Reply};
use agent_programs::{ModeHabits, ModeKind, RunningTurn};
use agent_protocol::{ModeId, ModelId};

/// Why a mode or a model was not asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotChosen {
    NotOpen,
    /// It lets writes through unasked, or may while every write must ask.
    MayNotAsk,
}

#[derive(Debug)]
pub(super) struct Modes {
    pub(super) asking: Asking,
    setting_back: Option<SettingBack>,
    chances: Chances,
    /// The person's choice on its way.
    chosen: Option<ModeId>,
    /// A choice that waits until the program is set back.
    next: Option<ModeId>,
    chat: Chat,
    before: ModesBefore,
    pub(super) lasting_allow: LastingAllow,
}

/// Whether the program that runs was given an allow it keeps. No mode takes one back.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum LastingAllow {
    None,
    Given,
}

#[derive(Debug)]
struct SettingBack {
    row: RowId,
    from: Option<ModeId>,
}

/// A program that leaves again would otherwise be set back for ever.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Chances {
    One,
    Spent,
}

/// Whether anything was asked in the conversation yet.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Chat {
    New,
    Begun,
}

/// Whether the program was last held in a mode that asks, in whichever conversation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModesBefore {
    Held,
    /// The last thing heard of them is [`Trouble::ModeNotTaken`].
    Failed,
}

impl Modes {
    pub(super) const fn new() -> Self {
        Self {
            asking: Asking::EveryWrite,
            setting_back: None,
            chances: Chances::One,
            chosen: None,
            next: None,
            chat: Chat::New,
            before: ModesBefore::Held,
            lasting_allow: LastingAllow::None,
        }
    }

    pub(super) const fn is_setting_back(&self) -> bool {
        self.setting_back.is_some()
    }

    pub(super) fn begin(&mut self, asking: Asking, before: ModesBefore) {
        self.asking = asking;
        self.lasting_allow = LastingAllow::None;
        if before == ModesBefore::Failed {
            self.before = before;
        }
    }

    pub(super) const fn give_another_chance(&mut self) {
        self.chances = Chances::One;
    }

    pub(super) const fn has_prompted(&mut self) {
        self.chat = Chat::Begun;
        self.before = ModesBefore::Held;
    }

    pub(super) const fn has_opened(&mut self, chat: Chat) {
        self.chat = chat;
        self.chances = Chances::One;
    }

    pub(super) const fn has_failed(&mut self) {
        self.before = ModesBefore::Failed;
    }
}

impl Conversation {
    /// The person switched whether every write asks.
    pub fn ask(&mut self, asking: Asking, now: Instant) {
        self.modes.asking = asking;
        if asking == Asking::EveryWrite && self.view().phase != Phase::Starting {
            if self.modes.lasting_allow == LastingAllow::Given {
                self.end_for_kept_allow(NextProgram::Asks, now);
            } else {
                self.modes.give_another_chance();
                self.hold_asking_mode(now);
            }
        }
        self.settle(now);
    }

    /// The view changes only once the program took it.
    pub fn choose_model(&mut self, model: ModelId, now: Instant) -> Result<(), NotChosen> {
        let session = self.open_session().ok_or(NotChosen::NotOpen)?;
        let call = self.client.set_model(session, model.clone(), now);
        self.waiting.push((call, Waiting::Model(model)));
        self.settle(now);
        Ok(())
    }

    /// The view changes only once the program is known to be in it.
    pub fn choose_mode(&mut self, mode: ModeId, now: Instant) -> Result<(), NotChosen> {
        self.open_session().ok_or(NotChosen::NotOpen)?;
        if !self.may_choose(&mode) {
            return Err(NotChosen::MayNotAsk);
        }
        if self.modes.is_setting_back() {
            self.modes.next = Some(mode);
        } else {
            self.set_chosen_mode(mode, now);
        }
        self.settle(now);
        Ok(())
    }

    /// Whether the mode the program is in is about to be another: Atlas sets it back, or it was sent into a
    /// chosen one before every write asked.
    pub(super) fn is_changing_mode(&self) -> bool {
        let is_chosen = |waiting: &(_, Waiting)| matches!(waiting.1, Waiting::Mode(_));
        self.modes.is_setting_back()
            || (self.modes.asking == Asking::EveryWrite && self.waiting.iter().any(is_chosen))
    }

    fn may_choose(&self, mode: &ModeId) -> bool {
        match self.modes.asking {
            Asking::EveryWrite => self.mode_kind(mode) == ModeKind::Asks,
            Asking::ByTheRule => self.mode_kind(mode).is_offered(),
        }
    }

    fn set_chosen_mode(&mut self, mode: ModeId, now: Instant) {
        if let Some(session) = self.open_session() {
            let call = self.client.set_mode(session, mode.clone(), now);
            self.modes.chosen = Some(mode.clone());
            self.waiting.push((call, Waiting::Mode(mode)));
        }
    }

    pub(super) fn chosen_mode_answered(
        &mut self,
        mode: ModeId,
        answer: &Result<Reply, CallFailure>,
        now: Instant,
    ) {
        if self.modes.chosen.as_ref() == Some(&mode) {
            self.modes.chosen = None;
        }
        self.show_known_mode();
        if is_known(answer) && self.view().mode.as_ref() == Some(&mode) {
            self.remember_seen_mode(mode);
        }
        // Asking may have been switched on while the program changed.
        self.hold_asking_mode(now);
    }

    pub(super) fn model_answered(&mut self, model: ModelId, answer: Result<Reply, CallFailure>) {
        match answer {
            Ok(_) => {
                self.publish(Change::Model {
                    model: Some(model.clone()),
                });
                self.effects.push_back(Effect::RememberModel(model));
            }
            Err(failure) => self.log(LogNote::ModelNotSet(failure)),
        }
    }

    pub(super) fn mode_kind(&self, mode: &ModeId) -> ModeKind {
        self.adapter.modes.kind(&self.listed_modes, mode)
    }

    /// Whether a question asked in `asked_in` is one of a plan, or would be now.
    pub(crate) fn plans(&self, asked_in: Option<&ModeId>) -> bool {
        let mut modes = asked_in.into_iter().chain(&self.view().mode);
        modes.any(|mode| ModeHabits::plans(&self.listed_modes, mode))
    }

    /// Whether the program is where every write asks, or need not be.
    pub(super) fn is_asking_now(&self) -> bool {
        self.modes.asking == Asking::ByTheRule
            || match &self.view().mode {
                Some(mode) => self.mode_kind(mode) == ModeKind::Asks,
                // A program recorded to ask that states no modes has none that skips asking. Of any other
                // nothing is known.
                None => self.listed_modes.is_empty() && self.asking_mode().is_some(),
            }
    }

    /// The program told a mode, perhaps the one it is in already.
    pub(super) fn mode_told(&mut self, now: Instant) {
        if self.view().phase == Phase::Starting {
            return;
        }
        let from = self.view().mode.clone();
        let Some(to) = self.show_known_mode() else {
            return;
        };
        // While Atlas sets a mode, the answer to that decides.
        if self.modes.is_setting_back() || self.modes.chosen.as_ref() == Some(&to) {
            return;
        }
        self.mode_moved(from, to, now);
    }

    pub(super) fn mode_moved(&mut self, from: Option<ModeId>, to: ModeId, now: Instant) {
        if self.is_asking_now() {
            self.remark_move(from, to);
        } else if !self
            .turn
            .as_ref()
            .is_some_and(super::turn::Turn::is_stopping)
        {
            self.hold_asking_mode(now);
        }
    }

    /// Shows the mode the client knows the program to be in; `None` when it is shown already.
    pub(super) fn show_known_mode(&mut self) -> Option<ModeId> {
        let session = self.view().session.as_ref()?;
        let mode = self.client.mode_of(session)?.clone();
        if self.view().mode.as_ref() == Some(&mode) {
            return None;
        }
        self.show_mode(mode.clone());
        Some(mode)
    }

    pub(super) fn show_mode(&mut self, mode: ModeId) {
        let offers = &self.view().offers;
        if !offers.has_mode(&mode) && self.mode_kind(&mode).is_offered() {
            let offers = offers.with_unlisted(&mode);
            self.publish(Change::Offers { offers });
        }
        self.publish(Change::Mode { mode: Some(mode) });
    }

    pub(super) fn remark_move(&mut self, from: Option<ModeId>, to: ModeId) {
        let into = match self.mode_kind(&to) {
            ModeKind::Asks => MovedInto::Asking,
            ModeKind::Unchecked => MovedInto::Unchecked,
            ModeKind::NeverAsks => MovedInto::NeverAsking,
            ModeKind::Profile => MovedInto::Profile,
        };
        self.add_remark(Remark::ModeMoved { from, to, into });
    }

    pub(super) fn remember_seen_mode(&mut self, mode: ModeId) {
        if let Some(session) = self.view().session.clone() {
            self.remember(Remembered {
                session,
                what: Memory::SeenMode(mode),
            });
        }
    }

    /// Asks the program back into a mode that asks, where it must be in one and is not.
    pub(super) fn hold_asking_mode(&mut self, now: Instant) {
        if self.is_asking_now() || self.modes.is_setting_back() {
            return;
        }
        let Some(session) = self.open_session() else {
            return;
        };
        let from = self.view().mode.clone();
        let asking = self.asking_mode();
        let Some(to) = asking.filter(|_| self.modes.chances == Chances::One) else {
            return self.settle_set_back(from, None, now);
        };
        let row = self.add_remark(Remark::ModeSettingBack {
            from: from.clone(),
            to: to.clone(),
        });
        let call = self.client.set_mode(session, to, now);
        self.waiting.push((call, Waiting::SetBack));
        self.modes.setting_back = Some(SettingBack { row, from });
    }

    pub(super) fn set_back_answered(&mut self, answer: &Result<Reply, CallFailure>, now: Instant) {
        let Some(SettingBack { row, from }) = self.modes.setting_back.take() else {
            return;
        };
        self.modes.chances = Chances::Spent;
        self.show_known_mode();
        if self.modes.asking == Asking::ByTheRule && !is_known(answer) {
            // Switched off meanwhile, so nothing is broken; the move is still to be said.
            self.publish(Change::Row {
                change: RowChange::Removed { row },
            });
            if let Some(mode) = self.view().mode.clone() {
                self.remark_move(None, mode);
            }
        } else {
            self.settle_set_back(from, Some(row), now);
        }
        if let Some(next) = self.modes.next.take()
            && self.may_choose(&next)
        {
            self.set_chosen_mode(next, now);
        }
    }

    /// Says how it ended, in place of the row that said it was under way, and stops a running turn it
    /// failed in.
    fn settle_set_back(&mut self, from: Option<ModeId>, row: Option<RowId>, now: Instant) {
        let turn = self.turn.as_ref();
        let runs = turn.is_some_and(|turn| turn.is_with_agent() && !turn.is_stopping());
        let narrows = self.adapter.running_turn == RunningTurn::AsksFromNowOn;
        let asking = self
            .asking_mode()
            .filter(|_| self.is_asking_now() && (!runs || narrows));
        let is_held = asking.is_some();
        let remark = match asking {
            Some(to) => Remark::ModeSetBack { from, to },
            None if runs => Remark::ModeStopped { from },
            None => Remark::ModeNotSetBack { from },
        };
        match row {
            Some(row) => self.publish(Change::Row {
                change: RowChange::Remark { row, remark },
            }),
            None => drop(self.add_remark(remark)),
        }
        if runs && !is_held {
            self.stop_turn(now);
        }
    }

    /// The program ended while it was being set back.
    pub(super) fn abandon_modes(&mut self) {
        if let Some(SettingBack { row, from }) = self.modes.setting_back.take() {
            let remark = Remark::ModeNotSetBack { from };
            self.publish(Change::Row {
                change: RowChange::Remark { row, remark },
            });
        }
        self.modes.chosen = None;
        self.modes.next = None;
    }

    pub(super) fn asking_mode(&self) -> Option<ModeId> {
        self.adapter.asking_mode.map(ModeId::new)
    }

    /// One new chat that drifts says nothing of the next; a second failure does, and so does a
    /// program with no mode known to ask.
    pub(super) fn mode_trouble(&mut self) -> Trouble {
        let mode = self.asking_mode();
        let is_hopeless = self.modes.before == ModesBefore::Failed || mode.is_none();
        self.modes.has_failed();
        Trouble::ModeNotTaken {
            advice: if self.modes.chat == Chat::New && is_hopeless {
                ModeAdvice::ChangeTheSetting
            } else {
                ModeAdvice::TryAgain
            },
            mode,
        }
    }
}

pub(super) const fn is_known(answer: &Result<Reply, CallFailure>) -> bool {
    matches!(answer, Ok(Reply::ModeSet(ModeMove::Known)))
}
