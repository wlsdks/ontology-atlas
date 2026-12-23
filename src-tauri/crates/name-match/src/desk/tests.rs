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

/// The desk's own score of a source's best passage, for every source and not only the first few.
#[test]
fn a_source_s_reach_is_the_score_the_desk_gives_its_best_passage() {
    let question = "환불은 며칠 안에 끝나나요?";
    let texts = [
        vec!["환불은 영업일 3일 안에 돌려준다.", "환불 문의는 매장으로."],
        vec!["환불 담당 010-0000-1103"],
        vec!["원두는 서늘한 곳에 둔다."],
    ];
    let sources: Vec<Vec<SourcePassage>> = texts
        .iter()
        .map(|lines| {
            let lines = lines.iter().enumerate();
            lines
                .map(|(at, line)| SourcePassage::new(format!("l{at}"), (*line).to_string(), false))
                .collect()
        })
        .collect();
    let paths = ["sources/a.md", "sources/b.md", "sources/c.md"];
    let given: Vec<DeskSource<'_>> = paths
        .iter()
        .zip(&sources)
        .map(|(path, passages)| DeskSource { path, passages })
        .collect();
    let found = search_desk(
        &DeskQuestion {
            question,
            pages: &[],
            searched_sources: &paths,
            sources: &given,
            meaning: None,
        },
        || false,
    )
    .unwrap();
    let best = |source: usize| {
        let leads = found.leads.iter().filter_map(|lead| match lead.item {
            LeadItem::Source(lead) if lead.source == source => Some(lead.score),
            _ => None,
        });
        leads.fold(0.0, f64::max)
    };
    let terms = AskedTerms::of(question);
    let tallies: Vec<SourceTally> = sources.iter().map(|source| terms.tally(source)).collect();
    let reach = terms.reach(&tallies.iter().collect::<Vec<_>>());
    let scores: Vec<f64> = reach.iter().map(|source| source.best).collect();
    assert_eq!(scores, [best(0), best(1), best(2)]);
    let holding: Vec<usize> = reach.iter().map(|source| source.passages).collect();
    assert_eq!(holding, [2, 1, 0]);
    assert!(AskedTerms::of("왜?").is_empty());
}
