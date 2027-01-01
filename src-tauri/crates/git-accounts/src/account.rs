use atlas_contract::{Text, wire};
use confined_files::has_invisible_characters;
use git_calls::key_command::{KeyFile, KeyPath};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::Path;
use uuid::Uuid;

use super::failure::GitAccountFailure;
use crate::identity::is_address;

pub(crate) const LONGEST_LABEL: usize = 40;
pub(crate) const LONGEST_TEXT: usize = 300;
pub(crate) const LONGEST_PATH: usize = 4_096;

/// How Push, Pull and Fetch sign in under an account.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "by", rename_all = "camelCase")]
pub(crate) enum SignsIn {
    /// As this computer does by itself.
    Computer,
    /// With the key at this place. The file is the person's, and Atlas does not open it.
    Key { path: String },
    /// As the person's own credential helper does for this user name at this host.
    Saved { user: String, host: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GitAccount {
    pub(crate) id: Uuid,
    pub(crate) label: String,
    pub(crate) name: String,
    pub(crate) email: String,
    pub(crate) signs_in: SignsIn,
    /// It was not typed: a repository was named by it. It may look like an account of the person's.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) from_repository: bool,
    /// What a newer Atlas added, written back as found.
    #[serde(flatten)]
    pub(crate) later: Map<String, Value>,
}

/// An account as the page typed it.
#[wire(input)]
pub(crate) struct GitAccountTyped {
    /// The account that is changed; a new one where there is none.
    pub(crate) id: Option<Text<64>>,
    pub(crate) label: Text<LONGEST_TEXT>,
    pub(crate) name: Text<LONGEST_TEXT>,
    pub(crate) email: Text<LONGEST_TEXT>,
    pub(crate) signs_in: SignInTyped,
}

#[wire(input)]
pub(crate) enum SignInTyped {
    Computer {},
    Key {
        path: Text<LONGEST_PATH>,
    },
    Saved {
        user: Text<LONGEST_TEXT>,
        host: Text<LONGEST_TEXT>,
    },
}

/// An account of the list, as the page names it.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GitAccountId(String);

impl GitAccountId {
    pub(crate) fn of(id: Uuid) -> Self {
        Self(id.to_string())
    }
}

/// Whether `ssh` would take a key.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum KeyFileHere {
    Usable,
    Gone,
    OpenToOthers,
}

impl From<KeyFile> for KeyFileHere {
    fn from(file: KeyFile) -> Self {
        match file {
            KeyFile::Usable => Self::Usable,
            KeyFile::Gone => Self::Gone,
            KeyFile::OpenToOthers => Self::OpenToOthers,
        }
    }
}

/// How an account signs in, for a row of it.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum AccountSignIn {
    Computer,
    Key { path: String, file: KeyFileHere },
    Saved { user: String, host: String },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GitAccountRow {
    pub(crate) id: GitAccountId,
    pub(crate) label: String,
    pub(crate) name: String,
    pub(crate) email: String,
    pub(crate) signs_in: AccountSignIn,
    /// It was found in a repository, and nobody has edited it since.
    pub(crate) from_repository: bool,
}

pub(crate) fn on_one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn refuse_invisible(text: &str) -> Result<(), GitAccountFailure> {
    if has_invisible_characters(text) {
        Err(GitAccountFailure::InvisibleCharacter)
    } else {
        Ok(())
    }
}

/// As `refuse_invisible`, but for the joiners that Persian, Sinhala and some emoji are written with.
/// Between Latin letters they join nothing, and would only make two names that look the same.
fn refuse_invisible_in_name(name: &str) -> Result<(), GitAccountFailure> {
    let letters: Vec<char> = name.chars().collect();
    let is_joined = |at: usize| {
        let before = at.checked_sub(1).and_then(|before| letters.get(before));
        let beside = [before, letters.get(at + 1)];
        beside
            .iter()
            .all(|it| it.is_some_and(|it| !it.is_ascii() && !is_joiner(*it)))
    };
    let seen: String = letters
        .iter()
        .enumerate()
        .filter(|(at, letter)| !(is_joiner(**letter) && is_joined(*at)))
        .map(|(_, letter)| letter)
        .collect();
    refuse_invisible(&seen)
}

fn is_joiner(letter: char) -> bool {
    matches!(letter, '\u{200c}' | '\u{200d}')
}

/// A name and an email as they may stand on the list, whoever wrote them.
pub(crate) fn check_person(name: &str, email: &str) -> Result<(), GitAccountFailure> {
    let is_line = |text: &str| {
        !text.is_empty() && !text.contains(char::is_control) && text.chars().count() <= LONGEST_TEXT
    };
    if !is_line(name) || !is_line(email) || !is_address(email) {
        return Err(GitAccountFailure::NoIdentity);
    }
    refuse_invisible_in_name(name)?;
    refuse_invisible(email)
}

/// Letters, digits, dots and hyphens, and a port: `127.0.0.1,github.com` names two hosts to `ssh`.
pub(crate) fn is_host(text: &str) -> bool {
    let (host, port) = text.split_once(':').unwrap_or((text, "443"));
    let is_part = |byte: u8| byte.is_ascii_alphanumeric() || b".-".contains(&byte);
    !host.is_empty()
        && !host.starts_with(['-', '.'])
        && host.bytes().all(is_part)
        && port.parse::<u16>().is_ok()
}

impl SignsIn {
    fn of(typed: &SignInTyped) -> Result<Self, GitAccountFailure> {
        match typed {
            SignInTyped::Computer {} => Ok(Self::Computer),
            SignInTyped::Key { path } => {
                let key = KeyPath::of(Path::new(path.as_str()));
                let key = key.ok_or(GitAccountFailure::KeyPath)?;
                GitAccountFailure::check_key(&key)?;
                let path = key.as_str().to_string();
                Ok(Self::Key { path })
            }
            SignInTyped::Saved { user, host } => {
                let user = user.as_str().trim().to_string();
                let host = host.as_str().trim().to_ascii_lowercase();
                refuse_invisible(&user)?;
                let is_word = !user.is_empty()
                    && !user.contains(|it: char| it.is_whitespace() || it.is_control());
                (is_word && is_host(&host))
                    .then_some(Self::Saved { user, host })
                    .ok_or(GitAccountFailure::SavedSignIn)
            }
        }
    }

