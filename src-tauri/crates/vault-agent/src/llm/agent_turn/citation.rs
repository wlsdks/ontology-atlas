//! Which `[[slug]]` citations an answer keeps: only slugs read this turn count, a unique last
//! segment resolves to its slug, and a `[[name]]` inside code (a ``` fence or a backtick span) is
//! code, not a citation. The text keeps the model's Markdown, which the panel renders.
//! `src/features/vault-agent/model/wiki-links.ts` finds the same marks to draw them; `citations.json`
//! holds both.

use answer_format::code_fence::{CodeFences, FencedLine, outside_code_spans};

use super::js_text::{split_blank_line_runs, trim};
use super::protocol::{CitedParagraph, Grounding};

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct CitationResult {
    pub paragraphs: Vec<CitedParagraph>,
    pub grounding: Grounding,
    pub dropped_citations: Vec<String>,
}

/// Every `[[name]]` whose name holds no bracket, in order.
pub(crate) fn wiki_links(text: &str) -> Vec<&str> {
    let mut found = Vec::new();
    let mut from = 0;
    while let Some(offset) = text.get(from..).and_then(|rest| rest.find("[[")) {
        let start = from + offset;
        let inner_start = start + 2;
        let inner = text.get(inner_start..).unwrap_or_default();
        let length = inner.find(['[', ']']).unwrap_or(inner.len());
        if length > 0
            && inner
                .get(length..)
                .is_some_and(|rest| rest.starts_with("]]"))
        {
            found.push(inner.get(..length).unwrap_or_default());
            from = inner_start + length + 2;
        } else {
            from = start + 1;
        }
    }
    found
}

pub(crate) fn extract_citations(text: &str, read_slugs: &[String]) -> CitationResult {
    let mut allowed: Vec<&str> = Vec::new();
    for slug in read_slugs.iter().map(|slug| trim(slug)) {
        if !slug.is_empty() && !allowed.contains(&slug) {
            allowed.push(slug);
        }
    }
    let mut tails: Vec<(&str, &str)> = Vec::new();
    for slug in &allowed {
        if let Some(index) = slug.rfind('/') {
            let tail = slug.get(index + 1..).unwrap_or_default();
            match tails.iter_mut().find(|(name, _)| *name == tail) {
                Some(entry) => entry.1 = slug,
                None => tails.push((tail, slug)),
            }
        }
    }

    let mut dropped: Vec<String> = Vec::new();
    let mut paragraphs = Vec::new();
    let mut fences = CodeFences::default();
    for block in split_blank_line_runs(text) {
        let links = wiki_links_outside_code(block, &mut fences);
        let trimmed = trim(block);
        if trimmed.is_empty() {
            continue;
        }
        let mut citations: Vec<String> = Vec::new();
        for raw in links.into_iter().map(trim) {
            let resolved = if allowed.contains(&raw) {
                Some(raw)
            } else {
                tails
                    .iter()
                    .find(|(name, _)| *name == raw)
                    .map(|(_, slug)| *slug)
            };
            match resolved {
                Some(slug) => {
                    if !citations.iter().any(|kept| kept == slug) {
                        citations.push(slug.to_string());
                    }
                }
                None => {
                    if !dropped.iter().any(|kept| kept == raw) {
                        dropped.push(raw.to_string());
                    }
                }
            }
        }
        paragraphs.push(CitedParagraph {
            text: trimmed.to_string(),
            citations,
        });
    }

    let total: usize = paragraphs
        .iter()
        .map(|paragraph| paragraph.citations.len())
        .sum();
    let grounding = if total > 0 {
        Grounding::Grounded
    } else if !allowed.is_empty() {
        Grounding::Uncited
    } else {
        Grounding::Unread
    };
    CitationResult {
        paragraphs,
        grounding,
        dropped_citations: dropped,
    }
}

/// Every `[[name]]` outside code in one paragraph, in order; `fences` has read what stands above it.
/// A run of n backticks opens a span the
/// next run of exactly n backticks on that line closes. O(length + backtick runs² per line).
pub(crate) fn wiki_links_outside_code<'a>(
    paragraph: &'a str,
    fences: &mut CodeFences,
) -> Vec<&'a str> {
    let mut links = Vec::new();
    for line in paragraph.split('\n') {
        if fences.read(line) == FencedLine::Outside {
            for text in outside_code_spans(line) {
                links.extend(wiki_links(line.get(text).unwrap_or_default()));
            }
        }
    }
    links
}
