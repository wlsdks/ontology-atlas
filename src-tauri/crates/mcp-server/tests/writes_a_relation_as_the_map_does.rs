//! A relation a person draws on the map and the same relation an agent adds with `add_relations`
//! leave the same bytes in the source note, for every row of `tests/fixtures/relation-write-cases.json`
//! (decision 15 of `docs/specs/2026-11-20-first-map-at-scale-and-by-hand.md`).

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests read the shared case table and the files a write leaves"
)]

mod support;

use serde::Deserialize;
use serde_json::json;
use support::vault::Vault;
use vault_document::{Names, ReferenceIndex};
use vault_edit::{EditorRelation, editor_relation_change};

#[derive(Deserialize)]
struct Table {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    source: Note,
    target: Note,
    others: Vec<Note>,
    /// The map's name for the relation (`dependsOn`).
    hand: String,
    /// `add_relations`' name for it (`depends_on`).
    mcp: String,
    why: String,
}

#[derive(Deserialize)]
struct Note {
    slug: String,
    kind: String,
    frontmatter: Vec<String>,
}

fn uid(index: usize) -> String {
    format!("00000000-0000-4000-8000-{index:012}")
}

fn text_of(note: &Note, index: usize) -> String {
    let lines = note.frontmatter.join("\n");
    format!(
        "---\nuid: {}\nslug: {}\nkind: {}\n{lines}\n---\n\n{} says what it is.\n",
        uid(index),
        note.slug,
        note.kind,
        note.slug
    )
}

fn cases() -> Vec<Case> {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../tests/fixtures/relation-write-cases.json"
    );
    let text = std::fs::read_to_string(path).expect("the shared case table");
    serde_json::from_str::<Table>(&text)
        .expect("the case table's rows")
        .cases
}

#[test]
fn a_relation_drawn_on_the_map_leaves_the_bytes_add_relations_leaves() {
    for case in cases() {
        let notes: Vec<&Note> = [&case.source, &case.target]
            .into_iter()
            .chain(case.others.iter())
            .collect();
        let texts: Vec<(String, String)> = notes
            .iter()
            .enumerate()
            .map(|(index, note)| (format!("{}.md", note.slug), text_of(note, index + 1)))
            .collect();
        let before = texts[0].1.clone();

        let names = notes.iter().map(|note| Names {
            slug: note.slug.as_str().into(),
            declared: None,
            target: note.slug.as_str(),
        });
        let by_hand = editor_relation_change(
            &ReferenceIndex::of_names(names),
            &before,
            None,
            EditorRelation {
                relation: &case.hand,
                target: &case.target.slug,
                target_kind: Some(&case.target.kind),
            },
            &case.why,
        )
        .unwrap_or_else(|refusal| panic!("{}: the map refused: {refusal:?}", case.name));

        let files: Vec<(&str, &str)> = texts
            .iter()
            .map(|(path, text)| (path.as_str(), text.as_str()))
            .collect();
        let mut vault = Vault::start(&files, &[]);
        let mut relation =
            json!({"from": case.source.slug, "to": case.target.slug, "type": case.mcp});
        if !case.why.is_empty() {
            relation["why"] = json!(case.why);
        }
        let answer = vault.call("add_relations", &json!({ "relations": [relation] }));
        assert_eq!(
            answer.body["relations"][0]["ok"], true,
            "{}: {answer:?}",
            case.name
        );
        let by_mcp = vault
            .file(&format!("vault/{}.md", case.source.slug))
            .expect("the source note");

        assert_ne!(by_hand, before, "{}: the map changed nothing", case.name);
        assert_eq!(by_hand, by_mcp, "{}", case.name);
    }
}
