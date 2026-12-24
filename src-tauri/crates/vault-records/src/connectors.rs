//! `connectors.json`: the MCP servers a person attached to the agents of this folder. It is plain text
//! that syncs with the folder, so it holds no secret: a variable with a credential's name keeps only
//! the name of its place in the keychain. A token typed into the file by hand stops here: the page is
//! told which variable holds one, never what.

mod asked;
mod change;

use std::io::{self, Read};

use atlas_contract::wire;
use confined_files::{FormatStanding, number_standing, sha256_hex};

use crate::VaultRecord;
use crate::json_layout::{Layout, WHITE_SPACE, text_of};
use crate::log::Pass;
use crate::record::{OneObject, OwnFormat};

pub use asked::{ConnectorsChangeAsked, ExpectedRow};
pub use change::{ConnectorChange, ConnectorsRefused};

/// A server is a few hundred bytes; a larger file is not one a person's servers fill.
const FILE_MAX_BYTES: u64 = 1024 * 1024;
const VERSION_KEY: &str = "version";
const VERSION: u32 = 1;
const LIST_KEY: &str = "connectors";

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConnectorsFile {
    /// Nothing was attached yet.
    Absent,
    /// The servers that read, in their order. A row without an id, a name or a transport an agent
    /// session carries is left out.
    Ready {
        connectors: Vec<Connector>,
        /// Which bytes these were, for a change made on them. It says nothing else of them.
        version: String,
    },
    /// A newer Atlas wrote it.
    Newer,
    /// It does not read, or is too large.
    Damaged,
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
    /// As the file holds it, under a name that is no credential's.
    pub value: Option<String>,
    /// The file holds a value in plain text under a credential's name.
    pub has_plain_secret: bool,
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
            Some(Self::Ready {
                connectors: rows_of(&file)?
                    .values()
                    .filter_map(Connector::read)
                    .collect(),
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
    fn read(row: &str) -> Option<Self> {
        let row = Layout::object(row, "")?;
        let named = |key| row.text(key).filter(|text| !text.is_empty());
        let variables = |key| variables(row.get(key));
        Some(Self {
            id: ConnectorId(named("id")?),
            name: named("name")?,
            transport: ConnectorTransport::of_word(&row.text("transport")?)?,
            command: row.text("command"),
            args: list_of(row.get("args"), text_of),
            url: row.text("url"),
            env: variables("env"),
            headers: variables("headers"),
            enabled: row.get("enabled") == Some("true"),
            origin: row.text("origin"),
        })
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
        let has_plain_secret = value.is_some() && names_a_credential(&name);
        let secret_ref = entry
            .text("secretRef")
            .filter(|place| !(has_plain_secret && place.is_empty()));
        (!name.is_empty()).then_some(Self {
            name,
            secret_ref,
            value: value.filter(|_| !has_plain_secret),
            has_plain_secret,
        })
    }
}

/// Whether a value under this name is taken for a secret. Broad on purpose: one name too many costs a
/// step in the keychain, one too few leaves a live token in a file that syncs. The page's forms ask
/// the same of a name being typed (`looksLikeSecretKey`,
/// `src/shared/lib/connectors/connector-record.ts`).
fn names_a_credential(name: &str) -> bool {
    const PARTS: [&str; 11] = [
        "token",
        "secret",
        "password",
        "passwd",
        "credential",
        "apikey",
        "api-key",
        "authorization",
        "bearer",
        "_key",
        "key_",
    ];
    let name = trimmed(name).to_ascii_lowercase();
    let is_in_word =
        |byte: Option<&u8>| byte.is_some_and(|byte| byte.is_ascii_alphanumeric() || *byte == b'_');
    name.ends_with("key")
        || PARTS.iter().any(|part| name.contains(part))
        || name.match_indices("key").any(|(at, key)| {
            let (before, rest) = name.as_bytes().split_at(at);
            !is_in_word(before.last()) && !is_in_word(rest.get(key.len()))
        })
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
