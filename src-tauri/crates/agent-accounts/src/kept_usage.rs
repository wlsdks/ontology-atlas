//! The last figures of each account's plan, so that a person sees them before the first answer of the day.
//! What stands on the disk is the percentages, when each window starts anew, and when they were read.

use std::path::Path;

use confined_files::{StoredError, StoredRecord, read_stored, replace_stored};
use serde::{Deserialize, Serialize};

use crate::account_list::AccountId;

const FORMAT: u32 = 1;

/// One window of the plan.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Limit {
    pub percent: f64,
    /// In milliseconds since 1970, as every time here.
    pub resets_at: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Figures {
    pub five_hour: Option<Limit>,
    pub weekly: Option<Limit>,
    pub read_at: i64,
}

impl Figures {
    /// Without a window that started anew since: its figure is of the one before.
    pub(crate) fn at(self, now: i64) -> Option<Self> {
        let is_on = |limit: &Limit| limit.resets_at > now;
        let (five_hour, weekly) = (self.five_hour.filter(is_on), self.weekly.filter(is_on));
        (five_hour.is_some() || weekly.is_some()).then_some(Self {
            five_hour,
            weekly,
            ..self
        })
    }
}

/// How much of an account's plan is used, as Claude Code said last.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Usage {
    Figures(Figures),
    /// No answer came yet, or every window started anew since the last one.
    AfterAnswer,
    /// An answer came without a figure.
    NotGiven,
}

#[derive(Debug, Serialize, Deserialize)]
struct Line {
    account: AccountId,
    #[serde(flatten)]
    figures: Figures,
}

#[derive(Debug, Serialize, Deserialize)]
struct KeptUsage {
    format: u32,
    accounts: Vec<Line>,
}

impl KeptUsage {
    fn new() -> Self {
        Self {
            format: FORMAT,
            accounts: Vec::new(),
        }
    }
}

fn read(file: &Path) -> Result<StoredRecord<KeptUsage>, StoredError> {
    let read = read_stored(file, "format", FORMAT, |bytes| {
        serde_json::from_slice(bytes)
    });
    read.map_err(StoredError::from)
}

/// The figures as they are kept. None of a file that cannot be read, which the next answer replaces.
pub(crate) fn load(file: &Path) -> Vec<(AccountId, Figures)> {
    let own = read(file).ok().and_then(StoredRecord::own);
    let lines = own.map_or_default(|kept| kept.into_inner().accounts);
    lines
        .into_iter()
        .map(|line| (line.account, line.figures))
        .collect()
}

/// Keeps `figures` of `account`, or none, unless newer ones are kept.
pub(crate) fn keep(
    file: &Path,
    account: AccountId,
    figures: Option<Figures>,
) -> Result<(), StoredError> {
    let known = load(file).into_iter().find(|(one, _)| *one == account);
    let is_known = match (&known, &figures) {
        (Some((_, known)), Some(figures)) => known.read_at >= figures.read_at,
        (known, figures) => known.is_none() && figures.is_none(),
    };
    if is_known {
        return Ok(());
    }
    let mut kept = read(file)?.or_first(KeptUsage::new)?;
    kept.accounts.retain(|line| line.account != account);
    let line = figures.map(|figures| Line { account, figures });
    kept.accounts.extend(line);
    let text = serde_json::to_vec(&*kept).map_err(std::io::Error::from)?;
    replace_stored(file, &mut kept, &text).map(|_| ())
}
