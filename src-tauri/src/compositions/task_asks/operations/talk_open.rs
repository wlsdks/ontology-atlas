#![expect(
    dead_code,
    reason = "the page builds against this contract before the opening behind it stands"
)]

use std::path::PathBuf;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, List, Operation, Text, lists_codes, wire,
};
use uuid::Uuid;

use crate::compositions::task_asks::reads::Reads;
use crate::compositions::task_asks::talks::Whose;
use crate::vault::AskedVault;

const LONGEST_ID: usize = 64;
/// Past the limit of a message it is refused by name, so a longer one still comes this far.
const LONGEST_TEXT: usize = 1024 * 1024;
/// The guidance of a panel, which is a few pages.
const LONGEST_INSTRUCTIONS: usize = 256 * 1024;
const LONGEST_WORD: usize = 8 * 1024;
const MOST_WORDS: usize = 256;
const MOST_SERVERS: usize = 64;

pub(crate) struct TalkOpen;

/// What a panel chooses, in words of its own: it names no program, no flag and no setting of one.
#[wire(input)]
pub(crate) struct TalkOpenInput {
    /// The page's own, a UUID. One that comes again opens nothing and is told the same terminal.
    id: Text<LONGEST_ID>,
    /// A folder the person opened, or for a fix one of the fix's own.
    folder: AskedVault,
    program: TalkProgram,
    run: TalkRun,
    conversation: TalkConversation,
    message: Text<LONGEST_TEXT>,
    /// Beside what the agent is told of itself. Atlas adds the name its server has.
    instructions: Option<Text<LONGEST_INSTRUCTIONS>>,
    atlas_server: AtlasServerFor,
    /// Only those of the connectors that the person switched on.
    connectors: List<HandedConnector, MOST_SERVERS>,
    mode: TalkMode,
    /// `None` for the one the person's own settings name.
    model: Option<Text<LONGEST_ID>>,
}

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkProgram {
    ClaudeCode,
}

#[wire(input)]
pub(crate) enum TalkRun {
    /// It asks before each tool that writes, runs or is of a server.
    Asks {},
    /// The same in the worktree of a fix, with its commands in the program's own sandbox.
    OnAFix { fix: Text<LONGEST_ID> },
    /// It has no tool at all.
    WithoutTools {},
}

#[wire(input)]
pub(crate) enum TalkConversation {
    New {},
    /// What was opened under this id goes on in a new run, with a mode, a model and servers of its own. The lines
    /// read before stand in the new terminal's conversation too. Where its agent still runs, that one is ended first.
    GoesOn {
        opened: Text<LONGEST_ID>,
    },
}

#[wire(input)]
pub(crate) enum AtlasServerFor {
    Nobody {},
    /// It reads the folder's map, and the code of `source_root` where that is named.
    TheFolder {
        source_root: Option<Text<LONGEST_WORD>>,
    },
}

#[wire(input)]
pub(crate) struct HandedConnector {
    name: Text<LONGEST_ID>,
    reached: ConnectorReached,
}

#[wire(input)]
pub(crate) enum ConnectorReached {
    ByCommand {
        command: Text<LONGEST_WORD>,
        args: List<Text<LONGEST_WORD>, MOST_WORDS>,
        env: List<ConnectorValue, MOST_WORDS>,
    },
    OverHttp {
        url: Text<LONGEST_WORD>,
        headers: List<ConnectorValue, MOST_WORDS>,
    },
}

#[wire(input)]
pub(crate) struct ConnectorValue {
    name: Text<LONGEST_WORD>,
    value: ConnectorValueIs,
}

#[wire(input)]
pub(crate) enum ConnectorValueIs {
    Plain {
        value: Text<LONGEST_WORD>,
    },
    /// The token in the system's keychain under this reference. The page never has it.
    Secret {
        reference: Text<LONGEST_WORD>,
    },
}

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkMode {
    Asks,
    /// It plans first, and changes nothing until the plan is allowed.
    Plans,
}

/// The conversation is read as that of any terminal, with no task.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TalkOpened {
    terminal: String,
    /// The name of Atlas's server in this run, which no other run has. `None` where it was handed none.
    atlas_server: Option<String>,
}

pub(crate) struct TalkOpenTarget {
    id: Uuid,
    asked: TalkOpenInput,
}

