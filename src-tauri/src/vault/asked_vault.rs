use std::io::{self, Read};
use std::path::{Path, PathBuf};

use atlas_contract::{
    Definite, FailureClass, FailureCode, PageType, Subject, WireInput, lists_codes,
};
use confined_files::{SidecarError, VaultSidecar};
use serde::Deserialize;

use super::scope::{FolderRefused, granted_vault_folder};

pub(crate) mod folders;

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
    pub(crate) fn subject(&self) -> Subject {
        Subject::of(&self.0)
    }

    pub(crate) fn granted(&self) -> Result<GrantedVault, VaultRefused> {
        granted_vault_folder(&self.0)
            .map(GrantedVault)
            .map_err(VaultRefused::of)
    }
}

/// A vault the person granted. Only [`AskedVault::granted`] makes one.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct GrantedVault(PathBuf);

impl GrantedVault {
    /// The folder itself, for a read of the repository around it.
    pub(crate) fn folder(&self) -> &Path {
        &self.0
    }

    /// The files Atlas keeps beside its notes.
    #[expect(
        clippy::disallowed_methods,
        reason = "the one place a named vault's records are opened from, once it is granted"
    )]
    pub(super) fn sidecar(&self) -> VaultSidecar {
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

impl VaultRefused {
    fn of(refused: FolderRefused) -> Self {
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

#[lists_codes]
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
        initialize(None, |_| None);
        for folder in [vault.to_path_buf(), vault.join("gone")] {
            assert_eq!(asked(&folder).granted(), Err(VaultRefused::NotGranted));
        }
    }

    #[test]
    fn a_record_cut_under_its_read_is_read_once_more_and_no_oftener() {
        let vault = TestFolder::canonical("asked-record-cut");
        let log = vault.join(".ontology-atlas/log.jsonl");
        std::fs::create_dir(vault.join(".ontology-atlas")).unwrap();
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        let granted = asked(&vault).granted().unwrap();
        let read_with_cuts = |cuts: usize| {
            std::fs::write(&log, "one\ntwo\n").unwrap();
            let mut reads = 0;
            let told = granted.read_record("log.jsonl", |from| {
                reads += 1;
                if reads <= cuts {
                    let file = std::fs::OpenOptions::new().write(true).open(&log)?;
                    file.set_len(8 - 2 * reads as u64)?;
                }
                let mut text = String::new();
                from.read_to_string(&mut text).map(|_| text)
            });
            (told, reads)
        };
        let (told, reads) = read_with_cuts(1);
        assert_eq!(told.unwrap().as_deref(), Some("one\ntw"));
        assert_eq!(reads, 2);
        let (told, reads) = read_with_cuts(9);
        assert!(matches!(told, Err(SidecarError::Changed(_))), "{told:?}");
        assert_eq!(reads, 2);
    }

    /// The folder is granted by its real path, so one put behind it since was never granted.
    #[cfg(unix)]
    #[test]
    fn a_granted_vault_swapped_for_a_link_is_not_followed() {
        let base = TestFolder::canonical("asked-vault-swapped");
        let (vault, elsewhere) = (base.join("vault"), base.join("elsewhere"));
        for folder in [&vault, &elsewhere] {
            std::fs::create_dir_all(folder.join(".ontology-atlas")).unwrap();
            std::fs::write(folder.join(".ontology-atlas/log.jsonl"), "x\n").unwrap();
        }
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        let granted = asked(&vault).granted().unwrap();
        assert_eq!(granted.sidecar().count_lines("log.jsonl").unwrap(), 1);

        std::fs::rename(&vault, base.join("moved")).unwrap();
        std::os::unix::fs::symlink(&elsewhere, &vault).unwrap();
        let read = granted.sidecar().count_lines("log.jsonl");
        assert!(
            read.is_err(),
            "[R-VAL-5] a folder nobody granted was read: {read:?}"
        );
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
