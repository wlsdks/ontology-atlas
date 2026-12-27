//! `connectors.json`: the MCP servers a person attached to the agents of this folder. It is plain text
//! that syncs with the folder, so it should hold no secret: a variable with a credential's name keeps
//! only the name of its place in the keychain. A token typed into the file by hand stops here: the
//! page is told which variable holds one, never what. One under a name Atlas did not take for a
//! credential's until now still reaches the agent, so its server keeps working, and is marked.

mod asked;
mod change;
mod to_start;

use std::collections::BTreeSet;
use std::io::{self, Read};

use atlas_contract::wire;
use confined_files::{FormatStanding, number_standing, sha256_hex};
use secret_text::{holds_secret, is_secret_value, is_secret_variable, names_a_credential};
use serde::Serialize;
use serde_json::Value;

use crate::VaultRecord;
use crate::json_layout::{Layout, WHITE_SPACE, text_of};
use crate::log::Pass;
use crate::record::{OneObject, OwnFormat};

pub use asked::{ConnectorsChangeAsked, ExpectedRow};
pub use change::{ConnectorChange, ConnectorsRefused};
pub use to_start::NotToStart;

/// A server is a few hundred bytes; a larger file is not one a person's servers fill.
pub const FILE_MAX_BYTES: u64 = 1024 * 1024;
const VERSION_KEY: &str = "version";
const VERSION: u32 = 1;
const LIST_KEY: &str = "connectors";
const PLACES_MAX_DEPTH: usize = 8;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConnectorsFile {
    /// Nothing was attached yet.
    Absent,
    Ready {
        /// The rows that read, in their order.
        rows: Vec<ConnectorRow>,
        unread: UnreadRows,
        /// Every keychain place a row names, one that does not read too: none of them may be emptied.
        places: Vec<String>,
        /// Which bytes these were, for a change made on them. It says nothing else of them.
        version: String,
    },
    /// A newer Atlas wrote it.
    Newer,
    /// It does not read, or is too large.
    Damaged,
}

/// A server and what its row in the file is.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectorRow {
    pub server: Connector,
    /// Which bytes the row was, for a change made on what the screen showed of it.
    pub version: String,
    /// Which line runs, for this computer's approval of it: all that decides what starts and what it is
    /// given. It covers a value the page is not told no more than the mark in its place does.
    pub line: String,
    /// Its arguments or its address show a secret.
    pub is_line_secret: bool,
}

/// The rows without an id, a name or a transport an agent session carries. They stay in the file.
#[wire(output)]
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct UnreadRows {
    pub count: u32,
    /// One of them holds a secret in plain text.
    pub has_secret: bool,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Connector {
    pub id: ConnectorId,
    /// What the agent calls it.
    pub name: String,
    pub transport: ConnectorTransport,
    /// Of a program.
    pub command: Option<String>,
    pub args: Vec<String>,
    /// Of a web server.
    pub url: Option<String>,
    pub env: Vec<ConnectorVariable>,
    pub headers: Vec<ConnectorVariable>,
    /// Off unless the file says it is on.
    pub enabled: bool,
    /// Where it came from. It decides nothing.
    pub origin: Option<String>,
}

/// Stays when the server is renamed, so its keychain places do.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectorId(pub String);

/// The transports an agent session carries.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConnectorTransport {
    Stdio,
    Http,
}

/// An environment variable or a header.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectorVariable {
    pub name: String,
    /// The keychain place that holds its value.
    pub secret_ref: Option<String>,
    /// As the file holds it. None beside a keychain place, which wins over it, and none under a
    /// credential's name.
    pub value: Option<String>,
    /// The file holds a value in plain text under a credential's name, so its server is not started.
    pub has_plain_secret: bool,
    /// The file holds a secret in plain text and its server still starts: the page may hand `value` on,
    /// and neither shows nor keeps it.
    pub is_exposed: bool,
    /// No new value may be written in plain text under this name.
    pub is_secret_name: bool,
}

impl ConnectorsFile {
    /// What a file of these bytes is told as, `None` for no file.
    pub fn of(held: Option<&[u8]>) -> Self {
        match held.map(|bytes| Self::read(bytes, || false)) {
            None => Self::Absent,
            Some(Ok(Pass::ToTheEnd(told))) => told,
            Some(_) => Self::Damaged,
        }
    }
}

