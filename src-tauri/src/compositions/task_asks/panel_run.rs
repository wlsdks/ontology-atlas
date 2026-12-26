//! The run of Claude Code that a panel's choices stand for. The page names what it wants; every rule, option and
//! file of the run is made from here on.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Arc;

use crate::claude_run::{asks_before_it_acts, has_no_tool, refuses_to_read_below};
use atlas_contract::Text;
use serde_json::{Map, Value, json};
use terminal_host::{LONGEST_FIRST_MESSAGE, Mode, ModelName, RuledRun, RuledStart, Servers, Tools};
use uuid::Uuid;

use crate::acp::session::fix_scope::NoFolderOfFix;
use crate::vault::{GrantedSource, opened_project};

use super::operations::{
    AtlasServerFor, ConnectorReached, ConnectorValue, ConnectorValueIs, HandedConnector, TalkMode,
    TalkOpenFailure, TalkOpenInput, TalkProgram, TalkRun,
};
use super::panels::RunKind;

/// No connector may have a name that begins so: what Atlas lets through unasked goes by the server's name.
const OF_ATLAS: &str = "atlas-vault";

type FindToken = dyn Fn(&str) -> Option<String> + Send + Sync;
type FindFix = dyn Fn(&str, &str) -> Result<PathBuf, NoFolderOfFix> + Send + Sync;

/// What only the app knows.
pub(crate) struct OfTheApp {
    /// The folder of a fix, by its id and one of its folders.
    pub(crate) fix: Box<FindFix>,
    /// The program of Atlas's own server.
    pub(crate) atlas_server: Box<dyn Fn() -> Option<PathBuf> + Send + Sync>,
    /// The token of a connector, by its reference.
    pub(crate) token: Box<FindToken>,
}

/// Where the agent starts, and by which rules.
pub(crate) struct Ground {
    pub(crate) folder: PathBuf,
    rules: Map<String, Value>,
}

pub(crate) fn kind_of(run: &TalkRun) -> RunKind {
    match run {
        TalkRun::InTheFolder {} => RunKind::InTheFolder,
        TalkRun::OnAFix { fix } => RunKind::OnAFix(fix.as_str().to_owned()),
        TalkRun::WithoutTools {} => RunKind::WithoutTools,
    }
}

impl OfTheApp {
    pub(crate) fn ground(&self, asked: &TalkOpenInput) -> Result<Ground, TalkOpenFailure> {
        let rules = match &asked.run {
            TalkRun::InTheFolder {} => asks_before_it_acts(),
            TalkRun::WithoutTools {} => has_no_tool(),
            TalkRun::OnAFix { fix } => {
                let found = (self.fix)(fix.as_str(), asked.folder.as_named());
                let folder = found.map_err(|why| match why {
                    NoFolderOfFix::Gone => TalkOpenFailure::FixGone,
                    NoFolderOfFix::NotItsFolder => TalkOpenFailure::NoFolder,
                })?;
                return Ok(Ground {
                    folder,
                    rules: asks_before_it_acts(),
                });
            }
        };
        let granted = asked.folder.granted();
        let folder = granted.map_err(|_| TalkOpenFailure::NoFolder)?.into_path();
        Ok(Ground { folder, rules })
    }

    /// The servers of the run, Atlas's own as `atlas_server`.
    fn servers(
        &self,
        asked: &TalkOpenInput,
        atlas_server: &str,
    ) -> Result<Map<String, Value>, TalkOpenFailure> {
        let mut servers = Map::new();
        for one in asked.connectors.as_slice() {
            servers.insert(one.name.as_str().to_owned(), self.connector(one)?);
        }
        let AtlasServerFor::TheFolder { source_root } = &asked.atlas_server else {
            return Ok(servers);
        };
        let program = (self.atlas_server)().ok_or(TalkOpenFailure::NoAtlasServer)?;
        let folder = asked.folder.as_named();
        let code = source_root.as_ref().map(|root| root.as_str().to_owned());
        let mut variables = Map::from_iter([("OATLAS_VAULT".to_owned(), json!(folder))]);
        if let Some(code) = code.or_else(|| opened_project(folder)) {
            variables.insert("OATLAS_REPO_ROOT".into(), json!(code));
        }
        let server = json!({
            "type": "stdio", "command": program, "args": [], "env": variables,
        });
        servers.insert(atlas_server.to_owned(), server);
        Ok(servers)
    }

