use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use agent_accounts::{Account, Refusal as AccountRefusal};
use agent_programs::codex_models::OfferedModels;
use agent_talk::program::{Effort, Mode, ModelName};
use agent_talk::{TurnLimit, WrittenBy};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, List, Operation, Text, lists_codes, wire,
};
use started_work::CheckedAccount;
use terminal_host::{Refusal, RuledRun, RuledStart, Size};
use uuid::Uuid;

use super::LeftRunning;
use crate::compositions::task_asks::kept_talks::{KeptPanel, KeptTalk};
use crate::compositions::task_asks::panel_run::{
    OfOpening, Prepared, check, folders_of, kind_of, name_of_atlas_server, prepare,
};
use crate::compositions::task_asks::panels::{PanelTalk, RunKind};
use crate::compositions::task_asks::program_of_talk::ProgramOfTalk;
use crate::compositions::task_asks::reads::Reads;
use crate::compositions::task_asks::talks::{Ceiling, Ends, OfPanel, OfTalk, Whose};
use crate::compositions::task_asks::unseen::end_unseen;
use crate::vault::{AskedVault, ListMoment};
use crate::workarounds::CommandsHere;
use crate::workarounds::fix_folders::PlaceOfFix;

const LONGEST_ID: usize = 64;
/// Past the limit of a message it is refused by name, so a longer one still comes this far.
const LONGEST_TEXT: usize = 1024 * 1024;
/// The guidance of a panel, which is a few pages.
const LONGEST_INSTRUCTIONS: usize = 256 * 1024;
const LONGEST_WORD: usize = 8 * 1024;
const MOST_SERVERS: usize = 64;
/// Until the person looks at the terminal, whose view then says its own.
const UNSEEN: Size = Size {
    cols: 120,
    rows: 40,
};
/// Each waits as long as an end does.
const TRIES_TO_END: usize = 3;

pub(crate) struct TalkOpen;

/// What a panel chooses, in words of its own: it names no program, no flag and no setting of one.
#[wire(input)]
pub(crate) struct TalkOpenInput {
    /// The page's own, a UUID. One that comes again opens nothing and is told the same terminal.
    id: Text<LONGEST_ID>,
    /// A folder the person opened, or for a fix one of the fix's own.
    pub(crate) folder: AskedVault,
    pub(crate) program: TalkProgram,
    pub(crate) run: TalkRun,
    conversation: TalkConversation,
    /// Whose list it stands on from its first opening on.
    panel: TalkPanel,
    /// `None` starts the agent at its input line, where the person or a later message goes on.
    pub(crate) message: Option<Text<LONGEST_TEXT>>,
    /// What `message` lets the agent do. With a limit it is sent once the agent is heard, or not at all.
    pub(crate) limit: TurnLimit,
    /// What the conversation lets it do at most, whoever writes, until `talk_hold` says otherwise.
    pub(crate) limit_of_talk: TurnLimit,
    /// Whether the agent may look at the apps of this Mac and press in them, where the run is one that can.
    pub(crate) may_have_hand: bool,
    /// Who wrote `message`. `None` for one that is answered without the hand.
    pub(crate) hand_for: Option<WrittenBy>,
    /// It asks before each write also when it is gone on with later, whatever the settings say then.
    keeps_asking: bool,
    /// Beside what the agent is told of itself. Atlas adds the name its server has.
    pub(crate) instructions: Option<Text<LONGEST_INSTRUCTIONS>>,
    pub(crate) atlas_server: AtlasServerFor,
    /// Only those of the connectors that the person switched on.
    pub(crate) connectors: List<HandedConnector, MOST_SERVERS>,
    pub(crate) mode: TalkMode,
    /// `None` for the one the person's own settings name.
    pub(crate) model: Option<Text<LONGEST_ID>>,
    /// `None` for the one the person's own settings name, or the model takes by itself.
    pub(crate) effort: Option<Text<LONGEST_ID>>,
}

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkProgram {
    ClaudeCode,
    /// It runs in the folder and nowhere else, and is told no word of the panel: its options would have that
    /// take the place of the person's own.
    Codex,
}

