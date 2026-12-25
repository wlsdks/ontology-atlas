//! What a feature gets of a person's folder (`docs/architecture/small-features.md`): its files by their
//! names below it, and never a path, so a feature that reaches the disk has asked the grant.

use std::fs::File;
use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Turn};
use confined_files::{ConfinedPath, ListedName, VaultRoot, real_path};
use confined_files::{VAULT_NOTE_MAX_BYTES, names_hidden_or_credential_file};

use super::{AskedVault, VaultRefused};
use crate::vault::granted::GrantedVault;
use crate::vault::save_over::Over;
use crate::vault::scope::open_real_file;
use crate::vault::write::remove_as_person;

const MOST_NAMES: usize = 10_000;

/// A name is `/` separated and below the folder. One that is hidden, or named like a credential, is
/// nowhere here: it is not listed, and asked for it is not there.
pub(crate) struct VaultFiles {
    vault: GrantedVault,
    root: VaultRoot,
}

/// The file is as it was.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct NotRemoved;

impl AskedVault {
    pub(crate) fn files(&self) -> Result<VaultFiles, VaultRefused> {
        let vault = self.granted()?;
        let root = vault.open().map_err(unreadable)?;
        Ok(VaultFiles { vault, root })
    }

    /// What an act that changes `file` claims.
    pub(crate) fn claim(&self, file: &str) -> Claim {
        Claim::file(&Path::new(&self.0).join(file))
    }
}

impl VaultFiles {
    /// Every Markdown file. An error when a folder on the way could not be listed.
    pub(crate) fn notes(&self) -> Result<Vec<String>, VaultRefused> {
        let listed = self.root.markdown_files_and_others(&mut |_| {});
        let (notes, walk) = listed.map_err(unreadable)?;
        if walk.partial.is_some() || !walk.unreadable_folders.is_empty() {
            return Err(VaultRefused::Unreadable);
        }
        let names = notes.iter().filter_map(|note| self.name_of(note.as_path()));
        Ok(names.collect())
    }

    /// What stands in `folder`, or in the vault itself for an empty name. An error when it holds more
    /// than ten thousand names.
    pub(crate) fn names(&self, folder: &str) -> Result<Vec<ListedName>, VaultRefused> {
        if !folder.is_empty() && self.real(folder)?.is_none() {
            return Ok(Vec::new());
        }
        let listed = self.root.list_names(folder, MOST_NAMES + 1);
        let mut names = listed.map_err(unreadable)?;
        if names.len() > MOST_NAMES {
            return Err(VaultRefused::Unreadable);
        }
        names.retain(|one| !names_hidden_or_credential_file(&one.name));
        Ok(names)
    }

    /// `None` when no file is there. A file that is no text, or larger than a note may be, is an error.
    pub(crate) fn read_text(&self, file: &str) -> Result<Option<String>, VaultRefused> {
        let Some(file) = self.confined(file)? else {
            return Ok(None);
        };
        let stamp = file.stamp().map_err(unreadable)?;
        if stamp.is_some_and(|stamp| stamp.size() > VAULT_NOTE_MAX_BYTES) {
            return Err(VaultRefused::Unreadable);
        }
        let read = file.read_snapshot().map_err(unreadable)?;
        let text = read.map(|read| String::from_utf8(read.bytes));
        text.transpose().map_err(unreadable)
    }

    /// `None` when nothing is there. For what is no text, or too large to hold.
    pub(crate) fn open_file(&self, file: &str) -> Result<Option<File>, VaultRefused> {
        let real = self.real(file)?;
        let opened = real.map(|real| open_real_file(&real));
        opened.transpose().map_err(unreadable)
    }

    /// Removes `file` while it still holds `seen`. An agent's undo leaves it removed.
    pub(crate) fn remove_file(&self, file: &str, seen: &str, _: &Turn) -> Became<(), NotRemoved> {
        if !matches!(self.confined(file), Ok(Some(_))) {
            return Became::NotDone(NotRemoved);
        }
        let folder = self.vault.to_string_lossy();
        let Err(error) = remove_as_person(&folder, file, Over::Bytes(seen.as_bytes())) else {
            return Became::Done(());
        };
        log::warn!("a file was not removed: {}", String::from(error));
        match self.confined(file) {
            Ok(Some(_)) => Became::NotDone(NotRemoved),
            _ => Became::Unknown,
        }
    }

    fn confined(&self, file: &str) -> Result<Option<ConfinedPath>, VaultRefused> {
        let real = self.real(file)?;
        let name = real.and_then(|real| self.name_of(&real));
        Ok(name.and_then(|name| self.root.confined_file(Path::new(&name))))
    }

    /// Where `name` leads, when that is in the folder and not hidden.
    fn real(&self, name: &str) -> Result<Option<PathBuf>, VaultRefused> {
        if Path::new(name).has_root() || names_hidden_or_credential_file(name) {
            return Ok(None);
        }
        let Some(named) = self.root.confined_file(Path::new(name)) else {
            return Ok(None);
        };
        match real_path(named.as_path()) {
            Ok(real) => Ok(self.name_of(&real).map(|_| real)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(unreadable(error)),
        }
    }

    fn name_of(&self, path: &Path) -> Option<String> {
        let below = path.strip_prefix(self.root.path()).ok()?;
        let parts = below.iter().map(|part| part.to_str());
        let name = parts.collect::<Option<Vec<_>>>()?.join("/");
        (!names_hidden_or_credential_file(&name)).then_some(name)
    }
}

fn unreadable(error: impl std::fmt::Display) -> VaultRefused {
    log::debug!("a folder was not read for a feature: {error}");
    VaultRefused::Unreadable
}

#[cfg(test)]
#[path = "files_tests.rs"]
mod tests;
