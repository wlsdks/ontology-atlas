//! The Library's question desk: one list of wiki claims and source passages for a question, found
//! by its words over the claims of the pages and the units of the sources the desk read, and by
//! the passages search by meaning returned, fused into one order. Pure: the caller reads the files
//! and keeps what [`PageClaims`] and [`SourcePassage`] make of them between questions.

mod claims;
mod fusion;
mod js_log;
mod meaning;
mod reach;
mod sentence;
mod terms;

use std::cmp::Ordering;
use std::collections::HashMap;

use answer_format::collation::compare_text;

use crate::Stopped;
pub use claims::{PageClaim, PageClaims};
pub use fusion::{FusedItem, ScoredItem, fuse_scored_lists};
pub use meaning::PassageHit;
pub use reach::{AskedTerms, SourceReach, SourceTally};
use terms::{Term, searchable_words};
pub use terms::{matched_pieces, matched_term_piece, question_terms};

/// Rows each word list hands to fusion: claims, and source passages.
const WORD_LEADS: usize = 8;
/// Source passages one file may hand to the word list.
const HITS_PER_FILE: usize = 3;
/// Where the meaning list stands among the fused lists, after the word list.
const MEANING_LIST: usize = 1;
/// How much each list's evidence weighs in the fused order: a word lead scores the share of the
/// question it covers, a meaning lead its nearness among the passages returned.
const LIST_WEIGHTS: [f64; 2] = [1.0, 1.0];
/// The most files one search reads.
pub const SOURCE_FILES_MAX: usize = 200;
/// The most bytes of files one search reads, by the sizes the listing gives.
pub const SOURCE_BYTES_MAX: u64 = 20 * 1024 * 1024;
/// Passages a search checks between two looks at its cancellation.
const PASSAGES_PER_CHECK: usize = 1024;

/// One citable unit of a source, as the reader gave it, with its words made once.
#[derive(Debug, Clone)]
pub struct SourcePassage {
    anchor: String,
    text: String,
    heading: bool,
    words: String,
}

impl SourcePassage {
    pub fn new(anchor: String, text: String, heading: bool) -> Self {
        let words = searchable_words(&text);
        Self {
            anchor,
            text,
            heading,
            words,
        }
    }

    pub fn anchor(&self) -> &str {
        &self.anchor
    }

    pub fn text(&self) -> &str {
        &self.text
    }

    /// The bytes kept, for a cache that bounds what it holds.
    pub fn kept_bytes(&self) -> usize {
        self.anchor.len() + self.text.len() + self.words.len()
    }
}

/// A wiki page the desk searches: its slug, its title, and its claims once the page was read.
#[derive(Debug, Clone, Copy)]
pub struct DeskPage<'a> {
    pub slug: &'a str,
    pub title: &'a str,
    pub claims: Option<&'a PageClaims>,
}

/// A source the search read: its path in the folder, and its units.
#[derive(Debug, Clone, Copy)]
pub struct DeskSource<'a> {
    pub path: &'a str,
    pub passages: &'a [SourcePassage],
}

/// A claim found: which page, which of its claims, and its score in the list that found it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ClaimLead {
    pub page: usize,
    pub claim: usize,
    pub score: f64,
}

/// A source passage found: which file of [`DeskSource`]s, which of its units, and its score.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SourceLead {
    pub source: usize,
    pub passage: usize,
    pub score: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum LeadItem {
    Claim(ClaimLead),
    Source(SourceLead),
}

/// Which searches held a lead.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LeadReason {
    Words,
    Meaning,
    Both,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DeskLead {
    pub item: LeadItem,
    pub reason: LeadReason,
}

/// What one question found: the one list and the counts the desk's coverage line names.
#[derive(Debug, Clone, PartialEq)]
pub struct DeskSearch {
    pub leads: Vec<DeskLead>,
    pub terms: Vec<String>,
    /// Pages of the search that were read.
    pub read_pages: usize,
    /// Claims and source passages that matched a term but stayed out of the word lists.
    pub omitted_claims: usize,
    pub omitted_sources: usize,
    /// Passages search by meaning returned that stand for no row; `None` when it took no part.
    pub meaning_dropped: Option<usize>,
}

/// The question's search over what the desk read.
#[derive(Debug, Clone, Copy)]
pub struct DeskQuestion<'a> {
    pub question: &'a str,
    pub pages: &'a [DeskPage<'a>],
    /// The source paths this search planned to read.
    pub searched_sources: &'a [&'a str],
    /// The planned sources that were read and gave units, in plan order.
    pub sources: &'a [DeskSource<'a>],
    /// `None` when search by meaning did not answer.
    pub meaning: Option<&'a [PassageHit]>,
}

