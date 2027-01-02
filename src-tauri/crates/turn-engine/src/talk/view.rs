use std::sync::Arc;

use agent_talk::report::WithReport;
use agent_talk::{
    Brief, Ended, FirstQuestion, HelperAgent, ItemKey, Offer, Step, StepState, TurnUndo, Wanted,
    WhyHeldBack, WhyNotBegun, WhyNotEntered, WriteNote, Written,
};
use atlas_contract::{Count, Moment, wire};

use crate::limits::{LINE_BYTES_AT_ONCE, LINES_AT_ONCE, TALK_TURNS};

/// A conversation as it is now: every [`TalkChange`] taken in its order.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct TalkView {
    pub hears: Hears,
    pub last_heard_at: Option<Moment>,
    /// What the program waits for in its terminal before it begins. Nothing of the conversation was heard then.
    pub asks_first: Option<FirstQuestion>,
    pub stands: TalkStanding,
    pub runs_with: RunsWith,
    /// Why no agent ever came to run here.
    pub not_begun: Option<WhyNotBegun>,
    /// The last is the one that is open, or was last.
    pub turns: Vec<TalkTurn>,
    /// Whether something was said before that was never heard here.
    pub has_unheard_past: bool,
    /// How many earlier lines were heard and are held no more.
    pub let_go: Count,
    /// How many of those that are held come before these, and can be asked for.
    pub earlier: Count,
    /// In the order they were said.
    pub lines: Vec<TalkLine>,
    /// The question that came first, first.
    pub asks: Vec<OpenAsk>,
    /// The newest message that was sent from Atlas.
    pub sending: Option<SentMessage>,
    /// Where the open turn was to stop.
    pub stopping: Option<StopState>,
}

/// As the agent named each last. `None` where it never did.
#[wire(output)]
#[derive(Clone, Default, PartialEq, Eq)]
pub struct RunsWith {
    /// The mode it asks for leave in.
    pub mode: Option<String>,
    /// Another one may answer by now: a change of it in the terminal is told by nothing.
    pub model: Option<String>,
}

#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct SentMessage {
    /// As its sender named it.
    pub id: ItemKey,
    /// Empty once it is sent, as a line has it then.
    pub text: String,
    pub state: SentState,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SentState {
    Typing,
    /// Return was pressed behind it, and the agent has not said it back yet.
    Entered,
    /// It is a command, and Return was pressed behind it. The agent's terminal shows what came of it, and
    /// nothing need be told here.
    CommandEntered,
    /// The agent said it back: a line of the conversation has it.
    Sent,
    /// It may stand in the agent's input line still. The message goes from the view once it does not.
    NotEntered {
        why: WhyNotEntered,
    },
    /// It was entered, and nothing tells whether the agent has it.
    NotTold,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StopState {
    Asked,
    /// Nothing tells whether the agent heard it.
    NotTold,
}

/// How long ago it was heard says nothing: an agent may think for minutes without a word.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Hears {
    NotYet,
    /// The agent was started with no message and stands at its input line. Its program tells nothing before it
    /// works on one.
    AtItsLine,
    Yes,
    /// The agent runs and tells nothing, as where its hooks are switched off. Nothing here can be undone then,
    /// what the person wrote is not guarded, and a message with a limit is not sent.
    Nothing,
    /// The agent told something in a form Atlas does not know, so more may be missing.
    Unreadable,
    /// Atlas gave up hearing it. It may go on in its terminal, and what it asks waits there.
    NoMore,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TalkStanding {
    /// No turn was heard of yet.
    NoTurn,
    Works,
    Asks,
    /// The agent asks for something that only its own place can answer.
    AsksElsewhere,
    Answered,
    Stopped,
    Failed,
    /// The last turn is over and nothing told how.
    Unknown,
    /// The agent is gone.
    Ended,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TalkTurn {
    pub id: ItemKey,
    /// When the first of it was heard.
    pub started_at: Option<Moment>,
    /// When the person sent what it answers. `None` where nobody knows.
    pub asked_at: Option<Moment>,
    pub ended_at: Option<Moment>,
    pub ended: Option<Ended>,
    /// What its steps say they changed. Git may count otherwise.
    pub files: Count,
    pub added: Count,
    pub removed: Count,
    /// How many of those steps do not say how many lines.
    pub uncounted: Count,
    /// `None` until it is known, and where nothing of it is copied, as in a fix.
    pub undo: Option<TurnUndo>,
}

#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct TalkLine {
    pub id: ItemKey,
    /// A turn is told before a line names it. `None` is a gap, or a message that waits: it keeps its place and later
    /// `became` part of the turn that runs, whose lines stand on both sides of it, or of the next one, or
    /// stays of none.
    pub turn: Option<ItemKey>,
    pub said_at: Option<Moment>,
    pub body: LineBody,
}

#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub enum LineBody {
    /// Of no turn while it waits for the agent.
    Person {
        text: String,
        /// The request for a report that Atlas added, with which `text` ends.
        added: Option<String>,
        written: Written,
    },
    Words {
        /// Every letter, for whoever reads it as data.
        text: String,
        /// What a person is shown in its place, where it may hold a secret.
        shown: Option<String>,
        /// The report it ends in, apart from its other words.
        told: Option<WithReport>,
        heard: HowHeard,
    },
    Step {
        step: Step,
        state: StepState,
        /// `None` where only its end was heard.
        started_at: Option<Moment>,
        ended_at: Option<Moment>,
        returned: Returned,
        /// Of one that is refused, where Atlas did it and not the person.
        held_back: Option<WhyHeldBack>,
        /// What does not fit in the page that it writes. To be said once it is done.
        notes: Vec<WriteNote>,
    },
    /// A question that is over, where it was asked.
    Answer {
        step: Option<ItemKey>,
        helper: Option<HelperAgent>,
        asked: Brief,
        answer: AnswerGiven,
    },
    /// Something was said or done after `since_at` and before this line, and was not heard.
    Gap { since_at: Option<Moment> },
}

