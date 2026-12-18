//! What a note's page and cards show beside its row: its outline, its length and its opening words.
//! Read from the file when asked, so the folder holds no body.

use std::collections::HashMap;

use answer_format::whitespace::{collapse_whitespace, is_whitespace, trim};
use icu_properties::CodePointMapData;
use icu_properties::props::{GeneralCategory, GeneralCategoryGroup};
use serde::Serialize;
use vault_document::nfc;

use super::note_text::NoteReader;

/// One heading of a note and the anchor its page gives it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
pub struct NoteHeading {
    /// 1 to 6.
    pub depth: u8,
    pub text: String,
    /// The same id the viewer gives the heading (`src/shared/lib/vault-document/heading-anchor.ts`).
    pub slug: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct NoteDetails {
    pub headings: Vec<NoteHeading>,
    /// The body's first words as plain text, cut at a word.
    pub excerpt: String,
    pub word_count: u32,
}

/// `None` for a note that cannot be read.
pub(super) fn note_details(slug: &str, reader: &NoteReader) -> Option<NoteDetails> {
    Some(details_of(&reader.document(&format!("{slug}.md"))?.body()))
}

/// O(body).
pub(crate) fn details_of(body: &str) -> NoteDetails {
    let words = body.split(is_whitespace).filter(|word| !word.is_empty());
    NoteDetails {
        headings: headings(body),
        excerpt: open_folder::excerpt(body),
        word_count: u32::try_from(words.count()).unwrap_or(u32::MAX),
    }
}

/// Every heading outside fenced code: a `# comment` in a snippet is none.
fn headings(body: &str) -> Vec<NoteHeading> {
    let mut anchors = Anchors::default();
    let mut in_code = false;
    let mut found = Vec::new();
    for line in body.split('\n') {
        if line.starts_with("```") {
            in_code = !in_code;
        } else if !in_code && let Some((depth, text)) = heading(line) {
            found.push(NoteHeading {
                depth,
                text: text.to_string(),
                slug: anchors.of(text),
            });
        }
    }
    found
}

fn heading(line: &str) -> Option<(u8, &str)> {
    let after = line.trim_start_matches('#');
    let depth = u8::try_from(line.len() - after.len()).ok()?;
    let text = trim(after);
    ((1..=6).contains(&depth) && after.starts_with(is_whitespace) && !text.is_empty())
        .then_some((depth, text))
}

/// One note's anchors, unique by GitHub's rule: a repeat gets `-1`, `-2` and so on, past an id an
/// earlier heading already holds.
#[derive(Default)]
struct Anchors {
    /// Each id given, with the number its last repeat got.
    given: HashMap<String, u32>,
}

impl Anchors {
    fn of(&mut self, heading: &str) -> String {
        let base = anchor(heading);
        let mut id = base.clone();
        while self.given.contains_key(&id) {
            let repeat = self.given.entry(base.clone()).or_default();
            *repeat += 1;
            id = format!("{base}-{repeat}");
        }
        self.given.insert(id.clone(), 0);
        id
    }
}

/// The text's letters and numbers of every script in lower case, `_` and `-` kept, each run of
/// whitespace as one `-`.
fn anchor(heading: &str) -> String {
    let text = link_texts(&heading.replace('`', ""))
        .replace("**", "")
        .replace("__", "")
        .replace('*', "");
    let text = nfc(&text).to_lowercase();
    let categories = CodePointMapData::<GeneralCategory>::new();
    let is_letter = |character| {
        let category = categories.get(character);
        GeneralCategoryGroup::Letter.contains(category)
            || GeneralCategoryGroup::Mark.contains(category)
            || GeneralCategoryGroup::Number.contains(category)
    };
    let kept: String = text
        .chars()
        .filter(|&character| {
            is_letter(character) || matches!(character, '_' | '-') || is_whitespace(character)
        })
        .collect();
    collapse_whitespace(&kept).replace(' ', "-")
}

/// `[text](address)` and `![text](address)` as their text.
fn link_texts(heading: &str) -> String {
    let mut kept = String::with_capacity(heading.len());
    let mut rest = heading;
    while let Some((before, opened)) = rest.split_once('[') {
        let link = opened
            .split_once(']')
            .and_then(|(text, after)| Some((text, after.strip_prefix('(')?.split_once(')')?.1)));
        match link {
            Some((text, after)) => {
                kept.push_str(before.strip_suffix('!').unwrap_or(before));
                kept.push_str(text);
                rest = after;
            }
            None => {
                kept.push_str(before);
                kept.push('[');
                rest = opened;
            }
        }
    }
    kept.push_str(rest);
    kept
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_body_gives_its_outline_its_words_and_its_length() {
        let details = details_of(
            "# 결제 흐름\n\nTakes **money** once.\n\n```sh\n# no heading\n```\n\n## `pay` [now](a.md)!\n\n## Pay now\n",
        );
        let outline: Vec<(u8, &str, &str)> = details
            .headings
            .iter()
            .map(|heading| (heading.depth, &*heading.text, &*heading.slug))
            .collect();
        assert_eq!(
            outline,
            [
                (1, "결제 흐름", "결제-흐름"),
                (2, "`pay` [now](a.md)!", "pay-now"),
                (2, "Pay now", "pay-now-1"),
            ]
        );
        assert_eq!(details.excerpt, "Takes money once.");
        assert_eq!(details.word_count, 17);
    }
}