fn version_of(held: &[u8]) -> String {
    sha256_hex(held)
}

impl VaultRecord for ConnectorsFile {
    const FILE: &'static str = "connectors.json";
    const ABSENT: Self = Self::Absent;

    fn read(from: impl Read, _: impl FnMut() -> bool) -> io::Result<Pass<Self>> {
        let own = OwnFormat::Number {
            field: VERSION_KEY,
            own: VERSION,
        };
        let read = OneObject::read(from, FILE_MAX_BYTES, own, |held| {
            let text = std::str::from_utf8(held).ok()?;
            let file = of_this_version(text.trim_matches(WHITE_SPACE))?;
            let (mut rows, mut unread) = (Vec::new(), UnreadRows::default());
            let mut places = BTreeSet::new();
            for row in rows_of(&file)?.values() {
                add_places(row, PLACES_MAX_DEPTH, &mut places);
                match Connector::read(row) {
                    Some(server) => rows.push(ConnectorRow::of(server, row)),
                    None => unread.add(row),
                }
            }
            Some(Self::Ready {
                rows,
                unread,
                places: places.into_iter().collect(),
                version: version_of(held),
            })
        })?;
        Ok(Pass::ToTheEnd(match read {
            OneObject::Read(ready) => ready,
            OneObject::Newer => Self::Newer,
            OneObject::Blank(_) | OneObject::Damaged => Self::Damaged,
        }))
    }
}

/// The file, when it is of this build's version.
fn of_this_version(text: &str) -> Option<Layout<'_>> {
    let file = Layout::object(text, "")?;
    let version = serde_json::from_str(file.get(VERSION_KEY)?).ok()?;
    (number_standing(Some(&version), VERSION) == FormatStanding::Own).then_some(file)
}

fn rows_of<'f>(file: &'f Layout<'_>) -> Option<Layout<'f>> {
    Layout::list(file.get(LIST_KEY)?, &file.item_line())
}

impl ConnectorRow {
    fn of(server: Connector, row: &str) -> Self {
        Self {
            version: version_of(row.as_bytes()),
            line: server.line(),
            is_line_secret: server.shows_a_secret(),
            server,
        }
    }
}

impl UnreadRows {
    fn add(&mut self, row: &str) {
        self.count += 1;
        self.has_secret |= serde_json::from_str(row)
            .map_or_else(|_| holds_secret(row), |row| shows_a_secret(&row));
    }
}

/// The keychain places an item names, by its text: a row that `serde_json` has no value for names them
/// too. A server's own stand three levels in.
fn add_places(item: &str, depth: usize, places: &mut BTreeSet<String>) {
    let Some(depth) = depth.checked_sub(1) else {
        return;
    };
    let object = Layout::object(item, "");
    places.extend(object.as_ref().and_then(|entry| entry.text("secretRef")));
    let held = object.or_else(|| Layout::list(item, ""));
    for item in held.iter().flat_map(Layout::values) {
        add_places(item, depth, places);
    }
}

/// Whether any text of a row nobody can read is a secret, by itself or by the name it stands under.
fn shows_a_secret(value: &Value) -> bool {
    match value {
        Value::String(text) => holds_secret(text),
        Value::Array(items) => {
            let words: Vec<&str> = items.iter().filter_map(Value::as_str).collect();
            holds_secret(&words.join(" ")) || items.iter().any(shows_a_secret)
        }
        Value::Object(entries) => {
            let text = |key: &str| entries.get(key).and_then(Value::as_str).unwrap_or_default();
            let is_secret =
                |name: &str, value: &str| !value.is_empty() && is_secret_value(name, value);
            let is_named = is_secret(text("name"), text("value"));
            let is_keyed = |(key, value): (&String, &Value)| {
                key != "secretRef"
                    && (shows_a_secret(value)
                        || value.as_str().is_some_and(|value| is_secret(key, value)))
            };
            is_named || entries.iter().any(is_keyed)
        }
        Value::Null | Value::Bool(_) | Value::Number(_) => false,
    }
}

impl ConnectorTransport {
    fn of_word(word: &str) -> Option<Self> {
        match word {
            "stdio" => Some(Self::Stdio),
            "http" => Some(Self::Http),
            _ => None,
        }
    }

    const fn word(self) -> &'static str {
        match self {
            Self::Stdio => "stdio",
            Self::Http => "http",
        }
    }
}

