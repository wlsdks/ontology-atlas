//! The documents palette's ranking equals what the app's TypeScript ranked: 2,000 recorded queries
//! over five folders, by names alone and with the files an index handed it, and every call the
//! TypeScript unit tests made. Order, score, and each mark. The TypeScript kept a heading's `#`s in
//! an excerpt; a recorded excerpt is compared without them.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

mod support;

use std::collections::BTreeMap;

use name_match::{
    DocumentBody, DocumentIndex, DocumentMatch, SearchDocument, body_snippet,
    strip_frontmatter_block,
};
use serde_json::{Value, json};
use support::{number, recorded, test_calls, text, texts};

const FOLDERS: [(&str, &[u8]); 5] = [
    (
        "docs-ontology",
        include_bytes!("recorded/documents-docs-ontology.json.gz"),
    ),
    (
        "storefront-en",
        include_bytes!("recorded/documents-storefront-en.json.gz"),
    ),
    (
        "storefront-ko",
        include_bytes!("recorded/documents-storefront-ko.json.gz"),
    ),
    (
        "starter-vault-ko",
        include_bytes!("recorded/documents-starter-vault-ko.json.gz"),
    ),
    (
        "generated-2000",
        include_bytes!("recorded/documents-generated-2000.json.gz"),
    ),
];
const TEST_CALLS: &[u8] = include_bytes!("recorded/test-calls.json.gz");

/// A recorded excerpt and its mark without the `#`s that open a heading, whose line breaks the
/// recorder had already made spaces.
fn without_heading_marks(text: &str, start: usize, end: usize) -> (String, usize, usize) {
    let units: Vec<char> = text.chars().collect();
    let mut kept = String::new();
    let (mut at, mut read, mut dropped) = (0, 0, 0);
    while at < units.len() {
        let count = units[at..].iter().take_while(|&&unit| unit == '#').count();
        let opens = at == 0 || matches!(units[at - 1], ' ' | '…');
        let closes = matches!(units.get(at + count), Some(' ' | '…'));
        let length = count + usize::from(units.get(at + count) == Some(&' '));
        if count > 0 && opens && closes && (read + length <= start || read >= end) {
            if read < start {
                dropped += length;
            }
            at += length;
            read += length;
        } else {
            kept.push(units[at]);
            read += units[at].len_utf16();
            at += 1;
        }
    }
    (kept, start - dropped, end - dropped)
}

fn recorded_excerpt(excerpt: &Value) -> Value {
    let Some(row) = excerpt.as_array() else {
        return Value::Null;
    };
    let (text, start, end) = without_heading_marks(text(&row[0]), number(&row[1]), number(&row[2]));
    json!([text, start, end])
}

/// Cut inside a heading's marks, the recorder kept the space after them and no sign of what it was.
fn same_excerpt(want: &Value, got: &Value) -> bool {
    let after_marks = || {
        let rest = want[0].as_str()?.strip_prefix("… ")?;
        Some(json!([
            format!("…{rest}"),
            number(&want[1]) - 1,
            number(&want[2]) - 1
        ]))
    };
    want == got || after_marks().as_ref() == Some(got)
}

/// The same for the way the unit tests recorded it.
fn recorded_hit(hit: &Value) -> Value {
    if hit.is_null() {
        return Value::Null;
    }
    let (text, start, end) = without_heading_marks(
        text(&hit["text"]),
        number(&hit["hit"]["start"]),
        number(&hit["hit"]["end"]),
    );
    json!({"text": text, "hit": {"start": start, "end": end}})
}

/// A row as the recorder wrote it: position, score, title and summary marks, body snippet.
fn row_of(found: &DocumentMatch) -> Value {
    let mark = |mark: Option<name_match::Mark>| mark.map(|mark| json!([mark.start, mark.end]));
    json!([
        found.position,
        found.score,
        mark(found.title),
        mark(found.summary),
        found
            .body
            .as_ref()
            .map(|body| json!([body.text, body.mark.start, body.mark.end])),
    ])
}

