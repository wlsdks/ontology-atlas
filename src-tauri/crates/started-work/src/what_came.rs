//! What came of a task when its agent last came to rest, as it is told and as its line keeps it.

use agent_talk::{Ended, LastWords, RunsOn};
use atlas_contract::{Moment, wire};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use uuid::Uuid;

use crate::report::{AgentTold, Form, KeptWords, short_of};
use agent_talk::report::Whole;

/// Of one end of one task and no later one, also after a restart.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EndId(pub String);

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WhatCame {
    pub id: EndId,
    pub at: Moment,
    pub how: HowItEnded,
    pub told: AgentTold,
    pub settled: Settled,
    pub since: Since,
    /// How the newest turn ended, where the agent worked on behind this end. `None` where it did not,
    /// while that turn still runs, and where nothing told how it ended.
    pub last_ended: Option<LastEnded>,
}

/// Of a turn whose words do not stand, since a report stands before them.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LastEnded {
    pub at: Moment,
    pub how: HowItEnded,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HowItEnded {
    /// The agent came to rest by itself. It may have ended with a question.
    AtRest {
        still_runs: StillRuns,
    },
    BeforeItsEnd {
        why: WhyStopped,
    },
}

/// Whether a step may go on behind the agent's rest, as a server it left running does.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StillRuns {
    Nothing,
    Maybe,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WhyStopped {
    /// The person stopped the turn.
    ByThePerson,
    /// What the agent runs on gave up, as at the limit of a plan.
    Failed,
    /// Its program ended in the middle.
    AgentLeft,
    /// Atlas was closed, or heard it no more, while it worked.
    NotHeard,
}

/// What the person did with it. It never goes back.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Settled {
    Not,
    Read,
    PutAway,
}

/// Whether the agent worked on behind it without another report, which then stands for the task no more
/// than as its last one.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Since {
    Nothing,
    WentOn,
}

/// Whether Atlas asked the agent for a report as the task was started. Without that a missing one says nothing.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReportAsked {
    Yes,
    No,
}

/// The newest turn of a task's agent. When it began and ended is in milliseconds since 1970.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeptTurn {
    /// Its place among the turns of the task, counted on the line: a clock may be set back.
    pub(crate) number: u64,
    pub(crate) began_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) ended_at: Option<i64>,
    /// None while it runs, and where nothing told.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    how: Option<KeptHow>,
    /// The person went on with the task, let it be or ended it since Atlas cut this turn off, so no agent is
    /// told to go on with it again.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    is_settled: bool,
    #[serde(flatten)]
    later: Map<String, Value>,
}

/// [`WhatCame`] on the disk: the words, which are read anew each time, and what no words say.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeptEnd {
    id: Uuid,
    at: i64,
    /// The number of its turn.
    turn: u64,
    how: KeptHow,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    said: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    is_report: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    is_cut: bool,
    #[serde(default, skip_serializing_if = "KeptSettled::is_not")]
    settled: KeptSettled,
    /// Of a later build, as the line has them.
    #[serde(flatten)]
    later: Map<String, Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum KeptHow {
    AtRest,
    AtRestWithMoreRunning,
    StoppedByThePerson,
    Failed,
    AgentLeft,
    NotHeard,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum KeptSettled {
    #[default]
    Not,
    Read,
    PutAway,
}

impl KeptSettled {
    #[expect(clippy::trivially_copy_pass_by_ref, reason = "serde asks by reference")]
    fn is_not(&self) -> bool {
        *self == Self::Not
    }
}

/// What a line has under a name this build knows: in a form it knows, or in one of a later build, which
/// costs the work nothing and is written back as it was found.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub(crate) enum AsKept<T> {
    Known(T),
    Later(Value),
}

/// Orders what two builds wrote of one work.
pub(crate) trait OfATurn {
    const FIELD: &'static str;

    fn turn(&self) -> u64;

    /// `self`, which is as new as `standing` or newer, with what only that one has.
    fn with(self, standing: Self) -> Self;
}

impl OfATurn for KeptTurn {
    const FIELD: &'static str = "number";

    fn turn(&self) -> u64 {
        self.number
    }