/// How much of a message was heard, whose text is Markdown.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub enum HowHeard {
    Growing,
    Whole,
    /// Its turn is over. After the text a part is missing, or was never said.
    NotWhole {
        /// What was heard behind each missing part.
        behind: Vec<String>,
    },
}

#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
/// What the person answered: nobody else answers here.
pub enum AnswerGiven {
    Allowed,
    /// And the agent asks less from then on.
    AllowedAsOffered {
        offer: Offer,
    },
    Refused {
        reason: String,
    },
    Chose {
        picked: Vec<Vec<String>>,
    },
    /// Where the agent itself asks. Which answer is not known.
    Elsewhere,
    /// An answer was sent, and nothing tells whether it arrived.
    Unknown,
}

/// Whether what a step gave back can be asked for.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Returned {
    /// It has not ended, or nothing was told.
    Nothing,
    Kept,
    /// Newer ones took its place.
    LetGo,
}

/// A question that waits for the person, as it was asked.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct OpenAsk {
    pub id: ItemKey,
    pub asked_at: Option<Moment>,
    pub answerable: Answerable,
    pub step: Option<ItemKey>,
    pub helper: Option<HelperAgent>,
    /// The whole path of the folder the agent works in, where that is not in the conversation's.
    pub elsewhere: Option<String>,
    /// As the agent names it.
    pub tool: String,
    /// Whether that is of the server that Atlas gave this very run.
    pub is_atlas: bool,
    pub what: Arc<Wanted>,
    /// What the agent offers beside it. The answer may take one, by its place.
    pub offers: Vec<Offer>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answerable {
    Here,
    /// Only where the agent itself asks.
    Elsewhere,
}

#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub enum TalkChange {
    /// The line stands right before that of the id `before`, or is the last. Where a reader has no such
    /// line, this one is among the earlier ones.
    Added {
        before: Option<ItemKey>,
        line: TalkLine,
    },
    /// These words follow those of the line, which has no `shown`.
    Grew {
        id: ItemKey,
        text: String,
    },
    /// The line of the same id is this now, in the same place.
    Became {
        line: TalkLine,
    },
    StepBecame {
        id: ItemKey,
        state: StepState,
        started_at: Option<Moment>,
        ended_at: Option<Moment>,
        returned: Returned,
    },
    StepJudged {
        id: ItemKey,
        held_back: Option<WhyHeldBack>,
        notes: Vec<WriteNote>,
    },
    /// The first `many` of all lines are held no more, the earlier ones first.
    LetGo {
        many: Count,
    },
    /// Takes the place of the turn of the same id, or stands where it started.
    Turned {
        turn: TalkTurn,
    },
    Asked {
        ask: OpenAsk,
    },
    AskOver {
        id: ItemKey,
    },
    Stands {
        stands: TalkStanding,
    },
    Heard {
        hears: Hears,
        last_heard_at: Option<Moment>,
    },
    AsksFirst {
        asks: Option<FirstQuestion>,
    },
    HasUnheardPast,
    RunsWith {
        runs_with: RunsWith,
    },
    NotBegun {
        why: WhyNotBegun,
    },
    Sending {
        message: Option<SentMessage>,
    },
    SendingBecame {
        state: SentState,
    },
    Stopping {
        stopping: Option<StopState>,
    },
}

