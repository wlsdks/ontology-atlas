//! What was told of a turn's calls, and what of its changes that proves. A change is the agent's only by
//! its texts: the one that stood before is what a tool replaced, and the one that stands is what it left.
//! No time is asked of the disk or of a clock: neither can tell two writers of one moment apart.

use std::collections::{BTreeMap, BTreeSet};

use atlas_contract::PageType;
use confined_files::folded_name;
use serde::{Deserialize, Serialize};

use crate::conversation_record::GroupFile;

/// What a call was let go to do.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CallMay {
    /// It says nothing of the files it changes, and may leave a program behind that goes on.
    RunACommand,
    /// Of a tool whose files nobody is told of. Its server may go on after the call.
    ChangeUntold,
    /// Atlas's own tools leave a receipt for each file.
    ChangeWithReceipts,
    ChangeFile {
        /// Below the folder.
        path: String,
    },
}

/// One write, by the texts on both of its ends. `None` is no file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Replaced {
    /// Below the folder.
    pub path: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

/// Why nobody can tell who made a change.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
#[serde(rename_all = "kebab-case")]
pub enum WhyCannotTell {
    /// It came while a command of the turn ran or after one, which may have left something running.
    SinceACommand,
    /// A tool of the agent wrote the file, and what stands is not what it left.
    OverTheAgents,
    /// A tool of the agent may have written it, and nothing says what the tool wrote.
    ToolWithoutProof,
    /// Not everything that happened in the turn was heard.
    NotHeard,
}

