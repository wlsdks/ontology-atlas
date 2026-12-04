//! `organization/_log.md`, append-only: one entry per run of Read the new sources, in the form
//! the wiki log uses, so a source that yielded no claim is not offered again.
//!
//! ```text
//! ## [2026-11-25T10:00:00Z] read | 2 sources | agent:claude
//! - sources/2026-11-24-followup.md
//! - sources/2026-11-24-notes.md
//! ```

use std::collections::BTreeSet;

/// The log's slug: a file whose name starts with `_` is the folder's furniture, not a document.
pub const READ_LOG_SLUG: &str = "organization/_log";
/// The log's path in the folder.
pub const READ_LOG_PATH: &str = "organization/_log.md";

const LOG_HEADING: &str = "# Read log\n";
const ENTRY_OPENING: &str = "## [";
const READ_EVENT: &str = "] read |";

/// `existing` (the log's text, or `None` before the first run) with one entry appended for
/// `sources`, read at `at` (ISO-8601) by `writer`. Nothing already in the log changes.
pub fn append_read_entry(
    existing: Option<&str>,
    at: &str,
    sources: &[String],
    writer: &str,
) -> String {
    let mut text = existing.map_or_else(|| LOG_HEADING.to_string(), str::to_string);
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    let count = sources.len();
    let noun = if count == 1 { "source" } else { "sources" };
    text.push('\n');
    text.push_str(&format!(
        "{ENTRY_OPENING}{at}{READ_EVENT} {count} {noun} | {writer}\n"
    ));
    for source in sources {
        text.push_str("- ");
        text.push_str(source);
        text.push('\n');
    }
    text
}

/// Every source path the log's read entries list. Linear in the log's length.
pub fn read_log_sources(log: &str) -> BTreeSet<String> {
    let mut sources = BTreeSet::new();
    let mut in_read_entry = false;
    for line in log.lines() {
        let line = line.trim_end();
        if line.starts_with(ENTRY_OPENING) {
            in_read_entry = line.contains(READ_EVENT);
        } else if line.starts_with('#') {
            in_read_entry = false;
        } else if let Some(path) = line.strip_prefix("- ").filter(|_| in_read_entry) {
            sources.insert(path.trim().to_string());
        }
    }
    sources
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
    fn a_list_outside_a_read_entry_names_no_source() {
        let log = "# Read log\n- sources/stray.md\n\n## [2026-11-25T10:00:00Z] note | x\n- sources/other.md\n";
        assert!(read_log_sources(log).is_empty());
    }
}
