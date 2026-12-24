use atlas_contract::{Definite, PageType, WireInput};
use serde::Deserialize;

use crate::git::briefing::valid_hash;

/// Commits one read tells of.
const MOST_COMMITS: usize = 12;

/// Commits asked about together, each by its full name, so none reads as an option or a range.
#[derive(Debug, Deserialize, PageType)]
#[serde(try_from = "Vec<String>")]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub(crate) struct AskedCommits(Vec<String>);

impl AskedCommits {
    pub(in crate::git) fn names(&self) -> &[String] {
        &self.0
    }
}

impl TryFrom<Vec<String>> for AskedCommits {
    type Error = String;

    fn try_from(names: Vec<String>) -> Result<Self, Self::Error> {
        if names.len() > MOST_COMMITS {
            return Err(format!("more than {MOST_COMMITS} commits"));
        }
        if !names.iter().all(|name| valid_hash(name)) {
            return Err("not a full commit name".into());
        }
        Ok(Self(names))
    }
}

impl WireInput for AskedCommits {}
impl Definite for AskedCommits {}