/// Scores as numbers JSON can compare: the recorder printed doubles, serde reads them back exactly.
fn same(recorded: &Value, rows: &[DocumentMatch]) -> bool {
    let rows: Vec<Value> = rows.iter().map(row_of).collect();
    recorded.as_array().unwrap().len() == rows.len()
        && recorded
            .as_array()
            .unwrap()
            .iter()
            .zip(&rows)
            .all(|(want, got)| {
                want[0] == got[0]
                    && want[1].as_f64() == got[1].as_f64()
                    && want[2] == got[2]
                    && want[3] == got[3]
                    && same_excerpt(&recorded_excerpt(&want[4]), &got[4])
            })
}

#[test]
fn every_recorded_palette_query_ranks_as_the_typescript_did() {
    let mut differing = Vec::new();
    let mut asked = 0;
    for (folder, gzipped) in FOLDERS {
        let recorded = recorded(gzipped);
        let documents =
            DocumentIndex::new(recorded["documents"].as_array().unwrap().iter().map(|row| {
                SearchDocument {
                    slug: text(&row[0]).into(),
                    path: text(&row[1]).into(),
                    names: std::iter::once(text(&row[2]).to_string())
                        .chain(texts(&row[3]))
                        .collect(),
                    summary: text(&row[4]).into(),
                    tags: texts(&row[5]),
                }
            }));
        for ask in recorded["asked"].as_array().unwrap() {
            asked += 1;
            let query = text(&ask[0]);
            let limit = number(&ask[1]);
            let names = documents
                .rank_until(query, limit, |_| true, &BTreeMap::new(), || false)
                .unwrap();
            if !same(&ask[3], &names) {
                differing.push(format!(
                    "{folder} {query:?} by names:\n  want {}\n  got  {}",
                    ask[3],
                    json!(names.iter().map(row_of).collect::<Vec<_>>())
                ));
            }
            if ask[4].is_null() {
                continue;
            }
            let trimmed = answer_format::whitespace::trim(query);
            let bodies: BTreeMap<usize, DocumentBody> = ask[2]
                .as_array()
                .unwrap()
                .iter()
                .map(|position| {
                    let position = number(position);
                    let file = text(&recorded["files"][position.to_string()]);
                    (position, DocumentBody::of_hit(file, trimmed))
                })
                .collect();
            let with_bodies = documents
                .rank_until(query, limit, |_| true, &bodies, || false)
                .unwrap();
            if !same(&ask[4], &with_bodies) {
                differing.push(format!(
                    "{folder} {query:?} with bodies:\n  want {}\n  got  {}",
                    ask[4],
                    json!(with_bodies.iter().map(row_of).collect::<Vec<_>>())
                ));
            }
        }
    }
    assert!(asked >= 2000, "only {asked} queries recorded");
    assert!(
        differing.is_empty(),
        "{} of {asked} differ:\n{}",
        differing.len(),
        differing
            .iter()
            .take(8)
            .cloned()
            .collect::<Vec<_>>()
            .join("\n")
    );
}

