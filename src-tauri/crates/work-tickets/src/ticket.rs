//! What a ticket says, as it is read from its file. Who wrote each part decides how far it can be
//! trusted: the words are an agent's or a person's, and the commits are Git's.

use std::collections::HashSet;
use std::fmt;
use std::num::NonZeroU32;
use std::path::PathBuf;

use atlas_contract::Moment;

use crate::follow::MentionedUid;
use crate::scope::Scope;

/// So many of the tickets behind a line are named by the one that settles it.
pub const MOST_SEEN_IN: usize = 20;
const TICKET: &str = "T-";
const LINE: &str = "L";

/// `T-214`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct TicketNumber(NonZeroU32);

/// `L1`: a line of `## Left out` or `## Not checked`. The numbers run through both, and none is used twice.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct LineId(NonZeroU32);

fn number_behind(prefix: &str, text: &str) -> Option<NonZeroU32> {
    let digits = text.strip_prefix(prefix)?;
    let is_plain = digits.bytes().all(|byte| byte.is_ascii_digit()) && !digits.starts_with('0');
    digits.parse().ok().filter(|_| is_plain)
}

impl TicketNumber {
    pub fn new(number: u32) -> Option<Self> {
        NonZeroU32::new(number).map(Self)
    }

    /// Reads `T-214` alone.
    pub fn parse(text: &str) -> Option<Self> {
        number_behind(TICKET, text).map(Self)
    }

    pub fn get(self) -> u32 {
        self.0.get()
    }
}

impl LineId {
    pub fn new(number: u32) -> Option<Self> {
        NonZeroU32::new(number).map(Self)
    }

    /// Reads `L1` alone.
    pub fn parse(text: &str) -> Option<Self> {
        number_behind(LINE, text).map(Self)
    }

    pub fn get(self) -> u32 {
        self.0.get()
    }
}

impl fmt::Display for TicketNumber {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{TICKET}{}", self.0)
    }
}

impl fmt::Display for LineId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{LINE}{}", self.0)
    }
}

/// A line that was left in a ticket, written as `T-460 L1`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct LeftLine {
    pub ticket: TicketNumber,
    pub line: LineId,
}

impl LeftLine {
    pub fn parse(text: &str) -> Option<Self> {
        let (ticket, line) = text.trim().split_once(' ')?;
        Some(Self {
            ticket: TicketNumber::parse(ticket)?,
            line: LineId::parse(line.trim_start())?,
        })
    }
}

impl fmt::Display for LeftLine {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{} {}", self.ticket, self.line)
    }
}

/// Who made the ticket.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WrittenBy {
    Agent,
    Person,
    /// A task started in Atlas.
    Start,
}

/// Whose words `asked` holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AskedIs {
    TheirWords,
    MySummary,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Met {
    Met,
    NotMet,
    NotChecked,
}

/// Who can settle a line that was left.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SettledBy {
    Agent,
    Person,
    AnotherComputer,
}

/// A word an agent gave of one point of `done_when`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Check {
    pub at: Moment,
    pub by: Option<String>,
    pub how: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DoneWhen {
    pub text: String,
    pub met: Met,
    /// Every word on it, the newest last. [`Self::met`] is what that one said.
    pub checks: Vec<Check>,
}

impl DoneWhen {
    pub fn last_check(&self) -> Option<&Check> {
        self.checks.last()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Widened {
    pub at: Moment,
    pub by: Option<String>,
    pub may_change: Vec<Scope>,
    pub why: String,
}

/// The work went on in another branch.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WentOn {
    pub at: Moment,
    pub branch: String,
    /// None where the worktree had no branch checked out before.
    pub from: Option<String>,
}

/// A line of `## Found`. One written by hand may have no time.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Finding {
    pub at: Option<Moment>,
    /// The agent whose word it is, where it is another than the ticket's; so of every line.
    pub by: Option<String>,
    pub text: String,
}

