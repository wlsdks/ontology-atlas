//! Whether a session's requests went out with a sign-in or with a key. Claude Code 2.1.358 writes it beside
//! each request, as a word and nothing of the key.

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
    end.rsplit(|byte| *byte == b'\n').find_map(told)
}

fn told(line: &[u8]) -> Option<RanWith> {
    let mark: Mark = serde_json::from_slice(line).ok()?;
    match mark
        .credential
        .filter(|_| mark.kind == "api-request-route")?
    {
        "login" => Some(RanWith::ASignIn),
        "key" => Some(RanWith::AKey),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_last_mark_counts_and_no_text_that_looks_like_one() {
        let mark = |credential: &str| {
            format!(
                r#"{{"type":"api-request-route","provider":"anthropic","credential":"{credential}"}}"#
            )
        };
        let quoted = serde_json::to_string(&mark("key")).unwrap();
        let said = format!(r#"{{"type":"user","message":{{"content":{quoted}}}}}"#);
        let root = crate::test_folder::TestFolder::canonical("ran-with");
        let file = root.join("one.jsonl");
        let of = |lines: &[&str]| {
            std::fs::write(&file, lines.join("\n") + "\n").unwrap();
            ran_with(&file)
        };
        let (login, key, none) = (mark("login"), mark("key"), mark("none"));
        assert_eq!(of(&[&key, &login, &none, &said]), Some(RanWith::ASignIn));
        assert_eq!(of(&[&login, &key]), Some(RanWith::AKey));
        assert_eq!(of(&[&said, &none]), None);
        let long = "x".repeat(usize::try_from(LOOK_BACK_BYTES).unwrap());
        assert_eq!(of(&[&login, &long]), None);
    }
}
