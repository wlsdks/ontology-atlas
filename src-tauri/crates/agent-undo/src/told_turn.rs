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
    ChangeFiles {
        /// Below the folder.
        paths: Vec<String>,
    },
}

/// One write, by the texts on both of its ends. `None` is no file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Replaced {
    /// Below the folder.
    pub path: String,
    pub before: Option<String>,
    pub before_is: BeforeIs,
    pub after: Option<String>,
}

/// How much of the text that a tool wrote over is known.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BeforeIs {
    AsItStood,
    /// Without how its lines ended, or whether it had a byte order mark.
    ItsWordsAlone,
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
    /// Atlas made no copy of the file. Only an answer says so: a record names another reason, which an earlier
    /// Atlas can read.
    NotCopied,
}

/// Since the turn began. It is told again with each look at the folder, so a look that failed costs nothing.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ToldTurn {
    calls: BTreeMap<String, Call>,
    /// Since the last look, in the order in which their calls ended.
    writes: Vec<ToldWrite>,
    /// Calls of Atlas's own server that it finished, and of which nobody told that they ended.
    finished_by_the_server: usize,
    is_heard_in_part: bool,
    is_over: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Call {
    may: CallMay,
    /// Once it ended, the files of which it said what it wrote, folded.
    ended: Option<BTreeSet<String>>,
    began: Began,
}

