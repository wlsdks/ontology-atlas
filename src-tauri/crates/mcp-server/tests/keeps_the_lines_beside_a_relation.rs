//! A relation edit, a rename and a merge change the lines of the edge they name. What a person wrote
//! beside it in a form the reader does not carry (a comment, a note of several lines, a text where a
//! list belongs) stays, or the write is refused and no file changes.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program and plant and read the files a write leaves"
)]

mod support;

use serde_json::{Value, json};
use support::vault::Vault;

fn node(uid: char, slug: &str, kind: &str, extra: &str) -> String {
    let of = |length: usize| uid.to_string().repeat(length);
    format!(
        "---\nuid: {}-{}-4{}-8{}-{}\nslug: {slug}\nkind: {kind}\ntitle: {slug}\n{extra}---\n\nBody of {slug}.\n",
        of(8),
        of(4),
        of(3),
        of(3),
        of(12)
    )
}

/// A domain `domains/a` with `lines` in its frontmatter and three capabilities.
fn vault_with(lines: &str) -> Vault {
    let held = node('1', "domains/a", "domain", lines);
    let capability = |uid, slug: &str| node(uid, slug, "capability", "domain: domains/a\n");
    Vault::start(
        &[
            ("domains/a.md", &held),
            ("capabilities/x.md", &capability('2', "capabilities/x")),
            ("capabilities/y.md", &capability('3', "capabilities/y")),
            ("capabilities/z.md", &capability('4', "capabilities/z")),
        ],
        &[],
    )
}

fn assert_holds(vault: &Vault, lines: &str, name: &str) {
    assert_eq!(
        vault.file("vault/domains/a.md"),
        Some(node('1', "domains/a", "domain", lines)),
        "{name}"
    );
}

fn add_y() -> Value {
    json!({"relations": [{"from": "domains/a", "to": "capabilities/y", "type": "capabilities", "why": "new why"}]})
}

fn remove_x() -> Value {
    json!({"from": "domains/a", "to": "capabilities/x", "type": "capabilities", "confirm": true})
}

const COMMENTED: &str =
    "capabilities:\n  # ana: split refunds out later\n  - capabilities/x\n  - capabilities/z\n";
const BLOCK_NOTE: &str = "capabilities: [capabilities/x]\nrelation_notes:\n  # ana: not before March\n  capabilities/x: |\n    A long rationale\n    over two lines\n  capabilities/z: short\n";

#[test]
fn an_added_relation_leaves_every_other_line_of_its_list_and_notes() {
    for (name, held, after) in [
        (
            "a comment in the list",
            COMMENTED,
            "capabilities:\n  # ana: split refunds out later\n  - capabilities/x\n  - capabilities/y\n  - capabilities/z\nrelation_notes: { capabilities/y: new why }\n",
        ),
        (
            "a note of several lines and a comment beside it",
            BLOCK_NOTE,
            "capabilities: [capabilities/x, capabilities/y]\nrelation_notes:\n  # ana: not before March\n  capabilities/x: |\n    A long rationale\n    over two lines\n  capabilities/z: short\n  capabilities/y: new why\n",
        ),
        (
            "words under an item",
            "capabilities:\n  - capabilities/x\n    why: a person's words\n",
            "capabilities:\n  - capabilities/x\n    why: a person's words\n  - capabilities/y\nrelation_notes: { capabilities/y: new why }\n",
        ),
    ] {
        let mut vault = vault_with(held);
        let answer = vault.call("add_relations", &add_y());
        assert_eq!(
            answer.body["relations"][0]["ok"], true,
            "{name}: {answer:?}"
        );
        assert_holds(&vault, after, name);
    }
}

#[test]
fn a_removed_relation_takes_its_own_line_and_note_and_says_the_whole_note() {
    let mut vault = vault_with(COMMENTED);
    let answer = vault.call("remove_relation", &remove_x());
    assert_eq!(answer.body["ok"], true, "{answer:?}");
    let after = COMMENTED.replace("  - capabilities/x\n", "");
    assert_holds(&vault, &after, "a comment");

    let mut vault = vault_with(BLOCK_NOTE);
    let answer = vault.call("remove_relation", &remove_x());
    assert_eq!(
        answer.body["removedRationale"],
        "A long rationale\nover two lines"
    );
    assert_holds(
        &vault,
        "capabilities: []\nrelation_notes:\n  # ana: not before March\n  capabilities/z: short\n",
        "a note of several lines",
    );
}

/// The note of an edge that moves to another node keeps every line it has.
#[test]
fn a_replaced_relation_takes_its_note_along_whole() {
    let mut vault = vault_with(BLOCK_NOTE);
    let mut arguments = remove_x();
    arguments["replaceWith"] = json!({"to": "capabilities/y", "type": "capabilities"});
    let answer = vault.call("remove_relation", &arguments);
    assert_eq!(answer.body["ok"], true, "{answer:?}");
    let after = BLOCK_NOTE.replace("capabilities/x", "capabilities/y");
    assert_holds(&vault, &after, "a moved note");
}

