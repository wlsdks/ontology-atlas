//! The question desk's search equals what the app's TypeScript answered: every question recorded
//! over the labelled meaning-search fixture and a 2,000-page copy of it, by words alone and with
//! passages found by meaning, and every call the TypeScript unit tests made. Order, score, reason,
//! every field of each lead and every count.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

#[allow(dead_code, reason = "each test file uses part of the shared readers")]
mod support;

use name_match::desk::{
    ClaimLead, DeskLead, DeskPage, DeskQuestion, DeskSearch, DeskSource, LeadItem, LeadReason,
    PageClaims, PassageHit, SourceLead, SourcePassage, matched_term_piece, plan_source_reads,
    question_terms, search_desk, steps,
};
use serde_json::{Map, Value, json};
use support::{recorded, test_calls, text};

const FOLDERS: [(&str, &[u8]); 2] = [
    (
        "meaning-fixture",
        include_bytes!("recorded/desk-meaning-fixture.json.gz"),
    ),
    (
        "generated-2000",
        include_bytes!("recorded/desk-generated-2000.json.gz"),
    ),
];
const TEST_CALLS: [&[u8]; 2] = [
    include_bytes!("recorded/test-calls.json.gz"),
    include_bytes!("recorded/desk-test-calls.json.gz"),
];

/// `deskPages`: a wiki page outside every `_` folder, with no kind.
fn is_desk_page(slug: &str, has_kind: bool) -> bool {
    slug.starts_with("wiki/") && !slug.split('/').any(|part| part.starts_with('_')) && !has_kind
}

struct Page {
    slug: String,
    title: String,
    claims: Option<PageClaims>,
}

struct Source {
    path: String,
    passages: Vec<SourcePassage>,
}

fn passages_of(units: &Value) -> Vec<SourcePassage> {
    units
        .as_array()
        .unwrap()
        .iter()
        .map(|unit| match unit {
            Value::Array(parts) => SourcePassage::new(
                text(&parts[0]).into(),
                text(&parts[1]).into(),
                parts[2] == "heading",
            ),
            unit => SourcePassage::new(
                text(&unit["anchor"]).into(),
                text(&unit["text"]).into(),
                unit["kind"] == "heading",
            ),
        })
        .collect()
}

fn hits_of(hits: &Value) -> Option<Vec<PassageHit>> {
    hits.as_array().map(|hits| {
        hits.iter()
            .map(|hit| PassageHit {
                path: text(&hit["path"]).into(),
                line_start: hit["lineStart"].as_f64().unwrap(),
                line_end: hit["lineEnd"].as_f64().unwrap(),
                score: hit["score"].as_f64().unwrap(),
            })
            .collect()
    })
}

fn claims_json(claims: &PageClaims) -> Value {
    let hashes: Map<String, Value> = claims
        .recorded_hashes()
        .iter()
        .map(|(path, hash)| (path.clone(), json!(hash)))
        .collect();
    json!({
        "bodyOffset": claims.body_offset(),
        "recordedHashes": hashes,
        "claims": claims.claims().iter().map(|claim| json!({ "text": claim.text(), "line": claim.line() })).collect::<Vec<_>>(),
    })
}

fn reason(reason: LeadReason) -> &'static str {
    match reason {
        LeadReason::Words => "words",
        LeadReason::Meaning => "meaning",
        LeadReason::Both => "both",
    }
}

