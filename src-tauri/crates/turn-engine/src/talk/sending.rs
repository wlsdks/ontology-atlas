//! What the person sent from Atlas and had stopped, until the agent's own words tell what became of it.

use std::time::Instant;

use agent_talk::{ItemKey, Sending};

use super::Talk;
use super::view::{SentMessage, SentState, StopState, TalkChange};
use crate::limits::{SAID_BACK_WITHIN, STOPPED_WITHIN};

#[derive(Default)]
pub(super) struct Waited {
    /// By when the agent says the message back that was entered.
    said_back: Option<Instant>,
    stop: Option<Stop>,
}

struct Stop {
    turn: ItemKey,
    /// `None` once that time went by.
    until: Option<Instant>,
}

impl Waited {
    pub(super) fn until(&self) -> Option<Instant> {
        let stop = self.stop.as_ref().and_then(|stop| stop.until);
        self.said_back.into_iter().chain(stop).min()
    }
}

impl Talk {
    pub(super) fn sending(&mut self, of: &ItemKey, became: Sending, now: Instant) {
        if let Sending::Types { text } = became {
            self.waited.said_back = None;
            let id = of.clone();
            let state = SentState::Typing;
            let message = Some(SentMessage { id, text, state });
            return self.rows.show(TalkChange::Sending { message });
        }
        let sent = self.view().sending.as_ref();
        // The newest alone, and what the agent said back stays so.
        let is_waited_for =
            sent.is_some_and(|sent| sent.id == *of && sent.state != SentState::Sent);
        if !is_waited_for {
            return;
        }
        self.waited.said_back = None;
        match became {
            Sending::Types { .. } => {}
            Sending::Entered => {
                self.waited.said_back = Some(now + SAID_BACK_WITHIN);
                self.sent_is(SentState::Entered);
            }
            Sending::CommandEntered => self.sent_is(SentState::CommandEntered),
            Sending::SaidBack { .. } => self.sent_is(SentState::Sent),
            Sending::NotEntered { why } => self.sent_is(SentState::NotEntered { why }),
            Sending::LineIsClear => self.rows.show(TalkChange::Sending { message: None }),
        }
    }

    pub(super) fn sent_bytes(&self) -> usize {
        let sent = self.view().sending.as_ref();
        sent.map_or(0, |sent| sent.text.len())
    }

    fn sent_is(&mut self, state: SentState) {
        self.rows.show(TalkChange::SendingBecame { state });
    }

    pub(super) fn stop_asked(&mut self, now: Instant) {
        if let Some(turn) = self.turn.clone() {
            let until = Some(now + STOPPED_WITHIN);
            self.waited.stop = Some(Stop { turn, until });
            self.stop_is(Some(StopState::Asked));
        }
    }

    fn stop_is(&mut self, stopping: Option<StopState>) {
        if self.view().stopping != stopping {
            self.rows.show(TalkChange::Stopping { stopping });
        }
    }

    /// The turn that was to stop is over, however it ended.
    pub(super) fn settle_stop(&mut self) {
        let of = self.waited.stop.as_ref().map(|stop| &stop.turn);
        if of.is_some() && of != self.turn.as_ref() {
            self.waited.stop = None;
            self.stop_is(None);
        }
    }

    pub(super) fn pass_time_of_waited(&mut self, now: Instant) {
        if self
            .waited
            .said_back
            .take_if(|until| *until <= now)
            .is_some()
        {
            self.sent_is(SentState::NotTold);
        }
        let stop = self.waited.stop.as_mut();
        if stop.is_some_and(|stop| stop.until.take_if(|until| *until <= now).is_some()) {
            self.stop_is(Some(StopState::NotTold));
        }
    }

    /// The agent is gone, and says nothing back any more.
    pub(super) fn wait_no_more(&mut self) {
        if self.waited.said_back.take().is_some() {
            self.sent_is(SentState::NotTold);
        }
    }
}
