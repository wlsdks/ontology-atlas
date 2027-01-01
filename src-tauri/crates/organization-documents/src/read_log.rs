//! `organization/_log.md`, append-only: one entry per run of Read the new sources, in the form
//! the wiki log uses, so a source that yielded no claim is not offered again. Names read back
//! composed (NFC), as the folder compares every source path.
//!
//! ```text
//! ## [2026-11-25T10:00:00Z] read | 2 sources | agent:claude
//! - sources/2026-11-24-followup.md
//! - sources/2026-11-24-notes.md
//! ```
//!
//! A `quoted` entry after it names those of them that a claim quoted as the run ended. Once no claim
//! does, as after the run was undone, such a source counts as not read and is offered again.

use std::collections::{BTreeMap, BTreeSet};

use crate::shape::is_date;
use crate::source_text::composed_path;

/// The log's slug: a file whose name starts with `_` is the folder's furniture, not a document.
pub const READ_LOG_SLUG: &str = "organization/_log";
/// The log's path in the folder.
pub const READ_LOG_PATH: &str = "organization/_log.md";

const LOG_HEADING: &str = "# Read log\n";
const ENTRY_OPENING: &str = "## [";
const READ_EVENT: &str = "] read |";
const QUOTED_EVENT: &str = "] quoted |";

/// Whether `at` can head an entry: a calendar day, then nothing or `T` and a time written in ASCII
/// digits, `:`, `.` and a zone (`Z`, `+`, `-`), as ISO-8601 writes it. Anything else could end the
/// heading early or start a line of its own.
pub fn is_read_time(at: &str) -> bool {
    let (day, time) = at.split_at_checked(10).unwrap_or((at, ""));
    is_date(day)
        && (time.is_empty()
            || time.strip_prefix('T').is_some_and(|time| {
                time.chars()
                    .all(|c| c.is_ascii_digit() || matches!(c, ':' | '.' | 'Z' | '+' | '-'))
            }))
}

/// Whether an entry can list `source` so that it reads back as the same name: no line break,
/// which would end its line, and no white space at either end, which the reader trims.
pub fn reads_back_as_written(source: &str) -> bool {
    !source.is_empty() && !source.contains(['\n', '\r']) && source.trim() == source
}

/// `existing` (the log's text, or `None` before the first run) with one entry appended for
/// `sources`, read at `at` (a time [`is_read_time`] accepts) by `writer`. A source that would not
/// read back as written is left out, and the writer's control characters are written as spaces,
/// so the entry never names a file it was not given. Nothing already in the log changes.
pub fn append_read_entry(
    existing: Option<&str>,
    at: &str,
    sources: &[String],
    writer: &str,
) -> String {
    append_entry(existing, READ_EVENT, at, sources, writer)
}

/// `existing`, which holds the entry of a run, with one that names the sources that claims quote now.
pub fn append_quoted_entry(existing: &str, at: &str, sources: &[String], writer: &str) -> String {
    append_entry(Some(existing), QUOTED_EVENT, at, sources, writer)
}

fn append_entry(
    existing: Option<&str>,
    event: &str,
    at: &str,
    sources: &[String],
    writer: &str,
) -> String {
    let mut text = existing.map_or_else(|| LOG_HEADING.to_string(), str::to_string);
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    let sources: Vec<&String> = sources
        .iter()
        .filter(|source| reads_back_as_written(source))
        .collect();
    let count = sources.len();
    let noun = if count == 1 { "source" } else { "sources" };
    let writer: String = writer
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    text.push('\n');
    text.push_str(&format!(
        "{ENTRY_OPENING}{at}{event} {count} {noun} | {writer}\n"
    ));
    for source in sources {
        text.push_str("- ");
        text.push_str(source);
        text.push('\n');
    }
    text
}

/// The sources the log says were read and gave no claim as they were last read: the others count by the
/// claims that quote them. Linear in the log's length.
pub fn read_log_sources(log: &str) -> BTreeSet<String> {
    let mut sources = BTreeSet::new();
    let mut event = None;
    for line in log.lines() {
        let line = line.trim_end();
        if line.starts_with(ENTRY_OPENING) {
            event = [READ_EVENT, QUOTED_EVENT]
                .into_iter()
                .find(|event| line.contains(event));
        } else if line.starts_with('#') {
            event = None;
        } else if let Some((path, event)) = line.strip_prefix("- ").zip(event) {
            let source = composed_path(path.trim()).into_owned();
            if event == READ_EVENT {
                sources.insert(source);
            } else {
                sources.remove(&source);
            }
        }
    }
    sources
}

