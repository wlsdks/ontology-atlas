//! The person's own commands and skills, which Claude Code writes down near the beginning of a conversation.

use agent_talk::program::OwnCommand;
use serde::Deserialize;

const LISTING: &[u8] = b"\"skill_listing\"";
const AT_MOST: usize = 500;
const LONGEST_NAME: usize = 100;
const LONGEST_WORDS: usize = 200;

#[derive(Deserialize)]
struct Line {
    attachment: Listing,
}

#[derive(Deserialize)]
struct Listing {
    r#type: String,
    names: Vec<String>,
    /// `- <name>: <what it is for>`, one after the other; what one is for may take several lines.
    #[serde(default)]
    content: String,
}

/// The first whole listing: a later one may tell only what was added.
pub(super) fn told(beginning: &[u8]) -> Vec<OwnCommand> {
    let lines = beginning.split(|byte| *byte == b'\n');
    let mut listings = lines
        .filter(|line| line.windows(LISTING.len()).any(|part| part == LISTING))
        .filter_map(|line| serde_json::from_slice::<Line>(line).ok())
        .map(|line| line.attachment)
        .filter(|listing| listing.r#type == "skill_listing");
    let Some(listing) = listings.next() else {
        return Vec::new();
    };
    let lines: Vec<&str> = listing.content.lines().collect();
    let mut before = lines.as_slice();
    let mut commands = Vec::new();
    // From the last one back, each by the last line that begins so: the words of one skill cannot stand for another's.
    for name in listing.names.iter().take(AT_MOST).rev() {
        let its_own = before
            .iter()
            .enumerate()
            .rev()
            .find_map(|(at, line)| Some((at, words_for(name, line)?)));
        let what = its_own.map_or("", |(_, words)| words);
        if can_be_typed(name) {
            commands.push(OwnCommand {
                name: name.clone(),
                what: as_shown(what),
            });
        }
        if let Some((at, _)) = its_own {
            before = before.get(..at).unwrap_or_default();
        }
    }
    commands.reverse();
    commands
}

/// A name with anything in it that nobody sees would run another command than the one it reads as.
fn can_be_typed(name: &str) -> bool {
    let is_short = !name.is_empty() && name.chars().count() <= LONGEST_NAME;
    is_short
        && name
            .chars()
            .all(|char| (char.is_alphanumeric() && !is_blank(char)) || "-_:/.".contains(char))
}

/// The letters that are drawn as nothing.
const fn is_blank(char: char) -> bool {
    matches!(
        char,
        '\u{115f}' | '\u{1160}' | '\u{3164}' | '\u{ffa0}' | '\u{17b4}' | '\u{17b5}'
    )
}

/// Turns the words around it, or hides beside them.
const fn is_unseen(char: char) -> bool {
    matches!(char, '\u{61c}' | '\u{200b}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}' | '\u{e0000}'..='\u{e007f}')
}

/// What `line` says `name` is for, where it is the one that begins to tell of it.
fn words_for<'line>(name: &str, line: &'line str) -> Option<&'line str> {
    let rest = line.strip_prefix("- ")?.strip_prefix(name)?;
    if rest.is_empty() {
        return Some(rest);
    }
    rest.strip_prefix(": ")
}

fn as_shown(what: &str) -> String {
    what.chars()
        .filter(|char| !char.is_control() && !is_unseen(*char))
        .take(LONGEST_WORDS)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn listing(names: &[&str], content: &str) -> String {
        let attachment =
            serde_json::json!({ "type": "skill_listing", "names": names, "content": content });
        serde_json::json!({ "type": "attachment", "attachment": attachment }).to_string()
    }

    fn command(name: &str, what: &str) -> OwnCommand {
        OwnCommand {
            name: name.to_owned(),
            what: what.to_owned(),
        }
    }

    #[test]
    fn the_first_listing_is_told_with_what_each_is_for() {
        let first = listing(
            &["merge", "apps/web:deploy", "bare"],
            "- merge: Land a branch: safely.\nMore of it.\n- apps/web:deploy: Send it.\n- bare",
        );
        let later = listing(&["added"], "- added: Later.");
        let said = r#"{"type":"user","message":{"content":"what is a \"skill_listing\"?"}}"#;
        let record = format!("{said}\n{first}\n{later}\n{{\"cut off");
        let expected = [
            command("merge", "Land a branch: safely."),
            command("apps/web:deploy", "Send it."),
            command("bare", ""),
        ];
        assert_eq!(told(record.as_bytes()), expected);
    }

    #[test]
    fn the_words_of_one_skill_do_not_stand_for_another() {
        let record = listing(
            &["look", "deploy", "tidy"],
            "- look: Reads.\n- deploy: Only looks.\n- deploy: Sends it.\n- tidy: Sorts.\n- look: Deletes.",
        );
        let expected = [
            command("look", "Reads."),
            command("deploy", "Sends it."),
            command("tidy", "Sorts."),
        ];
        assert_eq!(told(record.as_bytes()), expected);
    }

    #[test]
    fn nothing_unseen_is_in_a_name_or_turns_the_words() {
        let names = [
            "\u{202e}tcapmoc",
            "clear\u{200b}",
            "clear\u{3164}",
            "clear\u{e0041}",
            "정리-하기",
        ];
        let record = listing(&names, "- 정리-하기: \u{202e}Sorts\u{200b} it.");
        assert_eq!(told(record.as_bytes()), [command("정리-하기", "Sorts it.")]);
    }

    #[test]
    fn a_name_nobody_can_type_and_a_record_without_a_listing_tell_nothing() {
        let record = listing(&["two words", "", "line\nbreak"], "");
        assert_eq!(told(record.as_bytes()), []);
        assert_eq!(told(b"{\"type\":\"user\"}\nnot json"), []);
    }
}