/// Since the turn began. It is told again with each look at the folder, so a look that failed costs nothing.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ToldTurn {
    calls: BTreeMap<String, Call>,
    /// Since the last look, in the order in which their calls ended.
    replaced: Vec<Replaced>,
    is_heard_in_part: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Call {
    may: CallMay,
    state: CallState,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum CallState {
    NotEnded,
    SaidWhatItWrote,
    SaidNothing,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Whose {
    /// The agent's from `since` on. Where that is not what the last look found, `before_it` says who wrote it.
    TheAgents {
        since: Option<String>,
        before_it: NotTheAgents,
    },
    Not(NotTheAgents),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NotTheAgents {
    Others,
    CannotTell(WhyCannotTell),
}

impl ToldTurn {
    pub fn may_begin(&mut self, call: &str, may: CallMay) {
        let state = CallState::NotEnded;
        self.calls.insert(call.to_owned(), Call { may, state });
    }

    /// It was refused, so it changed nothing.
    pub fn never_ran(&mut self, call: &str) {
        self.calls.remove(call);
    }

    /// With what the one file that it was given held before and holds now, where that is known.
    pub fn ended(&mut self, call: &str, replaced: Option<Replaced>) {
        let state = match replaced {
            Some(_) => CallState::SaidWhatItWrote,
            None => CallState::SaidNothing,
        };
        match self.calls.get_mut(call) {
            Some(Call {
                may: CallMay::ChangeWithReceipts,
                ..
            }) => {
                self.calls.remove(call);
            }
            Some(call) => call.state = state,
            None => self.is_heard_in_part = true,
        }
        self.replaced.extend(replaced);
    }

    /// By Atlas's own tools, in their order.
    pub fn receipts(&mut self, receipts: impl IntoIterator<Item = Replaced>) {
        self.replaced.extend(receipts);
    }

    pub fn missed_something(&mut self) {
        self.is_heard_in_part = true;
    }

    /// A look recorded what they prove. Kept longer, one could prove what somebody wrote again since.
    pub fn is_looked_at(&mut self) {
        self.replaced.clear();
    }

    /// What of it the next turn has to know: `goes_on` are the calls that run still.
    #[must_use]
    pub fn left_to_the_next(&self, goes_on: &[String], programs: LeftRunning) -> Self {
        let mut calls = self.calls.clone();
        calls.retain(|name, call| {
            goes_on.contains(name)
                || programs == LeftRunning::Perhaps
                    && matches!(call.may, CallMay::RunACommand | CallMay::ChangeUntold)
        });
        Self {
            calls,
            ..Self::default()
        }
    }

    /// `self` was told first, and the look for it failed.
    pub(crate) fn then(self, later: Self) -> Self {
        let mut replaced = self.replaced;
        replaced.extend(later.replaced);
        Self {
            calls: later.calls,
            replaced,
            is_heard_in_part: self.is_heard_in_part || later.is_heard_in_part,
        }
    }

    pub(crate) fn proves(&self, file: &GroupFile) -> bool {
        matches!(self.whose(file), Whose::TheAgents { .. })
    }

    pub(crate) fn whose(&self, file: &GroupFile) -> Whose {
        let path = folded_name(&file.path);
        let writes: Vec<&Replaced> = (self.replaced.iter())
            .filter(|one| folded_name(&one.path) == path)
            .collect();
        match start_of(&writes, file) {
            Some(start) => Whose::TheAgents {
                since: start.text,
                before_it: if start.is_over_an_earlier_write {
                    NotTheAgents::CannotTell(WhyCannotTell::OverTheAgents)
                } else {
                    self.can_be_of(None)
                },
            },
            None => Whose::Not(self.can_be_of(Some(&path))),
        }
    }

    /// Whose a change is that no text proves, by the calls that can have made it. With a `file`, by those
    /// it was given to as well.
    fn can_be_of(&self, file: Option<&str>) -> NotTheAgents {
        let mut given = BTreeSet::new();
        let mut is_since_a_command = false;
        let mut is_since_an_untold_tool = false;
        for call in self.calls.values() {
            match &call.may {
                CallMay::RunACommand => is_since_a_command = true,
                CallMay::ChangeUntold | CallMay::ChangeWithReceipts => {
                    is_since_an_untold_tool = true;
                }
                CallMay::ChangeFile { path } => {
                    if file == Some(folded_name(path).as_str()) {
                        given.insert(call.state);
                    }
                }
            }
        }
        let why = if given.contains(&CallState::SaidWhatItWrote) {
            WhyCannotTell::OverTheAgents
        } else if is_since_a_command {
            WhyCannotTell::SinceACommand
        } else if is_since_an_untold_tool || !given.is_empty() {
            WhyCannotTell::ToolWithoutProof
        } else if self.is_heard_in_part {
            WhyCannotTell::NotHeard
        } else {
            return NotTheAgents::Others;
        };
        NotTheAgents::CannotTell(why)
    }
}

/// The text on which the agent's part of a change began.
struct Start {
    text: Option<String>,
    /// A tool wrote the file before that as well, and what it left is not that text.
    is_over_an_earlier_write: bool,
}

/// Back from what stands, through each write that left it, to the text that no tool wrote. `writes` are those
/// of the file, in their order.
fn start_of(writes: &[&Replaced], file: &GroupFile) -> Option<Start> {
    let mut earlier = writes;
    let mut stands = &file.after;
    let mut text = None;
    while let Some(last) = earlier.iter().rposition(|one| one.after == *stands) {
        let (before_it, from_it) = earlier.split_at(last);
        stands = &from_it.first()?.before;
        text = Some(stands);
        earlier = before_it;
        if *stands == file.before {
            break;
        }
    }
    Some(Start {
        is_over_an_earlier_write: *text? != file.before && !earlier.is_empty(),
        text: text?.clone(),
    })
}

/// Whether a program that a command of the turn started may go on after it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LeftRunning {
    Nothing,
    Perhaps,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hash(text: &str) -> Option<String> {
        (!text.is_empty()).then(|| text.to_owned())
    }

    fn change(before: &str, after: &str) -> GroupFile {
        GroupFile {
            path: "a.md".into(),
            before: hash(before),
            after: hash(after),
            before_mode: None,
        }
    }

    fn replaced(before: &str, after: &str) -> Replaced {
        Replaced {
            path: "a.md".into(),
            before: hash(before),
            after: hash(after),
        }
    }

    fn edits(steps: &[(&str, &str)]) -> ToldTurn {
        let mut told = ToldTurn::default();
        for (number, (before, after)) in steps.iter().enumerate() {
            let call = number.to_string();
            let path = "a.md".to_owned();
            told.may_begin(&call, CallMay::ChangeFile { path });
            told.ended(&call, Some(replaced(before, after)));
        }
        told
    }

    fn since(text: &str, before_it: NotTheAgents) -> Whose {
        let since = hash(text);
        Whose::TheAgents { since, before_it }
    }

    const fn doubt(why: WhyCannotTell) -> Whose {
        Whose::Not(NotTheAgents::CannotTell(why))
    }

    const OTHERS: Whose = Whose::Not(NotTheAgents::Others);

    #[test]
    fn a_change_is_the_agent_s_by_the_texts_on_both_ends_through_every_write_between() {
        let over = NotTheAgents::CannotTell(WhyCannotTell::OverTheAgents);
        let theirs = |text| since(text, NotTheAgents::Others);
        for (steps, (before, after), is) in [
            (&[("1", "2")][..], ("1", "2"), theirs("1")),
            (&[("", "2")], ("", "2"), theirs("")),
            (&[("1", "2"), ("2", "3")], ("1", "3"), theirs("1")),
            (
                &[("1", "2"), ("2", "1"), ("1", "2")],
                ("1", "2"),
                theirs("1"),
            ),
            (&[("person", "2")], ("1", "2"), theirs("person")),
            (
                &[("1", "2"), ("person", "2")],
                ("1", "2"),
                since("person", over),
            ),
            (
                &[("1", "2"), ("person", "3")],
                ("1", "3"),
                since("person", over),
            ),
            (
                &[("1", "2")],
                ("1", "person"),
                doubt(WhyCannotTell::OverTheAgents),
            ),
        ] {
            let whose = edits(steps).whose(&change(before, after));
            assert_eq!(whose, is, "{steps:?} of {before} to {after}");
        }
    }

    #[test]
    fn what_no_text_proves_is_a_doubt_from_the_first_call_on_that_can_have_made_it() {
        let file = change("1", "2");
        let mut told = ToldTurn::default();
        assert_eq!(told.whose(&file), OTHERS);
        let path = "b.md".to_owned();
        told.may_begin("other file", CallMay::ChangeFile { path });
        assert_eq!(told.whose(&file), OTHERS);
        for (may, why) in [
            (CallMay::ChangeUntold, WhyCannotTell::ToolWithoutProof),
            (CallMay::RunACommand, WhyCannotTell::SinceACommand),
        ] {
            told.may_begin("one", may);
            assert_eq!(told.whose(&file), doubt(why));
            told.ended("one", None);
            assert_eq!(told.whose(&file), doubt(why), "it may go on");
            told.never_ran("one");
            assert_eq!(told.whose(&file), OTHERS);
        }
        told.may_begin("map", CallMay::ChangeWithReceipts);
        assert_eq!(told.whose(&file), doubt(WhyCannotTell::ToolWithoutProof));
        told.ended("map", None);
        assert_eq!(told.whose(&file), OTHERS);
        told.ended("never told of", None);
        assert_eq!(told.whose(&file), doubt(WhyCannotTell::NotHeard));
    }

    #[test]
    fn the_next_turn_knows_of_what_may_go_on() {
        let mut told = edits(&[("1", "2")]);
        told.may_begin("command", CallMay::RunACommand);
        let whose = |goes_on: &[String], programs| {
            let next = told.left_to_the_next(goes_on, programs);
            next.whose(&change("1", "2"))
        };
        let since_a_command = || doubt(WhyCannotTell::SinceACommand);
        assert_eq!(whose(&[], LeftRunning::Nothing), OTHERS);
        assert_eq!(whose(&[], LeftRunning::Perhaps), since_a_command());
        let command = ["command".to_owned()];
        assert_eq!(whose(&command, LeftRunning::Nothing), since_a_command());
    }
}
