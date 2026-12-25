//! The map reads a reference by the rule the graph, the backlinks and the agents read it by
//! (`ReferenceIndex`), and shows a relation's reason on that relation alone.

mod support;

use serde_json::Value;
use support::TestVault;

/// The relations drawn from `from`, as the id each leads to and the reason it shows.
fn drawn(vault: &TestVault, from: &str) -> Vec<(String, Option<String>)> {
    let text = |row: &Value, key: &str| row.get(key).and_then(Value::as_str).map(str::to_string);
    let lists = vault.cold();
    let relations = lists.get("relations").and_then(Value::as_array);
    let mut found: Vec<_> = relations
        .expect("relations")
        .iter()
        .filter(|row| text(row, "from").as_deref() == Some(from))
        .filter_map(|row| Some((text(row, "to")?, text(row, "label"))))
        .collect();
    found.sort();
    found
}

#[test]
fn a_whole_slug_names_its_own_note_though_another_ends_with_it() {
    let vault = TestVault::with(&[
        ("first.md", "---\nkind: project\ntitle: First\n---\n"),
        ("domains/first.md", "---\nkind: domain\ntitle: First\n---\n"),
        (
            "domains/auth/session.md",
            "---\nkind: domain\ntitle: Session\n---\n",
        ),
        (
            "elements/part.md",
            "---\nkind: element\ntitle: Part\nrelates: [first, auth/session]\n---\n",
        ),
    ]);
    let to: Vec<String> = drawn(&vault, "element:part")
        .into_iter()
        .map(|(to, _)| to)
        .collect();
    assert_eq!(to, ["domain:session", "project:first"]);
}

#[test]
fn a_reason_is_shown_on_the_relation_it_is_about_and_on_no_other() {
    let vault = TestVault::with(&[
        ("domains/shop.md", "---\nkind: domain\ntitle: Shop\n---\n"),
        (
            "capabilities/search.md",
            "---\nkind: capability\ntitle: Search\n---\n",
        ),
        (
            "elements/search.md",
            "---\nkind: element\ntitle: Search\n---\n",
        ),
        (
            "capabilities/browse.md",
            "---\nkind: capability\ntitle: Browse\ndependencies: [capabilities/search, elements/search]\nrelation_notes:\n  capabilities/search: Asks it for the rows.\n---\n",
        ),
    ]);
    assert_eq!(
        drawn(&vault, "capability:browse"),
        [
            (
                "capability:search".to_string(),
                Some("Asks it for the rows.".to_string())
            ),
            ("element:search".to_string(), None),
        ]
    );
}
