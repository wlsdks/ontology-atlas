//! The run that a panel's choices stand for. The page names what it wants; every rule, option and
//! file of the run is made from here on.

use std::collections::BTreeSet;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::claude_run::{
    AddedRules, Sources, ToolsOfAtlas, Writes, follows_the_person, has_no_tool,
    refuses_to_read_below,
};
use agent_programs::codex_models::OfferedModels;
use agent_talk::{SessionName, TurnLimit};
use atlas_contract::{Budget, Late, Text};
use confined_files::verbatim;
use machine_calls::process_key::ProcessKey;
use serde_json::{Map, Value, json};
use terminal_host::{
    Attaches, Effort, JudgesCalls, LONGEST_FIRST_MESSAGE, Mode, ModelName, RuledRun, RuledStart,
    RulesFor, Servers, Settings, Tools,
};
use turn_door::HandFor;
use turn_judge::tools_open_in_a_talk;
use uuid::Uuid;

use crate::turn_keeper::{RECEIPTS_VARIABLE, ReceiptsFile};
use crate::vault::{
    AskedVault, FoldersInUse, GrantedSource, ListMoment, OffTheList, code_read_by, opened_project,
};
use crate::workarounds::CommandsHere;
use crate::workarounds::fix_folders::{NoFolderOfFix, PlaceOfFix};
use crate::{
    Connector, ConnectorTransport, ConnectorVariable, NotToStart, address_may_be_seen,
    command_may_be_seen,
};

use super::operations::{
    AtlasServerFor, HandOfTalk, HandedConnector, LeftRunning, RoundChanges, TalkMode,
    TalkOpenFailure, TalkOpenInput, TalkProgram, TalkRun,
};
use super::panel_hand::{HandOfRun, PanelHand};
use super::panel_judge::{JudgeOfPanel, NotesOf};
use super::panels::{Lines, LinesFor, RunKind};
use super::service_tool::as_tools_are_named;

/// No connector may have a name that begins so: what Atlas lets through unasked goes by the server's name.
const OF_ATLAS: &str = "atlas-vault";
/// Nor be this one or begin with it and `_`, for the same reason: its tools are `mcp__atlas-hand__<tool>`.
const OF_THE_HAND: &str = crate::mac_hand::SERVER;

type FindToken = dyn Fn(&str) -> Option<String> + Send + Sync;
type FindLines = dyn Fn(&RunKind, &Path, LinesFor) -> Option<PathBuf> + Send + Sync;
type FindAdapterTalks = dyn Fn(&Path) -> Vec<(Uuid, PathBuf)> + Send + Sync;
type FindOfTask = dyn Fn(Option<&Path>, &Path, Uuid) -> Option<PathBuf> + Send + Sync;
type KeepsConversation = dyn Fn(&Path, &Path) -> bool + Send + Sync;
type RunsElsewhere = dyn Fn(&SessionName) -> bool + Send + Sync;
type FindOwnMode = dyn Fn(&Path, &Path, Option<&str>) -> Mode + Send + Sync;
type LooksUnder = dyn Fn(ProcessKey) -> LeftRunning + Send + Sync;
type FindServer = dyn Fn(&str, &Path, Option<&Path>) -> Option<PathBuf> + Send + Sync;
type FindModels = dyn Fn(&Path) -> Option<OfferedModels> + Send + Sync;
type FindFiles = dyn Fn(&Path, &str, &Budget) -> Result<Vec<String>, Late> + Send + Sync;
type FindProject = dyn Fn(&Path) -> Option<PathBuf> + Send + Sync;
type FindFix = dyn Fn(&str, &str) -> Result<PlaceOfFix, NoFolderOfFix> + Send + Sync;

