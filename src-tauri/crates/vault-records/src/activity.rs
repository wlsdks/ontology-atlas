//! `activity.jsonl`: one line for each write an agent made. The MCP server writes it
//! (`mcp-server/src/audit/activity_log.rs`).

use std::collections::VecDeque;
use std::io::{self, Read};

use atlas_contract::{Count, Moment, wire};
use confined_files::{FormatStanding, number_standing};
use serde::Deserialize;
use serde_json::Value;

use crate::log::{LogLine, Pass, each_line};

pub const ACTIVITY_LOG: &str = "activity.jsonl";
/// As many entries as the bell's inbox and *Needs you* look back over.
pub const ENTRIES_SHOWN: usize = 50;
/// The most the lines of the entries told may weigh together. The longest line the server writes, for a
/// batch of 50 relations with a reason of 300 characters each, is about 60 KB, so fifty of them fit.
const ENTRIES_MAX_BYTES: usize = 4 * 1024 * 1024;
/// The `v` this build's server writes.
const FORMAT: u32 = 1;

/// One write an agent made.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActivityEntry {
    pub at: Moment,
    pub tool: String,
    /// A concept's slug, a path or `(batch)`.
    pub target: String,
    pub summary: String,
    pub agent: Option<String>,
    pub why: Option<String>,
}

/// The activity log of one vault. The counts are of the whole file, not of the entries alone.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ActivityLog {
    /// No agent has written here yet.
    Absent,
    Read {
        /// The last ones, the newest at the end.
        entries: Vec<ActivityEntry>,
        /// Lines a newer Atlas wrote.
        newer: Count,
        /// Lines that do not read.
        damaged: Count,
    },
}

impl ActivityLog {
    /// Reads a whole log and keeps the last `most` entries, or fails when they weigh over
    /// [`ENTRIES_MAX_BYTES`]: a shorter list would not say what it lacks. O(bytes) time,
    /// O([`ENTRIES_MAX_BYTES`] + longest line) memory.
    pub fn read(
        from: impl Read,
        most: usize,
        is_out_of_time: impl FnMut() -> bool,
    ) -> io::Result<Pass<Self>> {
        let mut last = LastEntries::of(most);
        let (mut newer, mut damaged) = (0_u64, 0_u64);
        let pass = each_line(from, is_out_of_time, |line| {
            let (read, weight) = match line {
                LogLine::Whole(line) => (parse(line), line.len()),
                LogLine::TooLong => (Parsed::Damaged, 0),
                LogLine::Unended(line) => match parse(line) {
                    // It is still being written, so it is no damage.
                    Parsed::Damaged => return,
                    whole => (whole, line.len()),
                },
            };
            match read {
                Parsed::Entry(entry) => last.push(entry, weight),
                Parsed::Newer => newer += 1,
                Parsed::Damaged => damaged += 1,
            }
        })?;
        match pass {
            Pass::OutOfTime => Ok(Pass::OutOfTime),
            Pass::ToTheEnd(()) => Ok(Pass::ToTheEnd(Self::Read {
                entries: last.whole()?,
                newer: Count::of(newer),
                damaged: Count::of(damaged),
            })),
        }
    }
}

/// The last `most` entries of a pass, each with the bytes of its line.
struct LastEntries {
    kept: VecDeque<(ActivityEntry, usize)>,
    most: usize,
    weight: usize,
    has_let_go: bool,
}

impl LastEntries {
    fn of(most: usize) -> Self {
        Self {
            kept: VecDeque::with_capacity(most),
            most,
            weight: 0,
            has_let_go: false,
        }
    }

    fn push(&mut self, entry: ActivityEntry, weight: usize) {
        self.kept.push_back((entry, weight));
        self.weight += weight;
        while self.kept.len() > self.most || self.weight > ENTRIES_MAX_BYTES {
            let Some((_, weight)) = self.kept.pop_front() else {
                return;
            };
            self.weight -= weight;
            self.has_let_go = true;
        }
    }

