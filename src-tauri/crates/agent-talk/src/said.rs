use std::fmt;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use atlas_contract::{Moment, wire};

use crate::{
    Brief, HelperAgent, Offer, Sending, Step, TurnUndo, Wanted, WhyHeldBack, WhyNotBegun, WriteNote,
};

/// The runner's name for one thing of its conversation: a message, a call, a turn or a question.
#[wire(output)]
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct ItemKey(String);

/// It is a word of a conversation, and what is printed may reach a log.
impl fmt::Debug for ItemKey {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("ItemKey")
    }
}

impl ItemKey {
    pub fn new(name: impl Into<String>) -> Self {
        Self(name.into())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// The name an agent has for the conversation it keeps itself. It stands in the line that starts the next run,
/// so it is made of nothing that a shell or a program could take for something else.
#[derive(Clone, PartialEq, Eq)]
pub struct SessionName(String);

const LONGEST_SESSION_NAME: usize = 128;

impl fmt::Debug for SessionName {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("SessionName")
    }
}

impl SessionName {
    pub fn read(name: &str) -> Option<Self> {
        let is_plain =
            |letter: u8| letter.is_ascii_alphanumeric() || letter == b'-' || letter == b'_';
        let begins_well = name.bytes().next()?.is_ascii_alphanumeric();
        (begins_well && name.len() <= LONGEST_SESSION_NAME && name.bytes().all(is_plain))
            .then(|| Self(name.to_owned()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// A conversation that another run can go on with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeptSession {
    pub name: SessionName,
    /// Where the agent said that it keeps it.
    pub file: Option<PathBuf>,
}

/// When a word was said where the agent runs, which may be in another order than it is heard in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct SaidAt {
    epoch_micros: u64,
}

impl SaidAt {
    pub const fn epoch_micros(epoch_micros: u64) -> Self {
        Self { epoch_micros }
    }

    /// A time before the epoch is the epoch.
    pub fn epoch_ms(epoch_ms: i64) -> Self {
        let epoch_ms = u64::try_from(epoch_ms).unwrap_or_default();
        Self::epoch_micros(epoch_ms.saturating_mul(1_000))
    }

    pub const fn as_epoch_micros(self) -> u64 {
        self.epoch_micros
    }

    pub fn moment(self) -> Option<Moment> {
        Moment::at_epoch_ms(i64::try_from(self.epoch_micros / 1_000).ok()?)
    }
}

impl From<SystemTime> for SaidAt {
    fn from(time: SystemTime) -> Self {
        let since = time.duration_since(UNIX_EPOCH).unwrap_or_default();
        Self::epoch_micros(u64::try_from(since.as_micros()).unwrap_or(u64::MAX))
    }
}

impl From<SaidAt> for SystemTime {
    fn from(at: SaidAt) -> Self {
        UNIX_EPOCH + Duration::from_micros(at.epoch_micros)
    }
}

pub struct Heard {
    pub at: SaidAt,
    pub said: Said,
}

pub enum Said {
    /// The agent is there and takes messages.
    Open(Earlier),
    Works {
        turn: ItemKey,
    },
    /// When the person sent what the turn answers. Not said where nobody knows.
    WaitsSince {
        turn: ItemKey,
        since: SaidAt,
    },
    /// Whoever says that a turn ended says what it knows of the last words, and whether a step goes on.
    Rests {
        turn: ItemKey,
        how: Ended,
        last: LastWords,
        left_running: RunsOn,
    },
    /// What the person wrote, wherever they wrote it.
    Person {
        of: ItemKey,
        /// The turn it was taken into. `None` while it waits.
        turn: Option<ItemKey>,
        /// `None` where it is what was said before.
        text: Option<String>,
        written: Written,
    },
    /// One part of a message of the agent. There is no word for "append".
    Words {
        of: ItemKey,
        turn: ItemKey,
        part: Part,
        text: String,
    },
    Step {
        of: ItemKey,
        turn: ItemKey,
        /// `None` where it is what was said before.
        what: Option<Step>,
        state: StepState,
        detail: StepDetail,
    },
    Asks(Ask),
    AskOver {
        ask: ItemKey,
        how: AskEnd,
    },
    /// Atlas did not let the step go, before anybody was asked.
    HeldBack {
        step: ItemKey,
        why: WhyHeldBack,
    },
    /// What the step writes does not fit in its page. It goes on.
    Noted {
        step: ItemKey,
        notes: Vec<WriteNote>,
    },
    Undo {
        turn: ItemKey,
        undo: TurnUndo,
    },
    /// The agent runs and tells nothing, as where its hooks are switched off.
    TellsNothing,
    /// The agent stands at its input line, and its program tells nothing before a message.
    AtItsLine,
    /// What the program asks in its terminal before it begins. `None` once that stands there no more.
    AsksFirst(Option<FirstQuestion>),
    /// Under which name another run can go on with what was said. `None` while nothing was said, as after it
    /// was cleared.
    GoesOnAs {
        session: Option<KeptSession>,
    },
    /// The person is asked for something that no word here can carry.
    AsksElsewhere,
    /// What the agent runs with, each as it names it. `None` for what it does not name now.
    RunsWith {
        mode: Option<String>,
        model: Option<String>,
    },
    /// The program that was to be the agent never ran.
    NotBegun {
        why: WhyNotBegun,
    },
    /// The message `of` was sent from Atlas.
    Sending {
        of: ItemKey,
        became: Sending,
    },
    /// The person had the agent told from Atlas to stop its turn.
    StopAsked,
    /// Something was not heard. What turns out to be it is said under the same name.
    Missed {
        of: ItemKey,
        why: WhyMissed,
    },
    Gone,
    /// The agent may go on, and nothing it says is heard from here on.
    HeardNoMore,
}

/// Only the terminal takes the answer, and nothing else of the conversation begins before it.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FirstQuestion {
    /// Whether the person trusts what is in the folder.
    TrustsTheFolder,
    /// Whether the hooks by which Atlas hears the agent may run.
    LetsHooksRun,
    /// One that Atlas does not know, as of a sign-in.
    Another,
}

/// Whether anything was said in the conversation before the agent opened it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Earlier {
    Nothing,
    NotHeard,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WhyMissed {
    /// It did not arrive.
    Lost,
    /// It arrived in a form nobody here knows, as from a newer agent.
    Unreadable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Part {
    /// Its place in the message, from zero.
    pub number: u32,
    pub place: PartPlace,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PartPlace {
    Within,
    Last,
}

#[derive(Clone, PartialEq, Eq)]
pub enum LastWords {
    /// They read like this, and may still be on their way.
    Read(String),
    NotTold,
}

/// Whether a step may go on after its turn, as a command left in the background does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunsOn {
    /// A step whose end was not told has an unknown one.
    Nothing,
    MayBe,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ended {
    Whole,
    Stopped,
    /// What the agent runs on gave up on it.
    Failed {
        by: FailedBy,
    },
    /// Something later shows that it ended.
    NotTold,
}

/// Why a turn failed, as far as its agent tells.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FailedBy {
    RateLimit,
    SignIn,
    NotAllowed,
    AccountOnHold,
    Billing,
    Request,
    NoSuchModel,
    Server,
    /// The answer was longer than the model may give.
    TooLong,
    CloudSignIn,
    /// Atlas ended it, as the person took its folder, or the code connected to it, off the list.
    FolderLeftTheList,
    Unknown,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Written {
    /// It was handed over as the agent was started.
    AtTheStart,
    /// It was sent from Atlas while the agent ran.
    Here,
    /// Where the agent itself takes messages. A schedule or a helper of its own may have written it.
    Elsewhere,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StepState {
    Runs,
    Done,
    Failed,
    /// The person, or Atlas, did not let it go.
    Refused,
    /// The person stopped it.
    Stopped,
    /// Its turn or its agent ended first. What it did is not known.
    NotTold,
}

impl StepState {
    /// Of a call that went on after the person stopped its turn: unless it came to an end of its own, the stop
    /// ended it.
    #[must_use]
    pub const fn after_a_stop(self, is_stopped: bool) -> Self {
        match self {
            Self::Failed if is_stopped => Self::Stopped,
            state => state,
        }
    }
}

/// All a step was given and gave back, for whoever asks for it.
#[derive(Clone, Default)]
pub struct StepDetail {
    pub given: Option<Arc<Wanted>>,
    /// `None` until it ends, or where nothing tells.
    pub returned: Option<String>,
    pub end_tells: EndTells,
    /// Each file it wrote was not there before.
    pub made_its_files: bool,
    /// The whole path of the folder the agent was in, where it says so.
    pub folder: Option<String>,
}

/// What the end of a step says of how the tool did.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum EndTells {
    #[default]
    HowItWent,
    /// A failure would have ended like this too.
    NotHowItWent,
    /// It goes on in the background.
    ItStillRuns,
    /// It was stopped, or took too long.
    ItWasCutShort,
    ItNeverRan,
}

/// One question to the person.
pub struct Ask {
    pub answered: AnsweredAt,
    /// The step it asks for, where that is known for certain.
    pub step: Option<ItemKey>,
    /// Who asks, where it is not the agent of the conversation.
    pub helper: Option<HelperAgent>,
    /// The whole path of the folder the agent works in, where that is not in the conversation's.
    pub elsewhere: Option<String>,
    /// As the agent names it.
    pub tool: String,
    pub is_atlas: bool,
    pub what: Arc<Wanted>,
    /// A leave can be given with one of them, by its place.
    pub offers: Vec<Offer>,
    /// The same for the line that stays once it is over.
    pub brief: Brief,
}

/// Where the person can answer one question.
pub enum AnsweredAt {
    Here(RightToAnswer),
    /// Only where the agent itself asks.
    Elsewhere(ItemKey),
}

impl AnsweredAt {
    pub const fn ask(&self) -> &ItemKey {
        match self {
            Self::Here(right) => right.ask(),
            Self::Elsewhere(ask) => ask,
        }
    }
}

/// The right to answer one question once: it has no copy, and the answer takes it.
#[derive(Debug, PartialEq, Eq)]
pub struct RightToAnswer(ItemKey);

impl RightToAnswer {
    /// For the runner whose agent asks.
    pub const fn of(ask: ItemKey) -> Self {
        Self(ask)
    }

    pub const fn ask(&self) -> &ItemKey {
        &self.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AskEnd {
    /// The agent has the answer that was given here.
    Answered,
    /// It was answered, or goes on, where the agent itself asks. How is not told.
    Elsewhere,
    /// An answer was sent, and nothing tells whether it arrived.
    Unknown,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_the_agent_gave_is_printed_by_no_debug() {
        let printed = format!("{:?}", RightToAnswer::of(ItemKey::new("s3cret")));
        assert!(!printed.contains("s3cret"), "{printed}");
    }

    #[test]
    fn a_session_is_named_by_nothing_a_shell_or_a_program_would_read_otherwise() {
        for name in ["3f0c1c7e-6b1c-4b3e-9a53-000000000001", "session_2", "a"] {
            assert_eq!(SessionName::read(name).unwrap().as_str(), name);
        }
        let long = "a".repeat(LONGEST_SESSION_NAME + 1);
        for name in [
            "", "-p", "--resume", "a b", "a;id", "$(id)", "../a", "a\n", "\u{e9}", &long,
        ] {
            assert!(SessionName::read(name).is_none());
        }
    }
}