/// The answer in the shape `searchDesk` returns it.
fn answer_json(
    found: &DeskSearch,
    pages: &[Page],
    sources: &[Source],
    total_pages: usize,
) -> Value {
    let leads: Vec<Value> = found
        .leads
        .iter()
        .map(|lead| match lead.item {
            LeadItem::Claim(claim) => {
                let page = &pages[claim.page];
                let claims = page.claims.as_ref().unwrap();
                let one = &claims.claims()[claim.claim];
                let hashes: Map<String, Value> = claims.recorded_hashes().iter().map(|(path, hash)| (path.clone(), json!(hash))).collect();
                json!({
                    "kind": "claim",
                    "key": format!("claim:{}:{}", page.slug, one.line()),
                    "claim": {
                        "pageSlug": page.slug, "pageTitle": page.title, "text": one.text(),
                        "citations": one.citations().iter().map(|(path, anchor)| json!({ "path": path, "anchor": anchor })).collect::<Vec<_>>(),
                        "line": one.line(), "score": claim.score, "recordedHashes": hashes,
                    },
                    "reason": reason(lead.reason),
                })
            }
            LeadItem::Source(hit) => {
                let source = &sources[hit.source];
                let passage = &source.passages[hit.passage];
                json!({
                    "kind": "source",
                    "key": format!("source:{}#{}", source.path, passage.anchor()),
                    "hit": { "path": source.path, "anchor": passage.anchor(), "text": passage.text(), "score": hit.score },
                    "reason": reason(lead.reason),
                })
            }
        })
        .collect();
    json!({
        "leads": leads, "terms": found.terms, "readPages": found.read_pages, "totalPages": total_pages,
        "omittedClaims": found.omitted_claims, "omittedSources": found.omitted_sources, "meaningDropped": found.meaning_dropped,
    })
}

fn ask(
    pages: &[Page],
    searched: &[&str],
    sources: &[Source],
    question: &str,
    meaning: Option<&[PassageHit]>,
) -> DeskSearch {
    let desk_pages: Vec<DeskPage<'_>> = pages
        .iter()
        .map(|page| DeskPage {
            slug: &page.slug,
            title: &page.title,
            claims: page.claims.as_ref(),
        })
        .collect();
    let desk_sources: Vec<DeskSource<'_>> = sources
        .iter()
        .map(|source| DeskSource {
            path: &source.path,
            passages: &source.passages,
        })
        .collect();
    search_desk(
        &DeskQuestion {
            question,
            pages: &desk_pages,
            searched_sources: searched,
            sources: &desk_sources,
            meaning,
        },
        || false,
    )
    .unwrap()
}

/// The pages and sources a recorded call names: its documents that are desk pages, each with the
/// claims recorded for its slug, and each source's units.
fn folder_of(args: &Value) -> (Vec<Page>, Vec<Source>) {
    let claims_by_slug: Vec<(&str, &Value)> = args["claimsBySlug"]["map"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| (text(&entry[0]), &entry[1]))
        .collect();
    let claims_of = |slug: &str| {
        claims_by_slug
            .iter()
            .rev()
            .find(|(held, _)| *held == slug)
            .map(|(_, claims)| {
                let hashes = claims["recordedHashes"]
                    .as_object()
                    .unwrap()
                    .iter()
                    .map(|(path, hash)| (path.clone(), text(hash).to_string()))
                    .collect();
                let lines = claims["claims"].as_array().unwrap().iter().map(|claim| {
                    (
                        text(&claim["text"]).to_string(),
                        usize::try_from(claim["line"].as_u64().unwrap()).unwrap(),
                    )
                });
                PageClaims::from_parts(
                    usize::try_from(claims["bodyOffset"].as_u64().unwrap()).unwrap(),
                    hashes,
                    lines,
                )
            })
    };
    let pages = args["docs"]
        .as_array()
        .unwrap()
        .iter()
        .map(|doc| &doc["doc"])
        .filter(|doc| is_desk_page(text(&doc["slug"]), doc["hasKind"].as_bool().unwrap()))
        .map(|doc| Page {
            slug: text(&doc["slug"]).into(),
            title: text(&doc["title"]).into(),
            claims: claims_of(text(&doc["slug"])),
        })
        .collect();
    let sources = args["sourceUnitsByPath"]["map"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| Source {
            path: text(&entry[0]).into(),
            passages: passages_of(&entry[1]),
        })
        .collect();
    (pages, sources)
}

fn desk_pages(pages: &[Page]) -> Vec<DeskPage<'_>> {
    pages
        .iter()
        .map(|page| DeskPage {
            slug: &page.slug,
            title: &page.title,
            claims: page.claims.as_ref(),
        })
        .collect()
}

