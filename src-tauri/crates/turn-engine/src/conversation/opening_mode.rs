//! The mode a conversation opens in.

use std::time::Instant;

use super::adapter::OpensIn;
use super::effect::Memory;
use super::modes::Chat;
use super::opening::{Stage, Start};
use super::remark::Remark;
use super::trouble::{ModeAdvice, Trouble};
use super::{Conversation, ModeKind};
use crate::protocol::wire::ModeId;
use turn_judge::Asking;

impl Conversation {
    pub(super) fn set_opening_mode(&mut self, start: Start, now: Instant) {
        let mode = match self.adapter.opens_in {
            OpensIn::AskingMode => self.asking_mode(),
            OpensIn::LastSeen if self.takes_work_mode(&start) => None,
            OpensIn::LastSeen => self.mode_to_hold(&start),
        };
        match (mode, self.view().session.clone()) {
            (Some(mode), Some(session)) => {
                let call = self.client.set_mode(session, mode.clone(), now);
                self.opening_waits(call, start, Stage::SettingMode(mode));
            }
            _ => self.set_work_mode(start, now),
        }
    }

    /// A program may bring a conversation back in a mode its person had left, so a loaded one is
    /// always set: to the mode last seen, or to one that asks.
    pub(super) fn mode_to_hold(&self, start: &Start) -> Option<ModeId> {
        let view = self.view();
        if view.offers.modes.is_empty() && view.mode.is_none() {
            return None;
        }
        let asks = |mode: &ModeId| self.mode_kind(mode) == ModeKind::Asks;
        let is_asking = view.mode.as_ref().is_some_and(asks);
        if start.chat == Chat::New {
            let must = self.modes.asking == Asking::EveryWrite && !is_asking;
            return self.asking_mode().filter(|_| must);
        }
        let seen = self.seen_mode(start).filter(|mode| {
            view.offers.has_mode(mode) && (self.modes.asking == Asking::ByTheRule || asks(mode))
        });
        let current = view.mode.clone().filter(|_| is_asking);
        seen.or(current).or_else(|| self.asking_mode())
    }

    pub(super) fn seen_mode(&self, start: &Start) -> Option<ModeId> {
        let session = self.view().session.as_ref()?;
        let newest_first = start
            .beginning
            .remembered
            .iter()
            .chain(&self.seen_mode)
            .rev();
        let mut of_session = newest_first.filter(|one| one.session == *session);
        of_session.find_map(|one| match &one.what {
            Memory::SeenMode(mode) => Some(mode.clone()),
            Memory::EndedEarly(_) => None,
        })
    }

    pub(super) fn takes_work_mode(&self, start: &Start) -> bool {
        let mode = start.beginning.work_mode.as_ref();
        mode.is_some_and(|mode| {
            self.modes.asking == Asking::ByTheRule || self.mode_kind(mode) == ModeKind::Asks
        })
    }

    pub(super) fn may_hold(&self, mode: &ModeId) -> bool {
        self.adapter.opens_in == OpensIn::AskingMode
            || self.modes.asking == Asking::ByTheRule
            || self.mode_kind(mode) == ModeKind::Asks
    }

    pub(super) fn set_work_mode(&mut self, start: Start, now: Instant) {
        let mode = start.beginning.work_mode.clone();
        let mode = mode.filter(|_| self.takes_work_mode(&start));
        match (mode, self.view().session.clone()) {
            (Some(mode), Some(session)) => {
                let call = self.client.set_mode(session, mode.clone(), now);
                self.opening_waits(call, start, Stage::SettingWorkMode(mode));
            }
            _ => self.opened(start, now),
        }
    }

    pub(super) fn remark_opened_in(&mut self, left: ModeId, mode: ModeId) {
        let is_set_back =
            self.modes.asking == Asking::EveryWrite && self.mode_kind(&left) != ModeKind::Asks;
        if is_set_back {
            self.add_remark(Remark::ModeSetBack {
                from: Some(left),
                to: mode,
            });
        } else {
            self.remark_move(Some(left), mode);
        }
    }

    pub(super) fn fail_mode(&mut self, mode: ModeId, start: &Start) {
        let is_new = start.chat == Chat::New && self.adapter.opens_in == OpensIn::LastSeen;
        let is_work_mode = start.beginning.work_mode.as_ref() == Some(&mode);
        let advice = if is_new && !is_work_mode {
            ModeAdvice::ChangeTheSetting
        } else {
            self.modes.has_failed();
            ModeAdvice::TryAgain
        };
        self.fail_opening(Trouble::ModeNotTaken {
            mode: Some(mode),
            advice,
        });
    }
}
