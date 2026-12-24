//! One change of `connectors.json`: the bytes read in, the bytes to write out. Only what the change
//! is about differs. A key, a row or a variable this build cannot read stays as its writer left it,
//! and so does a token typed by hand into a server the change does not save.

use std::fmt;

use atlas_contract::{FailureClass, FailureCode, PageType, lists_codes};
use secret_text::{holds_secret, is_secret_value};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{
    Connector, ConnectorId, ConnectorVariable, ConnectorsFile, FILE_MAX_BYTES, LIST_KEY, VERSION,
    of_this_version, rows_of, trimmed, version_of,
};
use crate::json_layout::{Layout, WHITE_SPACE, text_of};

/// What a person did to one server.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, PageType)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub enum ConnectorChange {
    /// Saved it: the server of its id, or a new one at the end.
    Save(#[ts(as = "super::asked::ConnectorAsked")] Connector),
    Remove {
        id: ConnectorId,
    },
    /// Gave it another name and changed nothing else: a save would drop a value the page is not told.
    Rename {
        id: ConnectorId,
        name: String,
    },
    Switch {
        id: ConnectorId,
        is_on: bool,
    },
}

/// Why nothing may be written. None quotes a value of the file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConnectorsRefused {
    /// A newer Atlas wrote it.
    Newer,
    Damaged,
    /// The file would grow past what is read back.
    TooLarge,
    /// The server saved holds a value under a credential's name: `<server>.<variable>` of each.
    PlainSecret {
        variables: Vec<String>,
    },
    /// The server saved, renamed or removed is not the one the screen showed.
    ServerChanged,
    /// The server a setup is about is not the one it set up, or another one took its name.
    SetupConflict,
}

#[lists_codes]
impl FailureCode for ConnectorsRefused {
    fn code(&self) -> &'static str {
        match self {
            Self::Newer => "written-by-newer-atlas",
            Self::Damaged => "connectors-damaged",
            Self::TooLarge => "connectors-too-large",
            Self::PlainSecret { .. } => "connectors-plain-secret",
            Self::ServerChanged => "connectors-server-changed",
            Self::SetupConflict => "connectors-setup-conflict",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Newer | Self::Damaged => FailureClass::Outside,
            Self::TooLarge | Self::PlainSecret { .. } => FailureClass::Invalid,
            Self::ServerChanged | Self::SetupConflict => FailureClass::Changed,
        }
    }
}

impl fmt::Display for ConnectorsRefused {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.code())?;
        match &*self.detail() {
            "" => Ok(()),
            detail => write!(f, ": {detail}"),
        }
    }
}

impl ConnectorsRefused {
    /// The names of the variables it is about, for beside the code.
    pub fn detail(&self) -> String {
        match self {
            Self::PlainSecret { variables } => variables.join(", "),
            Self::Newer
            | Self::Damaged
            | Self::TooLarge
            | Self::ServerChanged
            | Self::SetupConflict => String::new(),
        }
    }
}

/// The file after `change`, or `None` when it says so already and is not written. `held` is the file's
/// bytes, `None` for no file; `shown` is the version of the row the screen had of its server.
pub(super) fn changed(
    held: Option<&[u8]>,
    change: &ConnectorChange,
    shown: Option<&str>,
) -> Result<Option<String>, ConnectorsRefused> {
    let text = held.map(readable).transpose()?;
    let its = match change {
        ConnectorChange::Save(connector) => {
            let its = shown_row(text, &connector.id, shown)?;
            if its.is_none() && shown.is_some() {
                return Err(ConnectorsRefused::ServerChanged);
            }
            refuse_plain_secrets(connector, its.as_ref())?;
            its
        }
        ConnectorChange::Remove { id } => match shown_row(text, id, shown)? {
            None => return Ok(None),
            its => its,
        },
        ConnectorChange::Rename { id, .. } => match shown_row(text, id, shown)? {
            None => return Err(ConnectorsRefused::ServerChanged),
            its => its,
        },
        ConnectorChange::Switch { .. } => None,
    };
    let written = match (text, change) {
        (Some(text), _) => {
            let file = text.trim_matches(WHITE_SPACE);
            let written = in_file(file, change, its.as_ref()).ok_or(ConnectorsRefused::Damaged)?;
            text.replacen(file, &written, 1)
        }
        (None, ConnectorChange::Save(connector)) => first_file(connector),
        (
            None,
            ConnectorChange::Remove { .. }
            | ConnectorChange::Rename { .. }
            | ConnectorChange::Switch { .. },
        ) => return Ok(None),
    };
    if written.len() as u64 > FILE_MAX_BYTES {
        return Err(ConnectorsRefused::TooLarge);
    }
    Ok((Some(&*written) != text).then_some(written))
}

