//! The Library's question desk over the snapshot of the revision a request names: Rust reads the
//! wiki pages the desk searches and the sources it lists, keeps what it made of each file for the
//! next question, and answers a question with the one list `name_match::desk` ranks. The page sends
//! positions in the snapshot, the listed sources and the passages search by meaning returned, and
//! receives the rows; it holds none of the text it does not show.
//!
//! A question is asked in two requests, each kind cancelling only its own older ones: `desk-read`
//! reads beside search by meaning, then `desk` asks the question over what was read, reading again
//! only a file that changed in between.

mod kept;

use std::collections::BTreeMap;
use std::sync::Arc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use confined_files::now_nanoseconds;
use name_match::desk::{
    DeskPage, DeskQuestion, DeskSearch, DeskSource, LeadItem, LeadReason, PassageHit,
    matched_pieces, plan_source_reads, search_desk,
};
use name_match::wire::PreparedSnapshot;
use serde::{Deserialize, Serialize};
#[cfg(test)]
use ts_rs::TS;

use super::super::OpenVaults;
use super::super::pool::{Pool, run_on};
use super::super::protocol::{OpenVaultError, RequestKind, RequestStamp};
use super::super::requests::Cancellation;
use super::{NAME_QUERY_BYTES_MAX, as_count, bounded};
pub(crate) use kept::QuestionDesks;
use kept::{ReadFolder, SourceRead};

/// The most passages search by meaning may hand one question.
pub(crate) const DESK_MEANING_MAX: u32 = 256;
/// The most sources a request may list; the read plan takes at most 200 of them.
pub(crate) const DESK_LISTED_SOURCES_MAX: u32 = 100_000;

/// A source as the Library lists it: where it is, and its size and time when listed.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct DeskListedSource {
    pub path: String,
    pub bytes: f64,
    /// Whole milliseconds since 1970; a file whose time differs now changed since it was listed.
    pub mtime: f64,
}

/// A passage search by meaning returned: a file, a 1-based inclusive line range, and its cosine
/// similarity to the question.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct DeskMeaningPassage {
    pub path: String,
    pub line_start: f64,
    pub line_end: f64,
    pub score: f64,
}

/// One question of the desk, or its read.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct QuestionDeskRequest {
    pub stamp: RequestStamp,
    pub root_path: String,
    /// The wiki pages the desk searches, one bit per snapshot document, lowest bit first, as base64.
    pub pages: String,
    /// Of those, the ones the Library has read, the same way; absent, all of them.
    #[cfg_attr(test, ts(optional))]
    #[serde(default)]
    pub read: Option<String>,
    pub sources: Vec<DeskListedSource>,
    /// Absent, the request only reads, and is numbered as `desk-read`; present, as `desk`.
    #[cfg_attr(test, ts(optional))]
    #[serde(default)]
    pub question: Option<String>,
    /// What search by meaning returned for the question; absent when it did not answer.
    #[cfg_attr(test, ts(optional))]
    #[serde(default)]
    pub meaning: Option<Vec<DeskMeaningPassage>>,
}

impl QuestionDeskRequest {
    fn request_kind(&self) -> RequestKind {
        if self.question.is_some() {
            RequestKind::Desk
        } else {
            RequestKind::DeskRead
        }
    }
}