fn desk_sources(sources: &[Source]) -> Vec<DeskSource<'_>> {
    sources
        .iter()
        .map(|source| DeskSource {
            path: &source.path,
            passages: &source.passages,
        })
        .collect()
}

/// A claim lead in the shape `DeskClaim` has.
fn claim_json(pages: &[Page], claim: ClaimLead) -> Value {
    let page = &pages[claim.page];
    let claims = page.claims.as_ref().unwrap();
    let one = &claims.claims()[claim.claim];
    let hashes: Map<String, Value> = claims
        .recorded_hashes()
        .iter()
        .map(|(path, hash)| (path.clone(), json!(hash)))
        .collect();
    json!({
        "pageSlug": page.slug, "pageTitle": page.title, "text": one.text(),
        "citations": one.citations().iter().map(|(path, anchor)| json!({ "path": path, "anchor": anchor })).collect::<Vec<_>>(),
        "line": one.line(), "score": claim.score, "recordedHashes": hashes,
    })
}

/// A source lead in the shape `DeskSourceHit` has.
fn hit_json(sources: &[Source], hit: SourceLead) -> Value {
    let source = &sources[hit.source];
    let passage = &source.passages[hit.passage];
    json!({ "path": source.path, "anchor": passage.anchor(), "text": passage.text(), "score": hit.score })
}

fn item_json(pages: &[Page], sources: &[Source], item: LeadItem) -> (String, &'static str, Value) {
    match item {
        LeadItem::Claim(claim) => {
            let found = claim_json(pages, claim);
            let key = format!("claim:{}:{}", pages[claim.page].slug, found["line"]);
            (key, "claim", found)
        }
        LeadItem::Source(hit) => {
            let found = hit_json(sources, hit);
            let key = format!("source:{}#{}", text(&found["path"]), text(&found["anchor"]));
            (key, "source", found)
        }
    }
}

fn leads_json(pages: &[Page], sources: &[Source], leads: &[DeskLead]) -> Vec<Value> {
    leads
        .iter()
        .map(|lead| {
            let (key, kind, found) = item_json(pages, sources, lead.item);
            let field = if kind == "claim" { "claim" } else { "hit" };
            json!({ "kind": kind, "key": key, field: found, "reason": reason(lead.reason) })
        })
        .collect()
}

fn score_of(found: &Value) -> f64 {
    found["score"].as_f64().unwrap()
}

/// The claim lead a recorded `DeskClaim` is among `pages`, by slug and line.
fn claim_lead(pages: &[Page], claim: &Value) -> ClaimLead {
    let page = pages
        .iter()
        .position(|page| page.slug == text(&claim["pageSlug"]))
        .unwrap();
    let line = usize::try_from(claim["line"].as_u64().unwrap()).unwrap();
    let at = pages[page]
        .claims
        .as_ref()
        .unwrap()
        .claims()
        .iter()
        .position(|one| one.line() == line)
        .unwrap();
    ClaimLead {
        page,
        claim: at,
        score: score_of(claim),
    }
}

/// The source lead a recorded `DeskSourceHit` is among `sources`, by path and anchor.
fn source_lead(sources: &[Source], hit: &Value) -> SourceLead {
    let source = sources
        .iter()
        .position(|source| source.path == text(&hit["path"]))
        .unwrap();
    let passage = sources[source]
        .passages
        .iter()
        .position(|passage| passage.anchor() == text(&hit["anchor"]))
        .unwrap();
    SourceLead {
        source,
        passage,
        score: score_of(hit),
    }
}