    fn with(mut self, standing: Self) -> Self {
        if self.number == standing.number {
            if self.ended_at.is_none() && standing.ended_at.is_some() {
                (self.ended_at, self.how) = (standing.ended_at, standing.how);
            }
            self.later = standing.later;
        }
        self
    }
}

impl OfATurn for KeptEnd {
    const FIELD: &'static str = "turn";

    fn turn(&self) -> u64 {
        self.turn
    }

    fn with(mut self, standing: Self) -> Self {
        if self.id == standing.id {
            self.settled = self.settled.max(standing.settled);
            self.later = standing.later;
        } else if self.turn == standing.turn && self.how == KeptHow::NotHeard {
            // Another Atlas heard the end of the turn.
            return standing;
        }
        self
    }
}

impl<T: OfATurn> AsKept<T> {
    pub(crate) fn known(self) -> Option<T> {
        match self {
            Self::Known(it) => Some(it),
            Self::Later(_) => None,
        }
    }

    pub(crate) fn turn(&self) -> Option<u64> {
        match self {
            Self::Known(it) => Some(it.turn()),
            Self::Later(value) => value.get(T::FIELD)?.as_u64(),
        }
    }

    /// The newer of what this Atlas knows and what stands in the file.
    pub(crate) fn newer(own: Option<Self>, standing: Option<Self>) -> Option<Self> {
        match (own, standing) {
            (Some(own), Some(standing)) if own.turn() < standing.turn() => Some(standing),
            (Some(Self::Known(own)), Some(Self::Known(standing))) => {
                Some(Self::Known(own.with(standing)))
            }
            (own, standing) => own.or(standing),
        }
    }
}

impl KeptTurn {
    pub(crate) fn began(number: u64, at: i64) -> Self {
        Self {
            number,
            began_at: at,
            ended_at: None,
            how: None,
            is_settled: false,
            later: Map::new(),
        }
    }

    /// Whether the agent was at work in it as Atlas ended, and nobody went on with it since.
    pub(crate) fn waits_to_go_on(&self) -> bool {
        self.ended_at.is_none() && !self.is_settled
    }

    pub(crate) fn settle(&mut self, is_settled: bool) {
        self.is_settled = is_settled;
    }

    pub(crate) fn ended(mut self, at: i64, came: Option<&KeptEnd>) -> Self {
        self.ended_at = Some(at);
        self.how = came.map(|came| came.how).or(self.how);
        self
    }

    #[cfg(unix)]
    pub(crate) const fn is_open(&self) -> bool {
        self.ended_at.is_none()
    }

    #[cfg(unix)]
    pub(crate) fn has_failed(&self) -> bool {
        self.how == Some(KeptHow::Failed)
    }

    /// Of a line whose Atlas was closed before it heard the end.
    pub(crate) fn heard_no_more(mut self) -> Self {
        if self.ended_at.is_none() {
            self.how = Some(KeptHow::NotHeard);
        }
        self
    }

    fn last_ended(&self) -> Option<LastEnded> {
        Some(LastEnded {
            at: Moment::at_epoch_ms(self.ended_at.unwrap_or(self.began_at))?,
            how: self.how?.told(),
        })
    }
}

impl KeptHow {
    const fn told(self) -> HowItEnded {
        let still_runs = match self {
            Self::AtRest => StillRuns::Nothing,
            Self::AtRestWithMoreRunning => StillRuns::Maybe,
            Self::StoppedByThePerson => return HowItEnded::before(WhyStopped::ByThePerson),
            Self::Failed => return HowItEnded::before(WhyStopped::Failed),
            Self::AgentLeft => return HowItEnded::before(WhyStopped::AgentLeft),
            Self::NotHeard => return HowItEnded::before(WhyStopped::NotHeard),
        };
        HowItEnded::AtRest { still_runs }
    }
}

impl HowItEnded {
    const fn before(why: WhyStopped) -> Self {
        Self::BeforeItsEnd { why }
    }
}

/// How a turn of the agent came to rest, as its hooks told.
pub(crate) enum Rest {
    Told {
        how: Ended,
        last: LastWords,
        left_running: RunsOn,
    },
    AgentLeft,
    /// The terminal went on with another conversation, or something later shows that it ended.
    NotTold,
}