/// The first day each source the log's read entries list was read: the entry's timestamp up to
/// its `T`, when that is a date. A source named only under entries with no readable day is left
/// out. Linear in the log's length.
pub fn read_log_days(log: &str) -> BTreeMap<String, String> {
    let mut days: BTreeMap<String, String> = BTreeMap::new();
    let mut entry_day: Option<&str> = None;
    for line in log.lines() {
        let line = line.trim_end();
        if let Some(rest) = line.strip_prefix(ENTRY_OPENING) {
            entry_day = rest
                .contains(READ_EVENT)
                .then(|| rest.get(..10))
                .flatten()
                .filter(|day| is_date(day));
        } else if line.starts_with('#') {
            entry_day = None;
        } else if let (Some(path), Some(day)) = (line.strip_prefix("- "), entry_day) {
            let first = days
                .entry(composed_path(path.trim()).into_owned())
                .or_insert_with(|| day.to_string());
            if day < first.as_str() {
                *first = day.to_string();
            }
        }
    }
    days
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_appended_entry_keeps_what_was_there_and_its_sources_are_read_back() {
        let first = append_read_entry(
            None,
            "2026-11-25T10:00:00Z",
            &["sources/a.md".into()],
            "agent:claude",
        );
        assert_eq!(
            first,
            "# Read log\n\n## [2026-11-25T10:00:00Z] read | 1 source | agent:claude\n- sources/a.md\n"
        );
        let second = append_read_entry(
            Some(&first),
            "2026-11-26T09:00:00Z",
            &["sources/b.md".into(), "sources/c.docx".into()],
            "agent:codex",
        );
        assert!(second.starts_with(&first));
        assert_eq!(
            read_log_sources(&second),
            ["sources/a.md", "sources/b.md", "sources/c.docx"]
                .map(String::from)
                .into()
        );
    }

    #[test]
    fn a_source_that_a_claim_quoted_is_not_told_as_read_by_the_log_until_it_is_read_for_nothing() {
        let sources = ["sources/a.md".to_owned(), "sources/b.md".to_owned()];
        let read = append_read_entry(None, "2026-11-25", &sources, "agent:claude");
        let quoted = append_quoted_entry(&read, "2026-11-25", &sources[..1], "agent:claude");
        assert_eq!(
            read_log_sources(&quoted),
            ["sources/b.md".to_owned()].into()
        );
        assert_eq!(read_log_days(&quoted).len(), 2);
        let again = append_read_entry(Some(&quoted), "2026-11-26", &sources[..1], "agent:claude");
        assert_eq!(read_log_sources(&again), sources.into());
    }

    #[test]
    fn a_list_outside_a_read_entry_names_no_source() {
        let log = "# Read log\n- sources/stray.md\n\n## [2026-11-25T10:00:00Z] note | x\n- sources/other.md\n";
        assert!(read_log_sources(log).is_empty());
    }

    #[test]
    fn each_source_is_dated_by_the_first_read_entry_that_lists_it() {
        let log = "# Read log\n\n## [2026-12-03T09:00:00Z] read | 2 sources | agent:claude\n- sources/b.md\n- sources/a.md\n\n## [2026-11-21T09:00:00Z] read | 1 source | agent:claude\n- sources/a.md\n\n## [soon] read | 1 source | agent:claude\n- sources/c.md\n\n## [2026-12-04T09:00:00Z] note | x\n- sources/d.md\n";
        let days = read_log_days(log);
        assert_eq!(
            days.into_iter().collect::<Vec<_>>(),
            [
                ("sources/a.md".to_string(), "2026-11-21".to_string()),
                ("sources/b.md".to_string(), "2026-12-03".to_string()),
            ]
        );
    }

    /// A name the entry form cannot hold (a line break, or white space at either end, which the
    /// reader trims) is left out, so what an entry lists reads back as written and never names
    /// another file; a writer's line break cannot start a line of its own either.
    #[test]
    fn an_entry_lists_only_names_that_read_back_as_written() {
        let log = append_read_entry(
            None,
            "2026-11-25T10:00:00Z",
            &[
                "sources/a\n- sources/b.md".into(),
                "sources/c.md ".into(),
                "sources/d\r".into(),
                "sources/e.md".into(),
            ],
            "agent:x\n- sources/f.md",
        );
        assert_eq!(
            read_log_sources(&log).into_iter().collect::<Vec<_>>(),
            ["sources/e.md"]
        );
        assert!(
            log.contains("] read | 1 source | agent:x - sources/f.md\n"),
            "{log}"
        );
    }

    #[test]
    fn a_read_time_is_a_day_then_nothing_or_an_iso_time() {
        for at in [
            "2026-11-25",
            "2026-11-25T10:00:00Z",
            "2026-11-25T10:00:00.000Z",
            "2026-11-25T10:00:00+09:00",
        ] {
            assert!(is_read_time(at), "{at:?}");
        }
        for at in [
            "2026-11-25\n- sources/a.md",
            "2026-11-25 10:00",
            "2026-11-25T10:00] note",
            "2026-1-25",
            "at",
            "",
        ] {
            assert!(!is_read_time(at), "{at:?}");
        }
    }
}
