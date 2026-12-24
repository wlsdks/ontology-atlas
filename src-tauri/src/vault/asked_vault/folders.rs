use atlas_contract::{Definite, PageType, WireInput};
use serde::Deserialize;

/// More rows than a folder list has. Twenty that are there stay on it, and each missing one until the
/// person takes it off.
const MOST_FOLDERS: usize = 1_000;

/// Folders of the app's list, each by the path its row holds. They are looked up in the grants, and
/// nothing of one is read but the code folders a granted one names.
#[derive(Debug, Deserialize, PageType)]
#[serde(try_from = "Vec<String>")]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub(crate) struct AskedFolders(Vec<String>);

impl AskedFolders {
    pub(in crate::vault) fn paths(&self) -> &[String] {
        &self.0
    }
}

impl TryFrom<Vec<String>> for AskedFolders {
    type Error = String;

    fn try_from(paths: Vec<String>) -> Result<Self, Self::Error> {
        within_the_limit(paths).map(Self)
    }
}

impl WireInput for AskedFolders {}
impl Definite for AskedFolders {}

/// Folders asked about together, once for each press that would take them off.
#[derive(Debug, Deserialize, PageType)]
#[serde(try_from = "Vec<AskedFolders>")]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub(crate) struct AskedRemovals(Vec<AskedFolders>);

impl AskedRemovals {
    pub(in crate::vault) fn each(&self) -> impl Iterator<Item = &[String]> {
        self.0.iter().map(AskedFolders::paths)
    }
}

impl TryFrom<Vec<AskedFolders>> for AskedRemovals {
    type Error = String;

    fn try_from(removals: Vec<AskedFolders>) -> Result<Self, Self::Error> {
        within_the_limit(removals).map(Self)
    }
}

impl WireInput for AskedRemovals {}
impl Definite for AskedRemovals {}

fn within_the_limit<T>(asked: Vec<T>) -> Result<Vec<T>, String> {
    if asked.len() > MOST_FOLDERS {
        return Err(format!("more than {MOST_FOLDERS} folders"));
    }
    Ok(asked)
}