#[test]
fn what_would_be_lost_is_refused_with_the_reason_and_nothing_is_written() {
    let nested = "capabilities:\n  - capabilities/x\n    why: a person's words\n";
    for (name, held, tool, arguments, says) in [
        (
            "a text where a list belongs",
            "capabilities: capabilities/x, capabilities/z\n",
            "add_relations",
            add_y(),
            "capabilities: holds text",
        ),
        (
            "a text where the notes belong",
            "capabilities: [capabilities/x]\nrelation_notes: see the design doc\n",
            "add_relations",
            add_y(),
            "relation_notes: holds text",
        ),
        (
            "words under the item that goes",
            nested,
            "remove_relation",
            remove_x(),
            "capabilities/x in capabilities: has lines under it",
        ),
    ] {
        let mut vault = vault_with(held);
        let answer = vault.call(tool, &arguments);
        let failure = answer.body.pointer("/relations/0").unwrap_or(&answer.body);
        assert_eq!(failure["ok"], false, "{name}: {answer:?}");
        let error = failure["error"].as_str().unwrap_or_default();
        assert!(
            error.contains(says) && error.contains("\"domains/a\" was not changed"),
            "{name}: {error}"
        );
        assert_holds(&vault, held, name);
    }
    // A removal leaves notes that are a text alone: it names no edge.
    let held = "capabilities: [capabilities/x]\nrelation_notes: see the design doc\n";
    let mut vault = vault_with(held);
    let answer = vault.call("remove_relation", &remove_x());
    assert_eq!(answer.body["ok"], true, "{answer:?}");
    assert_holds(&vault, &held.replace("[capabilities/x]", "[]"), "kept");
}

#[test]
fn a_rename_moves_a_name_on_its_own_line_in_every_referrer() {
    let held = "capabilities:\n  # the order matters to the deck\n  - capabilities/z\n  - capabilities/y\nrelation_notes:\n  capabilities/z: |\n    Why z matters, in two\n    long sentences.\n  capabilities/y: short\n";
    let mut vault = vault_with(held);
    let answer = vault.call(
        "rename_concept",
        &json!({"oldSlug": "capabilities/z", "newSlug": "capabilities/zz", "confirm": true}),
    );
    assert_eq!(answer.body["ok"], true, "{answer:?}");
    assert_eq!(
        answer.body["backlinkUpdates"]["updates"][0]["keys"],
        json!(["capabilities", "relation_notes"])
    );
    assert_holds(
        &vault,
        &held.replace("capabilities/z", "capabilities/zz"),
        "a rename",
    );
}

/// One referrer that cannot be rewritten stops the whole rename, and the refusal names it.
#[test]
fn a_merge_that_would_lose_a_note_is_refused_whole_and_names_the_file() {
    let held = "capabilities: [capabilities/y, capabilities/z]\nrelation_notes: { capabilities/y: about y, capabilities/z: ana's note about z }\n";
    let mut vault = vault_with(held);
    vault.plant(
        "vault/memo.md",
        &node('5', "memo", "document", "relates: [capabilities/z]\n"),
    );
    let memo = vault.file("vault/memo.md");
    for confirm in [false, true] {
        let mtime = vault.modified_ms("vault/capabilities/z.md");
        let answer = vault.call(
            "merge_concepts",
            &json!({"fromSlug": "capabilities/z", "intoSlug": "capabilities/y", "confirm": confirm, "expected_mtime": mtime}),
        );
        assert!(answer.is_error, "{answer:?}");
        let error = answer.body["error"].as_str().unwrap_or_default();
        assert!(
            error.contains("In \"domains/a\": relation_notes: holds one note about capabilities/y and another about capabilities/z")
                && error.starts_with("Nothing was changed"),
            "{error}"
        );
        assert_holds(&vault, held, "a merge");
        assert_eq!(vault.file("vault/memo.md"), memo);
        assert!(vault.file("vault/capabilities/z.md").is_some());
    }
    // The same note about both is one note.
    let same = held.replace("ana's note about z", "about y");
    let mut vault = vault_with(&same);
    let mtime = vault.modified_ms("vault/capabilities/z.md");
    let merged = vault.call(
        "merge_concepts",
        &json!({"fromSlug": "capabilities/z", "intoSlug": "capabilities/y", "confirm": true, "expected_mtime": mtime}),
    );
    assert_eq!(merged.body["ok"], true, "{merged:?}");
    assert_holds(
        &vault,
        "capabilities: [capabilities/y]\nrelation_notes: { capabilities/y: about y }\n",
        "one note",
    );
}

/// The survivor's own reference to the absorbed node goes, and its note is given back in the answer.
#[test]
fn a_merge_says_the_note_the_survivor_had_about_the_absorbed_node() {
    let mut vault = vault_with("");
    vault.plant(
        "vault/capabilities/y.md",
        &node(
            '3',
            "capabilities/y",
            "capability",
            "domain: domains/a\nrelates: [capabilities/z]\nrelation_notes: { capabilities/z: ana sees them as one }\n",
        ),
    );
    let mtime = vault.modified_ms("vault/capabilities/z.md");
    let merged = vault.call(
        "merge_concepts",
        &json!({"fromSlug": "capabilities/z", "intoSlug": "capabilities/y", "confirm": true, "expected_mtime": mtime}),
    );
    assert_eq!(merged.body["ok"], true, "{merged:?}");
    let warnings = merged.body["warnings"].to_string();
    assert!(warnings.contains("ana sees them as one"), "{merged:?}");
}
