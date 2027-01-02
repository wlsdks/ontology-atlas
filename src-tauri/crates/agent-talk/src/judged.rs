use atlas_contract::wire;

/// What a message lets the agent do. The later one is the stricter.
#[wire(input)]
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub enum TurnLimit {
    /// What the person set in the agent itself holds, and nothing beside it.
    #[default]
    Follows,
    /// Every write to a file or to the map is a question to the person, whatever they allowed before. Commands
    /// follow the agent.
    AsksEachWrite,
    /// Nothing is written: a write is refused and a command is a question to the person.
    ReadsOnly,
}

impl TurnLimit {
    /// For the act log.
    pub const fn word(self) -> &'static str {
        match self {
            Self::Follows => "follows",
            Self::AsksEachWrite => "asks-each-write",
            Self::ReadsOnly => "reads-only",
        }
    }
}

/// Who wrote a message that Atlas hands to an agent.
#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WrittenBy {
    Person,
    /// Atlas wrote it for a press of theirs.
    App,
}

/// Why Atlas did not let a step go, before anybody was asked.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WhyHeldBack {
    /// The message the agent works on, or the whole conversation, lets it read alone.
    ReadsOnly,
    /// It would change what the person wrote.
    PersonsWords {
        /// From the conversation's folder.
        file: String,
        words: PersonsWords,
    },
    /// The tool is of another server, which took the name of Atlas's.
    NotOfAtlas,
    /// Only the agent the person talks to may do it, and one that it began tried.
    NotForAHelper,
    /// It is no part of the round the agent works on.
    NotOfTheRound,
    /// The name of a service's tool does not say that it only reads, and a round does nothing else there.
    NotARead,
    /// The person took the conversation's folder, or the code connected to it, off Atlas's list.
    FolderLeftTheList,
    /// A limit holds, and Atlas could not judge the step in time.
    NotJudged,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PersonsWords {
    /// What the person ruled out.
    Ruling,
    /// Under `## My reading`.
    Reading,
    /// Under `## Mine` of a deliverable.
    Mine,
    /// A job they taught, the whole file.
    Job,
}

/// What does not fit in a page as a step writes it. It is written all the same, and can be undone.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WriteNote {
    /// The file, or the place in it.
    pub place: String,
    /// As `organization_judge_write` names it.
    pub code: String,
    pub detail: String,
}

/// Whether what a turn writes in the notes can be undone.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TurnUndo {
    /// Under this name, in the conversation of its first opening's id.
    Ready {
        turn: String,
    },
    NotReady {
        why: WhyNoUndo,
    },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WhyNoUndo {
    /// Another conversation changes the same folder.
    OtherConversation,
    /// The copy was not there in time, and the agent went on.
    TooSlow,
    /// No copy could be made, as on a full disk.
    NoCopy,
}

impl WhyHeldBack {
    /// How long its texts are.
    pub const fn bytes(&self) -> usize {
        match self {
            Self::PersonsWords { file, .. } => file.len(),
            Self::ReadsOnly
            | Self::NotOfAtlas
            | Self::NotForAHelper
            | Self::NotOfTheRound
            | Self::NotARead
            | Self::FolderLeftTheList
            | Self::NotJudged => 0,
        }
    }
}

impl WriteNote {
    /// How long its texts are.
    pub const fn bytes(&self) -> usize {
        self.place.len() + self.code.len() + self.detail.len()
    }
}
