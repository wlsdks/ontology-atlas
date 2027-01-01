use serde_json::{Map, Value};

use crate::{Earlier, EndTells, Ended, KeptSession, Offer, PartPlace, RunsOn, StepState};

/// One thing a program tells of its conversation as it happens. No program tells all of these.
#[derive(Clone)]
pub enum Report {
    Opened {
        earlier: Earlier,
    },
    /// The person's message, or one that the program wrote itself.
    Prompt {
        text: String,
        /// The turn it is of, by the program's own name, where its hook says it. It may be one that runs.
        turn: Option<String>,
    },
    /// A piece of what the agent says.
    Words {
        turn: String,
        message: String,
        number: u32,
        place: PartPlace,
        text: String,
    },
    CallBegins(ToolCall),
    CallEnded(ToolCall, StepState),
    /// The program refused it by itself, and it never ran.
    CallRefused(ToolCall),
    /// The program's own file says how a call ended, which its hook may not have told.
    CallOver {
        id: String,
        state: StepState,
        returned: Option<String>,
    },
    /// It takes leave for a call.
    Asks(Request),
    /// It asks for something that no [`Report::Asks`] tells of.
    AsksInTheTerminal,
    /// It waits for a message, so its turn ended and nothing told how.
    WaitsForAMessage,
    Rests {
        how: Ended,
        /// All that the agent said last.
        last: Option<String>,
        /// `None` where no report of the program says it.
        left_running: Option<RunsOn>,
    },
    /// The program's own file says that a turn ended. Its hook may have told the same, and more.
    TurnOver {
        turn: Option<String>,
        how: Ended,
    },
    Interrupted,
    Ends,
    /// Nothing that a conversation has a word for.
    Another,
}

/// What nearly every report names beside what it tells.
#[derive(Default)]
pub struct Named {
    pub mode: Option<String>,
    pub model: Option<String>,
    pub session: Option<NamedSession>,
}

/// The conversation that is reported of, by the program's own name for it.
pub struct NamedSession {
    pub kept: KeptSession,
    /// Whether this very report shows that something was said in it, so that another run can go on with it.
    pub holds_words: bool,
}

#[derive(Clone)]
pub struct ToolCall {
    pub id: String,
    pub tool: String,
    pub input: Map<String, Value>,
    /// What it gave back, or why it failed, as a person would read it.
    pub returned: Option<String>,
    pub end_tells: EndTells,
    /// Each file it wrote was not there before.
    pub made_its_files: bool,
    /// Of a tool that writes one file, where the program says it.
    pub wrote: Option<Wrote>,
    /// In the program's own word.
    pub mode: Option<String>,
    pub folder: Option<String>,
    /// Where the server of the tool was set up, in the program's own word.
    pub server_from: Option<String>,
    /// Whether that server was handed to this run alone.
    pub is_of_the_run: bool,
    pub by: By,
}

/// What a tool says of the one file it wrote. The words of a file, which are printed nowhere.
#[derive(Clone)]
pub struct Wrote {
    pub over: WroteOver,
    /// `None` where it is left to be worked out from what the tool was given.
    pub leaves: Option<String>,
}

#[derive(Clone)]
pub enum WroteOver {
    NoFile,
    Text(String),
    /// There was a text, and the tool does not say which.
    NotSaid,
}

#[derive(Clone)]
pub struct Request {
    pub tool: String,
    pub input: Map<String, Value>,
    /// What its call was given, where the question says more than that.
    pub of_call: Option<Map<String, Value>>,
    pub folder: Option<String>,
    pub is_of_the_run: bool,
    /// What the program offers beside the question, so that it does not ask the same again.
    pub offers: Vec<OfferMade>,
    pub by: By,
}

/// One that is taken goes back to the program as it came.
#[derive(Clone)]
pub struct OfferMade {
    pub shown: Offer,
    pub as_written: Value,
}

/// Both are there only for an agent beside the main conversation.
#[derive(Clone, Default)]
pub struct By {
    pub agent_id: Option<String>,
    pub agent_type: Option<String>,
}