    fn connector(&self, one: &HandedConnector) -> Result<Value, TalkOpenFailure> {
        Ok(match &one.reached {
            ConnectorReached::ByCommand { command, args, env } => {
                let args: Vec<_> = args.as_slice().iter().map(Text::as_str).collect();
                json!({
                    "type": "stdio", "command": command.as_str(), "args": args,
                    "env": self.values(env.as_slice())?,
                })
            }
            ConnectorReached::OverHttp { url, headers } => json!({
                "type": "http", "url": url.as_str(), "headers": self.values(headers.as_slice())?,
            }),
        })
    }

    fn values(&self, values: &[ConnectorValue]) -> Result<Map<String, Value>, TalkOpenFailure> {
        let values = values.iter().map(|one| {
            let value = match &one.value {
                ConnectorValueIs::Plain { value } => value.as_str().to_owned(),
                ConnectorValueIs::Secret { reference } => (self.token)(reference.as_str())
                    .ok_or(TalkOpenFailure::ConnectorSecretMissing)?,
            };
            Ok((one.name.as_str().to_owned(), value.into()))
        });
        values.collect()
    }
}

/// What can be refused before anything is asked of the disk or the keychain.
pub(crate) fn check(asked: &TalkOpenInput) -> Result<(), TalkOpenFailure> {
    let message = asked.message.as_str();
    if message.trim().is_empty() {
        return Err(TalkOpenFailure::NoMessage);
    }
    if message.len() > LONGEST_FIRST_MESSAGE || message.contains('\0') {
        return Err(TalkOpenFailure::TooLong);
    }
    let TalkProgram::ClaudeCode = asked.program;
    model(asked)?;
    let mut names = BTreeSet::new();
    for one in asked.connectors.as_slice() {
        let name = as_tools_are_named(one.name.as_str());
        let is_taken = name.is_empty() || name.starts_with(&as_tools_are_named(OF_ATLAS));
        if is_taken || !names.insert(name) {
            return Err(TalkOpenFailure::ConnectorNameTaken);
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

/// As a tool of the server is called: two names that differ in nothing else are one there.
fn as_tools_are_named(server: &str) -> String {
    let letters = server.trim().chars();
    letters
        .map(|letter| match letter {
            _ if letter.is_ascii_alphanumeric() => letter.to_ascii_lowercase(),
            _ => '_',
        })
        .collect()
}

fn model(asked: &TalkOpenInput) -> Result<Option<ModelName>, TalkOpenFailure> {
    let name = asked.model.as_ref();
    name.map(|name| ModelName::read(name.as_str()).ok_or(TalkOpenFailure::NoSuchModel))
        .transpose()
}

/// Reads the keychain where a connector has a token.
pub(crate) fn prepare(
    app: &OfTheApp,
    asked: &TalkOpenInput,
    start: RuledStart,
    name_of_atlas_server: &str,
) -> Result<RuledRun, TalkOpenFailure> {
    let Ground { rules, .. } = app.ground(asked)?;
    let servers = app.servers(asked, name_of_atlas_server)?;
    let atlas_server = match asked.atlas_server {
        AtlasServerFor::Nobody {} => None,
        AtlasServerFor::TheFolder { .. } => Some(name_of_atlas_server.to_owned()),
    };
    let tools = match asked.run {
        TalkRun::WithoutTools {} => Tools::None,
        TalkRun::InTheFolder {} | TalkRun::OnAFix { .. } => Tools::TheUsual,
    };
    let own = asked
        .instructions
        .as_ref()
        .map(|own| own.as_str().to_owned());
    let of_atlas = atlas_server.as_ref().map(|name| {
        format!("The tools of Atlas, for the map of this folder, are those of the server `{name}`.")
    });
    let instructions: Vec<String> = own.into_iter().chain(of_atlas).collect();
    Ok(RuledRun {
        start,
        message: asked.message.as_str().to_owned(),
        instructions: (!instructions.is_empty()).then(|| instructions.join("\n\n")),
        rules: Arc::new(move |own| closed_to(&rules, own)),
        servers: Servers(servers),
        tools,
        mode: match asked.mode {
            TalkMode::ThePersons => Mode::ThePersons,
            TalkMode::Asks => Mode::Asks,
            TalkMode::AcceptsEdits => Mode::AcceptsEdits,
            TalkMode::Plans => Mode::Plans,
            TalkMode::Auto => Mode::Auto,
        },
        model: model(asked)?,
        atlas_server,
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