/// The sources one search reads, of those listed as `(path, bytes)`: in collation order of their
/// paths, at most [`SOURCE_FILES_MAX`], skipping one that would pass [`SOURCE_BYTES_MAX`].
/// Returns positions in `listed`. O(n log n).
pub fn plan_source_reads(listed: &[(&str, u64)]) -> Vec<usize> {
    let mut order: Vec<usize> = (0..listed.len()).collect();
    order.sort_by(|&a, &b| {
        let path = |at: usize| listed.get(at).map_or("", |&(path, _)| path);
        compare_text(path(a), path(b))
    });
    let mut planned = Vec::new();
    let mut bytes: u64 = 0;
    for at in order {
        if planned.len() >= SOURCE_FILES_MAX {
            break;
        }
        let Some(&(_, size)) = listed.get(at) else {
            continue;
        };
        if bytes.saturating_add(size) > SOURCE_BYTES_MAX {
            continue;
        }
        planned.push(at);
        bytes += size;
    }
    planned
}

/// The first run of ASCII digits in an anchor, as a number; 0 for none.
fn anchor_line(anchor: &str) -> f64 {
    let digits: String = anchor
        .chars()
        .skip_while(|character| !character.is_ascii_digit())
        .take_while(char::is_ascii_digit)
        .collect();
    digits.parse().unwrap_or(0.0)
}

fn by_score(a: f64, b: f64) -> Ordering {
    b.total_cmp(&a)
}

fn by_line(a: f64, b: f64) -> Ordering {
    a.total_cmp(&b)
}

/// BM25's inverse document frequency of each term's first `length` UTF-16 units among the
/// `scanned` passages, at `[term][length]`, from the matches of those that hold any term and how
/// many passages matched just so. A passage holding a longer piece holds every shorter one.
/// O(M × T + T × K).
fn term_weights<'a>(
    matches: &(impl Iterator<Item = (&'a [usize], usize)> + Clone),
    terms: &[Term],
    scanned: usize,
) -> Vec<Vec<f64>> {
    terms
        .iter()
        .enumerate()
        .map(|(index, term)| {
            let mut holding = vec![0_usize; term.length() + 1];
            for (passage, times) in matches.clone() {
                if let Some(count) = passage
                    .get(index)
                    .and_then(|&length| holding.get_mut(length))
                {
                    *count += times;
                }
            }
            for length in (0..term.length()).rev() {
                let longer = holding.get(length + 1).copied().unwrap_or(0);
                if let Some(count) = holding.get_mut(length) {
                    *count += longer;
                }
            }
            #[expect(
                clippy::cast_precision_loss,
                reason = "passage counts are far below 2^53"
            )]
            let idf = |count: usize| {
                let count = count as f64;
                js_log::js_log(1.0 + (scanned as f64 - count + 0.5) / (count + 0.5))
            };
            holding.into_iter().map(idf).collect()
        })
        .collect()
}

/// The share of the question's weight the matched pieces carry, against every term matched whole:
/// 0 to 1. O(T).
fn question_coverage(matched: &[usize], weights: &[Vec<f64>], terms: &[Term]) -> f64 {
    let weight = |index: usize, length: usize| {
        weights
            .get(index)
            .and_then(|lengths| lengths.get(length))
            .copied()
            .unwrap_or(0.0)
    };
    let whole = terms
        .iter()
        .enumerate()
        .fold(0.0, |sum, (index, term)| sum + weight(index, term.length()));
    if whole == 0.0 {
        return 0.0;
    }
    matched
        .iter()
        .enumerate()
        .fold(0.0, |sum, (index, &length)| {
            sum + if length > 0 {
                weight(index, length)
            } else {
                0.0
            }
        })
        / whole
}

