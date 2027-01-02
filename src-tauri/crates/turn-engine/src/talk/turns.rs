//! When a turn begins and ends, and what it changed.

use std::collections::BTreeSet;
use std::time::Instant;

use agent_talk::{Does, Ended, ItemKey, LastWords, RunsOn, SaidAt, StepState};
use atlas_contract::Count;

use super::answers::Whose;
use super::rows::count;
use super::view::{HowHeard, LineBody, TalkChange, TalkStanding, TalkTurn};
use super::{Talk, remember};
use crate::limits::LAST_WORDS;

pub(super) struct Ending {
    turn: ItemKey,
    at: SaidAt,
    how: Ended,
    /// How the last words read, as its end told.
    reads: String,
    left_running: RunsOn,
    pub(super) until: Instant,
}

#[derive(Clone)]
pub(super) struct OverTurn {
    id: ItemKey,
    pub(super) at: SaidAt,
    /// The line that was made of what its end told, as the words themselves had not come.
    read_at_the_end: Option<ItemKey>,
}

pub(super) const fn standing_after(turn: &TalkTurn) -> TalkStanding {
    match turn.ended {
        Some(Ended::Whole) => TalkStanding::Answered,
        Some(Ended::Stopped) => TalkStanding::Stopped,
        Some(Ended::Failed { .. }) => TalkStanding::Failed,
        Some(Ended::NotTold) | None => TalkStanding::Unknown,
    }
}

impl Talk {
    pub(super) fn over(&self, turn: &ItemKey) -> Option<&OverTurn> {
        self.turns_over.iter().rfind(|over| over.id == *turn)
    }

    pub(super) fn is_ending(&self, turn: &ItemKey) -> bool {
        self.ending
            .as_ref()
            .is_some_and(|ending| ending.turn == *turn)
    }

    /// A turn whose end was told works no more, whatever of it is still on its way.
    pub(super) fn work(&mut self, turn: ItemKey, at: SaidAt) {
        if self.over(&turn).is_some() {
            return;
        }
        (self.is_gone, self.asks_elsewhere) = (false, false);
        if self.turn.as_ref() == Some(&turn) {
            return;
        }
        if let Some(before) = self.turn.take() {
            self.end(&before, at, Ended::NotTold, None, RunsOn::MayBe);
        }
        self.rows.show(TalkChange::Turned {
            turn: TalkTurn {
                id: turn.clone(),
                started_at: at.moment(),
                asked_at: None,
                ended_at: None,
                ended: None,
                files: Count::default(),
                added: Count::default(),
                removed: Count::default(),
                uncounted: Count::default(),
                undo: None,
            },
        });
        self.turn = Some(turn);
    }

    /// The first of its messages counts, whichever is heard first.
    pub(super) fn waits_since(&mut self, turn: &ItemKey, since: SaidAt) {
        let mut turns = self.view().turns.iter().rev();
        let Some(before) = turns.find(|one| one.id == *turn) else {
            return;
        };
        let asked_at = since.moment();
        if asked_at.is_some() && (before.asked_at.is_none() || asked_at < before.asked_at) {
            let turn = TalkTurn {
                asked_at,
                ..before.clone()
            };
            self.rows.show(TalkChange::Turned { turn });
        }
    }

    pub(super) fn rest(
        &mut self,
        turn: ItemKey,
        at: SaidAt,
        how: Ended,
        last: LastWords,
        left_running: RunsOn,
        now: Instant,
    ) {
        let was_open = self.turn.take_if(|open| *open == turn).is_some();
        if !was_open {
            return self.end_told_late(&turn, at, how);
        }
        self.settle_without_last_words();
        match last {
            LastWords::Read(reads) if !self.has_said(&turn, &reads) => {
                remember_over(self, turn.clone(), at);
                let until = now + LAST_WORDS;
                self.ending = Some(Ending {
                    turn,
                    at,
                    how,
                    reads,
                    left_running,
                    until,
                });
            }
            LastWords::Read(reads) => self.end(&turn, at, how, Some(&reads), left_running),
            LastWords::NotTold => self.end(&turn, at, how, None, left_running),
        }
    }

    /// Something later had shown that it ended, before its end was heard.
    fn end_told_late(&mut self, turn: &ItemKey, at: SaidAt, how: Ended) {
        let mut turns = self.view().turns.iter().rev();
        let untold = turns.find(|one| one.id == *turn && one.ended == Some(Ended::NotTold));
        if let Some(mut now) = untold.cloned() {
            (now.ended, now.ended_at) = (Some(how), at.moment());
            self.rows.show(TalkChange::Turned { turn: now });
        }
    }

    fn last_words_of(&self, turn: &ItemKey) -> Option<(usize, &str)> {
        let mut places = self.rows.of_turn(turn).into_iter();
        places.find_map(|place| match &self.rows.line(place)?.body {
            LineBody::Words { text, .. } => Some((place, text.as_str())),
            _ => None,
        })
    }

    fn has_said(&self, turn: &ItemKey, reads: &str) -> bool {
        let reads = reads.trim();
        let last = self.last_words_of(turn);
        reads.is_empty() || last.is_some_and(|(_, text)| text.trim() == reads)
    }

