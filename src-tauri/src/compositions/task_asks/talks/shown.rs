//! What the agent said, as a person is shown it: its report apart, and with what may be a secret masked. Every letter stands beside it,
//! since the page also reads an answer as data, such as the findings of a check.

use std::collections::{BTreeMap, BTreeSet};

use agent_talk::ItemKey;
use masked_words::masked_markdown;
use started_work::with_report;
use turn_engine::{HowHeard, LineBody, TalkChange, TalkLine, TalkView};

/// A word can be told as a secret by the one after it, so a line that grew is looked at whole.
#[derive(Default)]
pub(super) struct ShownWords {
    /// The lines that were last told with a mask or a report.
    worked_on: BTreeSet<ItemKey>,
}

impl ShownWords {
    pub(super) fn lines(&mut self, lines: &mut [TalkLine]) {
        for line in lines {
            self.line(line);
        }
    }

    /// The same changes for a page. `view` has taken them all.
    pub(super) fn changes(&mut self, changes: Vec<TalkChange>, view: &TalkView) -> Vec<TalkChange> {
        let mut told_whole_at: BTreeMap<ItemKey, usize> = BTreeMap::new();
        for (at, change) in changes.iter().enumerate() {
            if let TalkChange::Became { line } = change {
                told_whole_at.insert(line.id.clone(), at);
            }
        }
        // Of each line that grew, whether it was told whole, as it stands after the last of the changes.
        let mut grown: BTreeMap<ItemKey, bool> = BTreeMap::new();
        let shown = changes.into_iter().enumerate();
        let shown = shown.filter_map(|(at, change)| match change {
            TalkChange::Added { before, mut line } => {
                self.line(&mut line);
                Some(TalkChange::Added { before, line })
            }
            TalkChange::Became { mut line } => {
                self.line(&mut line);
                Some(TalkChange::Became { line })
            }
            TalkChange::Grew { id, text } => {
                if told_whole_at.get(&id).is_some_and(|whole| *whole > at) {
                    return None;
                }
                if let Some(is_whole) = grown.get(&id) {
                    return (!is_whole).then_some(TalkChange::Grew { id, text });
                }
                // One that is not there goes with one of the next changes.
                let mut line = view.lines.iter().rfind(|line| line.id == id)?.clone();
                let was_worked_on = self.worked_on.contains(&id);
                self.line(&mut line);
                let is_whole = was_worked_on || self.worked_on.contains(&id);
                grown.insert(id.clone(), is_whole);
                Some(if is_whole {
                    TalkChange::Became { line }
                } else {
                    TalkChange::Grew { id, text }
                })
            }
            other => Some(other),
        });
        let shown = shown.collect();
        self.worked_on
            .retain(|id| view.lines.iter().rev().any(|line| line.id == *id));
        shown
    }

    fn line(&mut self, line: &mut TalkLine) {
        let LineBody::Words {
            text,
            shown,
            told,
            heard,
        } = &mut line.body
        else {
            return;
        };
        *shown = masked_markdown(text);
        *told = with_report(text);
        // Nothing reads what was heard behind a missing part but a person.
        if let HowHeard::NotWhole { behind } = heard {
            for part in behind {
                if let Some(masked) = masked_markdown(part) {
                    *part = masked;
                }
            }
        }
        if shown.is_some() || told.is_some() {
            self.worked_on.insert(line.id.clone());
        } else {
            self.worked_on.remove(&line.id);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::time::Instant;

    use agent_talk::{Answers, Can, Heard, Part, PartPlace, Said, SaidAt};
    use turn_engine::Talk;

    use super::*;

    /// What a page shows that has heard each of `parts` of one answer, all of them at once or one by one.
    fn shown(parts: &[&str], at_once: bool) -> Vec<TalkLine> {
        let mut talk = Talk::new(Can {
            answers: Answers::HereOrElsewhere,
        });
        let mut page = talk.view().clone();
        let mut words = ShownWords::default();
        for (number, text) in (0..).zip(parts) {
            let said = Said::Words {
                of: ItemKey::new("answer"),
                turn: ItemKey::new("turn"),
                part: Part {
                    number,
                    place: PartPlace::Within,
                },
                text: (*text).to_owned(),
            };
            let at = SaidAt::epoch_micros(1);
            talk.hear(Heard { at, said }, Instant::now());
            if !at_once || usize::try_from(number).is_ok_and(|number| number + 1 == parts.len()) {
                let changes = talk.changes();
                let changes = words.changes(changes, talk.view());
                for change in changes {
                    page.take(change);
                }
            }
        }
        page.lines
    }

    fn text_of(lines: &[TalkLine]) -> &str {
        match lines.first().map(|line| &line.body) {
            Some(LineBody::Words { text, shown, .. }) => shown.as_deref().unwrap_or(text),
            _ => "",
        }
    }

    #[test]
    fn parts_heard_at_once_read_as_those_heard_one_by_one() {
        let parts = ["One.\n", "TOKEN=abc123\n", "Two.\n", "Three.\n"];
        for at_once in [false, true] {
            let lines = shown(&parts, at_once);
            assert_eq!(text_of(&lines), "One.\nTOKEN=••••\nTwo.\nThree.\n");
        }
        for at_once in [false, true] {
            let lines = shown(&["One.\n", "Two.\n"], at_once);
            assert_eq!(text_of(&lines), "One.\nTwo.\n");
        }
    }

    /// A number behind the word for a token is one, until what it counts follows.
    #[test]
    fn a_word_that_turns_out_to_be_no_secret_is_shown_again() {
        let parts = ["토큰 4096", "개를 썼습니다."];
        assert_eq!(text_of(&shown(&parts[..1], false)), "토큰 ••••");
        assert_eq!(text_of(&shown(&parts, false)), parts.concat());
    }

    #[test]
    fn every_letter_stands_beside_what_is_shown() {
        let parts = ["The file:\n", "TOKEN=abc123"];
        for at_once in [false, true] {
            let lines = shown(&parts, at_once);
            let body = lines.first().map(|line| &line.body);
            let is_whole =
                matches!(body, Some(LineBody::Words { text, .. }) if *text == parts.concat());
            assert!(is_whole);
        }
    }
}
