//! What a check says of each document it read: the text the reader program gave, the names a person
//! knows it by, the sentence that defines it, and whether a person said it still holds.

use serde_json::{Map, Value, json};
use vault_document::schema::{Currentness, REVIEWED_AT_KEY, review_currentness};
use vault_document::{LoadedDocument, lead_paragraph};

use super::scope::digest;
use super::string;
use crate::rfc3339::{Timestamp, now_text};

pub(super) struct ReadDocument {
    pub row: Value,
    /// `reviewed_at` as written, where the approval still describes the document.
    reviewed_at: Option<String>,
}

impl ReadDocument {
    /// One row of the reader program, with what the document's own file adds to it.
    pub(super) fn of(row: &Value, file: Option<&LoadedDocument>) -> Result<Self, String> {
        let frontmatter = row.get("frontmatter").ok_or("reader_unavailable")?;
        let body = string(row, "body");
        let title = string(frontmatter, "title");
        let names = file.map_or_default(names_of);
        let titles: Vec<&str> = std::iter::once(title)
            .chain(names.values().filter_map(Value::as_str))
            .collect();
        let definition = lead_paragraph(body, &titles)
            .map(|paragraph| paragraph.text)
            .filter(|text| !text.is_empty());
        Ok(Self {
            row: json!({
                "uid":string(row,"uid"),"slug":string(row,"slug"),"title":title,"names":names,
                "kind":string(frontmatter,"kind"),"path":frontmatter.get("path"),
                "definition":definition,"body":body,"bodyDigest":digest(body.as_bytes()),
            }),
            reviewed_at: file.and_then(standing_review),
        })
    }

    /// Whether a person said the document still holds after the code moved at `changed_at`. A day
    /// without a time answers only for the days before it, and a time that has not come for nothing.
    pub(super) fn holds_since(&self, changed_at: &str) -> bool {
        answers(self.reviewed_at.as_deref(), changed_at, &now_text())
    }
}

/// Every `display` name, under the key it is written as.
fn names_of(document: &LoadedDocument) -> Map<String, Value> {
    document
        .frontmatter()
        .iter()
        .filter(|(key, _)| key.as_str() == "display" || key.as_str().starts_with("display_"))
        .filter_map(|(key, value)| Some((key.to_string(), json!(value.as_text()?))))
        .collect()
}

fn standing_review(document: &LoadedDocument) -> Option<String> {
    let body = document.body().ok()?;
    let frontmatter = document.frontmatter();
    (review_currentness(frontmatter, &body) == Currentness::Current).then(|| {
        frontmatter
            .text(REVIEWED_AT_KEY)
            .map(|at| at.trim().to_string())
    })?
}

fn answers(reviewed_at: Option<&str>, changed_at: &str, now: &str) -> bool {
    let Some(reviewed) = reviewed_at else {
        return false;
    };
    if let Some(at) = Timestamp::parse(reviewed) {
        return Timestamp::parse(changed_at).is_some_and(|changed| at >= changed)
            && Timestamp::parse(now).is_some_and(|now| at <= now);
    }
    let day = |text: &str| text.get(..10).map(str::to_string);
    Timestamp::parse(&format!("{reviewed}T00:00:00Z")).is_some()
        && day(changed_at).is_some_and(|changed| reviewed > changed.as_str())
        && day(now).is_some_and(|today| reviewed <= today.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_review_answers_for_the_code_as_it_was_when_it_was_given() {
        let now = "2026-12-23T10:00:00+09:00";
        let changed = "2026-12-20T18:00:00+09:00";
        for (reviewed, holds) in [
            (Some("2026-12-20T18:00:00+09:00"), true),
            (Some("2026-12-20T17:59:59+09:00"), false),
            (Some("2026-12-24T00:00:00+09:00"), false),
            (Some("2026-12-21"), true),
            (Some("2026-12-20"), false),
            (Some("2026-12-24"), false),
            (Some("yesterday"), false),
            (None, false),
        ] {
            assert_eq!(answers(reviewed, changed, now), holds, "{reviewed:?}");
        }
    }
}