/// The pages and sources `fuseDeskLeads`' recorded claims and hits stand in, each claim on its page
/// at its line and each hit in its file.
fn folder_of_leads(claims: &[&Value], hits: &[&Value]) -> (Vec<Page>, Vec<Source>) {
    let mut pages: Vec<Page> = Vec::new();
    let mut lines: Vec<Vec<(String, usize)>> = Vec::new();
    let mut hashes: Vec<Vec<(String, String)>> = Vec::new();
    for claim in claims {
        let slug = text(&claim["pageSlug"]);
        let at = pages
            .iter()
            .position(|page| page.slug == slug)
            .unwrap_or_else(|| {
                pages.push(Page {
                    slug: slug.into(),
                    title: text(&claim["pageTitle"]).into(),
                    claims: None,
                });
                lines.push(Vec::new());
                hashes.push(
                    claim["recordedHashes"]
                        .as_object()
                        .unwrap()
                        .iter()
                        .map(|(path, hash)| (path.clone(), text(hash).to_string()))
                        .collect(),
                );
                pages.len() - 1
            });
        let line = usize::try_from(claim["line"].as_u64().unwrap()).unwrap();
        if !lines[at].iter().any(|(_, held)| *held == line) {
            lines[at].push((text(&claim["text"]).into(), line));
        }
    }
    for ((page, lines), hashes) in pages.iter_mut().zip(lines).zip(hashes) {
        page.claims = Some(PageClaims::from_parts(0, hashes, lines));
    }
    let mut sources: Vec<Source> = Vec::new();
    for hit in hits {
        let path = text(&hit["path"]);
        let at = sources
            .iter()
            .position(|source| source.path == path)
            .unwrap_or_else(|| {
                sources.push(Source {
                    path: path.into(),
                    passages: Vec::new(),
                });
                sources.len() - 1
            });
        if !sources[at]
            .passages
            .iter()
            .any(|passage| passage.anchor() == text(&hit["anchor"]))
        {
            sources[at].passages.push(SourcePassage::new(
                text(&hit["anchor"]).into(),
                text(&hit["text"]).into(),
                false,
            ));
        }
    }
    (pages, sources)
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Replays the recorded calls of `deskWordLeads`, `deskMeaningLeads` and `fuseDeskLeads`.
fn replay_steps(calls: &Value) -> (usize, usize) {
    let mut compared = 0;
    let mut unmarked_citations = 0;
    for call in test_calls(calls, "desk-search", "deskWordLeads") {
        let args = &call["args"][0];
        let (pages, sources) = folder_of(args);
        let terms: Vec<String> = args["terms"]
            .as_array()
            .unwrap()
            .iter()
            .map(|term| text(term).to_string())
            .collect();
        let words =
            steps::word_leads(&terms, &desk_pages(&pages), &desk_sources(&sources)).unwrap();
        let found = json!({
            "claims": words.claims.iter().map(|claim| claim_json(&pages, *claim)).collect::<Vec<_>>(),
            "sourceHits": words.hits.iter().map(|hit| hit_json(&sources, *hit)).collect::<Vec<_>>(),
            "omittedClaims": words.omitted_claims, "omittedSources": words.omitted_sources,
            "readPages": words.read_pages, "totalPages": pages.len(),
        });
        assert_answer(&found, &call["answer"], &format!("deskWordLeads {terms:?}"));
        compared += 1;
    }
    for call in test_calls(calls, "desk-search", "deskMeaningLeads") {
        let args = &call["args"][0];
        let (pages, sources) = folder_of(args);
        let searched: Vec<&str> = args["searchedSources"]["set"]
            .as_array()
            .unwrap()
            .iter()
            .map(text)
            .collect();
        let claims: Vec<ClaimLead> = args["claims"]
            .as_array()
            .unwrap()
            .iter()
            .map(|claim| claim_lead(&pages, claim))
            .collect();
        let hits: Vec<SourceLead> = args["sourceHits"]
            .as_array()
            .unwrap()
            .iter()
            .map(|hit| source_lead(&sources, hit))
            .collect();
        let (desk_pages, desk_sources) = (desk_pages(&pages), desk_sources(&sources));
        let asked = DeskQuestion {
            question: "",
            pages: &desk_pages,
            searched_sources: &searched,
            sources: &desk_sources,
            meaning: None,
        };
        let (leads, dropped) =
            steps::meaning_leads(&asked, &hits_of(&args["hits"]).unwrap(), &claims, &hits);
        let leads: Vec<Value> = leads
            .into_iter()
            .map(|(item, similarity)| {
                let (_, kind, found) = item_json(&pages, &sources, item);
                let field = if kind == "claim" { "claim" } else { "hit" };
                json!({ "kind": kind, field: found, "similarity": similarity })
            })
            .collect();
        assert_answer(
            &json!({ "leads": leads, "dropped": dropped }),
            &call["answer"],
            "deskMeaningLeads",
        );
        compared += 1;
    }
    for call in test_calls(calls, "desk-search", "fuseDeskLeads") {
        let args = call["args"].as_array().unwrap();
        let listed = |at: usize| {
            args.get(at)
                .and_then(Value::as_array)
                .map_or_default(Vec::as_slice)
        };
        let meaning = listed(2);
        let all_claims: Vec<&Value> = listed(0)
            .iter()
            .chain(
                meaning
                    .iter()
                    .filter(|lead| lead["kind"] == "claim")
                    .map(|lead| &lead["claim"]),
            )
            .collect();
        let all_hits: Vec<&Value> = listed(1)
            .iter()
            .chain(
                meaning
                    .iter()
                    .filter(|lead| lead["kind"] == "source")
                    .map(|lead| &lead["hit"]),
            )
            .collect();
        let (pages, sources) = folder_of_leads(&all_claims, &all_hits);
        // A page's claim cites what its text marks; two tests hand fusion a claim that cites
        // without the mark, which no page holds. `desk::tests` asks both with the mark written.
        let unmarked = all_claims.iter().any(|claim| {
            let lead = claim_lead(&pages, claim);
            let parsed = &claim_json(&pages, lead)["citations"];
            parsed != &claim["citations"]
        });
        if unmarked {
            unmarked_citations += 1;
            continue;
        }
        let claims: Vec<ClaimLead> = listed(0)
            .iter()
            .map(|claim| claim_lead(&pages, claim))
            .collect();
        let hits: Vec<SourceLead> = listed(1)
            .iter()
            .map(|hit| source_lead(&sources, hit))
            .collect();
        let meaning: Vec<(LeadItem, f64)> = meaning
            .iter()
            .map(|lead| {
                let item = if lead["kind"] == "claim" {
                    LeadItem::Claim(claim_lead(&pages, &lead["claim"]))
                } else {
                    LeadItem::Source(source_lead(&sources, &lead["hit"]))
                };
                (item, lead["similarity"].as_f64().unwrap())
            })
            .collect();
        let (desk_pages, desk_sources) = (desk_pages(&pages), desk_sources(&sources));
        let asked = DeskQuestion {
            question: "",
            pages: &desk_pages,
            searched_sources: &[],
            sources: &desk_sources,
            meaning: None,
        };
        let fused = steps::fuse_desk_leads(&asked, &claims, &hits, &meaning);
        assert_answer(
            &json!(leads_json(&pages, &sources, &fused)),
            &call["answer"],
            "fuseDeskLeads",
        );
        compared += 1;
    }
    (compared, unmarked_citations)
}

/// Equal JSON, a number by its exact double: JavaScript writes `1` for the `1.0` Rust writes.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => {
            a.as_f64().map(f64::to_bits) == b.as_f64().map(f64::to_bits)
        }
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len()
                && a.iter()
                    .all(|(key, value)| b.get(key).is_some_and(|other| same(value, other)))
        }
        _ => a == b,
    }
}

