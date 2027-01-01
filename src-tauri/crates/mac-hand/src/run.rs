use std::collections::{HashMap, HashSet};

use hand_rules::acts::HandAct;
use hand_rules::ending::{ActKind, Became, Ending, HandStep, HowItEnded, Written, ending, reads};
use hand_rules::seen::{ActSeen, LookSeen, Outcome, PartSeen};
use uuid::Uuid;

use crate::atlas_hand::Life;
use crate::kept_words::KeptWords;
use crate::state::{SeenRow, SeenRows};

const LONGEST_TEXT: usize = 80;
const MOST_ROWS: usize = 20;

/// One turn on one app: what was done, and as much of what was seen as its ending takes. Beside the steps
/// all of it stays in memory.
#[derive(Debug)]
pub(crate) struct Run {
    pub(crate) id: Uuid,
    pub(crate) began_ms: i64,
    pub(crate) steps: Vec<HandStep>,
    /// Its first line is on the disk.
    pub(crate) is_kept: bool,
    /// The helper that made the last look an act may rest on.
    looked: Option<Life>,
    first: Option<LookSeen>,
    after_last: Option<LookSeen>,
    /// The most parts that read as each text in one look so far.
    shown: HashMap<String, usize>,
    written: Option<(Life, Written)>,
    words: KeptWords,
    /// The act that was on its way as the person pressed Stop.
    stopped_at: Option<u32>,
    pub(crate) read_at_ms: Option<i64>,
}

/// How a run ended, and the rows its last look had.
pub(crate) struct RunEnded {
    pub(crate) ending: Ending,
    pub(crate) seen: Option<SeenRows>,
}

impl Run {
    /// `words` are those of its conversation.
    pub(crate) fn begin(at_ms: i64, words: KeptWords) -> Self {
        Self {
            id: Uuid::new_v4(),
            began_ms: at_ms,
            steps: Vec::new(),
            is_kept: false,
            looked: None,
            first: None,
            after_last: None,
            shown: HashMap::new(),
            written: None,
            words,
            stopped_at: None,
            read_at_ms: None,
        }
    }

    pub(crate) fn saw(&mut self, by: Life, look: LookSeen, at_ms: i64) {
        self.looked = Some(by);
        self.read_at_ms = Some(at_ms);
        for (text, times) in texts(&look) {
            let most = self.shown.entry(text).or_default();
            *most = times.max(*most);
        }
        self.first.get_or_insert(look);
    }

    /// Whether an act may rest on what was seen: by the helper of `life`, whose numbers it goes by.
    pub(crate) fn has_looked(&self, life: Life) -> bool {
        self.looked == Some(life)
    }

    /// The person has used the app since, or it ended.
    pub(crate) fn forget_the_look(&mut self) {
        self.looked = None;
    }

    /// What it is to write is known from here on: nobody may hear what became of it.
    pub(crate) fn next(&self, act: &HandAct) -> HandStep {
        if let HandAct::Write { part, text } = act {
            self.words.written(&part.name, text);
        }
        let (act, part) = match act {
            HandAct::Press { part } => (ActKind::Press, part.name.as_str()),
            HandAct::Write { part, .. } => (ActKind::Write, part.name.as_str()),
            HandAct::Set { part, .. } => (ActKind::Set, part.name.as_str()),
            HandAct::Menu { path } => (ActKind::Menu, path.last().map_or("", String::as_str)),
            HandAct::Key { key } => (ActKind::Key, key.as_str()),
        };
        self.numbered(act, part)
    }

    pub(crate) fn next_opening(&self, app: &str) -> HandStep {
        self.numbered(ActKind::Open, app)
    }

    fn numbered(&self, act: ActKind, part: &str) -> HandStep {
        HandStep {
            n: self.steps.last().map_or(1, |last| last.n.saturating_add(1)),
            act,
            part: shortened(self.words.told(part)),
            // Until the helper took it, it may be meant for a password's field.
            text: None,
            became: Became::Sent,
            what: None,
        }
    }

    pub(crate) fn sent(&mut self, step: HandStep) {
        self.steps.push(step);
    }

    /// The step of the opening, once the app was read or nobody knows whether it started.
    pub(crate) fn was_opened(&mut self, is_read: bool) -> Option<&HandStep> {
        let step = self
            .steps
            .last_mut()
            .filter(|step| step.act == ActKind::Open)?;
        step.became = if is_read {
            Became::Changed
        } else {
            Became::Unknown
        };
        Some(step)
    }

    /// The act on its way never went out: the helper refused it, also after a stop has named it.
    pub(crate) fn was_not_sent(&mut self) -> Option<u32> {
        let unsent = self.steps.pop_if(|step| step.became == Became::Sent)?;
        self.stopped_at.take_if(|n| *n == unsent.n);
        Some(unsent.n)
    }