/// What only the app knows.
pub(crate) struct OfTheApp {
    /// Where a fix runs, by its id and one of its folders.
    pub(crate) fix: Box<FindFix>,
    /// The repository that work about a folder is work of, as Work names it. The folder where there is none, `None` where Git
    /// did not say.
    pub(crate) project_of: Box<FindProject>,
    /// The program of Atlas's own server.
    pub(crate) atlas_server: Box<dyn Fn() -> Option<PathBuf> + Send + Sync>,
    /// The token of a connector, by its reference.
    pub(crate) token: Box<FindToken>,
    /// Where the lines of a run's conversations stand. `None` where Atlas has no place to keep any.
    pub(crate) lines: Arc<FindLines>,
    /// What the adapter of the chat protocol kept of a folder before a terminal ran there: each with its file.
    pub(crate) adapter_talks: Box<FindAdapterTalks>,
    /// The file of a task's conversation, by the config home of its account and the folder it works in.
    pub(crate) conversation_of_task: Box<FindOfTask>,
    /// Whether a file is where Claude Code keeps what is said in a folder. Codex names its files by the session.
    pub(crate) keeps_conversation: Box<KeepsConversation>,
    /// Whether an agent has the conversation open now, as far as Claude Code's own list says. Codex has none.
    pub(crate) runs_now: Box<RunsElsewhere>,
    /// The mode that a new session would start in, by the folder and the settings folder of the account.
    pub(crate) own_mode: Box<FindOwnMode>,
    /// What an agent under the shell of its terminal started that still runs. It waits for one look.
    pub(crate) runs_under: Box<LooksUnder>,
    pub(crate) hand: HandFor,
    /// The file by which Claude Code would load another server of a name in a folder, also by the settings
    /// folder of the account where that is known.
    pub(crate) file_naming: Box<FindServer>,
    /// What Codex says of its models, for a conversation in a folder. It waits for the answer.
    pub(crate) codex_models: Box<FindModels>,
    /// The files and folders below a folder whose names fit what is typed, the best first. It waits for them.
    pub(crate) files_named: Box<FindFiles>,
    /// Whether the name of a file says that its text is not shown.
    pub(crate) is_withheld: fn(&str) -> bool,
    /// What Git starts from.
    pub(crate) environment: fn() -> Vec<(OsString, OsString)>,
}

pub(crate) fn kind_of(run: &TalkRun) -> RunKind {
    match run {
        TalkRun::InTheFolder {} => RunKind::InTheFolder,
        TalkRun::OnAFix { fix } => RunKind::OnAFix(fix.as_str().to_owned()),
        TalkRun::WithoutTools {} | TalkRun::OfARound { .. } => RunKind::OnNoList,
    }
}

/// Where the agent starts.
pub(crate) enum PlaceOfRun {
    Folder(PathBuf),
    Fix(PlaceOfFix),
}

impl PlaceOfRun {
    pub(crate) fn folder(&self) -> &Path {
        match self {
            Self::Folder(folder) | Self::Fix(PlaceOfFix { folder, .. }) => folder,
        }
    }

    pub(super) const fn fix(&self) -> Option<&PlaceOfFix> {
        match self {
            Self::Folder(_) => None,
            Self::Fix(fix) => Some(fix),
        }
    }
}

impl OfTheApp {
    /// `None` where the program tells of none. Claude Code takes the names of kinds of models instead.
    pub(crate) fn models_of(&self, program: TalkProgram, folder: &Path) -> Option<OfferedModels> {
        match program {
            TalkProgram::ClaudeCode => None,
            TalkProgram::Codex => (self.codex_models)(folder),
        }
    }

    pub(crate) fn place(&self, asked: &TalkOpenInput) -> Result<PlaceOfRun, TalkOpenFailure> {
        let place = self.place_of(&asked.folder, &kind_of(&asked.run))?;
        match folders_of(asked, ListMoment::now()).off_the_list() {
            Some(OffTheList::Vault) => Err(TalkOpenFailure::NoFolder),
            Some(OffTheList::Code) => Err(TalkOpenFailure::CodeNotOpen),
            None => Ok(place),
        }
    }

    pub(crate) fn place_of(
        &self,
        folder: &AskedVault,
        run: &RunKind,
    ) -> Result<PlaceOfRun, TalkOpenFailure> {
        if let RunKind::OnAFix(fix) = run {
            let found = (self.fix)(fix, folder.as_named());
            return found.map(PlaceOfRun::Fix).map_err(|why| match why {
                NoFolderOfFix::Gone => TalkOpenFailure::FixGone,
                NoFolderOfFix::NotItsFolder => TalkOpenFailure::NoFolder,
            });
        }
        let granted = folder.granted();
        let granted = granted.map_err(|_| TalkOpenFailure::NoFolder)?;
        Ok(PlaceOfRun::Folder(granted.into_path()))
    }