impl TalkProgram {
    pub(crate) const fn kept(self) -> ProgramOfTalk {
        match self {
            Self::ClaudeCode => ProgramOfTalk::ClaudeCode,
            Self::Codex => ProgramOfTalk::Codex,
        }
    }
}

#[wire(input)]
pub(crate) enum TalkRun {
    /// With every tool, rule and server the person's own agent has there, and those named here.
    InTheFolder {},
    /// The same in the worktree of a fix, where its file tools write nowhere else.
    OnAFix { fix: Text<LONGEST_ID> },
    /// It has no tool at all.
    WithoutTools {},
    /// The work of a round in the folder. Nobody is asked: what the round may not do is refused, and every
    /// connector handed to it is one the person allowed for it.
    OfARound { may_change: RoundChanges },
}

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RoundChanges {
    Nothing,
    /// Drafts of the wiki that fit its contract.
    Pages,
    /// Those, and what a connector brought, below `sources/`.
    PagesAndSources,
}

#[wire(input)]
pub(crate) enum TalkPanel {
    /// Any of those that show the folder's conversations.
    OfTheFolder {},
    /// The one of a job, whose conversation no other panel goes on with.
    OfAJob { job: Text<LONGEST_WORD> },
}

impl TalkPanel {
    pub(crate) fn kept(&self) -> KeptPanel {
        match self {
            Self::OfTheFolder {} => KeptPanel::OfTheFolder,
            Self::OfAJob { job } => KeptPanel::OfAJob {
                job: job.as_str().to_owned(),
            },
        }
    }
}

#[wire(input)]
pub(crate) enum TalkConversation {
    New {},
    /// It goes on in a new run, with a mode, a model and servers of its own. The lines read before stand in the new
    /// terminal's conversation too. Where its agent still runs, that one is ended first.
    GoesOn {
        /// The id of the conversation: that of its first opening, now or before Atlas was closed.
        opened: Text<LONGEST_ID>,
        /// The terminal in which the page shows it. Where it was cleared there since, the one goes on that was
        /// begun then.
        shown_in: Option<Text<LONGEST_ID>>,
        /// The person was told that it runs in another terminal now, and wants it here as well.
        also_elsewhere: bool,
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

/// What it starts Atlas reads from the folder's file. That a person allowed it is the page's word.
#[wire(input)]
pub(crate) struct HandedConnector {
    /// The folder whose file holds it: a fix runs in another one.
    pub(crate) folder: AskedVault,
    pub(crate) name: Text<LONGEST_ID>,
    /// The digest of what runs, as the page was told it: the file must have that line still.
    pub(crate) line: Text<LONGEST_ID>,
}

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkMode {
    /// The one the person's settings name, or the agent's own where they name none. A conversation that goes on
    /// is in the one it was in, unless it planned.
    ThePersons,
    Asks,
    AcceptsEdits,
    /// It plans first, and changes nothing until the plan is allowed.
    Plans,
    /// The agent decides itself what is safe, and asks seldom.
    Auto,
}

/// The conversation is read as that of any terminal, with no task.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TalkOpened {
    terminal: String,
    /// The name of Atlas's server in this conversation, which no other has. `None` where it was handed none.
    atlas_server: Option<String>,
    /// How a fix runs its commands here. `None` for any other conversation.
    fix_commands: Option<FixCommands>,
    hand: HandOfTalk,
    /// Where another model answers than the one that was picked, or that the person's settings name.
    stands_in: Option<StandInModel>,
}

/// The name a program takes one of its models by.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ModelId(pub(crate) String);

/// The model that answers in the place of one the account does not have.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct StandInModel {
    pub(crate) wanted: ModelId,
    pub(crate) id: ModelId,
    pub(crate) name: String,
}