    fn whole(self) -> io::Result<Vec<ActivityEntry>> {
        // Fewer than asked for: one of them was let go for its weight.
        if self.has_let_go && self.kept.len() < self.most {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "the last entries of the log are over the size an answer may have",
            ));
        }
        Ok(self.kept.into_iter().map(|(entry, _)| entry).collect())
    }
}

enum Parsed {
    Entry(ActivityEntry),
    Newer,
    Damaged,
}

/// The fields of a line, whatever each holds: a newer format may keep a name and change its value.
#[derive(Deserialize)]
#[serde(default)]
#[derive(Default)]
struct Line {
    v: Option<Value>,
    at: Value,
    tool: Value,
    target: Value,
    summary: Value,
    agent: Value,
    why: Value,
}

fn parse(line: &[u8]) -> Parsed {
    // serde would also read the fields from an array, in order.
    if !line.trim_ascii_start().starts_with(b"{") {
        return Parsed::Damaged;
    }
    let Ok(line) = serde_json::from_slice::<Line>(line) else {
        return Parsed::Damaged;
    };
    match number_standing(line.v.as_ref(), FORMAT) {
        FormatStanding::Own => entry(line).map_or(Parsed::Damaged, Parsed::Entry),
        FormatStanding::Newer => Parsed::Newer,
        FormatStanding::Absent | FormatStanding::Older | FormatStanding::NotANumber => {
            Parsed::Damaged
        }
    }
}

fn entry(line: Line) -> Option<ActivityEntry> {
    Some(ActivityEntry {
        at: line.at.as_str().and_then(Moment::parse)?,
        tool: text(line.tool).unwrap_or_default(),
        target: text(line.target).unwrap_or_default(),
        summary: text(line.summary)?,
        agent: text(line.agent),
        why: text(line.why),
    })
}