/// The bytes as a text, when [`ConnectorsFile`] tells them as ready.
fn readable(held: &[u8]) -> Result<&str, ConnectorsRefused> {
    match ConnectorsFile::of(Some(held)) {
        ConnectorsFile::Ready { .. } => {
            std::str::from_utf8(held).map_err(|_| ConnectorsRefused::Damaged)
        }
        ConnectorsFile::Newer => Err(ConnectorsRefused::Newer),
        ConnectorsFile::Absent | ConnectorsFile::Damaged => Err(ConnectorsRefused::Damaged),
    }
}

/// The row of the file that a save, a rename or a removal is about.
struct ItsRow {
    /// Its place among all rows, those that do not read too.
    at: usize,
    server: Connector,
}

/// The row with this id as the screen showed it: none when no row has the id, refused when one does and
/// it is not that one. Of two rows with one id only the one that was shown is meant.
fn shown_row(
    text: Option<&str>,
    id: &ConnectorId,
    shown: Option<&str>,
) -> Result<Option<ItsRow>, ConnectorsRefused> {
    let Some(text) = text else { return Ok(None) };
    let file = of_this_version(text.trim_matches(WHITE_SPACE)).ok_or(ConnectorsRefused::Damaged)?;
    let rows = rows_of(&file).ok_or(ConnectorsRefused::Damaged)?;
    let mut has_the_id = false;
    for (at, row) in rows.values().enumerate() {
        let Some(server) = Connector::read(row).filter(|server| server.id == *id) else {
            continue;
        };
        if Some(&*version_of(row.as_bytes())) == shown {
            return Ok(Some(ItsRow { at, server }));
        }
        has_the_id = true;
    }
    if has_the_id {
        Err(ConnectorsRefused::ServerChanged)
    } else {
        Ok(None)
    }
}

/// A secret the row already holds may stay, or a server that works could not be edited.
fn refuse_plain_secrets(
    connector: &Connector,
    its: Option<&ItsRow>,
) -> Result<(), ConnectorsRefused> {
    let stands = |list: &[ConnectorVariable], one: &ConnectorVariable| {
        list.iter()
            .any(|held| held.name == trimmed(&one.name) && held.value == one.value)
    };
    let is_new = |one: &&ConnectorVariable| {
        !its.is_some_and(|its| stands(&its.server.env, one) || stands(&its.server.headers, one))
    };
    let variables: Vec<String> = [&connector.env, &connector.headers]
        .into_iter()
        .flatten()
        .filter(|one| {
            one.value.as_deref().is_some_and(|value| {
                is_secret_value(trimmed(&one.name), value) || holds_secret(value)
            })
        })
        .filter(is_new)
        .map(|variable| format!("{}.{}", connector.name, variable.name))
        .collect();
    if variables.is_empty() {
        Ok(())
    } else {
        Err(ConnectorsRefused::PlainSecret { variables })
    }
}

fn first_file(connector: &Connector) -> String {
    #[derive(Serialize)]
    struct File<'a> {
        version: u32,
        connectors: [Row<'a>; 1],
    }
    let file = File {
        version: VERSION,
        connectors: [Row::of(connector)],
    };
    let mut text = serde_json::to_string_pretty(&file).unwrap_or_default();
    text.push('\n');
    text
}

fn in_file(text: &str, change: &ConnectorChange, its: Option<&ItsRow>) -> Option<String> {
    let mut file = of_this_version(text)?;
    let mut rows = rows_of(&file)?;
    let is_it = |(at, row): (usize, &str)| match change {
        ConnectorChange::Switch { id, .. } => {
            Connector::read(row).is_some_and(|connector| connector.id == *id)
        }
        ConnectorChange::Save(_)
        | ConnectorChange::Remove { .. }
        | ConnectorChange::Rename { .. } => {
            its.is_some_and(|its| its.at == at)
        }
    };
    let its_rows: Vec<bool> = rows.values().enumerate().map(is_it).collect();
    let line = rows.item_line().into_owned();
    let mut after: Vec<String> = Vec::new();
    for (row, _) in rows.values().zip(&its_rows).filter(|(_, is_its)| **is_its) {
        match change {
            ConnectorChange::Save(connector) => after.push(saved(row, &line, connector)?),
            ConnectorChange::Switch { is_on, .. } => {
                let mut row = Layout::object(row, &line)?;
                switch(&mut row, *is_on);
                after.push(row.to_string());
            }
            ConnectorChange::Rename { name, .. } => {
                let mut row = Layout::object(row, &line)?;
                set_text(&mut row, "name", Some(trimmed(name)));
                after.push(row.to_string());
            }
            ConnectorChange::Remove { .. } => {}
        }
    }
    if let (ConnectorChange::Save(connector), true) = (change, after.is_empty()) {
        after.push(rows.write(&Row::of(connector)));
    }
    rows.fill(&its_rows, after);
    let rows = rows.to_string();
    file.set(LIST_KEY, rows);
    Some(file.to_string())
}

