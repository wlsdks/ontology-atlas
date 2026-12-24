//! The claims of one wiki page, read once per version of its file and kept for every question.

use answer_format::whitespace;
use vault_document::Document;
use vault_document::frontmatter::Scalar;

use super::terms::{citations, searchable_words};
use crate::text::nfc;

/// A list item under Facts or Decisions that is not a question.
#[derive(Debug, Clone)]
pub struct PageClaim {
    text: String,
    /// 1-based line in the page body.
    line: usize,
    /// The claim's words as a question matches them (`searchable_words`), made once.
    words: String,
}

impl PageClaim {
    fn new(text: &str, line: usize) -> Self {
        Self {
            text: text.to_string(),
            line,
            words: searchable_words(text),
        }
    }

    pub fn text(&self) -> &str {
        &self.text
    }

    pub fn line(&self) -> usize {
        self.line
    }

    pub(super) fn words(&self) -> &str {
        &self.words
    }

    /// The sources the claim cites, as `(path, anchor)`, in order, each path composed (NFC) as the
    /// folder lists the file.
    pub fn citations(&self) -> Vec<(String, &str)> {
        citations(&self.text)
    }
}

/// What the desk keeps of one page: its claims in page order, the hashes it records of its
/// sources, and the lines above its body, so a claim's line in the file is `line + body_offset`.
#[derive(Debug, Clone, Default)]
pub struct PageClaims {
    body_offset: usize,
    recorded_hashes: Vec<(String, String)>,
    claims: Vec<PageClaim>,
}

impl PageClaims {
    /// Reads a page's text: list items under a `## Facts` or `## Decisions` heading, a question
    /// left out, and the text values of its `source_hash` map. O(page bytes).
    pub fn of_page(text: &str) -> Self {
        let document = Document::from_text(text);
        let body = document.body();
        let above = document
            .raw()
            .get(..document.body_range().start)
            .unwrap_or_default();
        // A CRLF counts one line, as in the body; a byte-order mark is no line.
        let body_offset = above.matches('\n').count();
        let mut claims = Vec::new();
        let mut section = String::new();
        for (index, line) in body.split('\n').enumerate() {
            let line = line.strip_suffix('\r').unwrap_or(line);
            let trimmed = whitespace::trim(line);
            if let Some(heading) = trimmed.strip_prefix("## ") {
                section = heading.to_lowercase();
            }
            if section != "facts" && section != "decisions" {
                continue;
            }
            let Some(item) = trimmed
                .strip_prefix("- ")
                .or_else(|| trimmed.strip_prefix("* "))
            else {
                continue;
            };
            let claim = whitespace::trim(item);
            if !claim.ends_with('?') {
                claims.push(PageClaim::new(claim, index + 1));
            }
        }
        let recorded_hashes = document
            .frontmatter()
            .get("source_hash")
            .and_then(|value| value.as_map())
            .map_or_default(|members| {
                members
                    .iter()
                    .filter_map(|(path, hash)| match hash {
                        Scalar::Text(hash) => Some((nfc(path), hash.clone())),
                        Scalar::Number(_) | Scalar::Bool(_) => None,
                    })
                    .collect()
            });
        Self {
            body_offset,
            recorded_hashes,
            claims,
        }
    }

    /// Claims a caller already holds, as `(text, line)` in page order.
    pub fn from_parts(
        body_offset: usize,
        recorded_hashes: Vec<(String, String)>,
        claims: impl IntoIterator<Item = (String, usize)>,
    ) -> Self {
        Self {
            body_offset,
            recorded_hashes,
            claims: claims
                .into_iter()
                .map(|(text, line)| PageClaim::new(&text, line))
                .collect(),
        }
    }

    pub fn body_offset(&self) -> usize {
        self.body_offset
    }

    /// `source_hash` in the page's order, each path composed (NFC).
    pub fn recorded_hashes(&self) -> &[(String, String)] {
        &self.recorded_hashes
    }

    pub fn claims(&self) -> &[PageClaim] {
        &self.claims
    }

    /// The bytes kept, for a cache that bounds what it holds.
    pub fn kept_bytes(&self) -> usize {
        self.recorded_hashes
            .iter()
            .map(|(path, hash)| path.len() + hash.len())
            .sum::<usize>()
            + self
                .claims
                .iter()
                .map(|claim| claim.text.len() + claim.words.len())
                .sum::<usize>()
    }
}
