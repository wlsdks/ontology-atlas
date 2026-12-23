use std::collections::BTreeMap;

use super::*;

fn document(slug: &str, title: &str, summary: &str, tags: &[&str]) -> SearchDocument {
    SearchDocument {
        slug: slug.into(),
        path: format!("{slug}.md"),
        names: vec![title.into()],
        summary: summary.into(),
        tags: tags.iter().map(ToString::to_string).collect(),
    }
}

fn ranked(
    index: &DocumentIndex,
    query: &str,
    bodies: &BTreeMap<usize, DocumentBody>,
) -> Vec<(usize, f64)> {
    index
        .rank_until(query, 15, |_| true, bodies, || false)
        .unwrap()
        .into_iter()
        .map(|found| (found.position, found.score))
        .collect()
}

#[test]
fn a_title_outranks_a_slug_a_summary_and_a_tag() {
    let index = DocumentIndex::new([
        document("notes/a", "Ledger", "about refunds", &[]),
        document("notes/refund", "B", "", &[]),
        document("notes/c", "Refund flow", "", &[]),
        document("notes/d", "D", "", &["refund"]),
    ]);
    assert_eq!(
        ranked(&index, "  Refund ", &BTreeMap::new()),
        [(2, 100.0), (1, 25.0), (3, 15.0), (0, 14.0)]
    );
    assert!(ranked(&index, " \t", &BTreeMap::new()).is_empty());
}

#[test]
fn a_body_phrase_beats_scattered_words_and_shows_its_line() {
    let index = DocumentIndex::new([document("a", "A", "", &[]), document("b", "B", "", &[])]);
    let bodies = BTreeMap::from([
        (
            0,
            DocumentBody::of_note("---\nk: v\n---\nthe order\nflow ends"),
        ),
        (1, DocumentBody::of_note("flow and then order")),
    ]);
    let found = index
        .rank_until("order flow", 15, |_| true, &bodies, || false)
        .unwrap();
    assert_eq!(found[0].position, 0);
    let snippet = found[0].body.as_ref().unwrap();
    assert_eq!(snippet.text, "the order flow ends");
    assert_eq!(snippet.mark, Mark { start: 4, end: 14 });
    assert_eq!(found[1].position, 1);
}

#[test]
fn a_ranking_asks_whether_it_is_wanted_every_1024_documents() {
    let index =
        DocumentIndex::new((0..2050).map(|at| document(&format!("d/{at}"), "Order", "", &[])));
    let mut asked = 0;
    let stopped = index.rank_until(
        "order",
        15,
        |_| true,
        &BTreeMap::new(),
        || {
            asked += 1;
            asked == 2
        },
    );
    assert_eq!(stopped, Err(Stopped));
}

/// A word found only in the frontmatter shows its frontmatter line instead of dropping the hit.
#[test]
fn a_hit_reads_the_whole_file_when_the_body_lacks_a_word() {
    let text = "---\ndomain: [domains/search]\n---\nBody without it.";
    assert_eq!(DocumentBody::of_hit(text, "domains/search").text(), text);
    assert_eq!(
        DocumentBody::of_hit(text, "body").text(),
        "Body without it."
    );
}

/// A person reads the excerpt as words: a heading's `#`s go, a `#` inside a line stays.
#[test]
fn an_excerpt_has_no_heading_marks() {
    let body = "# 환불\n\nSee issue #12.\n## Who pays for the refund\nThe shop.";
    let start = utf16::len(&body[..body.find("pays").unwrap()]);
    let snippet = body_snippet(body, start, 4, 60);
    assert_eq!(
        snippet.text,
        "환불  See issue #12. Who pays for the refund The shop."
    );
    assert_eq!(
        utf16::prefix(&snippet.text, snippet.mark.end),
        "환불  See issue #12. Who pays"
    );
    // The window opens inside the marks.
    assert_eq!(body_snippet("a\n### Shop", 6, 4, 2).text, "…Shop");
    // Searched for, they are what is shown.
    assert_eq!(body_snippet("## Shop", 0, 2, 60).text, "## Shop");
}