/// Whether what a call wrote can stand already in the copy with which the turn begins.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Began {
    AfterTheCopy,
    PerhapsBefore,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum CallState {
    NotEnded,
    SaidWhatItWrote,
    SaidNothing,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ToldWrite {
    pub(crate) replaced: Replaced,
    pub(crate) began: Began,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Whose {
    /// The agent's from `since` on. Where that is not what stood before, `before_it` says who wrote it.
    TheAgents {
        since: Option<String>,
        since_is: BeforeIs,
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
        self.begins(call, may, Began::AfterTheCopy);
    }

    /// Nobody could make it wait for the copy.
    pub fn may_have_begun(&mut self, call: &str, may: CallMay) {
        self.begins(call, may, Began::PerhapsBefore);
    }

    fn begins(&mut self, call: &str, may: CallMay, began: Began) {
        let ended = None;
        let call_told = Call { may, ended, began };
        self.calls.insert(call.to_owned(), call_told);
    }

    /// It was refused, so it changed nothing.
    pub fn never_ran(&mut self, call: &str) {
        self.calls.remove(call);
    }

    /// With what the files that it was given held before and hold now, as far as that is known.
    pub fn ended(&mut self, call: &str, replaced: impl IntoIterator<Item = Replaced>) {
        let Some(ended) = self.calls.get_mut(call) else {
            self.is_heard_in_part = true;
            return;
        };
        let began = ended.began;
        let mut said_of = BTreeSet::new();
        for replaced in replaced {
            said_of.insert(folded_name(&replaced.path));
            self.writes.push(ToldWrite { replaced, began });
        }
        ended.ended = Some(said_of);
        self.settle_what_the_server_finished();
    }

    /// By Atlas's own tools, in their order, and how many of their calls the server finished: each of those
    /// left a receipt for all that it wrote.
    pub fn receipts(&mut self, receipts: impl IntoIterator<Item = Replaced>, finished: usize) {
        let mut of_the_server = self.calls.values().filter(|call| call.leaves_receipts());
        let began = if of_the_server.all(|call| call.began == Began::AfterTheCopy) {
            Began::AfterTheCopy
        } else {
            Began::PerhapsBefore
        };
        let receipts = receipts.into_iter();
        self.writes
            .extend(receipts.map(|replaced| ToldWrite { replaced, began }));
        self.finished_by_the_server += finished;
        self.settle_what_the_server_finished();
    }

    /// The server does not say which call it finished, so one that ended stays in doubt for as long as fewer
    /// were finished than ended.
    fn settle_what_the_server_finished(&mut self) {
        let finished = &mut self.finished_by_the_server;
        self.calls.retain(|_, call| {
            let is_settled = *finished > 0 && call.leaves_receipts() && call.ended.is_some();
            *finished -= usize::from(is_settled);
            !is_settled
        });
    }

    pub fn missed_something(&mut self) {
        self.is_heard_in_part = true;
    }

    /// Nothing more will be told of it.
    pub(crate) fn at_its_end(mut self) -> Self {
        self.is_over = true;
        self
    }

    /// The store has them now. Kept longer, one could prove what somebody wrote again since.
    pub fn is_looked_at(&mut self) {
        self.writes.clear();
    }

    /// Of the calls that have not ended.
    pub fn files_still_written(&self) -> Vec<String> {
        let running = self.calls.values().filter(|call| call.ended.is_none());
        let files = running.filter_map(|call| match &call.may {
            CallMay::ChangeFiles { paths } => Some(paths),
            _ => None,
        });
        files.flatten().cloned().collect()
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
        for call in calls.values_mut() {
            call.began = Began::PerhapsBefore;
        }
        Self {
            calls,
            ..Self::default()
        }
    }

    /// `self` was told first, and the look for it failed.
    pub(crate) fn then(self, later: Self) -> Self {
        let mut writes = self.writes;
        writes.extend(later.writes);
        Self {
            // The end of a turn that nobody told of knows none.
            calls: if later.calls.is_empty() {
                self.calls
            } else {
                later.calls
            },
            writes,
            finished_by_the_server: later.finished_by_the_server,
            is_heard_in_part: self.is_heard_in_part || later.is_heard_in_part,
            is_over: later.is_over,
        }
    }

    pub(crate) const fn is_the_end(&self) -> bool {
        self.is_over
    }

    pub(crate) fn writes(&self) -> &[ToldWrite] {
        &self.writes
    }

    /// Whether a call that may have written the file goes on: what it says of that is still to come.
    pub(crate) fn may_say_more_of(&self, path: &str) -> bool {
        let path = folded_name(path);
        let mut calls = self.calls.values();
        !self.is_over
            && calls.any(|call| {
                call.ended.is_none()
                    && match &call.may {
                        CallMay::ChangeWithReceipts => true,
                        CallMay::ChangeFiles { .. } => call.is_given(&path),
                        CallMay::RunACommand | CallMay::ChangeUntold => false,
                    }
            })
    }

    /// Why nobody can tell yet.
    pub(crate) fn why_it_is_open(&self, path: &str) -> WhyCannotTell {
        match self.can_be_of(path, |_| true) {
            NotTheAgents::CannotTell(why) => why,
            NotTheAgents::Others => WhyCannotTell::ToolWithoutProof,
        }
    }

    /// `writes` are those of the file, in the order in which their calls ended.
    pub(crate) fn whose(&self, file: &GroupFile, writes: &[ToldWrite]) -> Whose {
        let writes: Vec<&Replaced> = (writes.iter().map(|write| &write.replaced))
            .filter(|one| one.before != one.after)
            .collect();
        let Some(start) = start_of(&writes, file.after.as_deref()) else {
            return Whose::Not(self.can_be_of(&file.path, |_| true));
        };
        let in_words_alone = |one: &&Replaced| {
            one.before.as_deref() == start.text && one.before_is == BeforeIs::ItsWordsAlone
        };
        Whose::TheAgents {
            since: start.text.map(str::to_owned),
            since_is: if writes.iter().any(in_words_alone) {
                BeforeIs::ItsWordsAlone
            } else {
                BeforeIs::AsItStood
            },
            before_it: if start.is_over_an_earlier_write {
                NotTheAgents::CannotTell(WhyCannotTell::OverTheAgents)
            } else {
                // What the others wrote is known, and is none of it.
                self.can_be_of(&file.path, |state| state != CallState::SaidWhatItWrote)
            },
        }
    }

    /// Whose a change of the file is that no text proves, by the calls that can have made it. Of those that
    /// were given the file, the ones that `is_asked`.
    fn can_be_of(&self, path: &str, is_asked: impl Fn(CallState) -> bool) -> NotTheAgents {
        let path = folded_name(path);
        let mut given = BTreeSet::new();
        let mut is_since_a_command = false;
        let mut is_since_an_untold_tool = false;
        for call in self.calls.values() {
            match &call.may {
                CallMay::RunACommand => is_since_a_command = true,
                CallMay::ChangeUntold | CallMay::ChangeWithReceipts => {
                    is_since_an_untold_tool = true;
                }
                CallMay::ChangeFiles { .. } => {
                    let state = call.state_of(&path);
                    if call.is_given(&path) && is_asked(state) {
                        given.insert(state);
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

impl Call {
    fn leaves_receipts(&self) -> bool {
        self.may == CallMay::ChangeWithReceipts
    }

    fn is_given(&self, folded: &str) -> bool {
        matches!(&self.may, CallMay::ChangeFiles { paths }
            if paths.iter().any(|path| folded_name(path) == folded))
    }

    fn state_of(&self, folded: &str) -> CallState {
        match &self.ended {
            None => CallState::NotEnded,
            Some(said_of) if said_of.contains(folded) => CallState::SaidWhatItWrote,
            Some(_) => CallState::SaidNothing,
        }
    }
}

/// The text on which the agent's part of a change began.
struct Start<'a> {
    text: Option<&'a str>,
    /// A tool wrote the file before that as well, and what it left is not that text.
    is_over_an_earlier_write: bool,
}

/// Back from what stands, through each write that left it, to the text that no tool wrote. `None` where no
/// write of a tool left what stands, or all of them together come back to it.
fn start_of<'a>(writes: &[&'a Replaced], stands: Option<&'a str>) -> Option<Start<'a>> {
    let start = start_of_all(writes, stands);
    let start = start.or_else(|| start_in_their_order(writes, stands));
    start.filter(|start| start.text != stands)
}

/// Where the writes, each of them once, lead in one line to what stands: then nobody else wrote in between,
/// whichever of their calls ended first.
fn start_of_all<'a>(writes: &[&'a Replaced], stands: Option<&'a str>) -> Option<Start<'a>> {
    let mut left_less_found = BTreeMap::<Option<&str>, isize>::new();
    for one in writes {
        *left_less_found.entry(one.before.as_deref()).or_default() += 1;
        *left_less_found.entry(one.after.as_deref()).or_default() -= 1;
    }
    left_less_found.retain(|_, more| *more != 0);
    let start = if left_less_found.is_empty() {
        stands
    } else {
        let (start, _) = left_less_found.iter().find(|(_, more)| **more == 1)?;
        let is_one_line = left_less_found.len() == 2 && left_less_found.get(&stands) == Some(&-1);
        is_one_line.then_some(*start)?
    };
    let mut reached = BTreeSet::from([start]);
    let mut apart: Vec<&Replaced> = writes.to_vec();
    while !apart.is_empty() {
        let known = apart.len();
        apart.retain(|one| {
            let is_reached = reached.contains(&one.before.as_deref());
            if is_reached {
                reached.insert(one.after.as_deref());
            }
            !is_reached
        });
        if apart.len() == known {
            return None;
        }
    }
    (!writes.is_empty()).then_some(Start {
        text: start,
        is_over_an_earlier_write: false,
    })
}

fn start_in_their_order<'a>(writes: &[&'a Replaced], stands: Option<&'a str>) -> Option<Start<'a>> {
    let mut text = None;
    let mut is_over_an_earlier_write = false;
    for one in writes.iter().rev() {
        if one.after.as_deref() == text.unwrap_or(stands) {
            text = Some(one.before.as_deref());
        } else {
            is_over_an_earlier_write = true;
        }
    }
    text.map(|text| Start {
        text,
        is_over_an_earlier_write,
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
            before_is: BeforeIs::AsItStood,
            after: hash(after),
        }
    }

    fn edits(steps: &[(&str, &str)]) -> ToldTurn {
        let mut told = ToldTurn::default();
        for (number, (before, after)) in steps.iter().enumerate() {
            let call = number.to_string();
            let path = "a.md".to_owned();
            told.may_begin(&call, CallMay::ChangeFiles { paths: vec![path] });
            told.ended(&call, Some(replaced(before, after)));
        }
        told
    }

    fn since(text: &str, before_it: NotTheAgents) -> Whose {
        Whose::TheAgents {
            since: hash(text),
            since_is: BeforeIs::AsItStood,
            before_it,
        }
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
            // Two calls at once, whose ends came the other way round.
            (&[("2", "3"), ("1", "2")], ("1", "3"), theirs("1")),
            (&[("person", "2"), ("2", "1")], ("1", "1"), theirs("person")),
            (
                &[("1", "2"), ("person", "1"), ("1", "3")],
                ("1", "3"),
                since("person", over),
            ),
            (
                &[("person", "2"), ("2", "person")],
                ("1", "person"),
                doubt(WhyCannotTell::OverTheAgents),
            ),
            (
                &[("1", "2")],
                ("1", "person"),
                doubt(WhyCannotTell::OverTheAgents),
            ),
        ] {
            let told = edits(steps);
            let whose = told.whose(&change(before, after), told.writes());
            assert_eq!(whose, is, "{steps:?} of {before} to {after}");
        }
    }

    #[test]
    fn what_no_text_proves_is_a_doubt_from_the_first_call_on_that_can_have_made_it() {
        let file = change("1", "2");
        let mut told = ToldTurn::default();
        assert_eq!(told.whose(&file, &[]), OTHERS);
        let path = "b.md".to_owned();
        told.may_begin("other file", CallMay::ChangeFiles { paths: vec![path] });
        assert_eq!(told.whose(&file, &[]), OTHERS);
        for (may, why) in [
            (CallMay::ChangeUntold, WhyCannotTell::ToolWithoutProof),
            (CallMay::RunACommand, WhyCannotTell::SinceACommand),
        ] {
            told.may_begin("one", may);
            assert_eq!(told.whose(&file, &[]), doubt(why));
            told.ended("one", None);
            assert_eq!(told.whose(&file, &[]), doubt(why), "it may go on");
            told.never_ran("one");
            assert_eq!(told.whose(&file, &[]), OTHERS);
        }
        told.may_begin("map", CallMay::ChangeWithReceipts);
        assert_eq!(
            told.whose(&file, &[]),
            doubt(WhyCannotTell::ToolWithoutProof)
        );
        told.ended("map", None);
        assert_eq!(
            told.whose(&file, &[]),
            doubt(WhyCannotTell::ToolWithoutProof)
        );
        told.receipts([], 1);
        assert_eq!(told.whose(&file, &[]), OTHERS);
        told.ended("never told of", None);
        assert_eq!(told.whose(&file, &[]), doubt(WhyCannotTell::NotHeard));
    }

    #[test]
    fn the_next_turn_knows_of_what_may_go_on() {
        let mut told = edits(&[("1", "2")]);
        told.may_begin("command", CallMay::RunACommand);
        let whose = |goes_on: &[String], programs| {
            let next = told.left_to_the_next(goes_on, programs);
            next.whose(&change("1", "2"), next.writes())
        };
        let since_a_command = || doubt(WhyCannotTell::SinceACommand);
        assert_eq!(whose(&[], LeftRunning::Nothing), OTHERS);
        assert_eq!(whose(&[], LeftRunning::Perhaps), since_a_command());
        let command = ["command".to_owned()];
        assert_eq!(whose(&command, LeftRunning::Nothing), since_a_command());
    }
}
