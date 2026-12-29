//! Whether a session's requests went to Anthropic with an account's sign-in, or with a key or elsewhere. Claude
//! Code 2.1.358 writes it beside each request, in two words and nothing of the key.

use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use serde::Deserialize;

use super::tail::open_regular;
use crate::agent_sessions::RanWith;

/// Of 108 files measured on 2026-12-29 the last mark lay 12 KB before the end at the farthest.
const LOOK_BACK_BYTES: u64 = 1024 * 1024;

#[derive(Deserialize)]
struct Mark<'a> {
    #[serde(rename = "type", borrow)]
    kind: &'a str,
    #[serde(borrow)]
    provider: Option<&'a str>,
    #[serde(borrow)]
    credential: Option<&'a str>,
}

/// `None` where the end of `file` does not say it: an older Claude Code wrote no such mark.
pub fn ran_with(file: &Path) -> Option<RanWith> {
    let (mut file, meta) = open_regular(file)?;
    let from = meta.len().saturating_sub(LOOK_BACK_BYTES);
    file.seek(SeekFrom::Start(from)).ok()?;
    let mut end = Vec::new();
    file.take(LOOK_BACK_BYTES).read_to_end(&mut end).ok()?;
    // The first line may be cut, and then it is no JSON.
    let mut marks = end.rsplit(|byte| *byte == b'\n').filter_map(mark);
    // With `none` nothing of the conversation was sent.
    let last = marks.find(|mark| mark.credential != Some("none"))?;
    match (last.provider?, last.credential?) {
        ("anthropic", "login") => Some(RanWith::ASignIn),
        (_, "unrecorded") | ("unrecorded", _) => None,
        _ => Some(RanWith::AKeyOrElsewhere),
    }
}

fn mark(line: &[u8]) -> Option<Mark<'_>> {
    let mark: Mark = serde_json::from_slice(line).ok()?;
    (mark.kind == "api-request-route").then_some(mark)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn the_last_mark_counts_and_no_text_that_looks_like_one() {
        let mark = |provider: &str, credential: &str| {
            let kind = "api-request-route";
            json!({ "type": kind, "provider": provider, "credential": credential }).to_string()
        };
        let login = mark("anthropic", "login");
        let said = json!({ "type": "user", "message": { "content": login } }).to_string();
        let root = crate::test_folder::TestFolder::canonical("ran-with");
        let file = root.join("one.jsonl");
        let of = |lines: &[&str]| {
            std::fs::write(&file, lines.join("\n") + "\n").unwrap();
            ran_with(&file)
        };
        let (key, none) = (mark("anthropic", "key"), mark("anthropic", "none"));
        let elsewhere = mark("customEndpoint", "login");
        let untold = mark("unrecorded", "unrecorded");
        assert_eq!(of(&[&key, &login, &none, &said]), Some(RanWith::ASignIn));
        for other in [key, elsewhere] {
            assert_eq!(of(&[&login, &other]), Some(RanWith::AKeyOrElsewhere));
        }
        assert_eq!(of(&[&login, &untold]), None, "no older mark counts for it");
        assert_eq!(of(&[&said, &none]), None);
        let long = "x".repeat(usize::try_from(LOOK_BACK_BYTES).unwrap());
        assert_eq!(of(&[&login, &long]), None);
    }
}
