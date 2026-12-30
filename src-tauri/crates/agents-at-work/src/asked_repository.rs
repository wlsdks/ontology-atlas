pub mod ports;

use std::path::PathBuf;

use atlas_contract::{Definite, PageType, Subject, WireInput};
use serde::Deserialize;

use crate::unread::Unread;
use granted_vault::SourceRefusal;

/// The repository a caller names. Its folder is reached only through its grant, which is asked
/// when a read runs and never while the input decodes: decoding runs on the main thread, where a
/// folder on a drive that does not answer would freeze the window.
#[derive(Deserialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub struct AskedRepository(String);

impl WireInput for AskedRepository {}
impl Definite for AskedRepository {}

impl AskedRepository {
    /// Tells one ask from another before its grant is asked; it opens nothing.
    pub fn subject(&self) -> Subject {
        Subject::of(&self.0)
    }

    /// The repository the page chose, or the one its open vault lives in; both are source grants.
    pub fn granted(&self) -> Result<PathBuf, Unread> {
        self.opened().map_err(Unread::from)
    }

    /// [`Self::granted`] for a caller that says a refusal in its own words.
    pub fn opened(&self) -> Result<PathBuf, SourceRefusal> {
        granted_vault::GrantedSource::named(&self.0)
            .map(granted_vault::GrantedSource::into_path)
            .map_err(SourceRefusal::of)
    }
}

/// Every folder the person opened in Atlas, once, for an area that lists them.
pub fn chosen_folders() -> Vec<PathBuf> {
    granted_vault::chosen_folders()
}

/// The base branch a caller names, unchecked: whoever hands it to Git refuses one that could be read
/// as an option or a path.
#[derive(Deserialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub struct AskedBranch(String);

impl WireInput for AskedBranch {}
impl Definite for AskedBranch {}

impl AskedBranch {
    pub fn named(&self) -> &str {
        &self.0
    }
}

impl From<String> for AskedRepository {
    fn from(path: String) -> Self {
        Self(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const _: () = {
        const fn is_read<T: WireInput>() {}
        is_read::<Option<AskedRepository>>();
    };

    #[test]
    fn a_folder_in_a_newer_atlass_list_answers_that_a_choice_lasts_until_quit() {
        let folder = crate::test_folder::TestFolder::canonical("running-newer-grants");
        let _scope = granted_vault::EnforcedScope::beside_newer_sources(&folder, &[]);
        let asked = AskedRepository::from(folder.to_string_lossy().into_owned());
        assert_eq!(asked.granted(), Err(Unread::UngrantedNewer));
    }
}
