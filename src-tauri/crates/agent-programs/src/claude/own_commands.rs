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
    let names = listing.names.iter().filter(|name| can_be_typed(name));
    names
        .take(AT_MOST)
        .map(|name| OwnCommand {
            name: name.clone(),
            what: what_of(name, &listing.content),
        })
        .collect()
}

fn can_be_typed(name: &str) -> bool {
    let is_short = !name.is_empty() && name.chars().count() <= LONGEST_NAME;
    is_short && !name.contains(|char: char| char.is_whitespace() || char.is_control())
}

fn what_of(name: &str, content: &str) -> String {
    let opens = format!("- {name}: ");
    let mut lines = content.lines();
    let what = lines.find_map(|line| line.strip_prefix(&opens));
    let shown = what.unwrap_or_default().chars();
    shown
        .filter(|char| !char.is_control())
        .take(LONGEST_WORDS)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn listing(names: &[&str], content: &str) -> String {
        let attachment = serde_json::json!({ "type": "skill_listing", "names": names, "content": content });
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
    fn a_name_nobody_can_type_and_a_record_without_a_listing_tell_nothing() {
        let record = listing(&["two words", "", "line\nbreak"], "");
        assert_eq!(told(record.as_bytes()), []);
        assert_eq!(told(b"{\"type\":\"user\"}\nnot json"), []);
    }
}