/// The word lists before fusion, each best first, and what each left out.
#[derive(Debug, Clone, PartialEq)]
pub struct WordLeads {
    pub claims: Vec<ClaimLead>,
    pub hits: Vec<SourceLead>,
    pub omitted_claims: usize,
    pub omitted_sources: usize,
    pub read_pages: usize,
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The claims of the pages read and the units of the sources read that hold a term, each scored by
/// the share of the question it covers with every term weighed by its rarity among them. The best
/// [`WORD_LEADS`] claims; the best [`HITS_PER_FILE`] passages of each source, then the best
/// [`WORD_LEADS`] of those. O(P × T × L) for P passages of length L and T terms, then O(M log M).
fn word_leads(
    terms: &[Term],
    pages: &[DeskPage<'_>],
    sources: &[DeskSource<'_>],
    stop: &impl Fn() -> bool,
) -> Result<WordLeads, Stopped> {
    let mut scanned = 0_usize;
    let mut matching: Vec<Vec<usize>> = Vec::new();
    let mut tick = || {
        scanned += 1;
        if scanned.is_multiple_of(PASSAGES_PER_CHECK) && stop() {
            return Err(Stopped);
        }
        Ok(())
    };
    let matches_of = |words: &str| -> Vec<usize> {
        terms
            .iter()
            .map(|term| term.matched_length(words))
            .collect()
    };
    let mut found_claims: Vec<(usize, usize, usize)> = Vec::new();
    let mut read_pages = 0;
    for (page_at, page) in pages.iter().enumerate() {
        let Some(claims) = page.claims else { continue };
        read_pages += 1;
        for (claim_at, claim) in claims.claims().iter().enumerate() {
            tick()?;
            let matches = matches_of(claim.words());
            if matches.iter().any(|&length| length > 0) {
                found_claims.push((page_at, claim_at, matching.len()));
                matching.push(matches);
            }
        }
    }
    let mut found_units: Vec<Vec<(usize, usize)>> = Vec::with_capacity(sources.len());
    for source in sources {
        let mut found = Vec::new();
        for (passage_at, passage) in source.passages.iter().enumerate() {
            tick()?;
            let matches = matches_of(&passage.words);
            if matches.iter().any(|&length| length > 0) {
                found.push((passage_at, matching.len()));
                matching.push(matches);
            }
        }
        found_units.push(found);
    }
    let weights = term_weights(
        &matching.iter().map(|matched| (matched.as_slice(), 1)),
        terms,
        scanned,
    );
    let score_of = |at: usize| {
        matching
            .get(at)
            .map_or(0.0, |matched| question_coverage(matched, &weights, terms))
    };
    let slug = |page: usize| pages.get(page).map_or("", |page| page.slug);
    let line = |page: usize, claim: usize| {
        pages
            .get(page)
            .and_then(|page| page.claims)
            .and_then(|claims| claims.claims().get(claim))
            .map_or(0, PageClaim::line)
    };
    let mut claims: Vec<ClaimLead> = found_claims
        .into_iter()
        .map(|(page, claim, at)| ClaimLead {
            page,
            claim,
            score: score_of(at),
        })
        .collect();
    claims.sort_by(|a, b| {
        by_score(a.score, b.score)
            .then_with(|| compare_text(slug(a.page), slug(b.page)))
            .then_with(|| line(a.page, a.claim).cmp(&line(b.page, b.claim)))
    });
    let anchor = |lead: &SourceLead| {
        sources
            .get(lead.source)
            .and_then(|source| source.passages.get(lead.passage))
            .map_or("", |passage| passage.anchor.as_str())
    };
    let path = |lead: &SourceLead| sources.get(lead.source).map_or("", |source| source.path);
    let mut hits: Vec<SourceLead> = Vec::new();
    let mut omitted_per_file = 0;
    for (source, found) in found_units.into_iter().enumerate() {
        let mut scored: Vec<SourceLead> = found
            .into_iter()
            .map(|(passage, at)| SourceLead {
                source,
                passage,
                score: score_of(at),
            })
            .collect();
        scored.sort_by(|a, b| {
            by_score(a.score, b.score)
                .then_with(|| by_line(anchor_line(anchor(a)), anchor_line(anchor(b))))
                .then_with(|| compare_text(anchor(a), anchor(b)))
        });
        omitted_per_file += scored.len().saturating_sub(HITS_PER_FILE);
        hits.extend(scored.into_iter().take(HITS_PER_FILE));
    }
    hits.sort_by(|a, b| {
        by_score(a.score, b.score)
            .then_with(|| compare_text(path(a), path(b)))
            .then_with(|| by_line(anchor_line(anchor(a)), anchor_line(anchor(b))))
            .then_with(|| compare_text(anchor(a), anchor(b)))
    });
    let omitted_claims = claims.len().saturating_sub(WORD_LEADS);
    let omitted_sources = omitted_per_file + hits.len().saturating_sub(WORD_LEADS);
    claims.truncate(WORD_LEADS);
    hits.truncate(WORD_LEADS);
    Ok(WordLeads {
        claims,
        hits,
        omitted_claims,
        omitted_sources,
        read_pages,
    })
}

/// The desk's search after its reads, as the person sees it: the word lists, the passages search
/// by meaning returned resolved into rows, all of it fused into one list. Stops with [`Stopped`]
/// once `stop` says so, every [`PASSAGES_PER_CHECK`] passages.
pub fn search_desk(
    asked: &DeskQuestion<'_>,
    stop: impl Fn() -> bool,
) -> Result<DeskSearch, Stopped> {
    let terms = question_terms(asked.question);
    let searched: Vec<Term> = terms.iter().map(|term| Term::new(term)).collect();
    let words = word_leads(&searched, asked.pages, asked.sources, &stop)?;
    if stop() {
        return Err(Stopped);
    }
    let by_meaning = asked
        .meaning
        .map(|hits| meaning::meaning_leads(asked, hits, &words.claims, &words.hits));
    let (meaning_leads, meaning_dropped) = by_meaning
        .map_or((Vec::new(), None), |(leads, dropped)| {
            (leads, Some(dropped))
        });
    let leads = fuse_desk_leads(asked, &words.claims, &words.hits, &meaning_leads);
    Ok(DeskSearch {
        leads,
        terms,
        read_pages: words.read_pages,
        omitted_claims: words.omitted_claims,
        omitted_sources: words.omitted_sources,
        meaning_dropped,
    })
}

/// [`search_desk`]'s three steps, each callable alone, so every call the TypeScript desk's tests
/// made of one replays through it.
pub mod steps {
    use super::{
        ClaimLead, DeskLead, DeskPage, DeskQuestion, DeskSource, LeadItem, PassageHit, SourceLead,
        Stopped, Term, WordLeads,
    };

    /// The word lists for `terms` over the pages read and the sources' units.
    pub fn word_leads(
        terms: &[String],
        pages: &[DeskPage<'_>],
        sources: &[DeskSource<'_>],
    ) -> Result<WordLeads, Stopped> {
        let terms: Vec<Term> = terms.iter().map(|term| Term::new(term)).collect();
        super::word_leads(&terms, pages, sources, &|| false)
    }

    /// The rows the passages search by meaning returned stand for, and how many stand for none.
    pub fn meaning_leads(
        asked: &DeskQuestion<'_>,
        hits: &[PassageHit],
        claims: &[ClaimLead],
        source_hits: &[SourceLead],
    ) -> (Vec<(LeadItem, f64)>, usize) {
        super::meaning::meaning_leads(asked, hits, claims, source_hits)
    }

    /// The word lists and the meaning list in one list, best first.
    pub fn fuse_desk_leads(
        asked: &DeskQuestion<'_>,
        claims: &[ClaimLead],
        hits: &[SourceLead],
        meaning: &[(LeadItem, f64)],
    ) -> Vec<DeskLead> {
        super::fuse_desk_leads(asked, claims, hits, meaning)
    }
}

/// A lead's key, which fusion matches it by across lists.
fn lead_key(asked: &DeskQuestion<'_>, item: &LeadItem) -> String {
    match item {
        LeadItem::Claim(claim) => {
            let page = asked.pages.get(claim.page);
            let line = page
                .and_then(|page| page.claims)
                .and_then(|claims| claims.claims().get(claim.claim))
                .map_or(0, PageClaim::line);
            format!("claim:{}:{line}", page.map_or("", |page| page.slug))
        }
        LeadItem::Source(hit) => {
            let source = asked.sources.get(hit.source);
            let anchor = source
                .and_then(|source| source.passages.get(hit.passage))
                .map_or("", SourcePassage::anchor);
            format!(
                "source:{}#{anchor}",
                source.map_or("", |source| source.path)
            )
        }
    }
}

fn claim_of<'a>(asked: &'a DeskQuestion<'_>, lead: &ClaimLead) -> Option<&'a PageClaim> {
    asked
        .pages
        .get(lead.page)
        .and_then(|page| page.claims)
        .and_then(|claims| claims.claims().get(lead.claim))
}

fn passage_of<'a>(asked: &'a DeskQuestion<'_>, lead: &SourceLead) -> Option<&'a SourcePassage> {
    asked
        .sources
        .get(lead.source)
        .and_then(|source| source.passages.get(lead.passage))
}

/// Where a lead sits: its page's slug and the claim's line, or its file and the anchor's line.
fn lead_place<'a>(asked: &'a DeskQuestion<'_>, item: &LeadItem) -> (&'a str, f64) {
    match item {
        LeadItem::Claim(claim) => (
            asked.pages.get(claim.page).map_or("", |page| page.slug),
            claim_of(asked, claim).map_or(0.0, claim_line),
        ),
        LeadItem::Source(hit) => (
            asked
                .sources
                .get(hit.source)
                .map_or("", |source| source.path),
            passage_of(asked, hit).map_or(0.0, |passage| anchor_line(&passage.anchor)),
        ),
    }
}

#[expect(
    clippy::cast_precision_loss,
    reason = "a line number is far below 2^53"
)]
fn claim_line(claim: &PageClaim) -> f64 {
    claim.line() as f64
}

/// Where each meaning lead stands among those returned, 0 for the farthest and 1 for the nearest;
/// all 1 when they are equally near. O(N).
fn meaning_nearness(similarities: &[f64]) -> Vec<f64> {
    let nearest = similarities
        .iter()
        .copied()
        .fold(f64::NEG_INFINITY, f64::max);
    let farthest = similarities.iter().copied().fold(f64::INFINITY, f64::min);
    similarities
        .iter()
        .map(|&similarity| {
            if nearest > farthest {
                (similarity - farthest) / (nearest - farthest)
            } else {
                1.0
            }
        })
        .collect()
}

/// Wiki claims and source passages in one list, best first, by score fusion: a word lead brings
/// the share of the question it covers, a meaning lead its nearness among those returned. Ties go
/// to claim, path and line. A passage at the place a listed claim cites that says the same
/// sentence folds into the claim, which keeps the better of each score. O(N log N) for N leads.
fn fuse_desk_leads(
    asked: &DeskQuestion<'_>,
    claims: &[ClaimLead],
    hits: &[SourceLead],
    meaning: &[(LeadItem, f64)],
) -> Vec<DeskLead> {
    let words: Vec<ScoredItem<LeadItem>> = claims
        .iter()
        .map(|claim| ScoredItem {
            item: LeadItem::Claim(*claim),
            score: claim.score,
        })
        .chain(hits.iter().map(|hit| ScoredItem {
            item: LeadItem::Source(*hit),
            score: hit.score,
        }))
        .collect();
    let similarities: Vec<f64> = meaning.iter().map(|&(_, similarity)| similarity).collect();
    let nearness = meaning_nearness(&similarities);
    let meaning_list: Vec<ScoredItem<LeadItem>> = meaning
        .iter()
        .zip(nearness)
        .map(|(&(item, _), score)| ScoredItem { item, score })
        .collect();
    let mut cited_by: HashMap<String, Vec<String>> = HashMap::new();
    let meaning_claims = meaning.iter().filter_map(|(item, _)| match item {
        LeadItem::Claim(claim) => Some(claim),
        LeadItem::Source(_) => None,
    });
    for lead in claims.iter().chain(meaning_claims) {
        let Some(claim) = claim_of(asked, lead) else {
            continue;
        };
        let sentence = sentence::comparable_sentence(claim.text());
        let key = lead_key(asked, &LeadItem::Claim(*lead));
        for (path, anchor) in claim.citations() {
            let hosts = cited_by
                .entry(format!("source:{path}#{anchor}\n{sentence}"))
                .or_default();
            if !hosts.contains(&key) {
                hosts.push(key.clone());
            }
        }
    }
    let fused = fuse_scored_lists(
        vec![words, meaning_list],
        &LIST_WEIGHTS,
        |item| lead_key(asked, item),
        |a, b| {
            let claim = |item: &LeadItem| matches!(item, LeadItem::Claim(_));
            if claim(a) != claim(b) {
                return if claim(a) {
                    Ordering::Less
                } else {
                    Ordering::Greater
                };
            }
            let (path_a, line_a) = lead_place(asked, a);
            let (path_b, line_b) = lead_place(asked, b);
            compare_text(path_a, path_b).then_with(|| by_line(line_a, line_b))
        },
        |item| match item {
            LeadItem::Source(hit) => passage_of(asked, hit)
                .and_then(|passage| {
                    let place = format!(
                        "{}\n{}",
                        lead_key(asked, item),
                        sentence::comparable_sentence(&passage.text)
                    );
                    cited_by.get(&place).cloned()
                })
                .unwrap_or_default(),
            LeadItem::Claim(_) => Vec::new(),
        },
    );
    fused
        .into_iter()
        .map(|FusedItem { item, lists }| {
            let by_meaning = lists.contains(&MEANING_LIST);
            let reason = if !by_meaning {
                LeadReason::Words
            } else if lists.len() == 1 {
                LeadReason::Meaning
            } else {
                LeadReason::Both
            };
            DeskLead { item, reason }
        })
        .collect()
}

#[cfg(test)]
mod tests;