    pub(crate) fn lines_of(&self, run: &RunKind, folder: &Path) -> Lines {
        let find = Arc::clone(&self.lines);
        let (run, folder) = (run.clone(), folder.to_path_buf());
        Box::new(move |lines_for| find(&run, &folder, lines_for))
    }

    /// The servers of the run, Atlas's own as `atlas_server`.
    fn servers(
        &self,
        asked: &TalkOpenInput,
        atlas_server: &str,
        receipts: Option<&Path>,
    ) -> Result<Map<String, Value>, TalkOpenFailure> {
        let mut servers = Map::new();
        for one in asked.connectors.as_slice() {
            servers.insert(
                one.name.as_str().to_owned(),
                self.connector(&held_now(one)?)?,
            );
        }
        if matches!(asked.atlas_server, AtlasServerFor::Nobody {}) {
            return Ok(servers);
        }
        let program = (self.atlas_server)().ok_or(TalkOpenFailure::NoAtlasServer)?;
        let folder = asked.folder.as_named();
        let mut variables = Map::from_iter([("OATLAS_VAULT".to_owned(), json!(folder))]);
        if let Some(code) = connected_code(asked) {
            variables.insert("OATLAS_REPO_ROOT".into(), json!(code));
        }
        if let Some(receipts) = receipts {
            variables.insert(RECEIPTS_VARIABLE.into(), json!(receipts));
        }
        let server = json!({
            "type": "stdio", "command": program, "args": [], "env": variables,
        });
        servers.insert(atlas_server.to_owned(), server);
        Ok(servers)
    }

    fn connector(&self, one: &Connector) -> Result<Value, TalkOpenFailure> {
        Ok(match one.transport {
            ConnectorTransport::Stdio => json!({
                "type": "stdio", "command": one.command_to_run(), "args": one.args,
                "env": self.values(&one.env)?,
            }),
            ConnectorTransport::Http => json!({
                "type": "http", "url": one.address(), "headers": self.values(&one.headers)?,
            }),
        })
    }

    fn values(&self, values: &[ConnectorVariable]) -> Result<Map<String, Value>, TalkOpenFailure> {
        let values = values.iter().filter_map(|one| {
            let value = match (&one.secret_ref, &one.value) {
                (Some(place), _) => {
                    (self.token)(place).ok_or(TalkOpenFailure::ConnectorSecretMissing)
                }
                (None, Some(value)) => Ok(value.clone()),
                (None, None) => return None,
            };
            Some(value.map(|value| (one.name.clone(), value.into())))
        });
        values.collect()
    }
}

/// What the folder's file has under the name, while it is what the page named.
fn held_now(one: &HandedConnector) -> Result<Connector, TalkOpenFailure> {
    let folder = one.folder.granted();
    let folder = folder.map_err(|_| TalkOpenFailure::NoFolder)?;
    let file = folder.connectors();
    let file = file.ok_or(TalkOpenFailure::ConnectorChanged)?;
    let found = file.to_start(one.name.as_str(), one.line.as_str());
    found.map_err(|why| match why {
        NotToStart::Changed => TalkOpenFailure::ConnectorChanged,
        NotToStart::NameTaken => TalkOpenFailure::ConnectorNameTaken,
    })
}

/// The code that the map is of, which Atlas's server reads as well.
fn connected_code(asked: &TalkOpenInput) -> Option<String> {
    let AtlasServerFor::TheFolder { source_root } = &asked.atlas_server else {
        return None;
    };
    let named = source_root.as_ref().map(|root| root.as_str().to_owned());
    let folder = asked.folder.as_named();
    let bound = || {
        // The brief of a round names files of the code, wherever the map is bound to it.
        let is_a_round = matches!(asked.run, TalkRun::OfARound { .. });
        let code = is_a_round.then(|| crate::connected_code_folder(Path::new(folder)));
        Some(code??.to_string_lossy().into_owned())
    };
    named.or_else(bound).or_else(|| opened_project(folder))
}

pub(crate) fn folders_of(asked: &TalkOpenInput, since: ListMoment) -> FoldersInUse {
    let vault = Path::new(asked.folder.as_named());
    let handed = connected_code(asked).map(PathBuf::from);
    // The agent may read what its map is connected to, whoever serves it.
    FoldersInUse::since(since, vault, handed.into_iter().chain(code_read_by(vault)))
}