    pub(super) fn settle_with_last_words(&mut self) {
        let ending = self.ending.as_ref();
        if !ending.is_some_and(|ending| self.has_said(&ending.turn, &ending.reads)) {
            return;
        }
        if let Some(said) = self.ending.take() {
            let reads = Some(said.reads.as_str());
            self.end(&said.turn, said.at, said.how, reads, said.left_running);
        }
    }

    /// The end told how they read, so nothing is lost with a word that was.
    pub(super) fn settle_without_last_words(&mut self) {
        let Some(ending) = self.ending.take() else {
            return;
        };
        let last = self.last_words_of(&ending.turn);
        // What was heard of them is their beginning.
        let begun = last.filter(|(_, text)| ending.reads.trim().starts_with(text.trim()));
        if let Some(place) = begun.map(|(place, _)| place) {
            let heard = HowHeard::Whole;
            let text = ending.reads.clone();
            if let Some(id) = self.rows.line(place).map(|line| line.id.clone()) {
                self.messages.retain(|message| message.id != id);
            }
            self.rows.became(
                place,
                Some(ending.turn.clone()),
                LineBody::Words {
                    text,
                    shown: None,
                    told: None,
                    heard,
                },
            );
        } else {
            let id = ItemKey::new(format!("{}-end", ending.turn.as_str()));
            let body = LineBody::Words {
                text: ending.reads.clone(),
                shown: None,
                told: None,
                heard: HowHeard::Whole,
            };
            self.rows
                .add(ending.at, id.clone(), Some(ending.turn.clone()), body);
            let mut over = self.turns_over.iter_mut();
            if let Some(over) = over.rfind(|over| over.id == ending.turn) {
                over.read_at_the_end = Some(id);
            }
        }
        let reads = Some(ending.reads.as_str());
        self.end(
            &ending.turn,
            ending.at,
            ending.how,
            reads,
            ending.left_running,
        );
    }

    /// Whether these words of `turn` stand there already, as its end told them.
    pub(super) fn was_read_at_the_end(&self, turn: &ItemKey, text: &str) -> bool {
        let id = self
            .over(turn)
            .and_then(|over| over.read_at_the_end.as_ref());
        let line = id.and_then(|id| self.rows.line(self.rows.find(id)?));
        line.is_some_and(
            |line| matches!(&line.body, LineBody::Words { text: read, .. } if read.contains(text.trim())),
        )
    }

    pub(super) fn end(
        &mut self,
        turn: &ItemKey,
        at: SaidAt,
        how: Ended,
        reads: Option<&str>,
        left_running: RunsOn,
    ) {
        if self.over(turn).is_none() {
            remember_over(self, turn.clone(), at);
        }
        let last = self.last_words_of(turn).map(|(place, _)| place);
        for place in self.rows.of_turn(turn) {
            if left_running == RunsOn::Nothing {
                self.end_of_step_not_told(place);
            }
            let is_read = reads.is_some() && Some(place) == last;
            self.end_of_words(place, is_read);
        }
        self.count_changes(turn);
        let turns = self.view().turns.iter();
        if let Some(mut now) = turns.rev().find(|one| one.id == *turn).cloned() {
            (now.ended, now.ended_at) = (Some(how), at.moment());
            self.rows.show(TalkChange::Turned { turn: now });
        }
        if self.turn.is_none() {
            self.asks_elsewhere = false;
            self.close_asks(Whose::TheAgents);
        }
    }

    fn end_of_words(&mut self, place: usize, is_read: bool) {
        let Some(line) = self.rows.line(place) else {
            return;
        };
        let grows = matches!(
            &line.body,
            LineBody::Words {
                heard: HowHeard::Growing,
                ..
            }
        );
        if !grows {
            return;
        }
        let message = self.messages.iter().find(|message| message.id == line.id);
        let behind = message.map_or_else(Vec::new, super::Message::behind);
        let heard = if is_read {
            HowHeard::Whole
        } else {
            HowHeard::NotWhole { behind }
        };
        self.heard_so(place, heard);
    }

    /// O(lines), once for each step of a turn that ends.
    pub(super) fn count_changes(&mut self, turn: &ItemKey) {
        let turns = self.view().turns.iter();
        let Some(before) = turns.rev().find(|one| one.id == *turn) else {
            return;
        };
        let (mut files, mut added, mut removed, mut uncounted) = (BTreeSet::new(), 0, 0, 0);
        for place in self.rows.of_turn(turn) {
            let Some(LineBody::Step { step, state, .. }) =
                self.rows.line(place).map(|line| &line.body)
            else {
                continue;
            };
            if step.does != Does::Change || *state != StepState::Done {
                continue;
            }
            files.extend(&step.files);
            match step.changed {
                Some(changed) => {
                    added += changed.added.get();
                    removed += changed.removed.get();
                }
                None => uncounted += 1,
            }
        }
        let now = TalkTurn {
            files: count(files.len()),
            added: Count::of(added),
            removed: Count::of(removed),
            uncounted: Count::of(uncounted),
            ..before.clone()
        };
        if now != *before {
            self.rows.show(TalkChange::Turned { turn: now });
        }
    }
}

fn remember_over(talk: &mut Talk, id: ItemKey, at: SaidAt) {
    let over = OverTurn {
        id,
        at,
        read_at_the_end: None,
    };
    remember(&mut talk.turns_over, over);
}
