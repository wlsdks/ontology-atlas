//! The last 12 weeks: each week's last first-parent commit of HEAD, counted with today's concepts
//! (weeks start Monday 00:00 local time).
//!
//! A week's snapshot is the newest commit of `HEAD`'s first-parent line committed before the week
//! ends, on the local clock; the week in progress ends after today. A history shorter than 12 weeks
//! gives fewer, and says the day its first commit was made. Weeks are counted newest first, which
//! reads the fewest files: the newest is mostly the working tree, and each older one differs from
//! the one after it by a week of changes.

#[cfg(test)]
mod tests;

use std::collections::BTreeMap;
use std::path::Path;

use time::{Date, Duration, Month, OffsetDateTime, UtcOffset};
use workaround_count::attribute::{self, Attribution};
use workaround_count::{PlaceId, WorkaroundFinding, WorkaroundProgress, WorkaroundWeek};

use super::count::git::{self, LineCommit};
use super::count::kept_weeks::{KeptWeeks, PerFile};
use super::count::{
    BATCH_BYTES, Classify, CountCache, Counted, MAX_FILE_BYTES, is_counted, sort_findings,
};

/// How many weeks the strip shows.
pub(super) const WEEKS: usize = 12;
/// The week whose count a place compares with: the one starting eight weeks before this week's.
const EIGHT_WEEKS_AGO: usize = 8;

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
/// The weeks and what the page compares with.
#[derive(Debug, Default)]
pub(super) struct History {
    /// Oldest first.
    pub(super) weeks: Vec<WorkaroundWeek>,
    /// The first commit's day when the history is shorter than [`WEEKS`].
    pub(super) history_start: Option<String>,
    /// Each place's count eight weeks ago, when the history reaches that far.
    pub(super) eight_weeks_ago: Option<BTreeMap<PlaceId, u32>>,
}

/// One week of the strip before it is counted.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct WeekSnapshot {
    /// Monday.
    pub(super) start: Date,
    pub(super) commit: String,
}

/// Today on the local clock as Git tells it; the clock's UTC day when Git cannot say.
pub(super) fn today(repo_root: &Path) -> Date {
    let (seconds, offset) = git::local_now(repo_root)
        .unwrap_or_else(|| (OffsetDateTime::now_utc().unix_timestamp(), 0));
    let offset = UtcOffset::from_whole_seconds(offset).unwrap_or(UtcOffset::UTC);
    OffsetDateTime::from_unix_timestamp(seconds)
        .unwrap_or_else(|_| OffsetDateTime::now_utc())
        .to_offset(offset)
        .date()
}

/// `YYYY-MM-DD`.
pub(super) fn day_text(day: Date) -> String {
    format!(
        "{:04}-{:02}-{:02}",
        day.year(),
        u8::from(day.month()),
        day.day()
    )
}

fn parse_day(text: &str) -> Option<Date> {
    let mut parts = text.trim().splitn(3, '-');
    let year = parts.next()?.parse().ok()?;
    let month = Month::try_from(parts.next()?.parse::<u8>().ok()?).ok()?;
    let day = parts.next()?.parse().ok()?;
    Date::from_calendar_date(year, month, day).ok()
}

/// The weeks to count, newest first: for each Monday from this week's back, the newest commit of
/// `line` (newest first) made before the following Monday. A week before the first commit has none
/// and ends the list.
pub(super) fn week_snapshots(line: &[LineCommit], today: Date) -> Vec<WeekSnapshot> {
    let this_monday = today - Duration::days(i64::from(today.weekday().number_days_from_monday()));
    let days: Vec<Option<Date>> = line
        .iter()
        .map(|commit| parse_day(&commit.local_day))
        .collect();
    let mut snapshots = Vec::new();
    for back in 0..WEEKS {
        let weeks_back = i64::try_from(back).unwrap_or(0);
        let start = this_monday - Duration::weeks(weeks_back);
        let end = start + Duration::weeks(1);
        let found = line
            .iter()
            .zip(&days)
            .find(|(_, day)| day.is_some_and(|day| day < end));
        let Some((commit, _)) = found else {
            break;
        };
        snapshots.push(WeekSnapshot {
            start,
            commit: commit.id.clone(),
        });
    }
    snapshots
}