impl KeptEnd {
    /// None where nothing says how the turn ended.
    pub(crate) fn of(rest: &Rest, turn: u64, at: i64) -> Option<Self> {
        let how = match rest {
            Rest::AgentLeft => KeptHow::AgentLeft,
            Rest::NotTold => return None,
            Rest::Told {
                how, left_running, ..
            } => match (how, left_running) {
                (Ended::Whole, RunsOn::Nothing) => KeptHow::AtRest,
                (Ended::Whole, RunsOn::MayBe) => KeptHow::AtRestWithMoreRunning,
                (Ended::Stopped, _) => KeptHow::StoppedByThePerson,
                (Ended::Failed { .. }, _) => KeptHow::Failed,
                (Ended::NotTold, _) => return None,
            },
        };
        let mut end = Self::without_words(Uuid::new_v4(), how, turn, at);
        if let Rest::Told {
            last: LastWords::Read(message),
            ..
        } = rest
            && let Some(kept) = KeptWords::of(message)
        {
            end.is_report = kept.form == Form::Report;
            end.is_cut = kept.whole == Whole::No;
            end.said = Some(kept.text);
        }
        Some(end)
    }

    /// Of a turn that was under way as the last Atlas that heard it was closed. Its id is made of what
    /// the line has, so it stays the same without being written: another Atlas may still hear the turn.
    pub(crate) fn not_heard(work: Uuid, turn: &KeptTurn) -> Self {
        let id = Uuid::from_u128(work.as_u128() ^ u128::from(turn.number));
        Self::without_words(id, KeptHow::NotHeard, turn.number, turn.began_at)
    }

    fn without_words(id: Uuid, how: KeptHow, turn: u64, at: i64) -> Self {
        Self {
            id,
            at,
            turn,
            how,
            said: None,
            is_report: false,
            is_cut: false,
            settled: KeptSettled::Not,
            later: Map::new(),
        }
    }

    /// What stands for the task once `next` came. A report stays until another: a question asked behind
    /// it is answered in plain words, and what was left out would be gone with it. One the person put away
    /// stays for nobody, and would hide what came after it.
    pub(crate) fn followed_by(self, mut next: Self) -> Self {
        if self.turn == next.turn {
            if next.said.is_none() && self.said.is_some() {
                return self;
            }
            next.id = self.id;
            next.settled = self.settled;
            return next;
        }
        if self.is_report && !next.is_report && self.settled != KeptSettled::PutAway {
            return self;
        }
        next
    }

    pub(crate) const fn id(&self) -> Uuid {
        self.id
    }

    pub(crate) fn settle(&mut self, settled: Settled) {
        self.settled = self.settled.max(match settled {
            Settled::Not => KeptSettled::Not,
            Settled::Read => KeptSettled::Read,
            Settled::PutAway => KeptSettled::PutAway,
        });
    }

    /// As it is read from a file, which anybody may have written in.
    pub(crate) fn short(mut self) -> Self {
        self.said = self.said.as_deref().map(short_of);
        self
    }

    pub(crate) fn told(&self, last_turn: Option<&KeptTurn>) -> Option<WhatCame> {
        let later = last_turn.filter(|turn| turn.number > self.turn);
        Some(WhatCame {
            id: EndId(self.id.to_string()),
            at: Moment::at_epoch_ms(self.at)?,
            how: self.how.told(),
            told: self.said.as_ref().map_or(AgentTold::Nothing, |said| {
                let form = if self.is_report {
                    Form::Report
                } else {
                    Form::Words
                };
                let whole = if self.is_cut { Whole::No } else { Whole::Yes };
                let text = said.clone();
                KeptWords { form, text, whole }.told()
            }),
            settled: match self.settled {
                KeptSettled::Not => Settled::Not,
                KeptSettled::Read => Settled::Read,
                KeptSettled::PutAway => Settled::PutAway,
            },
            since: if later.is_some() {
                Since::WentOn
            } else {
                Since::Nothing
            },
            last_ended: later.and_then(KeptTurn::last_ended),
        })
    }
}

#[cfg(test)]
mod tests;
