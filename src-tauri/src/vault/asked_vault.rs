use std::io;
use std::path::PathBuf;

use atlas_contract::{Definite, FailureClass, FailureCode, PageType, Subject, WireInput};
use confined_files::VaultSidecar;
use serde::Deserialize;

use super::scope::{FolderRefused, granted_vault_folder};

/// The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
/// never while the input decodes: decoding runs on the main thread, where a folder on a drive that
/// does not answer would freeze the window.
#[derive(Deserialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub(crate) struct AskedVault(String);

impl WireInput for AskedVault {}
impl Definite for AskedVault {}

impl AskedVault {
    /// Tells one ask from another before its grant is asked; it opens nothing.
    pub(super) fn subject(&self) -> Subject {
        Subject::of(&self.0)
    }

    pub(super) fn granted(&self) -> Result<GrantedVault, VaultRefused> {
        granted_vault_folder(&self.0)
            .map(GrantedVault)
            .map_err(VaultRefused::from)
    }
}

/// A vault the person granted. Only [`AskedVault::granted`] makes one.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct GrantedVault(PathBuf);

impl GrantedVault {
    /// The files Atlas keeps beside its notes.
    #[expect(
        clippy::disallowed_methods,
        reason = "the one place a named vault's records are opened from, once it is granted"
    )]
    pub(super) fn sidecar(&self) -> VaultSidecar {
        VaultSidecar::new(self.0.clone())
    }
}

/// Why a named vault was not opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum VaultRefused {
    /// The launch has not read the grants yet.
    Starting,
    NotGranted,
    /// Granted, and gone: deleted, or on a drive not attached.
    Missing,
    Unreadable,
}

impl From<FolderRefused> for VaultRefused {
    fn from(refused: FolderRefused) -> Self {
        match refused {
            FolderRefused::Unread => Self::Starting,
            FolderRefused::NotGranted => Self::NotGranted,
            FolderRefused::Unresolved(error) if error.kind() == io::ErrorKind::NotFound => {
                Self::Missing
            }
            FolderRefused::Unresolved(_) | FolderRefused::NotAFolder => Self::Unreadable,
        }
    }
}

impl FailureCode for VaultRefused {
    fn code(&self) -> &'static str {
        match self {
            Self::Starting => "starting",
            Self::NotGranted => "vault-root-not-granted",
            Self::Missing => "vault-missing",
            Self::Unreadable => "vault-unreadable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Starting => FailureClass::NotNow,
            Self::NotGranted => FailureClass::NotAllowed,
            Self::Missing | Self::Unreadable => FailureClass::Outside,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_folder::TestFolder;
    use crate::vault::grants::{EnforcedScope, initialize};

    const _: () = {
        const fn is_read<T: WireInput>() {}
        is_read::<Option<AskedVault>>();
    };

    fn asked(folder: &std::path::Path) -> AskedVault {
        serde_json::from_value(serde_json::json!(folder)).expect("a text")
    }

    /// A launch whose records are not read yet cannot say that the person never chose the folder, and
    /// one with no records to read must say so, or its asks would wait for ever.
    #[test]
    fn an_ask_is_told_starting_until_the_launch_has_read_its_grants() {
        let vault = TestFolder::canonical("asked-before-the-grants");
        let _scope = EnforcedScope::before_the_records_are_read();
        for folder in [vault.to_path_buf(), vault.join("gone")] {
            assert_eq!(
                asked(&folder).granted(),
                Err(VaultRefused::Starting),
                "[R-VAL-6] a path was answered before the grants were read: answer `starting`"
            );
        }
        initialize(None);
        for folder in [vault.to_path_buf(), vault.join("gone")] {
            assert_eq!(asked(&folder).granted(), Err(VaultRefused::NotGranted));
        }
    }

    #[test]
    fn a_granted_vault_is_opened_and_each_other_folder_says_why_it_is_not() {
        let base = TestFolder::canonical("asked-vault");
        let vault = base.join("vault");
        std::fs::create_dir(&vault).unwrap();
        std::fs::write(vault.join("note.md"), "x").unwrap();
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));

        assert!(asked(&vault).granted().is_ok());
        assert_eq!(asked(&base).granted(), Err(VaultRefused::NotGranted));
        assert_eq!(
            asked(&vault.join("..")).granted(),
            Err(VaultRefused::NotGranted)
        );
        assert_eq!(
            asked(&vault.join("note.md")).granted(),
            Err(VaultRefused::Unreadable)
        );
        std::fs::remove_dir_all(&vault).unwrap();
        assert_eq!(asked(&vault).granted(), Err(VaultRefused::Missing));
    }
}