/// Compares `found` with `expected` and names the question when they differ.
fn assert_answer(found: &Value, expected: &Value, what: &str) {
    assert!(
        same(found, expected),
        "{what}\nRust:       {found}\nTypeScript: {expected}"
    );
}

#[test]
fn every_recorded_question_answers_as_the_typescript_did() {
    for (folder, gzipped) in FOLDERS {
        let recorded = recorded(gzipped);
        let pages: Vec<Page> = recorded["pages"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|page| is_desk_page(text(&page[0]), page[2].as_bool().unwrap()))
            .map(|page| Page {
                slug: text(&page[0]).into(),
                title: text(&page[1]).into(),
                claims: page[3].as_str().map(PageClaims::of_page),
            })
            .collect();
        let listed: Vec<(&str, u64)> = recorded["sources"]
            .as_array()
            .unwrap()
            .iter()
            .map(|source| (text(&source[0]), source[1].as_u64().unwrap()))
            .collect();
        let plan: Vec<&str> = plan_source_reads(&listed)
            .into_iter()
            .map(|at| listed[at].0)
            .collect();
        assert_eq!(json!(plan), recorded["plan"], "{folder}: the read plan");
        let sources: Vec<Source> = plan
            .iter()
            .filter_map(|&path| {
                let units = &recorded["units"][path];
                (units.as_array().is_some_and(|units| !units.is_empty())).then(|| Source {
                    path: path.into(),
                    passages: passages_of(units),
                })
            })
            .collect();
        let mut leads = 0;
        for asked in recorded["asked"].as_array().unwrap() {
            let question = text(&asked[0]);
            let meaning = hits_of(&asked[1]);
            let found = ask(&pages, &plan, &sources, question, meaning.as_deref());
            leads += found.leads.len();
            assert_answer(
                &answer_json(&found, &pages, &sources, pages.len()),
                &asked[2],
                &format!("{folder}: {question:?}, meaning {}", meaning.is_some()),
            );
        }
        assert!(leads > 1000, "{folder}: {leads} leads compared");
    }
}