impl StandInModel {
    /// `None` where the account has `wanted`.
    pub(crate) fn of(offered: &OfferedModels, wanted: &str) -> Option<Self> {
        offered.in_place_of(wanted).map(|model| Self {
            wanted: ModelId(wanted.to_owned()),
            id: ModelId(model.id.clone()),
            name: model.name.clone(),
        })
    }
}

/// Whether the agent of a conversation can look at the apps of this Mac and press in them.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum HandOfTalk {
    Given {},
    /// The agent would load another server of that name by `file`, or the file cannot be read.
    NameTaken {
        file: String,
    },
    /// It was not asked for, the run is none that may have it, or this Atlas has none.
    None {},
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum FixCommands {
    /// In the sandbox of the agent, without a question.
    InASandbox,
    /// None is proven on this system, so each asks.
    EachAsks,
}

const fn commands_of(fix: &PlaceOfFix) -> FixCommands {
    match fix.commands {
        CommandsHere::InASandbox => FixCommands::InASandbox,
        CommandsHere::EachAsks => FixCommands::EachAsks,
    }
}

pub(crate) struct TalkOpenTarget {
    id: Uuid,
    asked: TalkOpenInput,
}

#[derive(PartialEq)]
pub(crate) struct TalkOpenSeen {
    folder: PathBuf,
    /// The first opening of the conversation that this one is of.
    conversation: Uuid,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkOpenFailure {
    NoId,
    /// Not one the person opened, or not one of the fix's.
    NoFolder,
    /// The code connected to it was taken off the list.
    CodeNotOpen,
    NoMessage,
    TooLong,
    /// The name of the model, or of how long it is to think, holds what no such name does.
    NoSuchModel,
    /// Two connectors have one name, or one takes a name that Atlas's server may have.
    ConnectorNameTaken,
    /// The folder's file has no such connector, or another line for it than the page named.
    ConnectorChanged,
    /// A token of a connector is not in the keychain, or the keychain does not give it.
    ConnectorSecretMissing,
    /// Nothing holds the program that was named to what this run may do.
    NeedsClaudeCode,
    /// The program could be told of a connector's key only where every program of the computer reads it.
    ConnectorNeedsClaudeCode,
    /// Atlas's own server is not where this build has it.
    NoAtlasServer,
    FixGone,
    /// No line of it is kept, nothing was said in it since it was opened or cleared, its program named no
    /// session, or the program has it no more. The page offers a new conversation, and starts none by itself.
    CannotGoOn,
    /// It was opened in another folder, for another fix or job, as another kind of run, or on another program.
    GoesOnElsewhere,
    /// An agent has it open in another terminal at this moment, and both would write into it.
    RunsElsewhere,
    /// As many terminals run as may at once.
    NoRoom,
    NotSupportedHere,
    /// What stands for the program is a file it cannot be started from.
    UnknownProgramFile,
    DidNotStart,
    /// Git did not say which project the folder is of, and a project here has an account of its own.
    ProjectNotTold,
    /// Nothing is started on another account in the place of the one it is to be on.
    Account(AccountFailure),
}

/// Why it does not open on its account of the list.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AccountFailure {
    FolderGone,
    /// Only a conversation can be on one that left the list, and Agents has no row to mend it in.
    LeftFolderGone,
    LeftIsAnother,
    /// The project is to open on one that left the list.
    NotListed,
    ListUnreadable,
    /// Somebody else is signed in there now.
    IsAnother,
    /// The program goes by a key before any sign-in.
    KeyUsed,
    /// What opens as the program names the folder of an account itself.
    ShellDecides,
    TooOld,
    NoProgram,
    /// The program did not say who is signed in, or not in time.
    NotTold,
}

impl AccountFailure {
    fn of(why: &AccountRefusal) -> Self {
        match why {
            AccountRefusal::FolderGone => Self::FolderGone,
            AccountRefusal::NotListed => Self::NotListed,
            AccountRefusal::ListLost { .. } => Self::ListUnreadable,
            AccountRefusal::OtherAccount { .. } => Self::IsAnother,
            AccountRefusal::KeyUsed { .. } => Self::KeyUsed,
            AccountRefusal::ShellDecides => Self::ShellDecides,
            AccountRefusal::TooOld => Self::TooOld,
            AccountRefusal::NoProgram => Self::NoProgram,
            _ => Self::NotTold,
        }
    }

