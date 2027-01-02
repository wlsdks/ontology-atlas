//! What an agent's own file says of the time in which nobody heard its hooks.

use std::collections::BTreeMap;

use agent_talk::{Earlier, Ended, Heard, ItemKey, LastWords, Said, SaidAt};
use terminal_host::TurnUnderWay;

use crate::what_came::KeptTurn;

/// A conversation as it stood when its agent came back.
pub(super) struct Until {
    /// Without an end of the turn that is under way.
    pub(super) said: Vec<Heard>,
    pub(super) under_way: Option<TurnUnderWay>,
}

impl Until {
    /// `kept` is the last turn that the task knew of.
    pub(super) fn now(mut said: Vec<Heard>, kept: Option<&KeptTurn>) -> Self {
        let kept = kept.filter(|turn| turn.is_open());
        if said.is_empty()
            && let Some(kept) = kept
        {
            return Self::known_by_its_number(kept);
        }
        let under_way = take_away_an_unknown_end(&mut said);
        tell_last_words_at_each_end(&mut said);
        Self { said, under_way }
    }

    fn known_by_its_number(kept: &KeptTurn) -> Self {
        let turn = ItemKey::new(format!("of-before-{}", kept.number));
        let began = SaidAt::epoch_ms(kept.began_at);
        let works = Said::Works { turn: turn.clone() };
        let said = [Said::Open(Earlier::NotHeard), works];
        Self {
            said: said.map(|said| Heard { at: began, said }).into(),
            under_way: Some(TurnUnderWay { turn, began }),
        }
    }

    pub(super) fn last_said_at(&self) -> Option<SaidAt> {
        self.said.last().map(|heard| heard.at)
    }

    /// The turn that was the last one at `left_at`, and what nobody noted of the conversation: all of that turn
    /// where it `was_open`, and what came since.
    pub(super) fn since(
        &self,
        left_at: SaidAt,
        was_open: bool,
    ) -> (Option<&ItemKey>, impl Iterator<Item = &Heard>) {
        let before = self.said.partition_point(|heard| heard.at <= left_at);
        let (before, after) = self.said.split_at_checked(before).unwrap_or_default();
        let last = before.iter().enumerate().rev();
        let mut last = last.filter_map(|(place, heard)| match &heard.said {
            Said::Works { turn } => Some((place, turn)),
            _ => None,
        });
        let last = last.next();
        let of_the_turn = last.filter(|_| was_open);
        let of_the_turn = of_the_turn.and_then(|(place, _)| before.get(place + 1..));
        let unheard = of_the_turn.unwrap_or_default().iter().chain(after);
        (last.map(|(_, turn)| turn), unheard)
    }
}

/// A file says only at the next message that a turn was over, so the reader ends the last one as one whose end
/// nobody told.
fn take_away_an_unknown_end(said: &mut Vec<Heard>) -> Option<TurnUnderWay> {
    let Said::Rests {
        turn,
        how: Ended::NotTold,
        ..
    } = &said.last()?.said
    else {
        return None;
    };
    let began = said
        .iter()
        .find(|heard| matches!(&heard.said, Said::Works { turn: of } if of == turn))?;
    let under_way = TurnUnderWay {
        turn: turn.clone(),
        began: began.at,
    };
    said.pop();
    Some(under_way)
}

/// The hook of an end has the last words with it, and the file has them before it.
fn tell_last_words_at_each_end(said: &mut [Heard]) {
    let mut last_words: BTreeMap<ItemKey, String> = BTreeMap::new();
    for heard in said {
        match &mut heard.said {
            Said::Words { turn, text, .. } => {
                last_words.insert(turn.clone(), text.clone());
            }
            Said::Rests { turn, last, .. } => {
                if let Some(text) = last_words.remove(turn) {
                    *last = LastWords::Read(text);
                }
            }
            _ => {}
        }
    }
}