/// By each name it has: a rule holds for a link only where both do.
fn names_of(folder: &str) -> Vec<PathBuf> {
    let named = PathBuf::from(folder);
    let real = verbatim::canonicalize(&named).ok();
    let real = real.filter(|real| *real != named);
    std::iter::once(named).chain(real).collect()
}

/// What the run asks and lets go beside the person's own settings.
fn rules_of(
    asked: &TalkOpenInput,
    place: &PlaceOfRun,
    atlas_server: Option<&str>,
) -> Map<String, Value> {
    if matches!(asked.run, TalkRun::WithoutTools {}) {
        return has_no_tool();
    }
    let open: Vec<&str> = tools_open_in_a_talk().collect();
    let code = connected_code(asked).map_or_else(Vec::new, |code| names_of(&code));
    let sources = place.folder().join("sources");
    let fix = place.fix();
    let in_a_sandbox = fix.filter(|fix| fix.commands == CommandsHere::InASandbox);
    follows_the_person(&AddedRules {
        atlas: atlas_server.map(|server| ToolsOfAtlas {
            server,
            open: &open,
        }),
        code: &code,
        sources: matches!(asked.run, TalkRun::InTheFolder {}).then(|| Sources {
            folder: &sources,
            is_there: sources.is_dir(),
        }),
        sandbox_closes: in_a_sandbox.map(|fix| fix.git_folders.as_slice()),
        writes: if fix.is_some() {
            Writes::InItsFolder
        } else {
            Writes::WhereTheyMay
        },
    })
}

fn limit_of(asked: &TalkOpenInput, limit: TurnLimit) -> TurnLimit {
    match asked.run {
        // It has no tool that a limit could hold.
        TalkRun::WithoutTools {} => TurnLimit::Follows,
        // With a limit it hears nothing before its hooks are heard, and a call nobody judged in time is refused.
        TalkRun::OfARound { may_change } => match may_change {
            RoundChanges::Nothing => TurnLimit::ReadsOnly,
            RoundChanges::Pages | RoundChanges::PagesAndSources => TurnLimit::AsksEachWrite,
        },
        TalkRun::InTheFolder {} | TalkRun::OnAFix { .. } => limit,
    }
}

/// What can be refused before anything is started or asked of the keychain.
pub(crate) fn check(asked: &TalkOpenInput) -> Result<(), TalkOpenFailure> {
    let message = asked.message.as_ref().map(Text::as_str);
    if message.is_some_and(|message| message.trim().is_empty()) {
        return Err(TalkOpenFailure::NoMessage);
    }
    let message = message.unwrap_or_default();
    if message.len() > LONGEST_FIRST_MESSAGE || message.contains('\0') {
        return Err(TalkOpenFailure::TooLong);
    }
    if asked.program == TalkProgram::Codex {
        codex_can_be_held(asked)?;
    }
    model(asked)?;
    let mut names = BTreeSet::new();
    for one in asked.connectors.as_slice() {
        let name = as_tools_are_named(one.name.as_str());
        let is_taken = name.is_empty()
            || name.starts_with(&as_tools_are_named(OF_ATLAS))
            || of_the_hand(&name);
        if is_taken || !names.insert(name) {
            return Err(TalkOpenFailure::ConnectorNameTaken);
        }
        let connector = held_now(one)?;
        if asked.program == TalkProgram::Codex && may_hold_a_token(&connector) {
            return Err(TalkOpenFailure::ConnectorNeedsClaudeCode);
        }
    }
    if let AtlasServerFor::TheFolder {
        source_root: Some(root),
    } = &asked.atlas_server
    {
        GrantedSource::named(root.as_str()).map_err(|_| TalkOpenFailure::NoFolder)?;
    }
    Ok(())
}

/// `name` as tools are named: every sign that is no letter and no digit is a `_` there.
fn of_the_hand(name: &str) -> bool {
    let rest = name.strip_prefix(&as_tools_are_named(OF_THE_HAND));
    rest.is_some_and(|rest| rest.is_empty() || rest.starts_with('_'))
}