    fn once_it_left_the_list(self) -> Self {
        match self {
            Self::FolderGone => Self::LeftFolderGone,
            Self::IsAnother => Self::LeftIsAnother,
            why => why,
        }
    }
}

#[lists_codes]
impl FailureCode for AccountFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::FolderGone => "talk-open-account-folder-gone",
            Self::LeftFolderGone => "talk-open-account-left-folder-gone",
            Self::LeftIsAnother => "talk-open-account-left-is-another",
            Self::NotListed => "talk-open-account-not-listed",
            Self::ListUnreadable => "talk-open-account-list-unreadable",
            Self::IsAnother => "talk-open-account-is-another",
            Self::KeyUsed => "talk-open-account-key-used",
            Self::ShellDecides => "talk-open-account-shell-decides",
            Self::TooOld => "talk-open-account-too-old",
            Self::NoProgram => "talk-open-account-no-program",
            Self::NotTold => "talk-open-account-not-told",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::FolderGone
            | Self::LeftFolderGone
            | Self::NotListed
            | Self::IsAnother
            | Self::LeftIsAnother => FailureClass::Changed,
            Self::ListUnreadable
            | Self::KeyUsed
            | Self::ShellDecides
            | Self::TooOld
            | Self::NoProgram
            | Self::NotTold => FailureClass::Outside,
        }
    }
}

#[lists_codes]
impl FailureCode for TalkOpenFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoId => "talk-open-no-id",
            Self::NoFolder => "talk-open-no-folder",
            Self::CodeNotOpen => "talk-open-code-not-open",
            Self::NoMessage => "talk-open-no-message",
            Self::TooLong => "talk-open-too-long",
            Self::NoSuchModel => "talk-open-no-such-model",
            Self::ConnectorNameTaken => "talk-open-connector-name-taken",
            Self::ConnectorChanged => "talk-open-connector-changed",
            Self::ConnectorSecretMissing => "talk-open-connector-secret-missing",
            Self::NeedsClaudeCode => "talk-open-needs-claude-code",
            Self::ConnectorNeedsClaudeCode => "talk-open-connector-needs-claude-code",
            Self::NoAtlasServer => "talk-open-no-atlas-server",
            Self::FixGone => "talk-open-fix-gone",
            Self::CannotGoOn => "talk-open-cannot-go-on",
            Self::GoesOnElsewhere => "talk-open-goes-on-elsewhere",
            Self::RunsElsewhere => "talk-open-runs-elsewhere",
            Self::NoRoom => "talk-open-no-room",
            Self::NotSupportedHere => "talk-open-not-supported-here",
            Self::UnknownProgramFile => "talk-open-unknown-program-file",
            Self::DidNotStart => "talk-open-did-not-start",
            Self::ProjectNotTold => "talk-open-project-not-told",
            Self::Account(why) => why.code(),
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoId
            | Self::NoMessage
            | Self::TooLong
            | Self::NoSuchModel
            | Self::GoesOnElsewhere
            | Self::NeedsClaudeCode
            | Self::ConnectorNeedsClaudeCode
            | Self::ConnectorNameTaken => FailureClass::Invalid,
            Self::NoFolder
            | Self::CodeNotOpen
            | Self::ConnectorChanged
            | Self::ConnectorSecretMissing
            | Self::FixGone
            | Self::CannotGoOn
            | Self::RunsElsewhere
            | Self::NoRoom => FailureClass::Changed,
            Self::NoAtlasServer
            | Self::NotSupportedHere
            | Self::UnknownProgramFile
            | Self::ProjectNotTold
            | Self::DidNotStart => FailureClass::Outside,
            Self::Account(why) => why.class(),
        }
    }
}

