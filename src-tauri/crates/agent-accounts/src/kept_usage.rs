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
    /// When another sign-in was seen in the account's folder. A terminal opened before may tell the
    /// figures of the one before for as long as it is open.
    #[serde(default)]
    since: i64,
    #[serde(flatten)]
    figures: Option<Figures>,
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

fn lines(file: &Path) -> Vec<Line> {
    let own = read(file).ok().and_then(StoredRecord::own);
    own.map_or_default(|kept| kept.into_inner().accounts)
}

/// The figures as they are kept. None of a file that cannot be read, which the next answer replaces.
pub(crate) fn load(file: &Path) -> Vec<(AccountId, Figures)> {
    let lines = lines(file).into_iter();
    lines
        .filter_map(|line| Some((line.account, line.figures?)))
        .collect()
}

/// Whether a terminal opened at `opened_at` may be on a sign-in before the one of `account` now.
pub(crate) fn is_of_before(file: &Path, account: AccountId, opened_at: i64) -> bool {
    let mut lines = lines(file).into_iter();
    lines.any(|line| line.account == account && opened_at <= line.since)
}

/// Keeps `figures` of `account`, unless newer ones are kept.
pub(crate) fn keep(file: &Path, account: AccountId, figures: Figures) -> Result<(), StoredError> {
    let known = load(file).into_iter().find(|(one, _)| *one == account);
    if known.is_some_and(|(_, known)| known.read_at >= figures.read_at) {
        return Ok(());
    }
    write(file, account, |line| line.figures = Some(figures))
}

/// Another sign-in was seen in the folder of `account` at `since`.
pub(crate) fn forget(file: &Path, account: AccountId, since: i64) -> Result<(), StoredError> {
    write(file, account, |line| {
        (line.since, line.figures) = (since, None);
    })
}

fn write(file: &Path, account: AccountId, how: impl Fn(&mut Line)) -> Result<(), StoredError> {
    let mut kept = read(file)?.or_first(KeptUsage::new)?;
    let lines = &mut kept.accounts;
    let at = lines.iter().position(|line| line.account == account);
    let mut line = at.map_or(
        Line {
            account,
            since: 0,
            figures: None,
        },
        |at| lines.remove(at),
    );
    how(&mut line);
    lines.push(line);
    let text = serde_json::to_vec(&*kept).map_err(std::io::Error::from)?;
    replace_stored(file, &mut kept, &text).map(|_| ())
}