/// It reads the person's settings whatever it is told and always has its shell, so nothing holds it to a fix or
/// to a round, and words of ours would stand in the place of theirs.
fn codex_can_be_held(asked: &TalkOpenInput) -> Result<(), TalkOpenFailure> {
    if !matches!(asked.run, TalkRun::InTheFolder {}) || own_instructions(asked).is_some() {
        return Err(TalkOpenFailure::NeedsClaudeCode);
    }
    Ok(())
}

fn may_hold_a_token(one: &Connector) -> bool {
    match one.transport {
        ConnectorTransport::Stdio => {
            let arguments = one.args.iter().map(String::as_str);
            let words = std::iter::once(one.command_to_run()).chain(arguments);
            !one.env.is_empty() || !command_may_be_seen(words)
        }
        ConnectorTransport::Http => !one.headers.is_empty() || !address_may_be_seen(one.address()),
    }
}

fn own_instructions(asked: &TalkOpenInput) -> Option<&str> {
    let own = asked.instructions.as_ref().map(Text::as_str);
    own.filter(|own| !own.trim().is_empty())
}

fn instructions_of(asked: &TalkOpenInput, atlas_server: Option<&str>) -> Option<String> {
    if asked.program == TalkProgram::Codex {
        return None;
    }
    let of_atlas = atlas_server.map(|name| {
        format!("The tools of Atlas, for the map of this folder, are those of the server `{name}`.")
    });
    let own = own_instructions(asked).map(str::to_owned);
    let instructions: Vec<String> = own.into_iter().chain(of_atlas).collect();
    (!instructions.is_empty()).then(|| instructions.join("\n\n"))
}

/// Codex has no settings of rules: what they say of Claude Code its sandbox and the judge of its calls hold.
fn all_rules(asked: &TalkOpenInput, place: &PlaceOfRun, atlas_server: Option<&str>) -> RulesFor {
    match asked.program {
        TalkProgram::Codex => Arc::new(|_| Some(Map::new())),
        TalkProgram::ClaudeCode => {
            let rules = rules_of(asked, place, atlas_server);
            Arc::new(move |own| closed_to(&rules, own))
        }
    }
}

fn model(asked: &TalkOpenInput) -> Result<Option<ModelName>, TalkOpenFailure> {
    let name = asked.model.as_ref();
    name.map(|name| ModelName::read(name.as_str()).ok_or(TalkOpenFailure::NoSuchModel))
        .transpose()
}

fn effort(asked: &TalkOpenInput) -> Result<Option<Effort>, TalkOpenFailure> {
    let word = asked.effort.as_ref();
    word.map(|word| Effort::read(word.as_str()).ok_or(TalkOpenFailure::NoSuchModel))
        .transpose()
}

#[derive(Clone, Copy)]
pub(crate) struct OfOpening<'a> {
    pub(crate) id: Uuid,
    /// By which the panel knows its conversation, and finds its undo.
    pub(crate) conversation: Uuid,
    /// The settings folder of the account that keeps a conversation which goes on.
    pub(crate) account: Option<&'a Path>,
    pub(crate) in_use: &'a FoldersInUse,
}

pub(crate) struct Prepared {
    pub(crate) run: RuledRun,
    pub(crate) hand: HandOfTalk,
}

