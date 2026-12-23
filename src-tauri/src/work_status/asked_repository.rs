use std::path::PathBuf;

use atlas_contract::{Definite, PageType, Subject, WireInput};
use serde::Deserialize;

use super::unread::Unread;

/// The repository a caller names. Its folder is reached only through its grant, which is asked
/// when a read runs and never while the input decodes: decoding runs on the main thread, where a
/// folder on a drive that does not answer would freeze the window.
#[derive(Deserialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub(crate) struct AskedRepository(String);

impl WireInput for AskedRepository {}
impl Definite for AskedRepository {}

impl AskedRepository {
    /// Tells one ask from another before its grant is asked; it opens nothing.
    pub(super) fn subject(&self) -> Subject {
        Subject::of(&self.0)
    }

    /// The repository the page chose, or the one its open vault lives in; both are source grants.
    pub(super) fn granted(&self) -> Result<PathBuf, Unread> {
        crate::canonical_source_root(&self.0).map_err(|reason| {
            if reason == "source-root-not-granted" {
                Unread::Ungranted
            } else {
                Unread::Unreadable
            }
        })
    }
}

impl From<String> for AskedRepository {
    fn from(path: String) -> Self {
        Self(path)
    }
}

#[cfg(test)]
const _: () = {
    const fn is_read<T: WireInput>() {}
    is_read::<Option<AskedRepository>>();
};