/// A line of `## Did` or `## Decided`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Said {
    pub by: Option<String>,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Left {
    pub line: LineId,
    /// Two or three words for the habit or the part, the same in every ticket.
    pub about: String,
    pub settled_by: Option<SettledBy>,
    pub by: Option<String>,
    pub text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SettledAs {
    /// Another ticket takes it up.
    Ticket(TicketNumber),
    NotNeeded,
    /// What settled it was taken back.
    OpenAgain,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Settled {
    pub at: Moment,
    pub line: LineId,
    pub how: SettledAs,
}

/// The commit of main that has the work.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Landed {
    pub commit: String,
    pub at: Option<Moment>,
}

/// Tickets for one part of the code often changed another one too, and this ticket is to settle that.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mends {
    /// What those tickets were meant for.
    pub from: Scope,
    /// What they changed as well.
    pub to: Scope,
    /// The newest of them as it was written, at most [`MOST_SEEN_IN`].
    pub seen_in: Vec<TicketNumber>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ticket {
    pub number: TicketNumber,
    pub id: String,
    pub written_by: WrittenBy,
    pub written: Moment,
    /// When its work began: with the ticket, or once an agent took it. None until then.
    pub began: Option<Moment>,
    pub agent: Option<String>,
    /// Absent of a worktree with no branch checked out.
    pub branch: Option<String>,
    /// Absent until an agent took it.
    pub folder: Option<PathBuf>,
    /// The commit the worktree stood at when the work began.
    pub start: Option<String>,
    /// The commit its changes are counted from.
    pub base: Option<String>,
    /// The newest commit made in this work since it began.
    pub commit: Option<String>,
    pub landed: Option<Landed>,
    /// When it was last closed. No state: it says only that a report was given.
    pub closed: Option<Moment>,
    pub asked_is: AskedIs,
    /// The left lines of other tickets it was made of. Each is settled with it, or with the next write
    /// where the program ended between the two.
    pub from: Vec<LeftLine>,
    /// The line between two parts of the code it was written to settle, by a press of the person.
    pub mends: Option<Mends>,
    /// As it was first written; [`Self::scope`] has what was added.
    pub may_change: Vec<Scope>,
    /// `may_change` leaves out what its file names there and no build reads as a place.
    pub has_unread_place: bool,
    /// Places Git can check. What only a reader can is in [`Self::must_not`].
    pub must_not_change: Vec<Scope>,
    /// Which concept each slug meant as it was written. [`Self::followed`] reads the lists by them.
    pub concept_uids: Vec<MentionedUid>,
    pub title: String,
    pub asked: String,
    pub must_not: Vec<String>,
    pub done_when: Vec<DoneWhen>,
    pub widened: Vec<Widened>,
    /// The branches it went on in, the first one first; [`Self::branch`] is the last of them.
    pub went_on: Vec<WentOn>,
    pub found: Vec<Finding>,
    pub did: Vec<Said>,
    pub decided: Vec<Said>,
    pub left_out: Vec<Left>,
    pub not_checked: Vec<Left>,
    pub settled: Vec<Settled>,
}

impl Ticket {
    pub fn is_taken(&self) -> bool {
        self.folder.is_some()
    }

    /// A person started a task with it in Atlas, and its agent did not say yet what it may change.
    pub fn waits_for_a_plan(&self) -> bool {
        self.written_by != WrittenBy::Agent && self.is_taken() && self.may_change.is_empty()
    }

    /// All it may change by now, each place once.
    pub fn scope(&self) -> Vec<Scope> {
        let widened = self.widened.iter().flat_map(|more| &more.may_change);
        let mut stood = HashSet::new();
        let places = self.may_change.iter().chain(widened);
        places
            .filter(|place| stood.insert(*place))
            .cloned()
            .collect()
    }

    /// The places added since the start. A file in one of them breaks no promise of the start.
    pub fn scope_added(&self) -> Vec<Scope> {
        let widened = self.widened.iter().flat_map(|more| &more.may_change);
        widened.cloned().collect()
    }

    /// When the scope was first widened into `place`, or into a part of it.
    pub fn widened_into(&self, place: &Scope) -> Option<Moment> {
        let into = |more: &&Widened| more.may_change.iter().any(|it| it.meets(place));
        self.widened.iter().find(into).map(|more| more.at)
    }

    /// Every line that was left, settled or not.
    pub fn left(&self) -> impl Iterator<Item = &Left> {
        self.left_out.iter().chain(&self.not_checked)
    }

    /// The last word on `line`; `None` where nothing was ever said of it.
    pub fn last_word_on(&self, line: LineId) -> Option<SettledAs> {
        let last = self.settled.iter().rfind(|one| one.line == line)?;
        Some(last.how)
    }

    /// Whether `line` is still the one `by` was made of. A write that was cut short leaves one it never settled.
    pub fn lets(&self, line: LineId, by: TicketNumber) -> bool {
        let last = self.last_word_on(line);
        last.is_none_or(|how| how == SettledAs::Ticket(by))
    }

    /// What settled `line`, by the last word on it.
    pub fn settled_as(&self, line: LineId) -> Option<SettledAs> {
        self.last_word_on(line)
            .filter(|how| *how != SettledAs::OpenAgain)
    }

    /// The lines that were left and that nothing settled.
    pub fn open_lines(&self) -> impl Iterator<Item = &Left> {
        self.left()
            .filter(|left| self.settled_as(left.line).is_none())
    }

    /// When its agent last wrote in it, or when it was written. What settles a line is no work on the ticket.
    pub fn last_word(&self) -> Moment {
        let widened = self.widened.iter().map(|more| more.at);
        let found = self.found.iter().filter_map(|found| found.at);
        let checks = self.done_when.iter().filter_map(DoneWhen::last_check);
        let checked = checks.map(|check| check.at);
        let words = widened.chain(found).chain(checked).chain(self.closed);
        words.chain(self.began).fold(self.written, Moment::max)
    }

    /// By when the work began and not by the number: one a person wrote long ago may be taken today.
    pub(crate) fn order(&self) -> (Option<Moment>, TicketNumber) {
        (self.began, self.number)
    }
}
