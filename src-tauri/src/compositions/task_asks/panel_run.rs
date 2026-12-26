//! The run of Claude Code that a panel's choices stand for. The page names what it wants; every rule, option and
//! file of the run is made from here on.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Arc;

use atlas_contract::Text;
use serde_json::{Map, Value, json};
use terminal_host::{
    LONGEST_FIRST_MESSAGE, LetsGo, Mode, ModelName, OwnSettings, RuledRun, RuledStart, Servers,
    Tools,
};
use uuid::Uuid;

use crate::acp::session::hosted_agents::PlaceOfTalk;
use crate::acp::session::run_of_talk::{
    NoPlaceOfFix, PlaceOfFix, RulesOfRun, asking, closed_to, without_tools,
};
use crate::vault::{GrantedSource, opened_project};

use super::operations::{
    AtlasServerFor, ConnectorReached, ConnectorValue, ConnectorValueIs, HandedConnector, TalkMode,
    TalkOpenFailure, TalkOpenInput, TalkProgram, TalkRun,
};
use super::panels::RunKind;

/// No connector may have a name that begins so: what Atlas lets through unasked goes by the server's name.
const OF_ATLAS: &str = "atlas-vault";

type FindToken = dyn Fn(&str) -> Option<String> + Send + Sync;
type FindFix = dyn Fn(&str, &str) -> Result<PlaceOfFix, NoPlaceOfFix> + Send + Sync;

/// What only the app knows.
pub(crate) struct OfTheApp {
    /// By its id and one of its folders.
    pub(crate) fix: Box<FindFix>,
    /// The program of Atlas's own server.
    pub(crate) atlas_server: Box<dyn Fn() -> Option<PathBuf> + Send + Sync>,
    /// The token of a connector, by its reference.
    pub(crate) token: Box<FindToken>,
}

/// Where the agent starts, and by which rules.
pub(crate) struct Ground {
    pub(crate) place: PlaceOfTalk,
    rules: RulesOfRun,
}

pub(crate) fn kind_of(run: &TalkRun) -> RunKind {
    match run {
        TalkRun::Asks {} => RunKind::Asks,
        TalkRun::OnAFix { fix } => RunKind::OnAFix(fix.as_str().to_owned()),
        TalkRun::WithoutTools {} => RunKind::WithoutTools,
    }
}

impl OfTheApp {
    pub(crate) fn ground(&self, asked: &TalkOpenInput) -> Result<Ground, TalkOpenFailure> {
        let rules = match &asked.run {
            TalkRun::Asks {} => asking(),
            TalkRun::WithoutTools {} => without_tools(),
            TalkRun::OnAFix { fix } => {
                let found = (self.fix)(fix.as_str(), asked.folder.as_named());
                let found = found.map_err(|why| match why {
                    NoPlaceOfFix::Gone => TalkOpenFailure::FixGone,
                    NoPlaceOfFix::NotItsFolder => TalkOpenFailure::NoFolder,
                })?;
                return Ok(Ground {
                    rules: found.rules(),
                    place: found.place,
                });
            }
        };
        let granted = asked.folder.granted();
        let folder = granted.map_err(|_| TalkOpenFailure::NoFolder)?.into_path();
        Ok(Ground {
            place: PlaceOfTalk::vault(folder),
            rules,
        })
    }

    /// The servers of the run, and the name Atlas's own has among them.
    fn servers(
        &self,
        asked: &TalkOpenInput,
    ) -> Result<(Map<String, Value>, Option<String>), TalkOpenFailure> {
        let mut servers = Map::new();
        for one in asked.connectors.as_slice() {
            servers.insert(one.name.as_str().to_owned(), self.connector(one)?);
        }
        let AtlasServerFor::TheFolder { source_root } = &asked.atlas_server else {
            return Ok((servers, None));
        };
        let program = (self.atlas_server)().ok_or(TalkOpenFailure::NoAtlasServer)?;
        let folder = asked.folder.as_named();
        let code = source_root.as_ref().map(|root| root.as_str().to_owned());
        let mut variables = Map::from_iter([("OATLAS_VAULT".to_owned(), json!(folder))]);
        if let Some(code) = code.or_else(|| opened_project(folder)) {
            variables.insert("OATLAS_REPO_ROOT".into(), json!(code));
        }
        let rest = &Uuid::new_v4().simple().to_string()[..12];
        let name = format!("{OF_ATLAS}-{rest}");
        let server = json!({
            "type": "stdio", "command": program, "args": [], "env": variables,
        });
        servers.insert(name.clone(), server);
        Ok((servers, Some(name)))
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

pub(crate) struct Prepared {
    pub(crate) run: RuledRun,
    pub(crate) place: Arc<PlaceOfTalk>,
}

/// Reads the keychain where a connector has a token.
pub(crate) fn prepare(
    app: &OfTheApp,
    asked: &TalkOpenInput,
    start: RuledStart,
) -> Result<Prepared, TalkOpenFailure> {
    let Ground { place, rules } = app.ground(asked)?;
    let place = Arc::new(place);
    let (servers, atlas_server) = app.servers(asked)?;
    let (rules, settings) = match rules {
        RulesOfRun::BesideTheirOwn(rules) => (rules, OwnSettings::AreRead),
        RulesOfRun::Alone(rules) => (rules, OwnSettings::AreLeftOut),
    };
    let (tools, lets_go) = match asked.run {
        TalkRun::WithoutTools {} => (Tools::None, None),
        TalkRun::Asks {} | TalkRun::OnAFix { .. } => {
            let looks: LetsGo = Arc::new(place.lets_look_around());
            (Tools::TheUsual, Some(looks))
        }
    };
    let own = asked
        .instructions
        .as_ref()
        .map(|own| own.as_str().to_owned());
    let of_atlas = atlas_server.as_ref().map(|name| {
        format!("The tools of Atlas, for the map of this folder, are those of the server `{name}`.")
    });
    let instructions: Vec<String> = own.into_iter().chain(of_atlas).collect();
    let run = RuledRun {
        start,
        message: asked.message.as_str().to_owned(),
        instructions: (!instructions.is_empty()).then(|| instructions.join("\n\n")),
        rules: Arc::new(move |own| closed_to(&rules, own)),
        servers: Servers(servers),
        tools,
        settings,
        mode: match asked.mode {
            TalkMode::Asks => Mode::Asks,
            TalkMode::Plans => Mode::Plans,
        },
        model: model(asked)?,
        atlas_server,
        lets_go,
    };
    Ok(Prepared { run, place })
}