/// A recorded document as the snapshot carries it.
fn snapshot_document(doc: &Value) -> SearchDocument {
    let display = doc["display"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|entry| {
            let value = answer_format::whitespace::trim(entry[1].as_str()?);
            (!value.is_empty()).then(|| value.to_string())
        });
    let summary = [&doc["description"], &doc["definitionPreview"]]
        .into_iter()
        .map(text)
        .find(|summary| !summary.is_empty())
        .unwrap_or_default();
    SearchDocument {
        slug: text(&doc["slug"]).into(),
        path: text(&doc["path"]).into(),
        names: std::iter::once(text(&doc["title"]).to_string())
            .chain(display)
            .collect(),
        summary: summary.into(),
        tags: texts(&doc["tags"]),
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
#[test]
fn every_ranking_the_unit_tests_asked_for_answers_as_the_typescript_did() {
    let calls = recorded(TEST_CALLS);
    let mut differing = Vec::new();
    let mut asked = 0;
    for call in test_calls(&calls, "search", "searchDocs") {
        asked += 1;
        let [query, docs, ..] = &call["args"].as_array().unwrap()[..] else {
            panic!()
        };
        let docs: Vec<&Value> = docs
            .as_array()
            .unwrap()
            .iter()
            .map(|doc| &doc["doc"])
            .collect();
        // A request carries a whole count. The tests also try `Infinity` and `NaN` (both printed
        // null), fractions and negative limits on the TypeScript; none of those can be sent.
        let limit = match call["args"].get(2) {
            None => 30,
            Some(limit) => match limit.as_u64() {
                Some(limit) => usize::try_from(limit).unwrap(),
                None => continue,
            },
        };
        let by_slug: BTreeMap<&str, &str> = call["args"]
            .get(3)
            .and_then(|index| index["map"].as_array())
            .map_or_default(|entries| {
                entries
                    .iter()
                    .map(|entry| (text(&entry[0]), text(&entry[1]["raw"])))
                    .collect()
            });
        let bodies: BTreeMap<usize, DocumentBody> = docs
            .iter()
            .enumerate()
            .filter_map(|(position, doc)| {
                by_slug
                    .get(text(&doc["slug"]))
                    .map(|raw| (position, DocumentBody::of_body(raw)))
            })
            .collect();
        let index = DocumentIndex::new(docs.iter().map(|doc| snapshot_document(doc)));
        let found = index
            .rank_until(text(query), limit, |_| true, &bodies, || false)
            .unwrap();
        let got: Vec<Value> = found
            .iter()
            .map(|found| {
                json!({
                    "slug": docs[found.position]["slug"],
                    "score": found.score,
                    "titleHit": found.title.map(|mark| json!({"start": mark.start, "end": mark.end})),
                    "summaryHit": found.summary.map(|mark| json!({"start": mark.start, "end": mark.end})),
                    "bodyHit": found.body.as_ref().map(|body| json!({"text": body.text, "hit": {"start": body.mark.start, "end": body.mark.end}})),
                })
            })
            .collect();
        let want: Vec<Value> = call["answer"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| {
                json!({
                    "slug": row["doc"]["doc"]["slug"], "score": row["score"], "titleHit": row["titleHit"],
                    "summaryHit": row["summaryHit"], "bodyHit": row["bodyHit"],
                })
            })
            .collect();
        let equal = want.len() == got.len()
            && want.iter().zip(&got).all(|(want, got)| {
                want["slug"] == got["slug"]
                    && want["score"].as_f64() == got["score"].as_f64()
                    && want["titleHit"] == got["titleHit"]
                    && want["summaryHit"] == got["summaryHit"]
                    && recorded_hit(&want["bodyHit"]) == got["bodyHit"]
            });
        if !equal {
            differing.push(format!(
                "{query}:\n  want {}\n  got  {}",
                json!(want),
                json!(got)
            ));
        }
    }
    for call in test_calls(&calls, "search", "extractBodySnippet") {
        asked += 1;
        let args = call["args"].as_array().unwrap();
        let context = args
            .get(3)
            .and_then(Value::as_u64)
            .map_or(60, |context| usize::try_from(context).unwrap());
        let snippet = body_snippet(text(&args[0]), number(&args[1]), number(&args[2]), context);
        let got = json!({"text": snippet.text, "hit": {"start": snippet.mark.start, "end": snippet.mark.end}});
        if got != recorded_hit(&call["answer"]) {
            differing.push(format!(
                "snippet {}: want {} got {got}",
                args[0], call["answer"]
            ));
        }
    }
    for call in test_calls(&calls, "body-index", "buildBodyEntry") {
        asked += 1;
        let body = DocumentBody::of_note(text(&call["args"][0]));
        if body.text() != text(&call["answer"]["raw"])
            || body.lower() != text(&call["answer"]["lower"])
        {
            differing.push(format!("body entry of {}", call["args"][0]));
        }
    }
    for call in test_calls(&calls, "body-index", "stripFrontmatterBlock") {
        asked += 1;
        if strip_frontmatter_block(text(&call["args"][0])) != text(&call["answer"]) {
            differing.push(format!("frontmatter strip of {}", call["args"][0]));
        }
    }
    assert!(asked > 300, "only {asked} calls recorded");
    assert!(
        differing.is_empty(),
        "{} of {asked} differ:\n{}",
        differing.len(),
        differing
            .iter()
            .take(8)
            .cloned()
            .collect::<Vec<_>>()
            .join("\n")
    );
}
