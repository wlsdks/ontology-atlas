//! The orders a compile promises whatever order the vault lists its files in: identity faults by
//! uid, and edges by their text with ties kept in vault order. Answers and `graphHash` are built
//! from these orders, so a change to one is a change to every answer.

mod support;

use ontology_graph::{IdentityFault, compile};
use support::{plant, uid};

const TIES: usize = 60;

fn file(slug: &str, number: usize, extra: &str) -> (String, String) {
    (
        format!("{slug}.md"),
        format!(
            "---\nuid: {}\nkind: capability\ntitle: {slug}\n{extra}---\n\nBody.\n",
            uid(number)
        ),
    )
}

fn faults(files: &[(String, String)]) -> Vec<IdentityFault> {
    let planted = plant(files);
    let error = compile(&planted.documents).expect_err("a vault with identity faults is refused");
    error.faults().to_vec()
}

fn slugs(names: &[&str]) -> Vec<String> {
    names
        .iter()
        .map(|name| format!("capabilities/{name}"))
        .collect()
}

#[test]
fn duplicate_uids_are_named_in_uid_order_not_file_order() {
    let found = faults(&[
        file("capabilities/a", 2, ""),
        file("capabilities/b", 2, ""),
        file("capabilities/c", 1, ""),
        file("capabilities/d", 1, ""),
    ]);
    assert_eq!(
        found,
        vec![
            IdentityFault::DuplicateUid {
                slugs: slugs(&["c", "d"])
            },
            IdentityFault::DuplicateUid {
                slugs: slugs(&["a", "b"])
            },
        ]
    );
}

#[test]
fn merged_uid_faults_are_named_in_uid_order_with_a_collision_listed_once() {
    let found = faults(&[
        file(
            "capabilities/e",
            3,
            &format!("merged_uids: [{}, {}]\n", uid(9), uid(7)),
        ),
        file("capabilities/f", 4, &format!("merged_uids: [{}]\n", uid(7))),
        file("capabilities/g", 9, ""),
    ]);
    assert_eq!(
        found,
        vec![
            IdentityFault::DuplicateMergedUid {
                slugs: slugs(&["e", "f"])
            },
            IdentityFault::PrimaryMergedUidCollision {
                merged_slugs: slugs(&["e"])
            },
        ]
    );
}

#[test]
fn edges_whose_text_collates_equal_keep_vault_order() {
    // Soft hyphens are ignored by collation, so every `a…b` edge sorts as one text. The `ac`…`az`
    // edges sort after them but are read between them, so a sort that does not keep ties in place
    // has to move them.
    let mut files: Vec<(String, String)> = (0..TIES)
        .map(|count| {
            let slug = format!("capabilities/a{}b", "\u{ad}".repeat(count));
            file(&slug, count + 1, "depends_on: [capabilities/x]\n")
        })
        .collect();
    for (at, letter) in ('c'..='z').enumerate() {
        let slug = format!("capabilities/a{letter}");
        files.push(file(&slug, TIES + 1 + at, "depends_on: [capabilities/x]\n"));
    }
    files.push(file("capabilities/x", 1_000, ""));
    let planted = plant(&files);
    let is_tie = |slug: &str| slug.ends_with('b');
    let ties_in_vault: Vec<&str> = planted
        .documents
        .iter()
        .map(vault_document::LoadedDocument::slug)
        .filter(|slug| is_tie(slug))
        .collect();
    let graph = compile(&planted.documents).expect("compiles");
    let from: Vec<String> = graph
        .edge_ids()
        .map(|id| graph.edge_view(id).from_slug().to_string())
        .collect();
    assert_eq!(ties_in_vault.len(), TIES);
    let first: Vec<&str> = from.iter().take(TIES).map(String::as_str).collect();
    assert_eq!(first, ties_in_vault);
}