/// Reads the keychain where a connector has a token.
pub(crate) fn prepare(
    app: &OfTheApp,
    place: &PlaceOfRun,
    asked: &TalkOpenInput,
    start: RuledStart,
    name_of_atlas_server: &str,
    of: OfOpening<'_>,
) -> Result<Prepared, TalkOpenFailure> {
    let receipts = matches!(asked.run, TalkRun::InTheFolder {}).then(ReceiptsFile::create);
    let receipts = receipts.transpose().unwrap_or_else(|error| {
        log::warn!("what the tools of the map write is asked about in an undo: {error}");
        None
    });
    let receipts_file = receipts.as_ref().map(ReceiptsFile::path);
    let mut servers = app.servers(asked, name_of_atlas_server, receipts_file)?;
    let (hand, told_of_hand) = match PanelHand::of(app, asked, place, of) {
        HandOfRun::Given(hand, entry) => {
            servers.insert(OF_THE_HAND.to_owned(), entry);
            (Some(hand), HandOfTalk::Given {})
        }
        HandOfRun::NameTaken(file) => {
            let file = file.to_string_lossy().into_owned();
            (None, HandOfTalk::NameTaken { file })
        }
        HandOfRun::None => (None, HandOfTalk::None {}),
    };
    let atlas_server = match asked.atlas_server {
        AtlasServerFor::Nobody {} => None,
        AtlasServerFor::TheFolder { .. } => Some(name_of_atlas_server.to_owned()),
    };
    let tools = match asked.run {
        TalkRun::WithoutTools {} => Tools::None,
        TalkRun::InTheFolder {} | TalkRun::OnAFix { .. } | TalkRun::OfARound { .. } => {
            Tools::TheUsual
        }
    };
    let judge = JudgeOfPanel::of(
        asked.program.kept().calls(),
        asked,
        place,
        connected_code(asked).as_deref(),
        atlas_server.as_deref(),
        NotesOf::of(asked, of.conversation, receipts),
        hand,
        of.in_use.clone(),
    );
    let run = RuledRun {
        program: asked.program.kept().talks(),
        start,
        message: asked.message.as_ref().map(|one| one.as_str().to_owned()),
        instructions: instructions_of(asked, atlas_server.as_deref()),
        rules: all_rules(asked, place, atlas_server.as_deref()),
        servers: Servers(servers),
        // The person's own or the repository's may let go what a fix is held to, and run hooks of theirs.
        settings: match asked.run {
            TalkRun::InTheFolder {} | TalkRun::OfARound { .. } => Settings::ThePersons,
            TalkRun::OnAFix { .. } | TalkRun::WithoutTools {} => Settings::TheRulesAlone,
        },
        tools,
        // A round is told the names of files that a service gave them.
        attaches: match asked.run {
            TalkRun::OfARound { .. } | TalkRun::WithoutTools {} => Attaches::Nothing,
            TalkRun::InTheFolder {} | TalkRun::OnAFix { .. } => Attaches::WhatIsNamed,
        },
        mode: match asked.mode {
            TalkMode::Plans => Mode::Plans,
            _ if !matches!(asked.run, TalkRun::InTheFolder {}) => Mode::Asks,
            TalkMode::ThePersons => Mode::ThePersons,
            TalkMode::Asks => Mode::Asks,
            TalkMode::AcceptsEdits => Mode::AcceptsEdits,
            TalkMode::Auto => Mode::Auto,
        },
        model: model(asked)?,
        effort: effort(asked)?,
        atlas_server,
        limit: limit_of(asked, asked.limit),
        message_id: of.id,
        written_by: asked.hand_for,
        limit_of_talk: limit_of(asked, asked.limit_of_talk),
        judge: judge.map(|judge| Arc::new(judge) as Arc<dyn JudgesCalls>),
    };
    Ok(Prepared {
        run,
        hand: told_of_hand,
    })
}

/// The rules, by which the run does not read its own folder either: tokens of its servers stand there. `None`
/// for a folder whose name no rule can hold.
fn closed_to(rules: &Map<String, Value>, own: &[PathBuf]) -> Option<Map<String, Value>> {
    let mut rules = rules.clone();
    let refused = rules.get_mut("permissions")?.get_mut("deny")?;
    let refused = refused.as_array_mut()?;
    for folder in own {
        refused.push(refuses_to_read_below(folder)?.into());
    }
    Some(rules)
}

/// A new one, with 100 random bits: nobody can have written it into a file before. A tool of it is called
/// `mcp__<server>__<tool>`, for which some models take 64 letters at most.
pub(crate) fn name_of_atlas_server() -> String {
    const LETTERS: &[u8; 32] = b"abcdefghijklmnopqrstuvwxyz234567";
    const RANDOM_LETTERS: usize = 20;
    let bytes = [Uuid::new_v4(), Uuid::new_v4()].into_iter().flat_map(|id| {
        // The seventh and the ninth say of which kind the id is.
        let bytes = id.into_bytes().into_iter().enumerate();
        bytes.filter_map(|(place, byte)| (place != 6 && place != 8).then_some(byte))
    });
    let letters = bytes.filter_map(|byte| LETTERS.get(usize::from(byte & 31)));
    let rest: String = letters
        .take(RANDOM_LETTERS)
        .copied()
        .map(char::from)
        .collect();
    format!("{OF_ATLAS}-{rest}")
}
