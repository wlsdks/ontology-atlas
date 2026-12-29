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
    /// Of all lines of the view.
    bytes: usize,
    /// When the last line that was let go was said. Nothing of before comes back.
    let_go_until: Option<SaidAt>,
    changes: Vec<TalkChange>,
}

impl Rows {
    pub(super) fn new() -> Self {
        Self {
            view: TalkView::new(),
            said: Vec::new(),
            bytes: 0,
            let_go_until: None,
            changes: Vec::new(),
        }
    }

    /// The same lines for an agent that is started anew, with nothing of what stood open with the one before.
    pub(super) fn going_on(&self) -> Self {
        let before = &self.view;
        let view = TalkView {
            lines: before.lines.clone(),
            let_go: before.let_go,
            has_unheard_past: before.has_unheard_past,
            turns: before.turns.clone(),
            ..TalkView::new()
        };
        Self {
            view,
            said: self.said.clone(),
            bytes: self.bytes,
            let_go_until: self.let_go_until,
            changes: Vec::new(),
        }
    }

    pub(super) const fn view(&self) -> &TalkView {
        &self.view
    }

    pub(super) fn changes(&mut self) -> Vec<TalkChange> {
        let mut changes = std::mem::take(&mut self.changes);
        let is_standing = |change: &TalkChange| matches!(change, TalkChange::Stands { .. });
        let last = changes.iter().rposition(is_standing);
        let mut place = 0..;
        changes.retain(|change| place.next() == last || !is_standing(change));
        changes
    }

    pub(super) const fn bytes(&self) -> usize {
        self.bytes
    }

    pub(super) fn show(&mut self, change: TalkChange) {
        match &change {
            TalkChange::Added { line, .. } => self.bytes += line.bytes(),
            TalkChange::Grew { text, .. } => self.bytes += text.len(),
            TalkChange::Became { line } => {
                let before = self.find(&line.id).and_then(|place| self.line(place));
                self.bytes -= before.map_or(0, TalkLine::bytes);
                self.bytes += line.bytes();
            }
            TalkChange::StepJudged { id, .. } => {
                let of = |view: &TalkView| {
                    let line = view.lines.iter().rfind(|line| line.id == *id);
                    line.map_or(0, TalkLine::bytes)
                };
                let before = of(&self.view);
                self.view.take(change.clone());
                self.bytes = self.bytes - before + of(&self.view);
                self.changes.push(change);
                return;
            }
            // Nothing else changes how long a line is.
            _ => {}
        }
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
        let is_let_go = self.let_go_until.is_some_and(|until| at <= until);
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
            self.let_go(TALK_LINES_LET_GO);
        }
    }

    /// As many as hold `bytes`, or all.
    pub(super) fn let_go_oldest(&mut self, bytes: usize) {
        let mut left = bytes;
        let lines = self.view.lines.iter().take_while(|line| {
            let is_needed = left > 0;
            left = left.saturating_sub(line.bytes());
            is_needed
        });
        self.let_go(lines.count());
    }

    fn let_go(&mut self, many: usize) {
        let lines = self.view.lines.iter().take(many);
        self.bytes -= lines.map(TalkLine::bytes).sum::<usize>();
        self.let_go_until = self.said.drain(..many).next_back().max(self.let_go_until);
        self.show(TalkChange::LetGo { many: count(many) });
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