#[test]
fn every_unit_test_call_answers_as_the_typescript_did() {
    let mut compared = 0;
    let mut unmarked_citations = 0;
    for gzipped in TEST_CALLS {
        let calls = recorded(gzipped);
        for call in test_calls(&calls, "desk-search", "deskPageClaims") {
            assert_answer(
                &claims_json(&PageClaims::of_page(text(&call["args"][0]))),
                &call["answer"],
                "deskPageClaims",
            );
            compared += 1;
        }
        for call in test_calls(&calls, "desk-search", "matchedTermPiece") {
            let (lower, term) = (text(&call["args"][0]), text(&call["args"][1]));
            assert_eq!(
                json!(matched_term_piece(lower, term)),
                call["answer"],
                "{lower} / {term}"
            );
            compared += 1;
        }
        for call in test_calls(&calls, "desk-search", "questionTerms") {
            assert_eq!(
                json!(question_terms(text(&call["args"][0]))),
                call["answer"]
            );
            compared += 1;
        }
        for call in test_calls(&calls, "desk-search", "planDeskSourceReads") {
            let listed: Vec<(&str, u64)> = call["args"][0]
                .as_array()
                .unwrap()
                .iter()
                .map(|source| (text(&source["path"]), source["bytes"].as_u64().unwrap()))
                .collect();
            let plan: Vec<&str> = plan_source_reads(&listed)
                .into_iter()
                .map(|at| listed[at].0)
                .collect();
            let expected: Vec<&str> = call["answer"]
                .as_array()
                .unwrap()
                .iter()
                .map(|source| text(&source["path"]))
                .collect();
            assert_eq!(plan, expected);
            compared += 1;
        }
        let (replayed, unmarked) = replay_steps(&calls);
        compared += replayed;
        unmarked_citations += unmarked;
        for call in test_calls(&calls, "desk-search", "searchDesk") {
            let args = &call["args"][0];
            let (pages, sources) = folder_of(args);
            let searched: Vec<&str> = args["searchedSources"]["set"]
                .as_array()
                .unwrap()
                .iter()
                .map(text)
                .collect();
            let meaning = hits_of(&args["meaningHits"]);
            let found = ask(
                &pages,
                &searched,
                &sources,
                text(&args["question"]),
                meaning.as_deref(),
            );
            assert_answer(
                &answer_json(&found, &pages, &sources, pages.len()),
                &call["answer"],
                &format!("searchDesk {:?}", text(&args["question"])),
            );
            compared += 1;
        }
    }
    assert_eq!(unmarked_citations, 2, "calls that cite without a mark");
    assert!(compared > 150, "{compared} calls compared");
}
