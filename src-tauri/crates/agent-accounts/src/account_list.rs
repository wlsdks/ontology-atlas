//! The list on the disk.

use std::io;
use std::path::{Path, PathBuf};

use confined_files::{StoredError, StoredRecord, read_stored, replace_stored};
use serde::de::Error as _;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use uuid::Uuid;

const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "format";
const TERMINAL: &str = "computer";
const LONGEST_NAME: usize = 80;

/// The terminal's own account, for which Atlas sets nothing, or one of the list.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub enum AccountId {
    #[default]
    Terminal,
    Own(Uuid),
}

impl TryFrom<String> for AccountId {
    type Error = uuid::Error;

    fn try_from(text: String) -> Result<Self, uuid::Error> {
        if text == TERMINAL {
            return Ok(Self::Terminal);
        }
        text.parse().map(Self::Own)
    }
}

impl From<AccountId> for String {
    fn from(id: AccountId) -> Self {
        match id {
            AccountId::Terminal => TERMINAL.into(),
            AccountId::Own(id) => id.to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: Uuid,
    pub name: String,
    /// Letter for letter, since Claude Code takes another spelling of it for another sign-in. Two
    /// paths that differ by a slash at the end are equal, so this is no path.
    pub folder: String,
    /// The address the person last saw here and took for theirs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub address: Option<String>,
    /// As [`AccountList`]'s.
    #[serde(flatten)]
    pub(crate) later: Map<String, Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectChoice {
    pub(crate) repository: PathBuf,
    /// One that left the list stays here, so the project opens on no other in silence.
    pub(crate) account: AccountId,
    /// As [`AccountList`]'s.
    #[serde(flatten)]
    pub(crate) later: Map<String, Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AccountList {
    format: u32,
    pub(crate) accounts: Vec<Account>,
    #[serde(default)]
    pub(crate) new_tasks: AccountId,
    /// The address of the terminal's own account, as [`Account::address`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) terminal_address: Option<String>,
    /// What the person calls the terminal's own account.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) terminal_name: Option<String>,
    #[serde(default)]
    pub(crate) projects: Vec<ProjectChoice>,
    /// Fields of a later build, written back as they were found.
    #[serde(flatten)]
    later: Map<String, Value>,
}

impl Default for AccountList {
    fn default() -> Self {
        Self {
            format: FORMAT,
            accounts: Vec::new(),
            new_tasks: AccountId::Terminal,
            terminal_address: None,
            terminal_name: None,
            projects: Vec::new(),
            later: Map::new(),
        }
    }
}

impl AccountList {
    pub(crate) fn find(&mut self, id: Uuid) -> Option<&mut Account> {
        self.accounts.iter_mut().find(|account| account.id == id)
    }

    pub(crate) fn has(&self, id: AccountId) -> bool {
        match id {
            AccountId::Terminal => true,
            AccountId::Own(id) => self.accounts.iter().any(|account| account.id == id),
        }
    }

    pub(crate) fn address(&mut self, id: AccountId) -> Option<&mut Option<String>> {
        match id {
            AccountId::Terminal => Some(&mut self.terminal_address),
            AccountId::Own(id) => self.find(id).map(|account| &mut account.address),
        }
    }
}

/// A name on one line, or None for one without a letter.
pub(crate) fn name_of(text: &str) -> Option<String> {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let name: String = line.chars().take(LONGEST_NAME).collect();
    (!name.is_empty()).then_some(name)
}

fn read(file: &Path) -> io::Result<StoredRecord<AccountList>> {
    read_stored(file, FORMAT_FIELD, FORMAT, |bytes| {
        let list: AccountList = serde_json::from_slice(bytes)?;
        let is_whole = list
            .accounts
            .iter()
            .all(|account| Path::new(&account.folder).is_absolute());
        is_whole
            .then_some(list)
            .ok_or_else(|| serde_json::Error::custom("a folder that is no whole path"))
    })
}

/// A list that cannot be read is told and never taken for an empty one, with which every project would
/// open on the terminal's account.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Unreadable {
    /// The next account that is added begins a new list and sets this file aside.
    Damaged,
    WrittenByNewerAtlas,
    /// The system did not hand it over.
    Unreadable,
}

pub(crate) fn load(file: &Path) -> Result<AccountList, Unreadable> {
    match read(file) {
        Ok(StoredRecord::Own(list)) => Ok(list.into_inner()),
        Ok(StoredRecord::Absent) => Ok(AccountList::default()),
        Ok(StoredRecord::Damaged(_)) => Err(Unreadable::Damaged),
        Ok(StoredRecord::Newer) => Err(Unreadable::WrittenByNewerAtlas),
        Err(_) => Err(Unreadable::Unreadable),
    }
}

/// Changes the list as it stands on the disk, where another Atlas may have written meanwhile.
/// `begins` lets a damaged one be replaced.
pub(crate) fn change<T, E: From<StoredError> + From<Unreadable>>(
    file: &Path,
    begins: bool,
    change: impl Fn(&mut AccountList) -> Result<T, E>,
) -> Result<T, E> {
    const TRIES: usize = 3;
    let mut left = TRIES;
    loop {
        left -= 1;
        let found = read(file).map_err(StoredError::from)?;
        if matches!(found, StoredRecord::Damaged(_)) && !begins {
            return Err(Unreadable::Damaged.into());
        }
        let mut list = found.or_first(AccountList::default)?;
        let answer = change(&mut list)?;
        let text = serde_json::to_vec(&*list)
            .map_err(io::Error::from)
            .map_err(StoredError::from)?;
        match replace_stored(file, &mut list, &text) {
            Ok(_) => return Ok(answer),
            Err(StoredError::Changed) if left > 0 => {}
            Err(error) => return Err(error.into()),
        }
    }
}