#[derive(PartialEq)]
pub(crate) struct TalkOpenSeen {
    folder: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkOpenFailure {
    NoId,
    /// Not one the person opened, or not one of the fix's.
    NoFolder,
    NoMessage,
    TooLong,
    /// The model's name holds what no name of one does.
    NoSuchModel,
    /// Two connectors have one name, or one takes a name that Atlas's server may have.
    ConnectorNameTaken,
    /// A token of a connector is not in the keychain, or the keychain does not give it.
    ConnectorSecretMissing,
    /// Atlas's own server is not where this build has it.
    NoAtlasServer,
    FixGone,
    /// Nobody opened it since Atlas began, nothing was said in it since it was opened or cleared, or its program
    /// named no session. The page offers a new conversation, and starts none by itself.
    CannotGoOn,
    /// It was opened in another folder, for another fix, or as another kind of run.
    GoesOnElsewhere,
    /// As many terminals run as may at once.
    NoRoom,
    NotSupportedHere,
    DidNotStart,
}

#[lists_codes]
impl FailureCode for TalkOpenFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoId => "talk-open-no-id",
            Self::NoFolder => "talk-open-no-folder",
            Self::NoMessage => "talk-open-no-message",
            Self::TooLong => "talk-open-too-long",
            Self::NoSuchModel => "talk-open-no-such-model",
            Self::ConnectorNameTaken => "talk-open-connector-name-taken",
            Self::ConnectorSecretMissing => "talk-open-connector-secret-missing",
            Self::NoAtlasServer => "talk-open-no-atlas-server",
            Self::FixGone => "talk-open-fix-gone",
            Self::CannotGoOn => "talk-open-cannot-go-on",
            Self::GoesOnElsewhere => "talk-open-goes-on-elsewhere",
            Self::NoRoom => "talk-open-no-room",
            Self::NotSupportedHere => "talk-open-not-supported-here",
            Self::DidNotStart => "talk-open-did-not-start",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoId
            | Self::NoMessage
            | Self::TooLong
            | Self::NoSuchModel
            | Self::GoesOnElsewhere
            | Self::ConnectorNameTaken => FailureClass::Invalid,
            Self::NoFolder
            | Self::ConnectorSecretMissing
            | Self::FixGone
            | Self::CannotGoOn
            | Self::NoRoom => FailureClass::Changed,
            Self::NoAtlasServer | Self::NotSupportedHere | Self::DidNotStart => {
                FailureClass::Outside
            }
        }
    }
}

impl Operation for TalkOpen {
    const NAME: &'static str = "talk_open";
    const SUMMARY: &'static str =
        "Opens a conversation of a panel with an agent, in a terminal of its own.";
}

impl Act for TalkOpen {
    type Input = TalkOpenInput;
    /// The person sends the words they wrote.
    type Shown = ();
    type Did = TalkOpened;
    type Failure = TalkOpenFailure;
}

impl Performs<TalkOpen> for Reads {
    type Target = TalkOpenTarget;
    type Seen = TalkOpenSeen;

    fn offer(&self, input: TalkOpenInput, _: &Budget) -> OfferOf<TalkOpen, Self> {
        let id = Uuid::parse_str(input.id.as_str());
        let id = id.map_err(|_| Halt::Refused(TalkOpenFailure::NoId))?;
        let target = TalkOpenTarget { id, asked: input };
        let seen = Performs::<TalkOpen>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &TalkOpenTarget) -> Result<TalkOpenSeen, TalkOpenFailure> {
        if let TalkConversation::GoesOn { .. } = &target.asked.conversation {
            return Err(TalkOpenFailure::CannotGoOn);
        }
        match &target.asked.run {
            TalkRun::Asks {} | TalkRun::WithoutTools {} => {
                let granted = target.asked.folder.granted();
                let folder = granted.map_err(|_| TalkOpenFailure::NoFolder)?.into_path();
                Ok(TalkOpenSeen { folder })
            }
            TalkRun::OnAFix { .. } => Err(TalkOpenFailure::FixGone),
        }
    }

    /// Of a connector its name alone, and no word of the message or the instructions.
    fn recorded(target: &TalkOpenTarget, _: &TalkOpenSeen) -> Record {
        let connectors = target.asked.connectors.as_slice().iter();
        let names: Vec<&str> = connectors.map(|one| one.name.as_str()).collect();
        Whose::Panel
            .recorded()
            .name("connectors", &names.join(", "))
    }

    fn perform(
        &self,
        _: Cleared<'_, TalkOpenTarget, TalkOpenSeen>,
    ) -> Became<TalkOpened, TalkOpenFailure> {
        Became::NotDone(TalkOpenFailure::DidNotStart)
    }

    fn claims(targets: &[(TalkOpenTarget, TalkOpenSeen)]) -> Vec<Claim> {
        let ids = targets.iter().map(|(target, _)| target.id.to_string());
        ids.map(|id| Claim::named("talk", &id)).collect()
    }
}