/// Counts the last [`WEEKS`] weeks of the repository at `repo_root`, sending each on `progress` as
/// it is counted.
pub(super) fn weeks(
    repo_root: &Path,
    attribution: &Attribution,
    cache: &CountCache,
    kept: KeptWeeks,
    classify: &Classify,
    today: Date,
    progress: &dyn Fn(WorkaroundProgress),
) -> Result<History, String> {
    let line = git::first_parent_line(repo_root)?;
    let snapshots = week_snapshots(&line, today);
    let mut whole = BTreeMap::new();
    let mut before: Option<(String, PerFile)> = None;
    let mut newest_first = Vec::with_capacity(snapshots.len());
    for (index, snapshot) in snapshots.iter().enumerate() {
        // A week with no commit of its own shows the one before it.
        let again = before
            .take()
            .filter(|(commit, _)| *commit == snapshot.commit);
        let per_file = if let Some((_, per_file)) = again {
            per_file
        } else {
            let (per_file, is_whole) = if let Some(kept) = kept.of(&snapshot.commit) {
                (kept.clone(), true)
            } else {
                let counted = count_commit(repo_root, &snapshot.commit, cache, classify)?;
                (counted.per_file(), counted.missing == 0)
            };
            if is_whole {
                whole.insert(snapshot.commit.clone(), per_file.clone());
            }
            per_file
        };
        let week = WorkaroundWeek {
            week_start: day_text(snapshot.start),
            commit: snapshot.commit.clone(),
            total: per_file.values().sum(),
            by_place: attribute::count_by_place(
                per_file.iter().map(|(file, count)| (file.as_str(), *count)),
                attribution,
            ),
        };
        before = Some((snapshot.commit.clone(), per_file));
        progress(WorkaroundProgress::Week {
            index: u8::try_from(index + 1).unwrap_or(u8::MAX),
            week: week.clone(),
        });
        newest_first.push(week);
    }
    kept.replace_with(whole);
    let eight_weeks_ago = newest_first
        .get(EIGHT_WEEKS_AGO)
        .map(|week| week.by_place.clone());
    let history_start = (newest_first.len() < WEEKS)
        .then(|| line.last().map(|first| first.local_day.clone()))
        .flatten();
    newest_first.reverse();
    Ok(History {
        weeks: newest_first,
        history_start,
        eight_weeks_ago,
    })
}

/// The workarounds in the files of `commit`, read from Git: each file the cache has not seen at
/// that path and text is read and classified once.
pub(super) fn count_commit(
    repo_root: &Path,
    commit: &str,
    cache: &CountCache,
    classify: &Classify,
) -> Result<Counted, String> {
    let files: Vec<git::TreeFile> = git::tree_files(repo_root, commit)?
        .into_iter()
        .filter(|file| is_counted(&file.path))
        .collect();
    let limit = u64::try_from(MAX_FILE_BYTES).unwrap_or(u64::MAX);
    let mut too_large = 0u32;
    let mut missing = 0u32;
    let mut findings: Vec<WorkaroundFinding> = Vec::new();
    let mut counted = 0u32;
    let mut to_read: Vec<&git::TreeFile> = Vec::new();
    for file in &files {
        let Some(size) = file.size else {
            missing += 1;
            continue;
        };
        if size > limit {
            too_large += 1;
            continue;
        }
        match cache.findings_of_blob(&file.blob, &file.path) {
            Some(found) => {
                counted += 1;
                findings.extend(found.iter().cloned());
            }
            None => to_read.push(file),
        }
    }
    for batch in batches(&to_read) {
        let paths: Vec<&str> = batch.iter().map(|file| file.path.as_str()).collect();
        let read = git::blobs(repo_root, commit, &paths)?;
        let mut texts = Vec::with_capacity(batch.len());
        for (file, bytes) in batch.iter().zip(read) {
            match bytes {
                Some(bytes) => texts.push((
                    file.path.clone(),
                    String::from_utf8_lossy(&bytes).into_owned(),
                    Some(file.blob.clone()),
                )),
                None => missing += 1,
            }
        }
        counted += u32::try_from(texts.len()).unwrap_or(u32::MAX);
        for (_, found) in cache.findings_of_blob_texts(texts, classify) {
            findings.extend(found.iter().cloned());
        }
    }
    sort_findings(&mut findings);
    Ok(Counted {
        findings,
        files: counted,
        unreadable: too_large + missing,
        missing,
    })
}

/// The files in runs of at most [`BATCH_BYTES`] each.
fn batches<'a>(files: &[&'a git::TreeFile]) -> Vec<Vec<&'a git::TreeFile>> {
    let mut batches: Vec<Vec<&git::TreeFile>> = Vec::new();
    let mut bytes = 0u64;
    for file in files {
        let size = file.size.unwrap_or(0);
        let full = bytes.saturating_add(size) > BATCH_BYTES as u64;
        match batches.last_mut() {
            Some(batch) if !full => batch.push(file),
            _ => {
                batches.push(vec![*file]);
                bytes = 0;
            }
        }
        bytes = bytes.saturating_add(size);
    }
    batches
}