impl Connector {
    /// None too when its variables stand by name in an object, as other tools write them: read as no
    /// variables, the server would start without them.
    fn read(row: &str) -> Option<Self> {
        let row = Layout::object(row, "")?;
        let named = |key| row.text(key).filter(|text| !text.is_empty());
        let variables = |key| match row.get(key).and_then(|held| Layout::object(held, "")) {
            Some(by_name) if by_name.values().next().is_some() => None,
            _ => Some(variables(row.get(key))),
        };
        Some(Self {
            id: ConnectorId(named("id")?),
            name: named("name")?,
            transport: ConnectorTransport::of_word(&row.text("transport")?)?,
            command: row.text("command"),
            args: list_of(row.get("args"), text_of),
            url: row.text("url"),
            env: variables("env")?,
            headers: variables("headers")?,
            enabled: row.get("enabled") == Some("true"),
            origin: row.text("origin"),
        })
    }

    /// The digest of the line as the page wrote it out before this one took its place
    /// (`connectorFingerprint`, `src/shared/lib/connectors/connector-record.ts`), so an approval kept
    /// from then still holds.
    fn line(&self) -> String {
        type Entry<'a> = (&'a str, Option<&'a str>, Option<&'a str>);
        #[derive(Serialize)]
        struct Line<'a> {
            v: u8,
            name: &'a str,
            transport: &'static str,
            command: Option<&'a str>,
            args: &'a [String],
            url: Option<&'a str>,
            env: Vec<Entry<'a>>,
            headers: Vec<Entry<'a>>,
        }
        fn entry(one: &ConnectorVariable) -> Entry<'_> {
            (&one.name, one.secret_ref.as_deref(), one.value.as_deref())
        }
        let line = Line {
            v: 1,
            name: trimmed(&self.name),
            transport: self.transport.word(),
            command: self.command.as_deref().map(trimmed),
            args: &self.args,
            url: self.url.as_deref().map(trimmed),
            env: self.env.iter().map(entry).collect(),
            headers: self.headers.iter().map(entry).collect(),
        };
        sha256_hex(serde_json::to_string(&line).unwrap_or_default().as_bytes())
    }

    fn shows_a_secret(&self) -> bool {
        let words: Vec<&str> = self
            .command
            .iter()
            .chain(&self.args)
            .map(String::as_str)
            .collect();
        holds_secret(&words.join(" "))
            || words.into_iter().any(holds_secret)
            || self.url.as_deref().is_some_and(holds_secret)
    }
}

fn variables(list: Option<&str>) -> Vec<ConnectorVariable> {
    list_of(list, ConnectorVariable::read)
}

/// The items of a list that `read` can read.
fn list_of<Item>(list: Option<&str>, read: impl Fn(&str) -> Option<Item>) -> Vec<Item> {
    list.and_then(|list| Layout::list(list, ""))
        .map_or_default(|list| list.values().filter_map(read).collect())
}

impl ConnectorVariable {
    fn read(entry: &str) -> Option<Self> {
        let entry = Layout::object(entry, "")?;
        let name = trimmed(&entry.text("name")?).to_owned();
        let value = entry.text("value");
        let is_secret = value
            .as_deref()
            .is_some_and(|value| is_secret_value(&name, value));
        let has_plain_secret = is_secret && names_a_credential(&name);
        let secret_ref = entry
            .text("secretRef")
            .filter(|place| !(has_plain_secret && place.is_empty()));
        let is_secret_name = is_secret_variable(&name);
        let is_exposed = !has_plain_secret
            && value.as_deref().is_some_and(|value| {
                !value.is_empty() && (secret_ref.is_some() || is_secret || holds_secret(value))
            });
        (!name.is_empty()).then_some(Self {
            name,
            value: value.filter(|_| !has_plain_secret && secret_ref.is_none()),
            secret_ref,
            has_plain_secret,
            is_exposed,
            is_secret_name,
        })
    }
}

/// Without the white space the page's `trim` takes off, which has U+FEFF and not U+0085.
fn trimmed(text: &str) -> &str {
    text.trim_matches(|letter: char| {
        letter == '\u{feff}' || (letter.is_whitespace() && letter != '\u{85}')
    })
}

#[cfg(test)]
#[path = "connectors_tests.rs"]
mod tests;