fn text(value: Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn read(log: &str, most: usize) -> Value {
        match ActivityLog::read(log.as_bytes(), most, || false).expect("reads") {
            Pass::ToTheEnd(log) => serde_json::to_value(log).expect("writes"),
            Pass::OutOfTime => panic!("the time was never up"),
        }
    }

    /// The first four lines and the entries they give are the script server's own reading of them,
    /// recorded on 2026-11-28.
    #[test]
    fn the_entries_are_those_of_this_format_and_every_other_line_is_counted() {
        let log = [
            r#"{"v":1,"at":"2026-07-21T10:00:00.000Z","tool":"add_relation","target":"a","summary":"a --depends_on--> b","agent":"claude-code","why":"근거"}"#,
            "broken-line-not-json",
            r#"{"v":2,"at":"2026-07-21T10:01:00.000Z","tool":"future","target":"x","summary":"미래 스키마"}"#,
            r#"{"v":1,"at":"2026-07-21T10:02:00.000Z","tool":"patch_concept","target":"c","summary":"patch c","agent":null,"why":null}"#,
            r#"{"v":2.0,"summary":["another","shape"],"at":7}"#,
            "",
        ]
        .join("\n");
        assert_eq!(
            read(&log, 50),
            json!({
                "kind": "read",
                "entries": [
                    { "at": "2026-07-21T10:00:00.000Z", "tool": "add_relation", "target": "a", "summary": "a --depends_on--> b", "agent": "claude-code", "why": "근거" },
                    { "at": "2026-07-21T10:02:00.000Z", "tool": "patch_concept", "target": "c", "summary": "patch c", "agent": null, "why": null },
                ],
                "newer": 2,
                "damaged": 1,
            })
        );
    }

    #[test]
    fn a_line_without_a_format_a_moment_or_a_summary_is_damaged_and_other_fields_may_be_missing() {
        for (line, entries, damaged) in [
            (r#"{"v":1,"at":"2026-07-21T10:00:00Z","summary":"s"}"#, 1, 0),
            (
                r#"{"v":1,"at":"2026-07-21T10:00:00Z","summary":"s","tool":3,"new":{}}"#,
                1,
                0,
            ),
            (r#"{"v":1,"at":"2026-07-21T10:00:00Z"}"#, 0, 1),
            (r#"{"v":1,"at":"yesterday","summary":"s"}"#, 0, 1),
            (r#"{"at":"2026-07-21T10:00:00Z","summary":"s"}"#, 0, 1),
            (r#"{"v":0,"at":"2026-07-21T10:00:00Z","summary":"s"}"#, 0, 1),
            (
                r#"{"v":"1","at":"2026-07-21T10:00:00Z","summary":"s"}"#,
                0,
                1,
            ),
            (r#"[1,"2026-07-21T10:00:00Z","t","x","s",null,null]"#, 0, 1),
        ] {
            let told = read(&format!("{line}\n"), 50);
            assert_eq!(
                told["entries"].as_array().map(Vec::len),
                Some(entries),
                "{line}"
            );
            assert_eq!(told["damaged"], damaged, "{line}");
        }
    }

    #[test]
    fn the_last_entries_are_kept_and_the_whole_file_is_counted() {
        let mut log = "broken\n{\"v\":3}\n".to_string();
        for index in 0..5 {
            log.push_str(&format!(
                "{{\"v\":1,\"at\":\"2026-07-21T10:00:0{index}Z\",\"summary\":\"{index}\"}}\n"
            ));
        }
        let told = read(&log, 2);
        let summaries: Vec<_> = told["entries"]
            .as_array()
            .expect("a list")
            .iter()
            .map(|entry| entry["summary"].as_str().expect("a text"))
            .collect();
        assert_eq!(summaries, ["3", "4"]);
        assert_eq!((&told["newer"], &told["damaged"]), (&json!(1), &json!(1)));
    }

    /// Fifty of the longest lines this server writes: a batch of 50 relations, each with a reason of
    /// 300 characters of four bytes.
    #[test]
    fn a_log_of_the_longest_lines_this_server_writes_is_told_whole_and_a_heavier_one_is_refused() {
        let reasons = vec!["\u{1f5fa}".repeat(300); 50].join(" · ");
        let line = |summary: &str| {
            json!({ "v": 1, "at": "2026-07-21T10:00:00Z", "summary": summary, "why": reasons })
                .to_string()
                + "\n"
        };
        let own = line("own").repeat(ENTRIES_SHOWN);
        let told = read(&own, ENTRIES_SHOWN);
        assert_eq!(
            told["entries"].as_array().map(Vec::len),
            Some(ENTRIES_SHOWN)
        );

        let heavy = line(&"a".repeat(900_000)).repeat(10);
        let refused = ActivityLog::read(heavy.as_bytes(), ENTRIES_SHOWN, || false);
        assert!(refused.is_err(), "an answer of 9 MB crossed");

        let since = heavy + &own;
        assert_eq!(
            read(&since, ENTRIES_SHOWN),
            told,
            "heavy lines older than those shown hide nothing"
        );
    }

    /// The server appends beside this read, so the last line can be cut at any byte.
    #[test]
    fn a_last_line_cut_at_any_byte_is_no_damage() {
        let line = r#"{"v":1,"at":"2026-07-21T10:00:00Z","summary":"é"}"#;
        for cut in 0..line.len() {
            let mut log = format!("{line}\n").into_bytes();
            log.extend_from_slice(&line.as_bytes()[..cut]);
            let told = ActivityLog::read(log.as_slice(), 50, || false).expect("reads");
            let Pass::ToTheEnd(ActivityLog::Read {
                entries,
                newer,
                damaged,
            }) = told
            else {
                panic!("the log was read");
            };
            assert_eq!(entries.len(), 1, "cut at {cut}");
            assert_eq!(
                (newer, damaged),
                (Count::of(0), Count::of(0)),
                "cut at {cut}"
            );
        }
        assert_eq!(read(line, 50)["entries"].as_array().map(Vec::len), Some(1));
    }

    #[test]
    fn a_log_not_read_to_its_end_in_time_gives_no_count() {
        let pass = ActivityLog::read(&b"broken\n"[..], 50, || true).expect("reads");
        assert_eq!(pass, Pass::OutOfTime);
    }
}
