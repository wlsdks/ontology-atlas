//! What the size caps refuse and what they let through: a title over 200 characters, a `why` over
//! 300 and a body over 24,576 bytes that makes its file longer answer `too_large`, and nothing is
//! written.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program and plant and read the files a write leaves"
)]

mod support;

use serde_json::{Value, json};
use support::vault::Vault;

const BODY_CAP: usize = 24_576;
const NOTES: &str = "---\nuid: 11111111-1111-4111-8111-111111111111\nslug: notes\nkind: document\ntitle: Notes\n---\n\nShort.\n";
const OTHER: &str = "---\nuid: 22222222-2222-4222-8222-222222222222\nslug: other\nkind: document\ntitle: Other\nrelates: [notes]\n---\n\nOther.\n";
const THIRD: &str = "---\nuid: 33333333-3333-4333-8333-333333333333\nslug: third\nkind: document\ntitle: Third\n---\n\nThird.\n";

fn start() -> Vault {
    Vault::start(
        &[
            ("notes.md", NOTES),
            ("other.md", OTHER),
            ("third.md", THIRD),
        ],
        &[],
    )
}

/// `arguments` with the time each node it changes has now, as an agent that read them sends it.
fn guarded(vault: &Vault, mut arguments: Value) -> Value {
    let guard = |node: &mut Value| {
        let slug = node.get("slug").or_else(|| node.get("oldSlug"));
        if let Some(slug) = slug.and_then(Value::as_str) {
            node["expected_mtime"] = json!(vault.modified_ms(&format!("vault/{slug}.md")));
        }
    };
    guard(&mut arguments);
    for patch in arguments
        .get_mut("patches")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        guard(patch);
    }
    arguments
}

/// Every way a call sends `title`, with the place its answer gives the code.
fn title_calls(title: &str) -> Vec<(&'static str, Value, &'static str)> {
    vec![
        (
            "patch_concept",
            json!({"slug": "notes", "frontmatter": {"title": title}}),
            "",
        ),
        (
            "patch_concept",
            json!({"patches": [{"slug": "third", "body": "x"}, {"slug": "notes", "frontmatter": {"title": title}}]}),
            "",
        ),
        (
            "add_concepts",
            json!({"concepts": [{"slug": "fresh", "kind": "document", "title": title}]}),
            "/concepts/0",
        ),
    ]
}

fn why_calls(why: &str) -> Vec<(&'static str, Value, &'static str)> {
    vec![
        (
            "add_relations",
            json!({"relations": [{"from": "other", "to": "third", "type": "relates", "why": why}]}),
            "/relations/0",
        ),
        (
            "remove_relation",
            json!({"from": "other", "to": "notes", "type": "relates", "confirm": true,
                "replaceWith": {"to": "third", "type": "relates", "why": why}}),
            "",
        ),
    ]
}

fn body_calls(body: &str) -> Vec<(&'static str, Value, &'static str)> {
    vec![
        ("patch_concept", json!({"slug": "notes", "body": body}), ""),
        (
            "patch_concept",
            json!({"patches": [{"slug": "third", "frontmatter": {"note": "x"}}, {"slug": "notes", "body": body}]}),
            "",
        ),
        (
            "add_concepts",
            json!({"concepts": [{"slug": "fresh", "kind": "document", "title": "Fresh", "body": body}]}),
            "/concepts/0",
        ),
        (
            "rename_concept",
            json!({"oldSlug": "notes", "newKind": "project", "body": body, "confirm": true}),
            "",
        ),
    ]
}

fn assert_refused(calls: Vec<(&'static str, Value, &'static str)>, says: &[&str]) {
    for (tool, arguments, at) in calls {
        let mut vault = start();
        let arguments = guarded(&vault, arguments);
        let answer = vault.call(tool, &arguments);
        let failure = answer.body.pointer(at).expect("the failure");
        assert_eq!(failure["errorCode"], "too_large", "{tool}: {answer:?}");
        assert_eq!(failure["ok"], false, "{tool}: {answer:?}");
        assert_eq!(answer.is_error, at.is_empty(), "{tool}: {answer:?}");
        let message = failure["error"].as_str().unwrap_or_default();
        // Other rows of a batch may have been written, so a refused row speaks for itself alone.
        let unwritten = if at.is_empty() {
            "Nothing was written."
        } else {
            "This row was not written."
        };
        for part in says.iter().chain(&[unwritten]) {
            assert!(
                message.contains(part),
                "{tool} does not say {part}: {message}"
            );
        }
        for (file, text) in [("notes", NOTES), ("other", OTHER), ("third", THIRD)] {
            assert_eq!(
                vault.file(&format!("vault/{file}.md")).as_deref(),
                Some(text),
                "{tool} wrote {file}"
            );
        }
        assert_eq!(vault.file("vault/fresh.md"), None, "{tool}");
        assert_eq!(vault.file("vault/.ontology-atlas/activity.jsonl"), None);
    }
}