    pub(crate) fn goes_on(&mut self) {
        self.stopped_at = None;
    }

    /// Its last act went out, and nobody has told what became of it.
    pub(crate) fn is_out(&self) -> bool {
        self.is_under_way().is_some()
    }

    fn is_under_way(&self) -> Option<&HandStep> {
        self.steps.last().filter(|step| step.became == Became::Sent)
    }

    /// The part the act on its way goes to, which can no longer be called back.
    pub(crate) fn is_stopped(&mut self) -> Option<String> {
        let sent = self.is_under_way()?;
        let (n, part) = (sent.n, sent.part.clone());
        self.stopped_at = Some(n);
        Some(part)
    }

    /// What became of the last act; `seen` is `None` when nobody can tell.
    pub(crate) fn became(&mut self, act: &HandAct, by: Life, seen: Option<ActSeen>, at_ms: i64) {
        let before = match act {
            HandAct::Write { text, .. } => self.times_shown(text),
            _ => 0,
        };
        let Some(step) = self.steps.last_mut() else {
            return;
        };
        if let (HandAct::Write { part, text }, Some(seen)) = (act, &seen) {
            // The app may name the field otherwise than the agent did.
            let after = seen.after.iter().flat_map(|look| &look.parts);
            for field in after.filter(|one| Some(one.id) == seen.part) {
                self.words.written(&field.name, text);
            }
            step.text = Some(shortened(self.words.written(&part.name, text)));
        }
        let Some(seen) = seen else {
            step.became = Became::Unknown;
            self.after_last = None;
            self.looked = None;
            return;
        };
        step.became = match seen.outcome {
            Outcome::Changed => Became::Changed,
            Outcome::NothingChanged => Became::Nothing,
            Outcome::Unknown => Became::Unknown,
        };
        let new = seen.new.iter().find_map(named);
        step.what = new.map(|new| shortened(self.words.told(new)));
        if let HandAct::Write { text, .. } = act {
            self.written = seen.part.map(|field| {
                let text = text.clone();
                (
                    by,
                    Written {
                        text,
                        field,
                        before,
                    },
                )
            });
        }
        // Without the look an act ends with, nobody knows what the app shows now.
        match &seen.after {
            Some(after) => self.saw(by, after.clone(), at_ms),
            None => self.looked = None,
        }
        self.after_last = seen.after;
    }

    fn times_shown(&self, text: &str) -> usize {
        self.shown.get(text.trim()).copied().unwrap_or_default()
    }

    /// `last` is the look Atlas took as the turn ended, with the helper that made it.
    pub(crate) fn ended(&self, last: Option<&(Life, LookSeen)>, how: HowItEnded) -> RunEnded {
        // Another helper counts the parts anew, so it cannot tell the field from what the app shows.
        let (life, look) = last.map(|(life, look)| (life, look)).unzip();
        let written = self.written.as_ref();
        let written = written
            .filter(|(by, _)| Some(by) == life)
            .map(|(_, written)| written);
        let mut steps = self.steps.clone();
        if let Some(step) = steps.last_mut()
            && Some(step.n) == self.stopped_at
        {
            step.became = Became::Sent;
        }
        let ending = ending(&steps, written, self.after_last.as_ref(), look, how);
        let seen = look.map(|look| self.rows(look, &ending));
        let ending = match ending {
            Ending::Shown { what, within } => Ending::Shown {
                what: self.words.told(&what),
                within: within.map(|within| self.words.told(&within)),
            },
            // The others say what a step does, which is masked.
            other => other,
        };
        RunEnded { ending, seen }
    }

    /// Where the text shows, its neighbours in the same named place; else what the first look had not.
    fn rows(&self, look: &LookSeen, ending: &Ending) -> SeenRows {
        let mut at_first = self.first.as_ref().map_or_default(texts);
        let (within, parts) = match ending {
            Ending::Shown { what, within } => {
                (within.clone(), around(look, what, within.as_deref()))
            }
            _ => (None, look.parts.as_slice()),
        };
        let mut rows = Vec::new();
        for part in parts {
            let value = part.value.as_deref().filter(|text| !text.trim().is_empty());
            let Some(text) = value.or_else(|| named(part)) else {
                continue;
            };
            let told = match value {
                Some(value) => self.words.held(&part.name, value),
                None => self.words.told(text),
            };
            let left = at_first.get_mut(text.trim());
            let is_new = left.is_none_or(|left| {
                let was_there = *left > 0;
                *left = left.saturating_sub(1);
                !was_there
            });
            if is_new || within.is_some() {
                rows.push(SeenRow {
                    text: shortened(told),
                    is_new,
                });
            }
        }
        let over = rows.len().saturating_sub(MOST_ROWS);
        rows.drain(..over);
        SeenRows {
            within: within.map(|within| self.words.told(&within)),
            rows,
        }
    }
}