    /// `None` where a list written by hand names a place that `ssh` would rewrite.
    pub(crate) fn key(&self) -> Option<KeyPath> {
        match self {
            Self::Key { path } => KeyPath::of(Path::new(path)),
            _ => None,
        }
    }

    fn shown(&self) -> AccountSignIn {
        match self {
            Self::Computer => AccountSignIn::Computer,
            Self::Key { path } => AccountSignIn::Key {
                path: path.clone(),
                file: self
                    .key()
                    .map_or(KeyFileHere::Gone, |key| key.file().into()),
            },
            Self::Saved { user, host } => AccountSignIn::Saved {
                user: user.clone(),
                host: host.clone(),
            },
        }
    }
}

impl GitAccount {
    pub(crate) fn of(id: Uuid, typed: &GitAccountTyped) -> Result<Self, GitAccountFailure> {
        let label: String = on_one_line(typed.label.as_str())
            .chars()
            .take(LONGEST_LABEL)
            .collect();
        if label.is_empty() {
            return Err(GitAccountFailure::LabelEmpty);
        }
        refuse_invisible_in_name(&label)?;
        let name = typed.name.as_str().trim();
        let email = typed.email.as_str().trim();
        check_person(name, email)?;
        Ok(Self {
            id,
            label,
            name: name.to_string(),
            email: email.to_string(),
            signs_in: SignsIn::of(&typed.signs_in)?,
            from_repository: false,
            later: Map::new(),
        })
    }

    pub(crate) fn row(&self) -> GitAccountRow {
        GitAccountRow {
            id: GitAccountId::of(self.id),
            label: self.label.clone(),
            name: self.name.clone(),
            email: self.email.clone(),
            signs_in: self.signs_in.shown(),
            from_repository: self.from_repository,
        }
    }
}