/// Sources the read has settled so far, of those it planned.
#[derive(Debug, Clone, Copy, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct DeskProgress {
    pub read: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct DeskCitation {
    pub path: String,
    pub anchor: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct DeskClaim {
    pub page_slug: String,
    pub page_title: String,
    pub text: String,
    pub citations: Vec<DeskCitation>,
    /// 1-based line of the claim in the page body; orders equal leads, never shown.
    pub line: u32,
    pub score: f64,
    pub recorded_hashes: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct DeskSourceHit {
    pub path: String,
    pub anchor: String,
    pub text: String,
    pub score: f64,
}

/// Which searches held a lead: the word lists, the meaning list, or both.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum DeskLeadReason {
    Words,
    Meaning,
    Both,
}

impl From<LeadReason> for DeskLeadReason {
    fn from(reason: LeadReason) -> Self {
        match reason {
            LeadReason::Words => Self::Words,
            LeadReason::Meaning => Self::Meaning,
            LeadReason::Both => Self::Both,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub(crate) enum DeskLead {
    Claim {
        key: String,
        claim: DeskClaim,
        reason: DeskLeadReason,
        /// Each question word's matched piece in the text: where the row's window centres, and, unless
        /// only meaning found it, what the row marks.
        pieces: Vec<String>,
    },
    Source {
        key: String,
        hit: DeskSourceHit,
        reason: DeskLeadReason,
        pieces: Vec<String>,
    },
}

/// What one question found: the one list, best first, and the counts the coverage line names.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct DeskFound {
    pub leads: Vec<DeskLead>,
    pub terms: Vec<String>,
    pub read_pages: u32,
    /// Claims and source passages that matched a word but stayed out of the word lists.
    pub omitted_claims: u32,
    pub omitted_sources: u32,
    /// Passages search by meaning returned that stand for no row; absent when it took no part.
    #[cfg_attr(test, ts(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meaning_dropped: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct QuestionDeskReply {
    pub stamp: RequestStamp,
    /// Sources the read planned, of those listed.
    pub planned_sources: u32,
    /// Planned sources that could not be read or gave no text.
    pub unreadable_sources: u32,
    /// Planned sources whose time differs from the listing's: left out, they changed since.
    pub changed_sources: u32,
    /// Absent for a read alone.
    #[cfg_attr(test, ts(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub found: Option<DeskFound>,
}

/// One bit per document, refused unless it has exactly the bytes the snapshot's documents need.
fn bits_of(bits: &str, documents: usize) -> Result<Vec<u8>, OpenVaultError> {
    let bits = STANDARD
        .decode(bits)
        .map_err(|_| OpenVaultError::SearchMalformed)?;
    if bits.len() == documents.div_ceil(8) {
        Ok(bits)
    } else {
        Err(OpenVaultError::SearchMalformed)
    }
}

fn is_set(bits: &[u8], position: usize) -> bool {
    bits.get(position / 8)
        .is_some_and(|byte| byte & (1 << (position % 8)) != 0)
}

/// Refused before any work: a question, a folder path or a list over its limit.
pub(crate) fn bounded_request(request: &QuestionDeskRequest) -> Result<(), OpenVaultError> {
    bounded(request.question.as_deref().unwrap_or_default())?;
    bounded(&request.root_path)?;
    let over = request.sources.len() > DESK_LISTED_SOURCES_MAX as usize
        || request
            .sources
            .iter()
            .any(|source| source.path.len() > NAME_QUERY_BYTES_MAX as usize)
        || request.meaning.as_ref().is_some_and(|meaning| {
            meaning.len() > DESK_MEANING_MAX as usize
                || meaning
                    .iter()
                    .any(|passage| passage.path.len() > NAME_QUERY_BYTES_MAX as usize)
        });
    if over {
        Err(OpenVaultError::SearchMalformed)
    } else {
        Ok(())
    }
}

/// The page positions the request searches, and whether the Library has read each.
fn pages_of(
    names: &PreparedSnapshot,
    request: &QuestionDeskRequest,
) -> Result<Vec<(usize, bool)>, OpenVaultError> {
    let documents = names.document_count();
    let pages = bits_of(&request.pages, documents)?;
    let read = request
        .read
        .as_deref()
        .map(|read| bits_of(read, documents))
        .transpose()?;
    Ok((0..documents)
        .filter(|&position| is_set(&pages, position))
        .map(|position| {
            let read = read.as_deref().is_none_or(|read| is_set(read, position));
            (position, read)
        })
        .collect())
}

/// The listed sources the read plan takes, in the listing's collation order.
fn planned_sources(request: &QuestionDeskRequest) -> Vec<&DeskListedSource> {
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "a listed size is a whole number of bytes; a negative or absurd one plans as 0 or the most"
    )]
    let listed: Vec<(&str, u64)> = request
        .sources
        .iter()
        .map(|source| (source.path.as_str(), source.bytes.max(0.0) as u64))
        .collect();
    plan_source_reads(&listed)
        .into_iter()
        .filter_map(|at| request.sources.get(at))
        .collect()
}

/// The reply's rows, with each lead's page and file named as the screen names them.
fn found_of(found: DeskSearch, pages: &[DeskPage<'_>], sources: &[DeskSource<'_>]) -> DeskFound {
    let leads = found
        .leads
        .iter()
        .filter_map(|lead| {
            let reason = DeskLeadReason::from(lead.reason);
            let pieces_of = |text: &str| matched_pieces(text, &found.terms);
            match lead.item {
                LeadItem::Claim(found) => {
                    let page = pages.get(found.page)?;
                    let claims = page.claims?;
                    let claim = claims.claims().get(found.claim)?;
                    Some(DeskLead::Claim {
                        key: format!("claim:{}:{}", page.slug, claim.line()),
                        claim: DeskClaim {
                            page_slug: page.slug.to_string(),
                            page_title: page.title.to_string(),
                            text: claim.text().to_string(),
                            citations: claim
                                .citations()
                                .into_iter()
                                .map(|(path, anchor)| DeskCitation {
                                    path: path.to_string(),
                                    anchor: anchor.to_string(),
                                })
                                .collect(),
                            line: as_count(claim.line()),
                            score: found.score,
                            recorded_hashes: claims.recorded_hashes().iter().cloned().collect(),
                        },
                        reason,
                        pieces: pieces_of(claim.text()),
                    })
                }
                LeadItem::Source(found) => {
                    let source = sources.get(found.source)?;
                    let passage = source.passages.get(found.passage)?;
                    Some(DeskLead::Source {
                        key: format!("source:{}#{}", source.path, passage.anchor()),
                        hit: DeskSourceHit {
                            path: source.path.to_string(),
                            anchor: passage.anchor().to_string(),
                            text: passage.text().to_string(),
                            score: found.score,
                        },
                        reason,
                        pieces: pieces_of(passage.text()),
                    })
                }
            }
        })
        .collect();
    DeskFound {
        leads,
        terms: found.terms,
        read_pages: as_count(found.read_pages),
        omitted_claims: as_count(found.omitted_claims),
        omitted_sources: as_count(found.omitted_sources),
        meaning_dropped: found.meaning_dropped.map(as_count),
    }
}

/// The desk's job: read what is not kept, then, for a question, search. Reading is O(bytes of the
/// files not kept) plus a look at each searched file's stamp; the search is `search_desk`'s. A file
/// changed shortly before `asked_at_ns` is read and not kept: its stamp cannot prove it unchanged.
pub(crate) fn answer_desk(
    names: &PreparedSnapshot,
    request: &QuestionDeskRequest,
    folder: &ReadFolder,
    cancellation: &Cancellation,
    asked_at_ns: i128,
    progress: &(dyn Fn(DeskProgress) + Sync),
) -> Result<QuestionDeskReply, OpenVaultError> {
    let page_positions = pages_of(names, request)?;
    let planned = planned_sources(request);
    let page_claims = folder.read_pages(names, &page_positions, cancellation, asked_at_ns)?;
    let source_reads = folder.read_sources(&planned, cancellation, asked_at_ns, progress)?;
    let mut sources = Vec::new();
    let mut unreadable = 0;
    let mut changed = 0;
    for (source, read) in planned.iter().zip(&source_reads) {
        match read {
            SourceRead::Read(passages) => {
                sources.push((source.path.as_str(), Arc::clone(passages)));
            }
            SourceRead::Unreadable => unreadable += 1,
            SourceRead::Changed => changed += 1,
        }
    }
    let found = match &request.question {
        Some(question) => {
            let pages: Vec<DeskPage<'_>> = page_positions
                .iter()
                .zip(&page_claims)
                .filter_map(|(&(position, _), claims)| {
                    let (slug, title) = names.document_slug_and_title(position)?;
                    Some(DeskPage {
                        slug,
                        title,
                        claims: claims.as_deref(),
                    })
                })
                .collect();
            let desk_sources: Vec<DeskSource<'_>> = sources
                .iter()
                .map(|(path, passages)| DeskSource {
                    path,
                    passages: passages.as_slice(),
                })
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
                sources: &desk_sources,
                meaning: meaning.as_deref(),
            };
            let found = search_desk(&asked, || cancellation.is_cancelled())
                .map_err(|_| OpenVaultError::Cancelled)?;
            Some(found_of(found, &pages, &desk_sources))
        }
        None => None,
    };
    Ok(QuestionDeskReply {
        stamp: request.stamp,
        planned_sources: as_count(planned.len()),
        unreadable_sources: unreadable,
        changed_sources: changed,
        found,
    })
}

/// Reads for the question desk, or answers its question, on the revision the request names. Fails
/// with a code: `search-malformed`, `stale-open`, `stale-revision`, `cancelled`, `read-failed`,
/// `vault-root-not-granted` or `search-failed`.
#[tauri::command]
pub(crate) async fn open_vault_question_desk<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    state: tauri::State<'_, OpenVaults>,
    desks: tauri::State<'_, QuestionDesks>,
    request: QuestionDeskRequest,
    progress: tauri::ipc::Channel<DeskProgress>,
) -> Result<QuestionDeskReply, String> {
    bounded_request(&request)?;
    let (names, cancellation) =
        state.begin_request(webview.label(), request.stamp, request.request_kind())?;
    let folder = desks.folder(webview.label(), &request.root_path)?;
    Ok(run_on(Pool::Read, move || {
        answer_desk(
            &names,
            &request,
            &folder,
            &cancellation,
            now_nanoseconds(),
            &|landed| {
                // A page that has gone has no use for the count.
                let _ = progress.send(landed);
            },
        )
    })
    .await?)
}

#[cfg(test)]
mod tests;