fn assert_written(calls: Vec<(&'static str, Value, &'static str)>) {
    for (tool, arguments, at) in calls {
        let mut vault = start();
        let arguments = guarded(&vault, arguments);
        let answer = vault.call(tool, &arguments);
        let done = answer.body.pointer(at).expect("the answer");
        assert_eq!(done["ok"], true, "{tool}: {answer:?}");
    }
}

/// A title counts characters, so 201 syllables are one too many and 200 are not, whatever their
/// bytes.
#[test]
fn a_title_of_201_characters_is_too_large_and_one_of_200_is_written() {
    assert_refused(
        title_calls(&"가".repeat(201)),
        &["title is 201 characters", "at most 200", "in the body"],
    );
    assert_written(title_calls(&"가".repeat(200)));
}

#[test]
fn a_why_of_301_characters_is_too_large_and_one_of_300_is_written() {
    assert_refused(
        why_calls(&"é".repeat(301)),
        &[
            "why is 301 characters",
            "at most 300",
            "one or two sentences",
        ],
    );
    assert_written(why_calls(&"é".repeat(300)));
}

/// 8,192 Hangul syllables are 24,576 bytes; one more letter is over.
#[test]
fn a_body_of_24_577_bytes_that_grows_the_node_is_too_large_and_one_at_the_cap_is_written() {
    let at_the_cap = "가".repeat(BODY_CAP / 3);
    assert_eq!(at_the_cap.len(), BODY_CAP);
    for over in [format!("{at_the_cap}a"), "가".repeat(BODY_CAP / 3 + 1)] {
        let measured = if over.len() == BODY_CAP + 1 {
            "body is 24,577 bytes"
        } else {
            "body is 24,579 bytes"
        };
        assert_refused(
            body_calls(&over),
            &[measured, "at most 24,576 bytes", "add_concepts"],
        );
    }
    assert_written(body_calls(&at_the_cap));
}

#[test]
fn a_refusal_in_a_batch_names_the_row_and_the_field_that_is_too_large() {
    let mut vault = start();
    let long = "x".repeat(BODY_CAP + 1);
    for (arguments, says) in [
        (
            json!({"patches": [{"slug": "third", "body": "x"}, {"slug": "notes", "body": long}]}),
            "patches[1].body is 24,577 bytes",
        ),
        (
            json!({"patches": [{"slug": "notes", "frontmatter": {"title": "x".repeat(201)}}]}),
            "patches[0].frontmatter.title is 201 characters",
        ),
    ] {
        let arguments = guarded(&vault, arguments);
        let answer = vault.call("patch_concept", &arguments);
        let message = answer.body["error"].as_str().unwrap_or_default();
        assert!(message.starts_with(says), "{message}");
    }
    let answer = vault.call(
        "add_relations",
        &json!({"relations": [{"from": "other", "to": "third", "type": "relates", "why": "x".repeat(301)}]}),
    );
    let message = answer.body["relations"][0]["error"]
        .as_str()
        .unwrap_or_default();
    assert!(
        message.starts_with("relations[0].why is 301 characters"),
        "{message}"
    );
}

/// A node a person wrote longer than the cap can still be corrected: an edit that does not make it
/// longer is written, and so is one that leaves the body alone.
#[test]
fn a_hand_written_node_over_the_cap_takes_a_shorter_body_and_key_patches_but_no_longer_body() {
    let head = NOTES.strip_suffix("Short.\n").expect("the frontmatter");
    let body = format!("{}\n", "y".repeat(30 * 1024));
    let mut vault = Vault::start(&[("notes.md", &format!("{head}{body}"))], &[]);
    let mtime = vault.modified_ms("vault/notes.md");

    let longer = vault.call(
        "patch_concept",
        &json!({"slug": "notes", "body": format!("z{body}"), "expected_mtime": mtime}),
    );
    assert_eq!(longer.body["errorCode"], "too_large", "{longer:?}");
    assert_eq!(vault.file("vault/notes.md"), Some(format!("{head}{body}")));

    let shorter = body.strip_prefix('y').expect("a shorter body").to_string();
    let written = vault.call(
        "patch_concept",
        &json!({"slug": "notes", "body": shorter, "expected_mtime": mtime}),
    );
    assert_eq!(written.body["ok"], true, "{written:?}");
    assert_eq!(
        vault.file("vault/notes.md"),
        Some(format!("{head}{shorter}"))
    );

    let keyed = vault.call(
        "patch_concept",
        &json!({"slug": "notes", "frontmatter": {"description": "Long by hand."}}),
    );
    assert_eq!(keyed.body["ok"], true, "{keyed:?}");
}
