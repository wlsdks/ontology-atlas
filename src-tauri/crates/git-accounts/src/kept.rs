//! The list of accounts, and what was chosen in which repository.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};

use confined_files::{StoredError, StoredRecord, read_stored, replace_stored};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use uuid::Uuid;

use super::account::{GitAccount, SignsIn};
use super::earlier_name::{EarlierName, KeptName};
use super::failure::GitAccountFailure;

const FILE: &str = "git-accounts.json";
const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "format";
pub(crate) const MOST_ACCOUNTS: usize = 50;

/// What a choice came to in one repository, so that a later one can take it out again.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Choice {
    pub(crate) account: Uuid,
    /// What Atlas wrote for a saved sign-in, and not what stood there already.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) saved_sign_in: Option<SavedUser>,
    /// The way of signing in as the choice left it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) left: Option<SignInLeft>,
    /// Only an address without a sign-in is ever changed, so neither holds one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) origin: Option<MovedOrigin>,
    #[serde(flatten)]
    pub(crate) later: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct SavedUser {
    pub(crate) setting: String,
    pub(crate) user: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SignInLeft {
    /// As the account signed in then: it may have been edited since.
    pub(crate) signs_in: SignsIn,
    /// A few digits of a hash of the settings, enough to see a change and too few to find an address
    /// with a password again.
    pub(crate) settings: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct MovedOrigin {
    pub(crate) from: String,
    pub(crate) to: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(crate) struct Kept {
    format: u32,
    #[serde(default)]
    pub(crate) accounts: Vec<GitAccount>,
    /// By the real path of what all worktrees of a repository share.
    #[serde(default)]
    pub(crate) repositories: BTreeMap<PathBuf, Choice>,
    /// What a newer Atlas added, written back as found.
    #[serde(flatten)]
    later: Map<String, Value>,
}

impl Kept {
    pub(crate) fn account(&self, id: Uuid) -> Option<&GitAccount> {
        self.accounts.iter().find(|account| account.id == id)
    }
}

/// Whether a damaged list may be set aside for a new one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Damaged {
    BeginsAnew,
    Stops,
}

pub(crate) struct AccountFile(Option<PathBuf>);

impl AccountFile {
    pub(crate) fn in_folder(folder: Option<&Path>) -> Self {
        Self(folder.map(|folder| folder.join(FILE)))
    }

    pub(crate) fn read(&self) -> Result<Kept, GitAccountFailure> {
        let Some(file) = &self.0 else {
            return Ok(Kept::default());
        };
        match read(file)? {
            StoredRecord::Own(kept) => Ok(kept.into_inner()),
            StoredRecord::Absent => Ok(Kept::default()),
            StoredRecord::Damaged(_) => Err(GitAccountFailure::ListDamaged),
            StoredRecord::Newer => Err(GitAccountFailure::ListNewer),
        }
    }

    /// Changes the list as it stands on the disk, where another Atlas may have written meanwhile.
    pub(crate) fn change<T>(
        &self,
        damaged: Damaged,
        change: impl Fn(&mut Kept) -> Result<T, GitAccountFailure>,
    ) -> Result<T, GitAccountFailure> {
        const TRIES: usize = 3;
        let file = self.0.as_ref().ok_or(GitAccountFailure::NotKept)?;
        let mut left = TRIES;
        loop {
            left -= 1;
            let found = read(file)?;
            if matches!(found, StoredRecord::Damaged(_)) && damaged == Damaged::Stops {
                return Err(GitAccountFailure::ListDamaged);
            }
            let mut kept = found
                .or_first(Kept::default)
                .map_err(|error| GitAccountFailure::of_a_file(&error))?;
            kept.format = FORMAT;
            let answer = change(&mut kept)?;
            let text = serde_json::to_vec_pretty(&*kept)
                .map_err(|error| GitAccountFailure::of_a_file(&io::Error::from(error).into()))?;
            match replace_stored(file, &mut kept, &text) {
                Ok(_) => return Ok(answer),
                Err(StoredError::Changed) if left > 0 => {}
                Err(error) => return Err(GitAccountFailure::of_a_file(&error)),
            }
        }
    }

    /// The choice, and in the same write the name it takes from the repository.
    pub(crate) fn set_choice(
        &self,
        repository: &Path,
        choice: Option<&Choice>,
        earlier: Option<&EarlierName>,
    ) -> Result<Option<KeptName>, GitAccountFailure> {
        if earlier.is_none() && self.read()?.repositories.get(repository) == choice {
            return Ok(None);
        }
        self.change(Damaged::Stops, |kept| {
            let named = earlier.map(|earlier| earlier.keep_in(kept)).transpose()?;
            match choice {
                Some(choice) => kept
                    .repositories
                    .insert(repository.to_path_buf(), choice.clone()),
                None => kept.repositories.remove(repository),
            };
            Ok(named)
        })
    }

    pub(crate) fn take_out(&self, id: Uuid) -> Result<(), GitAccountFailure> {
        self.change(Damaged::Stops, |kept| {
            kept.accounts.retain(|account| account.id != id);
            Ok(())
        })
    }
}

fn read(file: &Path) -> Result<StoredRecord<Kept>, GitAccountFailure> {
    read_stored(file, FORMAT_FIELD, FORMAT, |bytes| {
        serde_json::from_slice(bytes)
    })
    .map_err(|error| GitAccountFailure::of_a_file(&error.into()))
}
