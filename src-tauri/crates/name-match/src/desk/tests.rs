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
        [("sources/refund.md", "l2")]
    );
    assert_eq!(
        claims.recorded_hashes(),
        [("sources/refund.md".to_string(), "abc".to_string())]
    );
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
    assert_eq!(search_desk(&asked, || true), Err(Stopped));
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