impl TalkOpenFailure {
    const fn of_refusal(why: &Refusal) -> Self {
        match why {
            Refusal::NotSupportedHere => Self::NotSupportedHere,
            Refusal::TooMany => Self::NoRoom,
            Refusal::NoFolder => Self::NoFolder,
            Refusal::MessageNotCarried => Self::TooLong,
            Refusal::UnknownProgramFile(_) => Self::UnknownProgramFile,
            Refusal::Unknown | Refusal::Ended | Refusal::InputFull | Refusal::NotStarted(_) => {
                Self::DidNotStart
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
        let asked = &target.asked;
        check(asked)?;
        let folder = self.app.place(asked)?.folder().to_owned();
        if let Some((talk, _)) = self.panels.find(target.id) {
            return Ok(TalkOpenSeen {
                folder,
                conversation: talk.id(),
            });
        }
        let conversation = match self.earlier(asked)? {
            None => target.id,
            Some(earlier)
                if earlier.folder != folder
                    || earlier.run != kind_of(&asked.run)
                    || earlier.program != asked.program.kept()
                    || !earlier.line().panel.is_for(&asked.panel.kept()) =>
            {
                return Err(TalkOpenFailure::GoesOnElsewhere);
            }
            Some(earlier) => {
                self.can_go_on(&earlier)?;
                earlier.id()
            }
        };
        Ok(TalkOpenSeen {
            folder,
            conversation,
        })
    }

    /// Of a connector its name alone, and no word of the message or the instructions.
    fn recorded(target: &TalkOpenTarget, _: &TalkOpenSeen) -> Record {
        let connectors = target.asked.connectors.as_slice().iter();
        let names: Vec<&str> = connectors.map(|one| one.name.as_str()).collect();
        let record = Whose::Panel.recorded();
        let record = record.name("connectors", &names.join(", "));
        match target.asked.limit.max(target.asked.limit_of_talk) {
            TurnLimit::Follows => record,
            limit => record.name("limit", limit.word()),
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, TalkOpenTarget, TalkOpenSeen>,
    ) -> Became<TalkOpened, TalkOpenFailure> {
        // The presses of one conversation come here one after another.
        if let Some((_, told)) = self.panels.find(cleared.target().id) {
            return Became::Done(told);
        }
        match self.open(cleared.target(), &cleared.seen().folder) {
            Ok(told) => Became::Done(told),
            Err(why) => Became::NotDone(why),
        }
    }

    fn claims(targets: &[(TalkOpenTarget, TalkOpenSeen)]) -> Vec<Claim> {
        let talks = targets
            .iter()
            .map(|(_, seen)| seen.conversation.to_string());
        talks.map(|id| Claim::named("talk", &id)).collect()
    }
}

/// The settings folder that the agent of a conversation on the terminal's own account reads, by where that is kept:
/// `<account>/projects/<folder>/<session>.jsonl`.
fn settings_of(talk: &PanelTalk) -> Option<PathBuf> {
    if talk.program != ProgramOfTalk::ClaudeCode {
        return None;
    }
    let file = talk.session()?.file?;
    let projects = file.parent()?.parent()?;
    let account = projects.parent().filter(|_| projects.ends_with("projects"));
    account.map(Path::to_path_buf)
}

/// Codex would refuse every message of a model that cannot think for as long as was asked of another one.
fn thinks_as_its_model_can(run: &mut RuledRun, offered: &OfferedModels) {
    let Some(effort) = run.effort.as_ref().map(Effort::as_str) else {
        return;
    };
    let named = run.model.as_ref().map(ModelName::as_str);
    if named
        .or(offered.named.as_deref())
        .is_some_and(|model| !offered.takes(model, effort))
    {
        run.effort = None;
    }
}

/// Its program finds no conversation in which nothing was said, so that one begins again.
fn start_of(talk: &PanelTalk) -> Result<RuledStart, TalkOpenFailure> {
    if talk.is_blank() {
        return Ok(RuledStart::Anew(Uuid::new_v4()));
    }
    let session = talk.session().ok_or(TalkOpenFailure::CannotGoOn)?;
    Ok(RuledStart::GoesOn(session.name))
}

impl Reads {
    /// `None` for one that begins.
    fn earlier(&self, asked: &TalkOpenInput) -> Result<Option<Arc<PanelTalk>>, TalkOpenFailure> {
        let TalkConversation::GoesOn {
            opened, shown_in, ..
        } = &asked.conversation
        else {
            return Ok(None);
        };
        let opened = Uuid::parse_str(opened.as_str());
        let opened = opened.map_err(|_| TalkOpenFailure::CannotGoOn)?;
        let shown_in = shown_in.as_ref().map(Text::as_str);
        let shown = shown_in.and_then(|terminal| self.panels.shown_in(terminal, opened));
        if let Some(talk) = shown.or_else(|| self.panels.of(opened)) {
            self.follow_account(&talk);
            return Ok(Some(talk));
        }
        let place = self.app.place(asked)?;
        let kept = self.kept_talk(place.folder(), kind_of(&asked.run), opened);
        kept.map(Some).ok_or(TalkOpenFailure::CannotGoOn)
    }

    fn can_go_on(&self, talk: &PanelTalk) -> Result<(), TalkOpenFailure> {
        let is_there = talk.is_blank() || talk.session().is_some() && !self.is_gone(talk);
        is_there.then_some(()).ok_or(TalkOpenFailure::CannotGoOn)
    }

    /// `None` for the terminal's own. Codex has no other.
    pub(super) fn account_of_a_new_talk(
        &self,
        program: ProgramOfTalk,
        folder: &Path,
    ) -> Result<Option<Account>, TalkOpenFailure> {
        if program == ProgramOfTalk::Codex {
            return Ok(None);
        }
        let refused = |why| TalkOpenFailure::Account(AccountFailure::of(&why));
        let project = (self.app.project_of)(folder);
        if project.is_none()
            && self
                .work
                .some_project_has_its_own_account()
                .map_err(refused)?
        {
            return Err(TalkOpenFailure::ProjectNotTold);
        }
        let project = project.as_deref().unwrap_or(folder);
        self.work.account_of_a_new_talk(project).map_err(refused)
    }

    fn is_on_its_account(
        &self,
        account: Account,
        folder: &Path,
    ) -> Result<CheckedAccount, TalkOpenFailure> {
        let left = self.work.left_the_list(&account);
        self.work
            .check_account_of_a_talk(account, folder)
            .map_err(|why| {
                let why = AccountFailure::of(&why);
                TalkOpenFailure::Account(if left {
                    why.once_it_left_the_list()
                } else {
                    why
                })
            })
    }

    /// Whether nothing of it is left.
    pub(super) fn ends_agent(&self, terminal: &str) -> bool {
        let mut tries = 0..TRIES_TO_END;
        tries.any(|_| self.work.end_agent_of_a_panel(terminal))
    }

    /// Not while the person is at the terminal, nor while something the agent started may run there.
    fn ends_at_rest(&self, run: &TalkRun) -> Ends {
        let reads = self.clone();
        let has_tools = !matches!(run, TalkRun::WithoutTools {});
        Arc::new(move |terminal, ended| {
            let is_needed = {
                let (reads, terminal) = (reads.clone(), terminal.to_owned());
                move || {
                    let left = has_tools.then(|| reads.left_running(&terminal));
                    left.is_some_and(|left| left != LeftRunning::Nothing {})
                }
            };
            reads.work.end_unless_in_use(terminal, is_needed, ended);
        })
    }

    /// Claude Code brings plan mode back as a conversation goes on, so the person's own mode is named there.
    fn mode_on_the_line(&self, picked: Mode, earlier: Option<&PanelTalk>, folder: &Path) -> Mode {
        let planned = earlier.filter(|talk| {
            talk.program == ProgramOfTalk::ClaudeCode && talk.line().plans == Some(true)
        });
        let (Mode::ThePersons, Some(talk)) = (picked, planned) else {
            return picked;
        };
        let account = talk.line().account.map(|account| account.folder.into());
        account
            .or_else(|| settings_of(talk))
            .map_or(Mode::Asks, |account| {
                let ran = self.app.ran_last(talk);
                (self.app.own_mode)(folder, &account, ran.as_deref())
            })
    }

    /// Where the account lacks the model that would answer, as every message would fail.
    fn model_that_stands_in(
        &self,
        offered: &OfferedModels,
        picked: Option<&str>,
        earlier: Option<&PanelTalk>,
    ) -> Option<StandInModel> {
        let runs_with = |talk: &PanelTalk| {
            let of = OfTalk::new(Whose::Panel, &talk.terminal()?);
            self.talks
                .of(&of, |talk| talk.view().runs_with.model.clone())
        };
        let ran = earlier.and_then(runs_with);
        let wanted = match picked.map(str::to_owned).or(ran) {
            Some(wanted) => wanted,
            // Codex goes on with the model that answered last, whatever the settings name by now.
            None => match earlier.and_then(|talk| self.app.model_last(talk)) {
                Some(last) if last.is_of_another_maker => return None,
                Some(last) => last.model,
                None => offered.named.clone()?,
            },
        };
        StandInModel::of(offered, &wanted)
    }

    fn names_a_model_it_has(
        &self,
        run: &mut RuledRun,
        offered: &OfferedModels,
        earlier: Option<&PanelTalk>,
    ) -> Option<StandInModel> {
        let picked = run.model.as_ref().map(ModelName::as_str);
        let model = self.model_that_stands_in(offered, picked, earlier)?;
        run.model = Some(ModelName::read(&model.id.0)?);
        Some(model)
    }

    /// Two agents would write into one conversation, which only the person can want.
    fn is_not_elsewhere(
        &self,
        talk: &PanelTalk,
        start: &RuledStart,
        conversation: &TalkConversation,
    ) -> Result<(), TalkOpenFailure> {
        let RuledStart::GoesOn(session) = start else {
            return Ok(());
        };
        let is_wanted_here = matches!(
            conversation,
            TalkConversation::GoesOn {
                also_elsewhere: true,
                ..
            }
        );
        let is_elsewhere = !is_wanted_here
            && talk.program == ProgramOfTalk::ClaudeCode
            && !self.runs_here(talk)
            && (self.app.runs_now)(session);
        (!is_elsewhere)
            .then_some(())
            .ok_or(TalkOpenFailure::RunsElsewhere)
    }

    fn what_hears(&self, asked: &TalkOpenInput, talk: &Arc<PanelTalk>) -> Arc<OfPanel> {
        Arc::new(OfPanel {
            talks: Arc::clone(&self.talks),
            ends: self.ends_at_rest(&asked.run),
            talk: Arc::clone(talk),
            state_of_file: {
                let app = Arc::clone(&self.app);
                Arc::new(move |talk| app.state_of_file(talk))
            },
            ceiling: self.ceilings.of(&asked.run).map(|most| {
                let work = self.work.clone();
                Ceiling {
                    at: Instant::now() + most,
                    ends: Arc::new(move |terminal| end_unseen(&work, terminal)),
                }
            }),
        })
    }

    fn open(&self, target: &TalkOpenTarget, folder: &Path) -> Result<TalkOpened, TalkOpenFailure> {
        let TalkOpenTarget { id, asked } = target;
        let pages_gone = self.pages.gone();
        // Before its folder is asked about, so no removal falls in between.
        let in_use = folders_of(asked, ListMoment::now());
        let earlier = self.earlier(asked)?;
        let start = match &earlier {
            None => RuledStart::Anew(Uuid::new_v4()),
            Some(talk) => start_of(talk)?,
        };
        if let Some(talk) = &earlier {
            self.is_not_elsewhere(talk, &start, &asked.conversation)?;
        }
        // What was said before, which a blank one has not.
        let goes_on_from = earlier.as_deref().filter(|talk| !talk.is_blank());
        // All that can be refused is, before the agent that runs is ended.
        let name = earlier
            .as_ref()
            .map_or_else(name_of_atlas_server, |talk| talk.atlas_server.clone());
        let place = self.app.place(asked)?;
        let account = match goes_on_from {
            Some(talk) => talk.line().account,
            None => self.account_of_a_new_talk(asked.program.kept(), folder)?,
        };
        let settings = account
            .as_ref()
            .map(|account| account.folder.clone().into())
            .or_else(|| goes_on_from.and_then(settings_of));
        let Prepared { mut run, hand } = {
            let conversation = match &asked.conversation {
                TalkConversation::GoesOn { opened, .. } => Uuid::parse_str(opened.as_str()),
                TalkConversation::New {} => Ok(*id),
            };
            let conversation = conversation.map_err(|_| TalkOpenFailure::CannotGoOn)?;
            let of = OfOpening {
                id: *id,
                conversation,
                account: settings.as_deref(),
                in_use: &in_use,
            };
            prepare(&self.app, &place, asked, start, &name, of)?
        };
        let checked = account
            .clone()
            .map(|account| self.is_on_its_account(account, folder))
            .transpose()?;
        if let Some(talk) = &earlier {
            self.bring_up_to_date(talk);
        }
        // Codex may take a second or two to say, and the agent that runs is ended after that.
        let offered = self.app.models_of(asked.program, place.folder());
        let stands_in = offered.and_then(|offered| {
            let stands_in = self.names_a_model_it_has(&mut run, &offered, goes_on_from);
            thinks_as_its_model_can(&mut run, &offered);
            stands_in
        });
        let before = earlier.as_ref().and_then(|talk| talk.terminal());
        if let (Some(talk), Some(terminal)) = (&earlier, &before) {
            if !self.ends_agent(terminal) {
                return Err(TalkOpenFailure::DidNotStart);
            }
            // It may have been cleared in the meantime.
            run.start = start_of(talk)?;
        }
        run.mode = self.mode_on_the_line(run.mode, goes_on_from, folder);
        if let Some(talk) = earlier.as_ref().filter(|talk| talk.is_blank()) {
            talk.begins_anew(account.clone());
        }
        let talk = earlier.unwrap_or_else(|| {
            let run = kind_of(&asked.run);
            let line = KeptTalk::new(*id, String::new(), asked.panel.kept(), name)
                .on(asked.program.kept(), account);
            let lines = self.app.lines_of(&run, folder);
            Arc::new(PanelTalk::new(folder.to_path_buf(), run, line, lines))
        });
        talk.is_held_to(asked.limit_of_talk);
        talk.takes_message(asked.limit, true);
        talk.opens(asked.message.as_ref().map(Text::as_str));
        talk.keeps_asking(asked.keeps_asking);
        talk.works_in(in_use);
        let atlas_server = run.atlas_server.clone();
        let hears = self.what_hears(asked, &talk);
        let opened = self
            .work
            .open_for_a_panel(folder, checked.as_ref(), UNSEEN, run, hears);
        let terminal = opened.map_err(|why| {
            self.talks.did_not_open(&talk, before.clone());
            TalkOpenFailure::of_refusal(&why)
        })?;
        if let Some(before) = before {
            self.talks.went_on_from(&before);
        }
        if self.pages.gone() != pages_gone && talk.run == RunKind::OnNoList {
            end_unseen(&self.work, &terminal);
        }
        let told = TalkOpened {
            terminal,
            atlas_server,
            fix_commands: place.fix().map(commands_of),
            hand,
            stands_in,
        };
        self.is_among_the_open(&talk, *id, &told);
        Ok(told)
    }

    fn is_among_the_open(&self, talk: &Arc<PanelTalk>, id: Uuid, told: &TalkOpened) {
        let is_held = |terminal: &str| self.talks.holds(terminal);
        self.panels.opened(talk, id, told.clone(), is_held);
        // A removal that came meanwhile did not find it among the open ones.
        if talk.has_lost_its_folder() {
            self.end_as_its_folder_left(&told.terminal);
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "talk_open_tests.rs"]
mod tests;
