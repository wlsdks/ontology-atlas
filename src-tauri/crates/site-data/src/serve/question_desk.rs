//! `open_vault_question_desk` for `serve`: the Library's question desk over a held snapshot, with the
//! pages and sources the app would read carried in the line, as every other text here is:
//!
//! ```text
//! {"command":"open_vault_question_desk","snapshot":1,"request":…,"files":{"wiki/a.md":{"mtimeMs":1,"bytes":"…"}}}
//! ```
//!
//! A page or source with no entry in `files` cannot be read. The request's folder is never read and
//! nothing is kept between lines: every line reads what it carries.

use std::collections::BTreeMap;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use name_match::desk::{
    DeskPage, DeskQuestion, DeskSource, LeadItem, LeadReason, PageClaims, PassageHit,
    SourcePassage, matched_pieces, plan_source_reads, search_desk,
};
use raw_source_text::{SourceFile, UnitKind, read_whole_source, reply_for};
use serde::{Deserialize, Serialize};

use crate::name_search::{HeldSnapshots, Stamp};

const SEARCH_MALFORMED: &str = "search-malformed";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SentDeskFile {
    mtime_ms: f64,
    bytes: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct ListedSource {
    path: String,
    bytes: f64,
    mtime: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MeaningPassage {
    path: String,
    line_start: f64,
    line_end: f64,
    score: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct QuestionDeskRequest {
    stamp: Stamp,
    pages: String,
    #[serde(default)]
    read: Option<String>,
    sources: Vec<ListedSource>,
    #[serde(default)]
    question: Option<String>,
    #[serde(default)]
    meaning: Option<Vec<MeaningPassage>>,
}

#[derive(Debug, Serialize)]
struct Citation<'a> {
    path: &'a str,
    anchor: &'a str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Claim<'a> {
    page_slug: &'a str,
    page_title: &'a str,
    text: &'a str,
    citations: Vec<Citation<'a>>,
    line: usize,
    score: f64,
    recorded_hashes: BTreeMap<&'a str, &'a str>,
}

#[derive(Debug, Serialize)]
struct SourceHit<'a> {
    path: &'a str,
    anchor: &'a str,
    text: &'a str,
    score: f64,
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
enum Lead<'a> {
    Claim {
        key: String,
        claim: Claim<'a>,
        reason: &'static str,
        pieces: Vec<String>,
    },
    Source {
        key: String,
        hit: SourceHit<'a>,
        reason: &'static str,
        pieces: Vec<String>,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Found<'a> {
    leads: Vec<Lead<'a>>,
    terms: Vec<String>,
    read_pages: usize,
    omitted_claims: usize,
    omitted_sources: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    meaning_dropped: Option<usize>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct QuestionDeskReply {
    stamp: Stamp,
    planned_sources: usize,
    unreadable_sources: usize,
    changed_sources: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    found: Option<serde_json::Value>,
}

fn bits(text: &str, documents: usize) -> Result<Vec<u8>, &'static str> {
    let bits = STANDARD.decode(text).map_err(|_| SEARCH_MALFORMED)?;
    if bits.len() == documents.div_ceil(8) {
        Ok(bits)
    } else {
        Err(SEARCH_MALFORMED)
    }
}

fn is_set(bits: &[u8], position: usize) -> bool {
    bits.get(position / 8)
        .is_some_and(|byte| byte & (1 << (position % 8)) != 0)
}

/// A source's units as the app reads them, from the bytes carried; empty for none.
fn units_of(path: &str, bytes: &[u8]) -> Vec<SourcePassage> {
    let mut units = Vec::new();
    let file = SourceFile {
        relative_path: path,
        bytes,
        byte_length: bytes.len() as u64,
        sha256: String::new(),
        mtime_ms: 0,
    };
    let read = reply_for(file, |bytes, extension| {
        units = read_whole_source(bytes, extension)?.units;
        Ok(())
    });
    if read.is_err() {
        return Vec::new();
    }
    units
        .into_iter()
        .map(|unit| SourcePassage::new(unit.anchor, unit.text, unit.kind == UnitKind::Heading))
        .collect()
}

fn reason(reason: LeadReason) -> &'static str {
    match reason {
        LeadReason::Words => "words",
        LeadReason::Meaning => "meaning",
        LeadReason::Both => "both",
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The app's question desk job over the held snapshot `snapshot`, its files carried by path.
pub(crate) fn question_desk(
    snapshots: &HeldSnapshots,
    snapshot: u32,
    request: &QuestionDeskRequest,
    files: &BTreeMap<String, SentDeskFile>,
) -> Result<QuestionDeskReply, &'static str> {
    let prepared = snapshots.held_as(snapshot)?;
    let documents = prepared.document_count();
    let pages_bits = bits(&request.pages, documents)?;
    let read_bits = request
        .read
        .as_deref()
        .map(|read| bits(read, documents))
        .transpose()?;
    let bytes_of = |path: &str| {
        files
            .get(path)
            .and_then(|file| STANDARD.decode(&file.bytes).ok())
    };
    let claims: Vec<(&str, &str, Option<PageClaims>)> = (0..documents)
        .filter(|&position| is_set(&pages_bits, position))
        .filter_map(|position| {
            let (slug, title) = prepared.document_slug_and_title(position)?;
            let read = read_bits
                .as_deref()
                .is_none_or(|read| is_set(read, position));
            let claims = read.then(|| {
                prepared
                    .document_path(position)
                    .and_then(bytes_of)
                    .map_or_else(PageClaims::default, |bytes| {
                        PageClaims::of_page(&String::from_utf8_lossy(&bytes))
                    })
            });
            Some((slug, title, claims))
        })
        .collect();
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "a listed size is a whole number of bytes"
    )]
    let listed: Vec<(&str, u64)> = request
        .sources
        .iter()
        .map(|source| (source.path.as_str(), source.bytes.max(0.0) as u64))
        .collect();
    let planned: Vec<&ListedSource> = plan_source_reads(&listed)
        .into_iter()
        .filter_map(|at| request.sources.get(at))
        .collect();
    let mut unreadable = 0;
    let mut changed = 0;
    let mut read_sources: Vec<(&str, Vec<SourcePassage>)> = Vec::new();
    for source in &planned {
        match files.get(&source.path) {
            Some(file) if file.mtime_ms != source.mtime => changed += 1,
            Some(file) => {
                let units = STANDARD
                    .decode(&file.bytes)
                    .map_or_default(|bytes| units_of(&source.path, &bytes));
                if units.is_empty() {
                    unreadable += 1;
                } else {
                    read_sources.push((&source.path, units));
                }
            }
            None => unreadable += 1,
        }
    }
    let found = match &request.question {
        None => None,
        Some(question) => {
            let pages: Vec<DeskPage<'_>> = claims
                .iter()
                .map(|(slug, title, claims)| DeskPage {
                    slug,
                    title,
                    claims: claims.as_ref(),
                })
                .collect();
            let sources: Vec<DeskSource<'_>> = read_sources
                .iter()
                .map(|(path, passages)| DeskSource { path, passages })
                .collect();
            let searched: Vec<&str> = planned.iter().map(|source| source.path.as_str()).collect();
            let meaning: Option<Vec<PassageHit>> = request.meaning.as_ref().map(|meaning| {
                meaning
                    .iter()
                    .map(|passage| PassageHit {
                        path: passage.path.clone(),
                        line_start: passage.line_start,
                        line_end: passage.line_end,
                        score: passage.score,
                    })
                    .collect()
            });
            let asked = DeskQuestion {
                question,
                pages: &pages,
                searched_sources: &searched,
                sources: &sources,
                meaning: meaning.as_deref(),
            };
            let found = search_desk(&asked, || false).map_err(|_| "search-failed")?;
            let leads = found
                .leads
                .iter()
                .filter_map(|lead| {
                    let pieces_of = |text: &str| matched_pieces(text, &found.terms);
                    match lead.item {
                        LeadItem::Claim(found) => {
                            let page = pages.get(found.page)?;
                            let claims = page.claims?;
                            let claim = claims.claims().get(found.claim)?;
                            Some(Lead::Claim {
                                key: format!("claim:{}:{}", page.slug, claim.line()),
                                claim: Claim {
                                    page_slug: page.slug,
                                    page_title: page.title,
                                    text: claim.text(),
                                    citations: claim
                                        .citations()
                                        .into_iter()
                                        .map(|(path, anchor)| Citation { path, anchor })
                                        .collect(),
                                    line: claim.line(),
                                    score: found.score,
                                    recorded_hashes: claims
                                        .recorded_hashes()
                                        .iter()
                                        .map(|(path, hash)| (path.as_str(), hash.as_str()))
                                        .collect(),
                                },
                                reason: reason(lead.reason),
                                pieces: pieces_of(claim.text()),
                            })
                        }
                        LeadItem::Source(found) => {
                            let source = sources.get(found.source)?;
                            let passage = source.passages.get(found.passage)?;
                            Some(Lead::Source {
                                key: format!("source:{}#{}", source.path, passage.anchor()),
                                hit: SourceHit {
                                    path: source.path,
                                    anchor: passage.anchor(),
                                    text: passage.text(),
                                    score: found.score,
                                },
                                reason: reason(lead.reason),
                                pieces: pieces_of(passage.text()),
                            })
                        }
                    }
                })
                .collect();
            let found = Found {
                leads,
                terms: found.terms,
                read_pages: found.read_pages,
                omitted_claims: found.omitted_claims,
                omitted_sources: found.omitted_sources,
                meaning_dropped: found.meaning_dropped,
            };
            Some(serde_json::to_value(found).map_err(|_| "search-failed")?)
        }
    };
    Ok(QuestionDeskReply {
        stamp: request.stamp,
        planned_sources: planned.len(),
        unreadable_sources: unreadable,
        changed_sources: changed,
        found,
    })
}
