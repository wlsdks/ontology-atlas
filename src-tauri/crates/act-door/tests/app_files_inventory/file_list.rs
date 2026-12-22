//! `src-tauri/app-files.toml`, whose head says what each key means.

use std::fmt;
use std::fs;
use std::path::Path;

use serde::Deserialize;

/// How the name of a page file starts, which no Rust path does.
const PAGE: &str = "src/";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FileList {
    file: Vec<Line>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Line {
    pub place: Place,
    pub base: Option<Base>,
    pub path: String,
    pub owner: String,
    #[serde(default)]
    pub written_by: Vec<String>,
    #[serde(default)]
    pub also_written_by: Vec<String>,
    pub kind: Kind,
    #[serde(default)]
    pub consent: bool,
    pub format: Option<Format>,
    pub format_field: Option<String>,
    pub format_of: Option<String>,
    #[serde(rename = "cap")]
    _cap: Option<String>,
    pub newer_case: Option<String>,
    pub told_apart_by: Option<String>,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum Place {
    AppData,
    Vault,
    Cache,
    Log,
    Scratch,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Base {
    AppConfigDir,
    AppLocalDataDir,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Record,
    Derived,
    Log,
    Scratch,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(untagged)]
pub enum Format {
    Number(#[expect(dead_code, reason = "read to refuse any other type")] u32),
    Name(#[expect(dead_code, reason = "read to refuse any other type")] String),
}

impl fmt::Display for Kind {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::Record => "record",
            Self::Derived => "derived",
            Self::Log => "log",
            Self::Scratch => "scratch",
        })
    }
}

impl Line {
    /// The functions that write it, by their whole names; a page file is none of them.
    pub fn writers(&self) -> impl Iterator<Item = String> {
        self.written_by
            .iter()
            .map(|name| format!("{}::{name}", self.owner))
            .chain(
                self.also_written_by
                    .iter()
                    .filter(|name| !name.starts_with(PAGE))
                    .cloned(),
            )
    }

    /// The file's own name, when it is the same in every run.
    pub fn fixed_name(&self) -> Option<&str> {
        let name = self.path.rsplit('/').next()?;
        (!name.is_empty() && !name.contains('<')).then_some(name)
    }

    /// Whether another build of Atlas may write it in a format this one does not know.
    pub fn needs_a_newer_case(&self) -> bool {
        self.kind != Kind::Scratch && self.format_of.is_none()
    }

    /// Whether the page writes it, through the command that saves the path it names.
    pub fn is_the_pages(&self) -> bool {
        self.owner.starts_with(PAGE)
    }
}

pub fn read(file: &Path) -> Vec<Line> {
    let text =
        fs::read_to_string(file).unwrap_or_else(|error| panic!("{}: {error}", file.display()));
    parsed(&text)
}

pub fn parsed(text: &str) -> Vec<Line> {
    let list: FileList =
        toml::from_str(text).unwrap_or_else(|error| panic!("app-files.toml: {error}"));
    list.file
}
