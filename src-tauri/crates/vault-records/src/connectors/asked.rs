//! A change of `connectors.json` as the page asks it: what a person did, and the version of the file
//! they did it on.

use atlas_contract::PageType;
use serde::{Deserialize, Deserializer};

use super::change::{ConnectorChange, ConnectorsRefused, changed};
use super::{
    Connector, ConnectorId, ConnectorTransport, ConnectorVariable, ConnectorsFile, trimmed,
    version_of,
};

#[derive(Debug, Deserialize, PageType)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs", optional_fields = nullable)]
pub struct ConnectorsChangeAsked {
    pub change: ConnectorChange,
    /// The version of the file it was made on; none where there was no file.
    pub seen: Option<String>,
    /// The version of the row a save, a rename or a removal is about, as the screen showed it; none for a server
    /// the screen did not have.
    pub shown: Option<String>,
    /// Asked by a guided setup, which changes only the server it set up itself.
    pub expected: Option<ExpectedRow>,
}

/// What a setup last saw of its server.
#[derive(Debug, Deserialize, PageType)]
#[serde(deny_unknown_fields)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs", optional_fields = nullable)]
pub struct ExpectedRow {
    /// None when the file did not have it yet.
    #[ts(as = "Option<ConnectorAsked>")]
    pub server: Option<Connector>,
}

impl ConnectorsChangeAsked {
    pub fn is_made_on(&self, held: Option<&[u8]>) -> bool {
        self.seen == held.map(version_of)
    }

    /// The file with the change made, or `None` when it says so already. `held` is its bytes, `None`
    /// for no file.
    pub fn over(&self, held: Option<&[u8]>) -> Result<Option<String>, ConnectorsRefused> {
        let written = changed(held, &self.change, self.shown.as_deref());
        if let (Some(expected), Ok(_) | Err(ConnectorsRefused::ServerChanged)) =
            (&self.expected, &written)
            && !expected.stands_in(&ConnectorsFile::of(held), &self.change)
        {
            return Err(ConnectorsRefused::SetupConflict);
        }
        written
    }
}

impl ExpectedRow {
    /// The server is as it was seen, once, and no other has its name.
    fn stands_in(&self, file: &ConnectorsFile, change: &ConnectorChange) -> bool {
        let rows = match file {
            ConnectorsFile::Ready { rows, .. } => rows.as_slice(),
            _ => &[],
        };
        let (id, name) = match change {
            ConnectorChange::Save(server) => (&server.id, Some(&server.name)),
            ConnectorChange::Rename { id, name } => (id, Some(name)),
            ConnectorChange::Remove { id } | ConnectorChange::Switch { id, .. } => {
                (id, self.server.as_ref().map(|server| &server.name))
            }
        };
        let (its, others): (Vec<&Connector>, Vec<_>) = rows
            .iter()
            .map(|row| &row.server)
            .partition(|row| row.id == *id);
        let has_its_name =
            |row: &&Connector| Some(trimmed(&row.name)) == name.map(|name| trimmed(name));
        let is_as_seen = match (&self.server, its.as_slice()) {
            (None, []) => true,
            (Some(seen), [row]) => runs_the_same(seen, row),
            _ => false,
        };
        is_as_seen && !others.iter().any(has_its_name)
    }
}

/// What this Mac's approval of a server covers (`connectorFingerprint`,
/// `src/shared/lib/connectors/connector-record.ts`), with its switch and its origin.
fn runs_the_same(seen: &Connector, row: &Connector) -> bool {
    type Value<'a> = (&'a str, Option<&'a str>, Option<&'a str>);
    fn value(one: &ConnectorVariable) -> Value<'_> {
        (&one.name, one.secret_ref.as_deref(), one.value.as_deref())
    }
    let has_the_same = |text: fn(&Connector) -> Option<&String>| {
        text(seen).map(|text| trimmed(text)) == text(row).map(|text| trimmed(text))
    };
    let holds_the_same = |list: fn(&Connector) -> &Vec<ConnectorVariable>| {
        list(seen).iter().map(value).eq(list(row).iter().map(value))
    };
    has_the_same(|server| Some(&server.name))
        && has_the_same(|server| server.command.as_ref())
        && has_the_same(|server| server.url.as_ref())
        && holds_the_same(|server| &server.env)
        && holds_the_same(|server| &server.headers)
        && (seen.transport, &seen.args, seen.enabled, &seen.origin)
            == (row.transport, &row.args, row.enabled, &row.origin)
}

/// A server as the page sends it.
#[derive(Deserialize, PageType)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs", optional_fields = nullable)]
pub(super) struct ConnectorAsked {
    id: ConnectorId,
    name: String,
    transport: ConnectorTransport,
    command: Option<String>,
    args: Vec<String>,
    url: Option<String>,
    env: Vec<VariableAsked>,
    headers: Vec<VariableAsked>,
    enabled: bool,
    origin: Option<String>,
}

/// An environment variable or a header as the page sends it. It never holds the plain text the file
/// has under a credential's name, since the page is not told it.
#[derive(Deserialize, PageType)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs", optional_fields = nullable)]
struct VariableAsked {
    name: String,
    secret_ref: Option<String>,
    value: Option<String>,
}

impl<'de> Deserialize<'de> for Connector {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let asked = ConnectorAsked::deserialize(deserializer)?;
        let variables = |list: Vec<VariableAsked>| {
            let variable = |one: VariableAsked| ConnectorVariable {
                name: one.name,
                secret_ref: one.secret_ref,
                value: one.value,
                has_plain_secret: false,
                is_exposed: false,
                is_secret_name: false,
            };
            list.into_iter().map(variable).collect()
        };
        Ok(Self {
            id: asked.id,
            name: asked.name,
            transport: asked.transport,
            command: asked.command,
            args: asked.args,
            url: asked.url,
            env: variables(asked.env),
            headers: variables(asked.headers),
            enabled: asked.enabled,
            origin: asked.origin,
        })
    }
}

impl<'de> Deserialize<'de> for ConnectorId {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        String::deserialize(deserializer).map(Self)
    }
}

impl<'de> Deserialize<'de> for ConnectorTransport {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let word = String::deserialize(deserializer)?;
        Self::of_word(&word).ok_or_else(|| serde::de::Error::custom("no transport of a session"))
    }
}

#[cfg(test)]
#[path = "asked_tests.rs"]
mod tests;