impl TalkView {
    pub(super) fn new() -> Self {
        Self {
            hears: Hears::NotYet,
            last_heard_at: None,
            asks_first: None,
            stands: TalkStanding::NoTurn,
            runs_with: RunsWith::default(),
            not_begun: None,
            turns: Vec::new(),
            has_unheard_past: false,
            let_go: Count::default(),
            earlier: Count::default(),
            lines: Vec::new(),
            asks: Vec::new(),
            sending: None,
            stopping: None,
        }
    }

    pub fn take(&mut self, change: TalkChange) {
        match change {
            TalkChange::Added { before, line } => {
                let place = before.map_or(Some(self.lines.len()), |id| self.place(&id));
                match place {
                    Some(place) => self.lines.insert(place, line),
                    None => self.earlier = more(self.earlier, 1),
                }
            }
            TalkChange::Grew { id, text: more } => {
                if let Some(LineBody::Words { text, .. }) = self.body(&id) {
                    text.push_str(&more);
                }
            }
            TalkChange::Became { line: now } => {
                if let Some(place) = self.place(&now.id)
                    && let Some(line) = self.lines.get_mut(place)
                {
                    *line = now;
                }
            }
            TalkChange::StepBecame {
                id,
                state: now,
                started_at: from,
                ended_at: at,
                returned: gave,
            } => {
                if let Some(LineBody::Step {
                    state,
                    started_at,
                    ended_at,
                    returned,
                    ..
                }) = self.body(&id)
                {
                    (*state, *started_at, *ended_at, *returned) = (now, from, at, gave);
                }
            }
            TalkChange::StepJudged {
                id,
                held_back: why,
                notes: found,
            } => {
                if let Some(LineBody::Step {
                    held_back, notes, ..
                }) = self.body(&id)
                {
                    (*held_back, *notes) = (why, found);
                }
            }
            TalkChange::LetGo { many } => {
                let (many, earlier) = (many.get(), self.earlier.get());
                self.let_go = more(self.let_go, many);
                self.earlier = Count::of(earlier.saturating_sub(many));
                let here = index(many.saturating_sub(earlier));
                self.lines.drain(..here.min(self.lines.len()));
            }
            TalkChange::Turned { turn } => self.turned(turn),
            TalkChange::Asked { ask } => self.asks.push(ask),
            TalkChange::AskOver { id } => self.asks.retain(|ask| ask.id != id),
            TalkChange::Stands { stands } => self.stands = stands,
            TalkChange::Heard {
                hears,
                last_heard_at,
            } => (self.hears, self.last_heard_at) = (hears, last_heard_at),
            TalkChange::AsksFirst { asks } => self.asks_first = asks,
            TalkChange::HasUnheardPast => self.has_unheard_past = true,
            TalkChange::RunsWith { runs_with } => self.runs_with = runs_with,
            TalkChange::NotBegun { why } => self.not_begun = Some(why),
            TalkChange::Sending { message } => self.sending = message,
            TalkChange::SendingBecame { state } => {
                if let Some(sent) = &mut self.sending {
                    sent.state = state;
                    if state == SentState::Sent {
                        sent.text = String::new();
                    }
                }
            }
            TalkChange::Stopping { stopping } => self.stopping = stopping,
        }
    }

    fn turned(&mut self, now: TalkTurn) {
        if let Some(turn) = self.turns.iter_mut().rfind(|turn| turn.id == now.id) {
            *turn = now;
            return;
        }
        let mut turns = self.turns.iter();
        let before = turns.rposition(|turn| turn.started_at <= now.started_at);
        self.turns.insert(before.map_or(0, |place| place + 1), now);
        if self.turns.len() > TALK_TURNS {
            self.turns.remove(0);
        }
    }

    /// From the newest, as nearly every change is of one of the last lines.
    fn place(&self, id: &ItemKey) -> Option<usize> {
        self.lines.iter().rposition(|line| line.id == *id)
    }

