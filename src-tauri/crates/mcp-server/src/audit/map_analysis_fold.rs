//! The fold that keeps each session's last line of the map analysis record when an analysis
//! begins. A line is kept as a session's only when the record's one reader
//! ([`map_analysis_record::parse_line`]) believes it. A newer Atlas's line is never dropped.

use std::io::{self, BufRead, BufReader, Read};

use answer_format::whitespace::trim;
use indexmap::IndexMap;
use map_analysis_record::{is_newer_line, parse_line};

/// A fold keeps this many sessions, newest last: about 0.8 MB at 400 bytes a line, inside both
/// readers' bound.
const SESSIONS_KEPT: usize = 2000;
/// A fold carries at most this many lines it cannot parse, the newest, so junk never pushes
/// sessions out.
const BROKEN_LINES_KEPT: usize = 200;
/// The most a line, or a newer Atlas's lines together, may hold for the file to be folded.
const NEWER_MAX_BYTES: u64 = 4 * 1024 * 1024;

#[derive(PartialEq, Eq, Hash)]
enum Kept {
    Session(String, String),
    Broken(usize),
    Newer(usize),
}

/// Every session's last line, sessions in the order they first appear, the newest
/// [`BROKEN_LINES_KEPT`] lines that do not parse kept where they stood, and at most
/// [`SESSIONS_KEPT`] of those, the newest. Every line of a newer Atlas stays where it stood.
pub(super) fn fold_lines(text: &str, now_ms: i64) -> Vec<String> {
    let mut kept: IndexMap<Kept, String> = IndexMap::new();
    for (index, raw) in text.split('\n').enumerate() {
        let line = trim(raw);
        if line.is_empty() {
            continue;
        }
        let key = match parse_line(line, now_ms) {
            Some(read) => Kept::Session(read.analysis, read.session),
            None if is_newer_line(line) => Kept::Newer(index),
            None => Kept::Broken(index),
        };
        // An existing key keeps its first place, so analyses keep their order.
        kept.insert(key, line.to_string());
    }
    let count = |wanted: fn(&Kept) -> bool| kept.keys().filter(|key| wanted(key)).count();
    let broken = count(|key| matches!(key, Kept::Broken(_)));
    let sessions = count(|key| matches!(key, Kept::Session(..)));
    let mut broken_over = broken.saturating_sub(BROKEN_LINES_KEPT);
    let mut own_over = (sessions + broken - broken_over).saturating_sub(SESSIONS_KEPT);
    let mut lines = Vec::with_capacity(kept.len());
    for (key, line) in kept {
        let over = match key {
            Kept::Newer(_) => &mut 0,
            Kept::Broken(_) if broken_over > 0 => &mut broken_over,
            Kept::Broken(_) | Kept::Session(..) => &mut own_over,
        };
        if *over > 0 {
            *over -= 1;
        } else {
            lines.push(line);
        }
    }
    lines
}

/// Every line of a newer Atlas in the whole file, which may begin before the end a fold reads.
/// Fails when they are too large to hold, and the file is then not folded.
pub(super) fn newer_lines(file: &mut dyn Read) -> io::Result<Vec<String>> {
    let mut file = BufReader::new(file);
    let mut left = NEWER_MAX_BYTES;
    let mut newer = Vec::new();
    loop {
        let mut line = Vec::new();
        let read = (&mut file)
            .take(NEWER_MAX_BYTES)
            .read_until(b'\n', &mut line)? as u64;
        if read == 0 {
            return Ok(newer);
        }
        let text = String::from_utf8_lossy(&line);
        let text = trim(&text);
        let is_newer = is_newer_line(text);
        if read == NEWER_MAX_BYTES || (is_newer && read > left) {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        if is_newer {
            left -= read;
            newer.push(text.to_string());
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    const NOW_MS: i64 = 1_790_000_000_000;

    fn line(fields: &str) -> String {
        let base = r#""v":1,"analysis":"a1","number":1,"session":"s1","origin":"session","startedAt":"2026-09-21T13:00:00.000Z","at":"2026-09-21T14:00:00.000Z","agent":"claude-code","sourceCommit":"abc1234def5678abc1234def5678abc1234def56","sourceDirty":false,"abilities":{"total":40,"offMap":15},"areas":{"total":6,"notMapped":2},"concepts":{"added":3,"changed":1,"removed":0}"#;
        let mut object: serde_json::Map<String, Value> =
            serde_json::from_str(&format!("{{{base}}}")).expect("base");
        let overrides: serde_json::Map<String, Value> =
            serde_json::from_str(&format!("{{{fields}}}")).expect("fields");
        object.extend(overrides);
        serde_json::to_string(&object).expect("line")
    }

    #[test]
    fn a_fold_keeps_each_sessions_last_line_in_place_and_the_newest_broken_lines() {
        let mut text = String::new();
        for index in 0..260 {
            text.push_str(&format!("{{\"junk\":{index}\n"));
        }
        text.push_str(&format!(
            "{}\n",
            line(r#""session":"s1","at":"2026-09-21T14:00:00.000Z""#)
        ));
        text.push_str(&format!(
            "{}\n",
            line(r#""analysis":"a2","session":"s2","at":"2026-09-21T14:02:00.000Z""#)
        ));
        text.push_str(&format!(
            "{}\n",
            line(r#""session":"s1","at":"2026-09-21T14:05:00.000Z""#)
        ));
        let folded = fold_lines(&text, NOW_MS);
        assert_eq!(folded.len(), 200 + 2);
        assert!(
            folded
                .first()
                .is_some_and(|first| first.contains("\"junk\":60"))
        );
        let position = |needle: &str| folded.iter().position(|line| line.contains(needle));
        assert!(
            position("14:05:00")
                .zip(position("\"a2\""))
                .is_some_and(|(s1, a2)| s1 < a2)
        );
        assert!(position("14:00:00").is_none());
    }
}
