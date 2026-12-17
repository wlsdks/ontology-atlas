//! Which `[[slug]]` citations an answer keeps: only slugs read this turn count, a unique last
//! segment resolves to its slug, and a `[[name]]` inside code (a ``` fence or a backtick span) is
//! code, not a citation. The text keeps the model's Markdown, which the panel renders.
//! `src/features/vault-agent/model/wiki-links.ts` finds the same marks to draw them; `citations.json`
//! holds both.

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
    let mut in_fence = false;
    for block in split_blank_line_runs(text) {
        let (links, fence_after) = wiki_links_outside_code(block, in_fence);
        in_fence = fence_after;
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

/// Every `[[name]]` outside code in one paragraph, in order, and whether a fence is open after
/// it. A line starting with ``` opens or closes a fence; a run of n backticks opens a span the
/// next run of exactly n backticks on that line closes. O(length + backtick runs² per line).
pub(crate) fn wiki_links_outside_code(paragraph: &str, in_fence: bool) -> (Vec<&str>, bool) {
    let mut links = Vec::new();
    let mut fence = in_fence;
    for line in paragraph.split('\n') {
        if trim_start(line).starts_with("```") {
            fence = !fence;
        } else if !fence {
            for (from, to) in segments_outside_spans(line) {
                links.extend(wiki_links(line.get(from..to).unwrap_or_default()));
            }
        }
    }
    (links, fence)
}

fn backtick_run_at(bytes: &[u8], at: usize) -> usize {
    bytes
        .get(at..)
        .unwrap_or_default()
        .iter()
        .take_while(|byte| **byte == b'`')
        .count()
}

/// The byte ranges of one line that lie outside backtick code spans.
fn segments_outside_spans(line: &str) -> Vec<(usize, usize)> {
    let bytes = line.as_bytes();
    let mut segments = Vec::new();
    let mut segment_start = 0;
    let mut at = 0;
    while at < bytes.len() {
        if bytes.get(at) != Some(&b'`') {
            at += 1;
            continue;
        }
        let run = backtick_run_at(bytes, at);
        let mut close = at + run;
        let mut closed = None;
        while close < bytes.len() {
            if bytes.get(close) != Some(&b'`') {
                close += 1;
                continue;
            }
            let close_run = backtick_run_at(bytes, close);
            if close_run == run {
                closed = Some(close + close_run);
                break;
            }
            close += close_run;
        }
        match closed {
            Some(end) => {
                segments.push((segment_start, at));
                segment_start = end;
                at = end;
            }
            None => at += run,
        }
    }
    segments.push((segment_start, bytes.len()));
    segments
}
