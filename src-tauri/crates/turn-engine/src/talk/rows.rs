use std::ops::Range;

use agent_talk::{ItemKey, SaidAt};
use atlas_contract::Count;

use super::view::{LineBody, TalkChange, TalkLine, TalkView};
use crate::limits::{TALK_LINES, TALK_LINES_LET_GO};

/// The view, and every change that made it so since they were last taken. Each change goes through
/// here, so a reader who takes them all has the same view.
pub(super) struct Rows {
    view: TalkView,
    /// When each line of the view was said, to the microsecond.
    said: Vec<SaidAt>,
    changes: Vec<TalkChange>,
}

impl Rows {
    pub(super) fn new() -> Self {
        Self {
            view: TalkView::new(),
            said: Vec::new(),
            changes: Vec::new(),
        }
    }

    pub(super) const fn view(&self) -> &TalkView {
        &self.view
    }

    pub(super) fn changes(&mut self) -> Vec<TalkChange> {
        std::mem::take(&mut self.changes)
    }

    pub(super) fn show(&mut self, change: TalkChange) {
        self.view.take(change.clone());
        self.changes.push(change);
    }

    /// From the newest, as nearly every word is of one of the last lines. O(lines) for a new one.
    pub(super) fn find(&self, id: &ItemKey) -> Option<usize> {
        self.view.lines.iter().rposition(|line| line.id == *id)
    }

    pub(super) fn line(&self, place: usize) -> Option<&TalkLine> {
        self.view.lines.get(place)
    }

    /// The places of the lines of `turn`, the last first. O(lines).
    pub(super) fn of_turn(&self, turn: &ItemKey) -> Vec<usize> {
        let lines = self.view.lines.iter().enumerate().rev();
        let of_it = lines.filter(|(_, line)| line.turn.as_ref() == Some(turn));
        of_it.map(|(place, _)| place).collect()
    }

    pub(super) const fn places(&self) -> Range<usize> {
        0..self.view.lines.len()
    }

    /// The line stands after all that was said before it, whenever it is heard.
    pub(super) fn add(&mut self, at: SaidAt, id: ItemKey, turn: Option<ItemKey>, body: LineBody) {
        let place = self.place_for(at);
        let is_let_go = place == 0 && self.view.let_go.get() > 0;
        if is_let_go || (matches!(body, LineBody::Gap { .. }) && self.is_beside_a_gap(place)) {
            return;
        }
        let before = self.line(place).map(|line| line.id.clone());
        self.said.insert(place, at);
        let line = TalkLine {
            id,
            turn,
            said_at: at.moment(),
            body,
        };
        self.show(TalkChange::Added { before, line });
        if self.view.lines.len() >= TALK_LINES + TALK_LINES_LET_GO {
            self.said.drain(..TALK_LINES_LET_GO);
            self.show(TalkChange::LetGo {
                many: count(TALK_LINES_LET_GO),
            });
        }
    }

    pub(super) fn became(&mut self, place: usize, turn: Option<ItemKey>, body: LineBody) {
        if let Some(line) = self.view.lines.get(place) {
            let line = TalkLine {
                id: line.id.clone(),
                turn,
                said_at: line.said_at,
                body,
            };
            self.show(TalkChange::Became { line });
        }
    }

    fn place_for(&self, at: SaidAt) -> usize {
        let before = self.said.iter().rposition(|said| *said <= at);
        before.map_or(0, |place| place + 1)
    }

    fn is_beside_a_gap(&self, place: usize) -> bool {
        let is_gap = |place| {
            matches!(
                self.line(place).map(|line| &line.body),
                Some(LineBody::Gap { .. })
            )
        };
        is_gap(place) || place.checked_sub(1).is_some_and(is_gap)
    }
}

pub(super) fn count(many: usize) -> Count {
    Count::of(many as u64)
}