    fn body(&mut self, id: &ItemKey) -> Option<&mut LineBody> {
        let place = self.place(id)?;
        self.lines.get_mut(place).map(|line| &mut line.body)
    }

    /// Leaves as many of the newest lines as one snapshot tells, with the turns they are of. The rest
    /// count as earlier.
    pub fn keep_newest(&mut self) {
        let over = self.lines.len() - fitting(self.lines.iter().rev());
        if over == 0 {
            return;
        }
        self.lines.drain(..over);
        self.earlier = more(self.earlier, over as u64);
        self.turns = turns_of(&self.lines, &self.turns);
    }

    /// The newest of the lines before that of `id`. `None` where that is not held.
    pub fn before(&self, id: &str) -> Option<EarlierLines> {
        let end = self.lines.iter().rposition(|line| line.id.as_str() == id)?;
        let lines = self.lines.get(..end)?;
        let from = end - fitting(lines.iter().rev());
        let lines = lines.get(from..)?.to_vec();
        Some(EarlierLines {
            turns: turns_of(&lines, &self.turns),
            earlier: Count::of(from as u64),
            lines,
        })
    }
}

/// Part of a conversation, before what a reader has.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct EarlierLines {
    pub lines: Vec<TalkLine>,
    pub turns: Vec<TalkTurn>,
    /// How many are held before these.
    pub earlier: Count,
}

/// How many of `lines` go at once. The first goes however long it is.
fn fitting<'a>(lines: impl Iterator<Item = &'a TalkLine>) -> usize {
    let mut bytes = 0;
    let fits = lines.take(LINES_AT_ONCE).take_while(|line| {
        let is_first = bytes == 0;
        bytes += line.bytes();
        is_first || bytes <= LINE_BYTES_AT_ONCE
    });
    fits.count()
}

/// The last turn as well, which says how the conversation stands.
fn turns_of(lines: &[TalkLine], turns: &[TalkTurn]) -> Vec<TalkTurn> {
    let is_of_a_line = |turn: &TalkTurn| {
        lines
            .iter()
            .any(|line| line.turn.as_ref() == Some(&turn.id))
    };
    let first = turns.iter().position(is_of_a_line);
    let first = first.unwrap_or_else(|| turns.len().saturating_sub(1));
    turns.get(first..).unwrap_or_default().to_vec()
}

impl TalkLine {
    /// About as many as it is written in.
    pub(super) fn bytes(&self) -> usize {
        const NAMES_AND_TIMES: usize = 300;
        let texts = match &self.body {
            LineBody::Person { text, added, .. } => {
                text.len() + added.as_ref().map_or(0, String::len)
            }
            LineBody::Words {
                text,
                shown,
                told,
                heard,
            } => {
                let behind = match heard {
                    HowHeard::NotWhole { behind } => behind.iter().map(String::len).sum(),
                    HowHeard::Growing | HowHeard::Whole => 0,
                };
                // A report is no longer than the words it is read from.
                let told = told.as_ref().map_or(0, |_| text.len());
                text.len() + shown.as_ref().map_or(0, String::len) + told + behind
            }
            LineBody::Step {
                step,
                held_back,
                notes,
                ..
            } => {
                let notes = notes.iter().map(WriteNote::bytes).sum::<usize>();
                step.bytes() + held_back.as_ref().map_or(0, WhyHeldBack::bytes) + notes
            }
            LineBody::Answer { asked, answer, .. } => {
                let said = match answer {
                    AnswerGiven::Refused { reason } => reason.len(),
                    AnswerGiven::AllowedAsOffered { offer } => offer.bytes(),
                    AnswerGiven::Chose { picked } => picked.iter().flatten().map(String::len).sum(),
                    AnswerGiven::Allowed | AnswerGiven::Elsewhere | AnswerGiven::Unknown => 0,
                };
                said + asked.bytes()
            }
            LineBody::Gap { .. } => 0,
        };
        let turn = self.turn.as_ref().map_or(0, |turn| turn.as_str().len());
        NAMES_AND_TIMES + self.id.as_str().len() + turn + texts
    }
}

fn more(count: Count, by: u64) -> Count {
    Count::of(count.get().saturating_add(by))
}

fn index(place: u64) -> usize {
    usize::try_from(place).unwrap_or(usize::MAX)
}