/// `row` holding what `connector` says, and what it held beside that.
fn saved(row: &str, line: &str, connector: &Connector) -> Option<String> {
    let mut row = Layout::object(row, line)?;
    set_text(&mut row, "name", Some(&connector.name));
    set_text(&mut row, "transport", Some(connector.transport.word()));
    set_text(&mut row, "command", connector.command.as_deref());
    set_text(&mut row, "url", connector.url.as_deref());
    set_text(&mut row, "origin", connector.origin.as_deref());
    switch(&mut row, connector.enabled);
    set_args(&mut row, &connector.args);
    set_variables(&mut row, "env", &connector.env)?;
    set_variables(&mut row, "headers", &connector.headers)?;
    Some(row.to_string())
}

fn switch(row: &mut Layout<'_>, is_on: bool) {
    if (row.get("enabled") == Some("true")) != is_on {
        row.set("enabled", is_on.to_string());
    }
}

/// Changes a text only when it says something else, so its own spelling of the same text stays.
fn set_text(object: &mut Layout<'_>, key: &str, text: Option<&str>) {
    if object.text(key).as_deref() == text {
        return;
    }
    match text {
        Some(text) => object.set(key, Value::from(text).to_string()),
        None => object.unset(key),
    }
}

/// The list of a key as it stands, or an empty one.
fn list_at<'l>(row: &'l Layout<'_>, key: &str) -> Option<Layout<'l>> {
    let line = row.item_line();
    let held = row.get(key).and_then(|list| Layout::list(list, &line));
    held.or_else(|| Layout::list("[]", &line))
}

fn set_args(row: &mut Layout<'_>, args: &[String]) {
    let Some(mut list) = list_at(row, "args") else {
        return;
    };
    let held: Vec<Option<String>> = list.values().map(text_of).collect();
    if held.iter().flatten().eq(args) {
        return;
    }
    let ours: Vec<bool> = held.iter().map(Option::is_some).collect();
    let args = args.iter().map(|arg| Value::from(&**arg).to_string());
    list.fill(&ours, args.collect());
    let list = list.to_string();
    row.set("args", list);
}

/// Each variable takes over the entry of its name, with what else that entry holds.
fn set_variables(row: &mut Layout<'_>, key: &str, wanted: &[ConnectorVariable]) -> Option<()> {
    let mut list = list_at(row, key)?;
    let line = list.item_line().into_owned();
    let mut held: Vec<(Option<String>, &str)> = list
        .values()
        .map(|entry| (ConnectorVariable::read(entry).map(|read| read.name), entry))
        .collect();
    let ours: Vec<bool> = held.iter().map(|(name, _)| name.is_some()).collect();
    let mut entries = Vec::new();
    for variable in wanted {
        let its = held
            .iter_mut()
            .find(|(name, _)| name.as_ref() == Some(&variable.name));
        entries.push(match its {
            None => list.write(&Entry::of(variable)),
            Some((name, entry)) => {
                *name = None;
                let mut entry = Layout::object(entry, &line)?;
                set_text(&mut entry, "secretRef", variable.secret_ref.as_deref());
                set_text(&mut entry, "value", variable.value.as_deref());
                entry.to_string()
            }
        });
    }
    if entries.is_empty() && !ours.contains(&true) {
        return Some(());
    }
    list.fill(&ours, entries);
    let list = list.to_string();
    row.set(key, list);
    Some(())
}

/// A server as the file spells it, its keys in the order they are written.
#[derive(Serialize)]
struct Row<'a> {
    id: &'a str,
    name: &'a str,
    transport: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    command: Option<&'a str>,
    args: &'a [String],
    #[serde(skip_serializing_if = "Option::is_none")]
    url: Option<&'a str>,
    env: Vec<Entry<'a>>,
    headers: Vec<Entry<'a>>,
    enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    origin: Option<&'a str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Entry<'a> {
    name: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    secret_ref: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    value: Option<&'a str>,
}

impl<'a> Row<'a> {
    fn of(connector: &'a Connector) -> Self {
        Self {
            id: &connector.id.0,
            name: &connector.name,
            transport: connector.transport.word(),
            command: connector.command.as_deref(),
            args: &connector.args,
            url: connector.url.as_deref(),
            env: connector.env.iter().map(Entry::of).collect(),
            headers: connector.headers.iter().map(Entry::of).collect(),
            enabled: connector.enabled,
            origin: connector.origin.as_deref(),
        }
    }
}

impl<'a> Entry<'a> {
    fn of(variable: &'a ConnectorVariable) -> Self {
        Self {
            name: &variable.name,
            secret_ref: variable.secret_ref.as_deref(),
            value: variable.value.as_deref(),
        }
    }
}

#[cfg(test)]
#[path = "change_tests.rs"]
mod tests;
