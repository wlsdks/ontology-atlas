use std::path::PathBuf;

use atlas_contract::{Definite, PageType, Subject, WireInput};
use serde::Deserialize;

use crate::vault::scope::validate_vault_dir;

pub(crate) mod commits;

/// The open folder a caller names, reached only through its grant, which is asked when a read runs
/// and never while the input decodes, as `AskedRepository` is.
#[derive(Deserialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub(crate) struct AskedVault(String);

impl WireInput for AskedVault {}
impl Definite for AskedVault {}

impl AskedVault {
    pub(super) fn subject(&self) -> Subject {
        Subject::of(&self.0)
    }

    pub(super) fn granted(&self) -> Result<PathBuf, String> {
        validate_vault_dir(&self.0)
    }
}

#[cfg(test)]
impl From<&std::path::Path> for AskedVault {
    fn from(folder: &std::path::Path) -> Self {
        Self(folder.to_string_lossy().into_owned())
    }
}
