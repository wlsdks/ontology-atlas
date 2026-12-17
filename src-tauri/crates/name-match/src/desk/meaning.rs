//! The rows the passages search by meaning returned stand for.

use std::collections::HashMap;

use answer_format::whitespace;

use super::{ClaimLead, DeskQuestion, LeadItem, SourceLead, anchor_line, claim_line};
use crate::text::nfc;

/// A passage search by meaning returned: a file, a 1-based, inclusive line range in it, and its
/// cosine similarity to the question, higher nearer.
#[derive(Debug, Clone, PartialEq)]
pub struct PassageHit {
    pub path: String,
    pub line_start: f64,
    pub line_end: f64,
    pub score: f64,
}

impl PassageHit {
    fn holds(&self, line: f64) -> bool {
        line >= self.line_start && line <= self.line_end
    }
}

/// `/^l\d+$/`: a line's own anchor.
fn is_line_anchor(anchor: &str) -> bool {
    anchor.strip_prefix('l').is_some_and(|digits| {
        !digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_digit())
    })
}

/// `/^#{1,6}(?:\s|$)/`: a Markdown heading written as text.
fn is_markdown_heading(text: &str) -> bool {
    let hashes = text.bytes().take_while(|&byte| byte == b'#').count();
    (1..=6).contains(&hashes)
        && text
            .get(hashes..)
            .is_some_and(|rest| rest.chars().next().is_none_or(whitespace::is_whitespace))
}

/// The rows the passages found by meaning stand for, in the order returned, with each one's
/// similarity, and how many passages stand for no row. A passage in a file the desk does not search
/// is dropped uncounted. A passage holding a lead found by words is that lead, the best-ranked one
/// in range, so fusion merges the two. Otherwise its row is the passage's first sentence: for a
/// source the first line unit in range that is not a heading; for a wiki page the first claim in
/// range. A passage whose file was not read, or whose range holds no such sentence, is counted.
/// O(H × (C + U)) for H passages, C claims and U units of their files.
pub(super) fn meaning_leads(
    asked: &DeskQuestion<'_>,
    hits: &[PassageHit],
    claims: &[ClaimLead],
    source_hits: &[SourceLead],
) -> (Vec<(LeadItem, f64)>, usize) {
    // Finder writes decomposed names and slugs are composed: both sides are joined in NFC.
    let page_by_path: HashMap<String, usize> = asked
        .pages
        .iter()
        .enumerate()
        .map(|(at, page)| (nfc(&format!("{}.md", page.slug)), at))
        .collect();
    let listed_source: HashMap<String, &str> = asked
        .searched_sources
        .iter()
        .map(|&path| (nfc(path), path))
        .collect();
    let mut leads = Vec::new();
    let mut dropped = 0;
    for hit in hits {
        let joined = nfc(&hit.path);
        if let Some(&page_at) = page_by_path.get(&joined) {
            let Some(page) = asked.pages.get(page_at) else {
                continue;
            };
            let Some(page_claims) = page.claims else {
                dropped += 1;
                continue;
            };
            #[expect(clippy::cast_precision_loss, reason = "a line count is far below 2^53")]
            let offset = page_claims.body_offset() as f64;
            let worded = claims.iter().find(|lead| {
                asked
                    .pages
                    .get(lead.page)
                    .is_some_and(|other| other.slug == page.slug)
                    && super::claim_of(asked, lead)
                        .is_some_and(|claim| hit.holds(claim_line(claim) + offset))
            });
            let in_range = || {
                page_claims
                    .claims()
                    .iter()
                    .position(|claim| hit.holds(claim_line(claim) + offset))
                    .map(|claim| ClaimLead {
                        page: page_at,
                        claim,
                        score: 0.0,
                    })
            };
            match worded.copied().or_else(in_range) {
                Some(claim) => leads.push((LeadItem::Claim(claim), hit.score)),
                None => dropped += 1,
            }
            continue;
        }
        let Some(&path) = listed_source.get(&joined) else {
            continue;
        };
        let Some((source_at, source)) = asked
            .sources
            .iter()
            .enumerate()
            .find(|(_, source)| source.path == path)
        else {
            dropped += 1;
            continue;
        };
        let worded = source_hits.iter().find(|lead| {
            lead.source == source_at
                && super::passage_of(asked, lead)
                    .is_some_and(|passage| hit.holds(anchor_line(&passage.anchor)))
        });
        if let Some(worded) = worded {
            leads.push((LeadItem::Source(*worded), hit.score));
            continue;
        }
        let unit = source.passages.iter().position(|passage| {
            is_line_anchor(&passage.anchor)
                && hit.holds(anchor_line(&passage.anchor))
                && !passage.heading
                && !is_markdown_heading(&passage.text)
        });
        match unit {
            Some(passage) => leads.push((
                LeadItem::Source(SourceLead {
                    source: source_at,
                    passage,
                    score: 0.0,
                }),
                hit.score,
            )),
            None => dropped += 1,
        }
    }
    (leads, dropped)
}
