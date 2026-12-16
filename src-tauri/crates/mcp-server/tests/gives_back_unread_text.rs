//! `patch_concept` sets whole keys. What a person wrote in them that a read does not show (a comment,
//! a note of several lines, words under an item) stays in the file, or is given back in the answer, or
//! the patch is refused and no file changes. A write that removes a whole file gives such text back in
//! its preview and in its answer.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program and plant and read the files a write leaves"
)]

mod support;

use serde_json::{Map, Value, json};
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

/// Text in three forms that no read shows, and one that a read shows as part of a value.
const UNREAD: &str = "status: draft # shown\n# ana: ask legal\nrelates:\n  # keep me\n  - b\nrelation_notes:\n  b: |\n    A long reason\n    in two lines\n";
const GIVEN_BACK: &str = "\nline 7: # ana: ask legal\nline 9: # keep me\nline 12:   b: |\nline 13:     A long reason\nline 14:     in two lines";

/// A call that removes the file of `a` whole: the tool, its arguments and the guard for `a`.
type Removal = (&'static str, &'static str, &'static str);

const DELETE: Removal = ("delete_concept", r#"{"slug": "a"}"#, "expected_revision");
const MERGE: Removal = (
    "merge_concepts",
    r#"{"fromSlug": "a", "intoSlug": "c"}"#,
    "expected_revision",
);
const OVERWRITE: Removal = (
    "rename_concept",
    r#"{"oldSlug": "c", "newSlug": "a", "overwrite": true}"#,
    "expected_target_revision",
);

/// The preview and the confirmed call of one removal.
fn remove(vault: &mut Vault, (tool, arguments, guard): Removal) -> [Answer; 2] {
    let preview = serde_json::from_str(arguments).expect("arguments");
    let mut confirmed: Map<String, Value> = serde_json::from_str(arguments).expect("arguments");
    confirmed.insert("confirm".to_owned(), json!(true));
    confirmed.insert(guard.to_owned(), revision(vault, "a"));
    [
        vault.call(tool, &preview),
        vault.call(tool, &Value::Object(confirmed)),
    ]
}

fn assert_gives_back_unread_text(removal: Removal) {
    let mut vault = vault_with(UNREAD);
    for answer in remove(&mut vault, removal) {
        let said = notice(&answer.body);
        assert!(
            !answer.is_error && said.contains("a.md") && said.ends_with(GIVEN_BACK),
            "{answer:?}"
        );
    }
    assert_ne!(vault.file("vault/a.md"), Some(node('1', "a", UNREAD)));

    let mut vault = vault_with("status: draft # shown\nrelates: [b]\n");
    for answer in remove(&mut vault, removal) {
        assert!(!answer.is_error, "{answer:?}");
        assert!(!notice(&answer.body).contains("frontmatter"), "{answer:?}");
    }
}

#[test]
fn a_delete_gives_back_the_unread_text_of_the_file() {
    assert_gives_back_unread_text(DELETE);
}

#[test]
fn a_merge_gives_back_the_unread_text_of_the_absorbed_file() {
    assert_gives_back_unread_text(MERGE);
}

#[test]
fn a_rename_over_a_file_gives_back_the_unread_text_of_that_file() {
    assert_gives_back_unread_text(OVERWRITE);
}

/// A delete and a merge answer the removed body in `captured`. A rename answers no body, so it says
/// where the replaced one is left, and says nothing when there was none.
#[test]
fn a_rename_over_a_file_says_that_its_body_is_only_in_git_history() {
    let text = node('1', "a", "");
    let (frontmatter, _) = text.split_once("\n\n").expect("a body");
    let long = format!("{frontmatter}\n\n{}\n", "long ".repeat(9_000));
    for (text, length) in [(text.as_str(), "10"), (long.as_str(), "44,999")] {
        let mut vault = Vault::start(&[("a.md", text), ("c.md", &node('3', "c", ""))], &[]);
        for answer in remove(&mut vault, OVERWRITE) {
            let said = notice(&answer.body);
            assert!(
                !answer.is_error
                    && said.contains(&format!("the body of a.md ({length}"))
                    && said.contains("only in the file's version history (git)"),
                "{answer:?}"
            );
        }
        assert_ne!(vault.file("vault/a.md").as_deref(), Some(text));
    }

    let bare = format!("{frontmatter}\n");
    let mut vault = Vault::start(&[("a.md", &bare), ("c.md", &node('3', "c", ""))], &[]);
    for answer in remove(&mut vault, OVERWRITE) {
        assert!(!answer.is_error, "{answer:?}");
        assert_eq!(answer.body.get("notice"), None);
    }
    for removal in [DELETE, MERGE] {
        let mut vault = vault_with("");
        for answer in remove(&mut vault, removal) {
            assert_eq!(answer.body.get("notice"), None, "{answer:?}");
        }
    }
}

/// Text that no answer has room for is not taken, and the person is not asked about it.
#[test]
fn unread_text_past_the_cap_of_an_answer_keeps_the_file() {
    let held = format!("# {}\n", "long ".repeat(9_000));
    for removal in [DELETE, MERGE, OVERWRITE] {
        let files = [("vault/a.md", '1', "a"), ("vault/c.md", '3', "c")];
        let mut vault = vault_with(&held);
        for answer in remove(&mut vault, removal) {
            assert_eq!(answer.body["errorCode"], "too_large", "{removal:?}");
            let error = answer.body["error"].as_str().unwrap_or_default();
            assert!(error.starts_with("a.md would lose 45,"), "{error}");
        }
        for (path, uid, slug) in files {
            let lines = if slug == "a" { held.as_str() } else { "" };
            assert_eq!(
                vault.file(path),
                Some(node(uid, slug, lines)),
                "{removal:?}"
            );
        }
    }

    let long = format!("relates:\n{held}  - b\n");
    let mut vault = vault_with(&long);
    let answer = patch(&mut vault, &json!({"relates": null}));
    assert_eq!(answer.body["errorCode"], "too_large", "{answer:?}");
    assert_holds(&vault, &long);
}

/// The cap is of the answer, so the rows of one call share it.
#[test]
fn the_rows_of_patches_give_back_no_more_than_one_answer_carries() {
    let held = format!("relates:\n  # {}\n  - b\n", "long ".repeat(4_100));
    let files = [
        ("a.md", node('1', "a", &held)),
        ("c.md", node('3', "c", &held)),
        ("d.md", node('4', "d", "")),
    ];
    let files: Vec<(&str, &str)> = files
        .iter()
        .map(|(path, text)| (*path, text.as_str()))
        .collect();
    let mut vault = Vault::start(&files, &[]);
    let mut row = |slug: &str, frontmatter: Value| {
        let guard = revision(&mut vault, slug);
        json!({"slug": slug, "frontmatter": frontmatter, "expected_revision": guard})
    };
    let one = row("a", json!({"relates": null}));
    let rows = [
        row("d", json!({"status": "x"})),
        one.clone(),
        row("c", json!({"relates": null})),
    ];
    let answer = vault.call("patch_concept", &json!({ "patches": rows }));
    assert_eq!(answer.body["errorCode"], "too_large", "{answer:?}");
    let error = answer.body["error"].as_str().unwrap_or_default();
    assert!(
        error.starts_with("patches[1] (a), patches[2] (c) would lose 41,"),
        "{error}"
    );
    for (path, text) in &files {
        assert_eq!(vault.file(&format!("vault/{path}")).as_deref(), Some(*text));
    }
    let answer = vault.call("patch_concept", &json!({ "patches": [one] }));
    assert!(!answer.is_error, "{answer:?}");
}

/// Where a person is asked before a write, a guard of another version answers first: what the file
/// would lose is of the text the caller has not seen.
#[test]
fn a_stale_guard_answers_before_the_cap() {
    let held = format!("# {}\n", "long ".repeat(9_000));
    for (tool, arguments, guard) in [DELETE, MERGE, OVERWRITE] {
        let files = [
            ("a.md", node('1', "a", &held)),
            ("c.md", node('3', "c", "")),
        ];
        let files: Vec<(&str, &str)> = files
            .iter()
            .map(|(path, text)| (*path, text.as_str()))
            .collect();
        let consent = [("OATLAS_WRITE_CONSENT", "1")];
        let mut vault = Vault::start_with(&files, &consent, r#"{"elicitation":{}}"#);
        let mut sent: Map<String, Value> = serde_json::from_str(arguments).expect("arguments");
        sent.insert("confirm".to_owned(), json!(true));
        for (revision, code) in [
            (json!("0000000000000000"), "vault_conflict"),
            (revision(&mut vault, "a"), "too_large"),
        ] {
            sent.insert(guard.to_owned(), revision);
            let answer = vault.call(tool, &Value::Object(sent.clone()));
            assert_eq!(answer.body["errorCode"], code, "{tool}: {answer:?}");
        }
    }
}

/// A comment under a note that goes would become text of the block note above it.
const UNDER_A_NOTE: &str =
    "relates: [b, d]\nrelation_notes:\n  b: |\n    Long reason\n  d: short\n    # ana: ask\n";
const WITHOUT_THE_NOTE: &str = "relates: [b]\nrelation_notes:\n  b: |\n    Long reason\n";

#[test]
fn a_removed_relation_gives_back_the_comment_under_its_note() {
    let mut sent = json!({"from": "a", "to": "d", "type": "relates"});
    let mut replacing = sent.clone();
    if let Some(arguments) = replacing.as_object_mut() {
        arguments.insert(
            "replaceWith".to_owned(),
            json!({"to": "c", "type": "relates", "why": "new"}),
        );
    }
    let replaced = "relates: [b, c]\nrelation_notes:\n  b: |\n    Long reason\n  c: new\n";
    for (arguments, after) in [(&mut sent, WITHOUT_THE_NOTE), (&mut replacing, replaced)] {
        let mut vault = vault_with(UNDER_A_NOTE);
        for confirm in [false, true] {
            let guard = revision(&mut vault, "a");
            if let Some(arguments) = arguments.as_object_mut() {
                arguments.insert("confirm".to_owned(), json!(confirm));
                arguments.insert("expected_revision".to_owned(), guard);
            }
            let answer = vault.call("remove_relation", arguments);
            let said = notice(&answer.body);
            assert!(
                !answer.is_error
                    && said.contains("a.md")
                    && said.ends_with("\nline 11: # ana: ask"),
                "{answer:?}"
            );
            assert_eq!(answer.body["removedRationale"], "short");
        }
        assert_holds(&vault, after);
    }

    // Under a note of one line the comment stays, and nothing is said.
    let mut vault = vault_with(&UNDER_A_NOTE.replace("|\n    Long reason", "long"));
    let guard = revision(&mut vault, "a");
    let answer = vault.call(
        "remove_relation",
        &json!({"from": "a", "to": "d", "type": "relates", "confirm": true, "expected_revision": guard}),
    );
    assert_eq!(answer.body.get("notice"), None, "{answer:?}");
    assert_holds(
        &vault,
        "relates: [b]\nrelation_notes:\n  b: long\n    # ana: ask\n",
    );
}

/// The line of a removed list is above the comment: the line named is that of the file as read.
#[test]
fn a_comment_is_given_back_under_the_line_it_had_before_the_removal() {
    let mut vault = vault_with(&UNDER_A_NOTE.replace("[b, d]", "\n  - b\n  - d"));
    let guard = revision(&mut vault, "a");
    let answer = vault.call(
        "remove_relation",
        &json!({"from": "a", "to": "d", "type": "relates", "confirm": true, "expected_revision": guard}),
    );
    assert!(
        notice(&answer.body).ends_with("\nline 13: # ana: ask"),
        "{answer:?}"
    );
}

/// The survivor's note about the absorbed node goes too, with what stands under it.
#[test]
fn a_merge_gives_back_the_comment_under_a_note_of_the_survivor() {
    let mut vault = vault_with(UNDER_A_NOTE);
    let arguments = json!({"fromSlug": "d", "intoSlug": "a", "confirm": true, "expected_revision": revision(&mut vault, "d")});
    let answer = vault.call("merge_concepts", &arguments);
    let warnings = answer.body["warnings"].to_string();
    assert!(
        warnings.contains("short") && warnings.contains("# ana: ask"),
        "{answer:?}"
    );
    let text = vault.file("vault/a.md").expect("the survivor");
    assert!(text.contains(WITHOUT_THE_NOTE), "{text}");
}