/// The parts below the last one named `within` that stands around `what`; all of them without one.
fn around<'a>(look: &'a LookSeen, what: &str, within: Option<&str>) -> &'a [PartSeen] {
    let all = look.parts.as_slice();
    let Some((within, at)) = within.zip(reads(look, what).last()) else {
        return all;
    };
    let before = all.get(..at).unwrap_or_default();
    let Some(top) = before.iter().rposition(|part| part.name == within) else {
        return all;
    };
    let below = all.get(top + 1..).unwrap_or_default();
    let depth = all.get(top).map_or(0, |part| part.depth);
    let end = below.iter().position(|part| part.depth <= depth);
    below.get(..end.unwrap_or(below.len())).unwrap_or_default()
}

fn named(part: &PartSeen) -> Option<&str> {
    Some(part.name.as_str()).filter(|name| !name.trim().is_empty())
}

/// How many parts read exactly as each text.
fn texts(look: &LookSeen) -> HashMap<String, usize> {
    let mut times = HashMap::new();
    for part in look.parts.iter().filter(|part| part.whole) {
        let of_part: HashSet<&str> = [Some(part.name.as_str()), part.value.as_deref()]
            .into_iter()
            .flatten()
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .collect();
        for text in of_part {
            *times.entry(text.to_owned()).or_default() += 1;
        }
    }
    times
}

fn shortened(text: impl AsRef<str>) -> String {
    text.as_ref().chars().take(LONGEST_TEXT).collect()
}

#[cfg(test)]
mod tests {
    use hand_rules::acts::PartRef;
    use hand_rules::wire::ToldOf;

    use super::*;
    use crate::planted::{changed, look};

    fn press(name: &str) -> HandAct {
        HandAct::Press {
            part: PartRef {
                name: name.into(),
                role: None,
                id: None,
            },
        }
    }

    fn seen(outcome: Outcome) -> ActSeen {
        let ToldOf::Act { seen, .. } = changed(outcome) else {
            unreachable!("an act is told as one");
        };
        seen
    }

    #[test]
    fn a_step_takes_its_number_from_the_last_and_eighty_letters_of_its_part() {
        let mut run = Run::begin(0, KeptWords::default());
        let act = press(&"가".repeat(100));
        let first = run.next(&act);
        assert_eq!((first.n, first.part.chars().count()), (1, 80));
        run.sent(first);
        run.became(&act, Life(1), Some(seen(Outcome::NothingChanged)), 1);
        assert_eq!(run.steps[0].became, Became::Nothing);
        assert_eq!(run.steps[0].what.as_deref(), Some("Sent"));
        assert_eq!(run.next(&act).n, 2);
    }

    #[test]
    fn a_look_counts_only_for_the_helper_that_made_it() {
        let mut run = Run::begin(0, KeptWords::default());
        run.saw(Life(1), look(&["Send"]), 1);
        assert!(run.has_looked(Life(1)) && !run.has_looked(Life(2)));
        run.forget_the_look();
        assert!(!run.has_looked(Life(1)));
    }

    #[test]
    fn an_act_that_is_kept_back_takes_the_name_a_stop_gave_it_away() {
        let mut run = Run::begin(0, KeptWords::default());
        run.sent(run.next(&press("Send")));
        assert_eq!(run.is_stopped().as_deref(), Some("Send"));
        assert_eq!(run.was_not_sent(), Some(1));
        assert_eq!(run.was_not_sent(), None);
        // Its number goes to the next one, which no stop has met.
        run.sent(run.next(&press("Save")));
        run.became(&press("Save"), Life(1), Some(seen(Outcome::Changed)), 1);
        let ended = run.ended(None, HowItEnded::Stopped);
        assert_eq!(ended.ending, Ending::Stopped { sent: None });
    }

    #[test]
    fn the_rows_of_the_last_look_are_what_the_first_had_not() {
        let mut run = Run::begin(0, KeptWords::default());
        run.saw(Life(1), look(&["Send", "Cancel"]), 1);
        run.sent(run.next(&press("Send")));
        run.became(&press("Send"), Life(1), Some(seen(Outcome::Changed)), 2);
        let last = (Life(2), look(&["Send", "Send", "Sent"]));
        let ended = run.ended(Some(&last), HowItEnded::TurnOver);
        let rows = ended.seen.expect("it was looked at").rows;
        let texts: Vec<_> = rows
            .iter()
            .map(|row| (row.text.as_str(), row.is_new))
            .collect();
        assert_eq!(texts, [("Send", true), ("Sent", true)]);
    }
}
