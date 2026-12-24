//! A folder the person opened to Atlas, with that grant in its type: only the checks below make one,
//! and what reads a file of a vault or of a connected code folder outside this module starts from it.
//!
//! The grant holds for the length of one act. A folder can be taken off the list, so a value is asked
//! for when a command begins and never kept between two.

use std::fs::File;
use std::io::{self, Read};
use std::ops::Deref;
use std::path::{Path, PathBuf};

use confined_files::{NamesOnDisk, SidecarError, VaultRoot, VaultRootError, VaultSidecar};

use super::read::read_text_without_links;
use super::scope::{self, FolderRefused};

/// A vault the person opened, at its real path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GrantedVault(PathBuf);

/// A folder whose files Atlas may read: a vault, the repository around one, or a code folder the
/// person connected. Nothing is written into it by this value.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GrantedSource(PathBuf);

impl GrantedVault {
    /// The folder a test made, granted as the command would ask it.
    #[cfg(test)]
    pub(crate) fn at(folder: &Path) -> Self {
        Self::named(&folder.to_string_lossy()).unwrap()
    }

    /// The vault the page names, or a refusal in the older commands' words. A folder nobody opened
    /// answers `vault-root-not-granted` alone, whether it exists or not.
    pub(crate) fn named(root_path: &str) -> Result<Self, String> {
        scope::canonical_root(root_path).map(Self)
    }

    /// [`Self::named`], with a code for each refusal, as the commands that ask Git answer.
    pub(crate) fn named_or_code(root_path: &str) -> Result<Self, String> {
        scope::validate_vault_dir(root_path).map(Self)
    }

    /// [`Self::named`], with each refusal told apart.
    pub(super) fn named_or_refused(root_path: &str) -> Result<Self, FolderRefused> {
        scope::granted_vault_folder(root_path).map(Self)
    }

    pub(crate) fn into_path(self) -> PathBuf {
        self.0
    }

    /// The folder, for a caller that reads many of its files. Naming one is refused once a link to
    /// another folder stands at its real path.
    #[expect(
        clippy::disallowed_methods,
        reason = "the one place a vault is opened, once it is granted"
    )]
    pub(crate) fn open(&self) -> Result<VaultRoot, VaultRootError> {
        VaultRoot::of_real_path(&self.0)
    }

    /// The text of the file `relative`, with no link followed on the way.
    pub(crate) fn read_text(&self, relative: &Path) -> Result<String, String> {
        read_text_without_links(&self.0, relative)
    }

    /// The real path of what is at `relative`, by a link too as long as it leads into the vault. To
    /// read a file there, [`Self::open_file`]: a link may take the place of a path once it is told.
    pub(crate) fn existing(&self, relative: &str) -> Result<PathBuf, String> {
        scope::resolve_existing_inside(&self.0.to_string_lossy(), relative)
    }

    /// The spellings the disk holds of its names, listed once for a request that opens many files.
    pub(crate) fn names(&self) -> Result<NamesOnDisk, String> {
        self.open()
            .map(|root| NamesOnDisk::of(&root))
            .map_err(|error| error.to_string())
    }

    /// [`Self::existing`], by names listed before.
    pub(crate) fn existing_among(
        &self,
        names: &NamesOnDisk,
        relative: &str,
    ) -> Result<PathBuf, String> {
        scope::resolve_named_inside(&self.0.to_string_lossy(), names, relative)
    }

    /// [`Self::open_file`], by names listed before.
    pub(crate) fn open_file_among(
        &self,
        names: &NamesOnDisk,
        relative: &str,
    ) -> Result<File, String> {
        scope::open_real_file(&self.existing_among(names, relative)?)
    }

    /// Removes the folder `relative` when it holds nothing; an error, with nothing removed, otherwise.
    pub(crate) fn remove_empty_folder(&self, relative: &Path) -> Result<(), String> {
        super::remove_entry::remove_empty_folder(&self.0, relative)
    }

    /// The file [`Self::existing`] names, open.
    pub(crate) fn open_file(&self, relative: &str) -> Result<File, String> {
        scope::open_real_file(&self.existing(relative)?)
    }

    /// The folder `relative`, made when it is missing, held open for writes into it, and its real
    /// path. Windows has no `openat`: a junction swapped in after the path was resolved, which is when
    /// `after_check` runs, is refused by the handle.
    #[cfg(windows)]
    pub(crate) fn hold_folder(
        &self,
        relative: &str,
        after_check: impl FnOnce(),
    ) -> Result<(confined_files::HeldFolder, PathBuf), String> {
        let root_path = self.0.to_string_lossy();
        let target = scope::resolve_directory_target_inside(&root_path, relative)?;
        scope::create_directory_inside(&root_path, &target)?;
        let place = self.existing(relative)?;
        after_check();
        let folder = confined_files::HeldFolder::open(&place).map_err(scope::held_refusal)?;
        Ok((folder, place))
    }

    /// The files Atlas keeps beside its notes.
    #[expect(
        clippy::disallowed_methods,
        reason = "the one place a vault's records are opened from, once it is granted"
    )]
    pub(crate) fn sidecar(&self) -> VaultSidecar {
        VaultSidecar::of_real_path(self.0.clone())
    }

    /// What `read` makes of the record `name`, once more when the file was cut under it: a writer that
    /// replaces its last line is done by then.
    pub(super) fn read_record<T>(
        &self,
        name: &str,
        mut read: impl FnMut(&mut dyn Read) -> io::Result<T>,
    ) -> Result<Option<T>, SidecarError> {
        let sidecar = self.sidecar();
        match sidecar.read_with(name, &mut read) {
            Err(SidecarError::Changed(_)) => sidecar.read_with(name, read),
            told => told,
        }
    }
}

impl GrantedSource {
    /// The folder a test made, granted as the command would ask it.
    #[cfg(test)]
    #[cfg(unix)]
    pub(crate) fn at(folder: &Path) -> Self {
        Self::named(&folder.to_string_lossy()).unwrap()
    }

    /// The folder at `root_path`, or a refusal: `source-root-not-granted` for one nobody opened.
    pub(crate) fn named(root_path: &str) -> Result<Self, String> {
        scope::canonical_source_root(root_path).map(Self)
    }

    pub(crate) fn into_path(self) -> PathBuf {
        self.0
    }

    /// As [`GrantedVault::open`].
    #[expect(
        clippy::disallowed_methods,
        reason = "the one place a code folder is opened, once it is granted"
    )]
    pub(crate) fn open(&self) -> Result<VaultRoot, VaultRootError> {
        VaultRoot::of_real_path(&self.0)
    }

    /// As [`GrantedVault::read_text`].
    pub(crate) fn read_text(&self, relative: &Path) -> Result<String, String> {
        read_text_without_links(&self.0, relative)
    }
}

impl Deref for GrantedVault {
    type Target = Path;

    fn deref(&self) -> &Path {
        &self.0
    }
}

impl Deref for GrantedSource {
    type Target = Path;

    fn deref(&self) -> &Path {
        &self.0
    }
}

impl AsRef<Path> for GrantedVault {
    fn as_ref(&self) -> &Path {
        &self.0
    }
}

impl AsRef<Path> for GrantedSource {
    fn as_ref(&self) -> &Path {
        &self.0
    }
}
