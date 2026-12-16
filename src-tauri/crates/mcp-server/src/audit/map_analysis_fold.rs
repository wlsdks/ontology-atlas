//! The fold that keeps each session's last line of the map analysis record when an analysis
//! begins. A line is kept as a session's only when the record's one reader
//! ([`map_analysis_record::parse_line`]) believes it.

use answer_format::whitespace::trim;
use indexmap::IndexMap;
use map_analysis_record::parse_line;

/// A fold keeps this many sessions, newest last: about 0.8 MB at 400 bytes a line, inside both
/// readers' bound.
const SESSIONS_KEPT: usize = 2000;
/// A fold carries at most this many lines it cannot parse, the newest, so junk never pushes
/// sessions out.
const BROKEN_LINES_KEPT: usize = 200;

#[derive(PartialEq, Eq, Hash)]
enum Kept {
    Session(String, String),
    Broken(usize),
}

/// Every session's last line, sessions in the order they first appear, the newest
/// [`BROKEN_LINES_KEPT`] lines that do not parse kept where they stood, and at most
/// [`SESSIONS_KEPT`] entries in all, the newest.
pub(super) fn fold_lines(text: &str, now_ms: i64) -> Vec<String> {
    let mut kept: IndexMap<Kept, String> = IndexMap::new();
    for (index, raw) in text.split('\n').enumerate() {
        let line = trim(raw);
        if line.is_empty() {
            continue;
        }
        let key = match parse_line(line, now_ms) {
            Some(read) => Kept::Session(read.analysis, read.session),
            None => Kept::Broken(index),
        };
        // An existing key keeps its first place, so analyses keep their order.
        kept.insert(key, line.to_string());
    }
    let mut broken_left = kept
        .keys()
        .filter(|key| matches!(key, Kept::Broken(_)))
        .count();
    let mut lines = Vec::with_capacity(kept.len());
    for (key, line) in kept {
        if matches!(key, Kept::Broken(_)) {
            let drop_it = broken_left > BROKEN_LINES_KEPT;
            broken_left -= 1;
            if drop_it {
                continue;
            }
        }
        lines.push(line);
    }
    if lines.len() > SESSIONS_KEPT {
        lines.drain(..lines.len() - SESSIONS_KEPT);
    }
    lines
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
