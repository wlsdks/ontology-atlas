//! `patch_concept` sets whole keys. What a person wrote in them that a read does not show (a comment,
//! a note of several lines, words under an item) stays in the file, or is given back in the answer, or
//! the patch is refused and no file changes.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program and plant and read the files a write leaves"
)]

mod support;

use serde_json::{Value, json};
use support::vault::{Answer, Vault};

fn node(uid: char, slug: &str, extra: &str) -> String {
    let of = |length: usize| uid.to_string().repeat(length);
    format!(
        "---\nuid: {}-{}-4{}-8{}-{}\nslug: {slug}\nkind: document\ntitle: {slug}\n{extra}---\n\nBody of {slug}.\n",
        of(8),
        of(4),
        of(3),
        of(3),
        of(12)
    )
}

fn vault_with(lines: &str) -> Vault {
    let files = [
        ("a.md", node('1', "a", lines)),
        ("b.md", node('2', "b", "")),
        ("c.md", node('3', "c", "")),
        ("d.md", node('4', "d", "")),
    ];
    let files: Vec<(&str, &str)> = files
        .iter()
        .map(|(path, text)| (*path, text.as_str()))
        .collect();
    Vault::start(&files, &[])
}

fn revision(vault: &mut Vault, slug: &str) -> Value {
    let read = vault.call("get_concepts", &json!({"slugs": [slug], "body": "full"}));
    read.body
        .pointer("/concepts/0/revision")
        .cloned()
        .expect("a full read answers a revision")
}

/// A guarded patch of `a`, as an agent makes one after a full read.
fn patch(vault: &mut Vault, frontmatter: &Value) -> Answer {
    let revision = revision(vault, "a");
    vault.call(
        "patch_concept",
        &json!({"slug": "a", "frontmatter": frontmatter, "expected_revision": revision}),
    )
}

fn assert_holds(vault: &Vault, lines: &str) {
    assert_eq!(vault.file("vault/a.md"), Some(node('1', "a", lines)));
}

fn notice(answer: &Value) -> &str {
    answer
        .get("notice")
        .and_then(Value::as_str)
        .unwrap_or_default()
}

const RELATES: &str =
    "relates:\n  # keep b first, the deck depends on it\n  - b\n  - c # ask ana\n";

#[test]
fn a_list_keeps_its_comments_and_the_answer_gives_back_the_one_that_goes() {
    let mut vault = vault_with(RELATES);
    let answer = patch(&mut vault, &json!({"relates": ["b", "d"]}));
    assert_eq!(answer.body["ok"], true, "{answer:?}");
    assert_holds(
        &vault,
        "relates:\n  # keep b first, the deck depends on it\n  - b\n  - d\n",
    );
    let said = notice(&answer.body);
    assert!(
        said.contains("out of a.md") && said.ends_with("\nline 9: # ask ana"),
        "{said}"
    );

    let mut vault = vault_with(RELATES);
    let answer = patch(&mut vault, &json!({"relates": null, "status": "open"}));
    assert_holds(&vault, "status: open\n");
    assert!(
        notice(&answer.body)
            .ends_with("\nline 7: # keep b first, the deck depends on it\nline 9: # ask ana"),
        "{answer:?}"
    );
}

const NOTES: &str = "relates: [b, c]\nrelation_notes:\n  # ana wrote these\n  b: |\n    A long reason\n    in two lines\n  c: short\n";

#[test]
fn a_note_of_several_lines_stays_when_sent_as_read_and_is_never_replaced() {
    let mut vault = vault_with(NOTES);
    let answer = patch(
        &mut vault,
        &json!({"relation_notes": {"b": "|", "c": "longer"}}),
    );
    assert_eq!(answer.body["ok"], true, "{answer:?}");
    assert_eq!(notice(&answer.body), "");
    assert_holds(&vault, &NOTES.replace("c: short", "c: longer"));

    for sent in [
        json!({"b": "mine", "c": "short"}),
        json!({"c": "short"}),
        Value::Null,
    ] {
        let mut vault = vault_with(NOTES);
        let answer = patch(
            &mut vault,
            &json!({"status": "open", "relation_notes": sent}),
        );
        assert!(answer.is_error, "{answer:?}");
        let error = answer.body["error"].as_str().unwrap_or_default();
        assert!(
            error.starts_with(
                "\"a\" was not changed: line 9: b in relation_notes: holds a text of several lines"
            ),
            "{error}"
        );
        assert_holds(&vault, NOTES);
    }
}

#[test]
fn a_comment_after_a_scalar_is_given_back() {
    let mut vault = vault_with("status: draft # ana: hold until March\n");
    let answer = patch(&mut vault, &json!({"status": "final"}));
    assert_holds(&vault, "status: final\n");
    assert!(
        notice(&answer.body).ends_with("\nline 6: # ana: hold until March"),
        "{answer:?}"
    );
}

#[test]
fn a_list_that_a_read_shows_as_text_is_refused_and_one_shown_whole_is_replaced() {
    let held = "relates: # in this order\n  - b\n  - c\n";
    let mut vault = vault_with(held);
    let answer = patch(&mut vault, &json!({"relates": ["b", "d"]}));
    assert!(answer.is_error, "{answer:?}");
    assert!(
        answer.body["error"]
            .as_str()
            .unwrap_or_default()
            .contains("line 7: relates: is read as one line and has more under it"),
        "{answer:?}"
    );
    assert_holds(&vault, held);

    let mut vault = vault_with("relates: b, c\n");
    let answer = patch(&mut vault, &json!({"relates": ["b", "c"]}));
    assert_eq!(answer.body["ok"], true, "{answer:?}");
    assert_holds(&vault, "relates: [b, c]\n");
}

#[test]
fn each_row_of_patches_gives_back_its_own_comment_and_one_refused_row_stops_all() {
    let mut vault = vault_with(RELATES);
    let other = node('2', "b", "status: draft # later\n");
    vault.plant("vault/b.md", &other);
    let rows = |vault: &mut Vault, relates: Value| {
        let (a, b) = (revision(vault, "a"), revision(vault, "b"));
        json!({"patches": [
            {"slug": "a", "frontmatter": {"relates": relates}, "expected_revision": a},
            {"slug": "b", "frontmatter": {"status": "final"}, "expected_revision": b},
        ]})
    };
    let sent = rows(&mut vault, json!(["b"]));
    let answer = vault.call("patch_concept", &sent);
    let notice_of = |row: usize| notice(&answer.body["patches"][row]).to_string();
    assert!(notice_of(0).ends_with("a.md with the values it replaced, and the file holds it no more. Tell the human, or keep what still matters in the body.\nline 9: # ask ana"), "{answer:?}");
    assert!(notice_of(1).ends_with("\nline 6: # later"), "{answer:?}");

    vault.plant("vault/b.md", &other);
    vault.plant(
        "vault/a.md",
        &node('1', "a", "relates:\n  - b\n    why: ana's words\n"),
    );
    let sent = rows(&mut vault, json!(["c"]));
    let answer = vault.call("patch_concept", &sent);
    assert!(answer.is_error, "{answer:?}");
    let error = answer.body["error"].as_str().unwrap_or_default();
    assert!(
        error.starts_with(
            "patches[0] (a): \"a\" was not changed: line 8: b in relates: has lines under it"
        ),
        "{error}"
    );
    assert_holds(&vault, "relates:\n  - b\n    why: ana's words\n");
    assert_eq!(vault.file("vault/b.md"), Some(other));
}
