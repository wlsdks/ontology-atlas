#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a test: a bad case should fail loudly"
)]

use super::*;

const PAGE: &str = "---\ntitle: Refund\nsource_hash:\n  sources/refund.md: abc\n  sources/n.md: 12\n---\n## Facts\n- Refund approval restores stock. [[src:sources/refund.md#l2]]\n- Does the batch fail?\n## Open questions\n- Refund later\n";

fn ask(
    claims: &PageClaims,
    passages: &[SourcePassage],
    question: &str,
    meaning: Option<&[PassageHit]>,
) -> DeskSearch {
    let pages = [DeskPage {
        slug: "wiki/refund",
        title: "Refund",
        claims: Some(claims),
    }];
    let sources = [DeskSource {
        path: "sources/refund.md",
        passages,
    }];
    search_desk(
        &DeskQuestion {
            question,
            pages: &pages,
            searched_sources: &["sources/refund.md"],
            sources: &sources,
            meaning,
        },
        || false,
    )
    .unwrap()
}

#[test]
fn a_page_keeps_its_facts_and_decisions_but_not_its_questions() {
    let claims = PageClaims::of_page(PAGE);
    assert_eq!(claims.body_offset(), 6);
    assert_eq!(claims.claims().len(), 1);
    assert_eq!(claims.claims()[0].line(), 2);
    assert_eq!(
        claims.claims()[0].citations(),
        [("sources/refund.md".to_string(), "l2")]
    );
    assert_eq!(
        claims.recorded_hashes(),
        [("sources/refund.md".to_string(), "abc".to_string())]
    );
}

/// The desk looks a citation and its recorded hash up by the name the folder lists.
#[test]
fn a_claims_sources_are_named_composed_whatever_form_the_page_has() {
    let decomposed = "sources/\u{1112}\u{116c}\u{110b}\u{1174}.md";
    let claims = PageClaims::of_page(&PAGE.replace("sources/refund.md", decomposed));
    let composed = "sources/\u{d68c}\u{c758}.md".to_string();
    assert_eq!(claims.claims()[0].citations(), [(composed.clone(), "l2")]);
    assert_eq!(claims.recorded_hashes(), [(composed, "abc".to_string())]);
}

#[test]
fn a_cited_passage_saying_the_same_folds_into_its_claim() {
    let claims = PageClaims::of_page(PAGE);
    let passages = [
        SourcePassage::new("l1".into(), "# Refund".into(), true),
        SourcePassage::new("l2".into(), "Refund approval restores stock.".into(), false),
    ];
    let found = ask(&claims, &passages, "refund stock", None);
    assert_eq!(found.leads.len(), 2);
    assert!(matches!(found.leads[0].item, LeadItem::Claim(_)));
    let meaning = [PassageHit {
        path: "sources/refund.md".into(),
        line_start: 1.0,
        line_end: 3.0,
        score: 0.7,
    }];
    let found = ask(&claims, &passages, "inventory", Some(&meaning));
    assert_eq!(found.meaning_dropped, Some(0));
    assert_eq!(found.leads.len(), 1);
    assert_eq!(found.leads[0].reason, LeadReason::Meaning);
}

#[test]
fn a_search_stops_when_asked() {
    let claims = PageClaims::of_page(&format!("## Facts\n{}", "- refund\n".repeat(3000)));
    let pages = [DeskPage {
        slug: "wiki/a",
        title: "A",
        claims: Some(&claims),
    }];
    let asked = DeskQuestion {
        question: "refund",
        pages: &pages,
        searched_sources: &[],
        sources: &[],
        meaning: None,
    };
    let asks = std::cell::Cell::new(0);
    let stopping_at = |ask| {
        asks.set(0);
        search_desk(&asked, || {
            asks.set(asks.get() + 1);
            asks.get() == ask
        })
    };
    assert!(stopping_at(0).is_ok());
    assert_eq!(asks.get(), 3, "twice among the claims and once after them");
    assert_eq!(stopping_at(1), Err(Stopped));
    assert_eq!(asks.get(), 1, "the first yes ends it");
}

#[test]
fn the_read_plan_takes_paths_in_collation_order_within_its_budget() {
    let listed = [
        ("sources/b.md", 10),
        ("sources/A.md", SOURCE_BYTES_MAX),
        ("sources/a.md", 5),
    ];
    assert_eq!(plan_source_reads(&listed), [2, 0]);
}

#[test]
fn a_row_marks_each_term_once_by_the_piece_that_matched() {
    let terms = [
        "반품은".to_string(),
        "refund".to_string(),
        "REFUND".to_lowercase(),
        "late".to_string(),
    ];
    assert_eq!(
        matched_pieces("Refund: 반품할 수 있다", &terms),
        ["반품", "refund"]
    );
}

/// Fusion over one page whose claim at line 9 cites `sources/a.md#l17`, and that file's passage.
fn fused_with_citing_claim(sentence: &str, passage: &str, meaning: bool) -> Vec<DeskLead> {
    let claims = PageClaims::from_parts(
        0,
        Vec::new(),
        [(format!("{sentence} [[src:sources/a.md#l17]]"), 9)],
    );
    let passages = [SourcePassage::new("l17".into(), passage.into(), false)];
    let pages = [DeskPage {
        slug: "wiki/z",
        title: "wiki/z",
        claims: Some(&claims),
    }];
    let sources = [DeskSource {
        path: "sources/a.md",
        passages: &passages,
    }];
    let asked = DeskQuestion {
        question: "",
        pages: &pages,
        searched_sources: &[],
        sources: &sources,
        meaning: None,
    };
    let claim = ClaimLead {
        page: 0,
        claim: 0,
        score: 1.0,
    };
    let hit = SourceLead {
        source: 0,
        passage: 0,
        score: if meaning { 0.0 } else { 1.0 },
    };
    if meaning {
        steps::fuse_desk_leads(&asked, &[claim], &[], &[(LeadItem::Source(hit), 0.5)])
    } else {
        steps::fuse_desk_leads(&asked, &[claim], &[hit], &[])
    }
}

#[test]
fn a_cited_passage_in_decomposed_hangul_folds_into_its_claim() {
    let sentence = "배송 완료 후 15일 안에는 반품할 수 있다.";
    let decomposed = icu_normalizer::DecomposingNormalizerBorrowed::new_nfd().normalize(sentence);
    let leads = fused_with_citing_claim(sentence, &decomposed, false);
    assert_eq!(leads.len(), 1);
    assert!(matches!(leads[0].item, LeadItem::Claim(_)));
}

#[test]
fn a_passage_meaning_found_folds_into_its_claim_and_counts_for_it() {
    let leads = fused_with_citing_claim(
        "Returns are accepted for 15 days.",
        "Returns are accepted for 15 days",
        true,
    );
    assert_eq!(leads.len(), 1);
    assert_eq!(leads[0].reason, LeadReason::Both);
}

/// A score or line that is not a number takes no part in the order of the others: before, it
/// compared equal to every one, so the finite ones stayed as they came.
#[test]
fn a_score_or_line_that_is_not_a_number_leaves_the_others_in_order() {
    let finite = |sorted: Vec<f64>| -> Vec<f64> {
        sorted.into_iter().filter(|value| !value.is_nan()).collect()
    };
    let mut scores = vec![0.1, f64::NAN, 0.9];
    scores.sort_by(|a, b| by_score(*a, *b));
    assert_eq!(finite(scores), [0.9, 0.1]);
    let mut lines = vec![9.0, f64::NAN, 1.0];
    lines.sort_by(|a, b| by_line(*a, *b));
    assert_eq!(finite(lines), [1.0, 9.0]);
}
