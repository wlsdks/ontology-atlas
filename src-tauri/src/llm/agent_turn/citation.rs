//! Which `[[slug]]` citations an answer keeps: only slugs read this turn count, a unique last
//! segment resolves to its slug, and the model's inline bold and code marks are dropped outside
//! code fences, since the panel does not render them. One pass over the text, linear in its length.

use super::js_text::{split_blank_line_runs, trim, trim_start};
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
    let stripped = strip_inline_markup(text);
    for block in split_blank_line_runs(&stripped) {
        let trimmed = trim(block);
        if trimmed.is_empty() {
            continue;
        }
        let mut citations: Vec<String> = Vec::new();
        for raw in wiki_links(trimmed).into_iter().map(trim) {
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

/// Drops `**bold**` and `` `code` `` marks on lines outside a ``` fence.
fn strip_inline_markup(text: &str) -> String {
    let mut in_fence = false;
    let lines: Vec<String> = text
        .split('\n')
        .map(|line| {
            if trim_start(line).starts_with("```") {
                in_fence = !in_fence;
                return line.to_string();
            }
            if in_fence {
                return line.to_string();
            }
            unwrap_marks(&unwrap_marks(line, "**", '*'), "`", '`')
        })
        .collect();
    lines.join("\n")
}

/// Replaces each `<mark>inner<mark>` with `inner`, where `inner` is one or more characters that
/// are neither `stop` nor a line break, scanning left to right as a global regex replace does.
fn unwrap_marks(line: &str, mark: &str, stop: char) -> String {
    let mut out = String::with_capacity(line.len());
    let mut at = 0;
    while at < line.len() {
        let rest = line.get(at..).unwrap_or_default();
        if let Some(inner) = rest.strip_prefix(mark) {
            let length = inner.find([stop, '\n']).unwrap_or(inner.len());
            if length > 0
                && inner
                    .get(length..)
                    .is_some_and(|after| after.starts_with(mark))
            {
                out.push_str(inner.get(..length).unwrap_or_default());
                at += mark.len() * 2 + length;
                continue;
            }
        }
        let Some(character) = rest.chars().next() else {
            break;
        };
        out.push(character);
        at += character.len_utf8();
    }
    out
}
