//! A write is done when its files are written. What a tool does after that (reading the vault again
//! for the counts of the share, the findings, the answer) cannot turn it into a failure or lose its
//! audit line: here, every write path that reads the vault again after its last file meets a note an
//! editor is saving at that moment (`planted_edits`, the `vault-read` order, left by `after-commit`).

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    reason = "these tests start the program, plant the files a write meets and read answers by key"
)]

mod support;

use std::collections::BTreeMap;
use std::path::Path;

use serde_json::{Value, json};
use support::vault::Vault;

const NOTES: &str = "---\nuid: 11111111-1111-4111-8111-111111111111\nslug: notes\nkind: document\ntitle: Notes\nrelates: [other]\n---\n\nBody.\n";
const OTHER: &str = "---\nuid: 22222222-2222-4222-8222-222222222222\nslug: other\nkind: document\ntitle: Other\n---\n\nLinks to [[notes]].\n";
const THIRD: &str = "---\nuid: 33333333-3333-4333-8333-333333333333\nslug: third\nkind: document\ntitle: Third\n---\n\nThird.\n";
const PLAN: &str = "# Plan\n\n## Rules\n\nAlways name the decision owner.\n";

/// One write path: the tool, its arguments once the vault is planted, and what its answer holds
/// where the write says it landed.
struct Landing {
    name: &'static str,
    tool: &'static str,
    arguments: fn(&mut Vault) -> Value,
    landed: &'static str,
    /// The tool the activity line names: a change of kind is logged as the tool it stands for.
    logged: &'static str,
    /// Whether the files say the write landed.
    on_disk: fn(&Vault) -> bool,
}

fn revision(vault: &mut Vault, slug: &str) -> Value {
    let read = vault.call("get_concepts", &json!({"slugs": [slug], "body": "full"}));
    read.body["concepts"][0]["revision"].clone()
}

const LANDINGS: [Landing; 9] = [
    Landing {
        name: "a patch",
        tool: "patch_concept",
        arguments: |_| json!({"slug": "notes", "frontmatter": {"description": "x"}}),
        landed: "/ok",
        logged: "patch_concept",
        on_disk: |vault| {
            vault
                .file("vault/notes.md")
                .is_some_and(|text| text.contains("description: x"))
        },
    },
    Landing {
        name: "a batch of patches",
        tool: "patch_concept",
        arguments: |_| json!({"patches": [{"slug": "notes", "frontmatter": {"description": "x"}}]}),
        landed: "/patches/0/ok",
        logged: "patch_concept",
        on_disk: |vault| {
            vault
                .file("vault/notes.md")
                .is_some_and(|text| text.contains("description: x"))
        },
    },
    Landing {
        name: "a batch of new nodes",
        tool: "add_concepts",
        arguments: |_| json!({"concepts": [{"slug": "fresh", "kind": "document", "title": "Fresh"}]}),
        landed: "/concepts/0/ok",
        logged: "add_concepts",
        on_disk: |vault| vault.file("vault/fresh.md").is_some(),
    },
    Landing {
        name: "the retired single add",
        tool: "add_concept",
        arguments: |_| json!({"slug": "fresh", "kind": "document", "title": "Fresh"}),
        landed: "/ok",
        logged: "add_concept",
        on_disk: |vault| vault.file("vault/fresh.md").is_some(),
    },
    Landing {
        name: "a rename",
        tool: "rename_concept",
        arguments: |_| json!({"oldSlug": "third", "newSlug": "moved", "confirm": true}),
        landed: "/ok",
        logged: "rename_concept",
        on_disk: |vault| {
            vault.file("vault/moved.md").is_some() && vault.file("vault/third.md").is_none()
        },
    },
    Landing {
        name: "a change of kind",
        tool: "rename_concept",
        arguments: |vault| {
            json!({"oldSlug": "third", "newKind": "project", "confirm": true,
                "expected_revision": revision(vault, "third")})
        },
        landed: "/ok",
        logged: "reclassify_concept",
        on_disk: |vault| {
            vault
                .file("vault/third.md")
                .is_none_or(|text| text.contains("kind: project"))
        },
    },
    Landing {
        name: "a merge",
        tool: "merge_concepts",
        arguments: |vault| {
            json!({"fromSlug": "third", "intoSlug": "notes", "confirm": true,
                "expected_revision": revision(vault, "third")})
        },
        landed: "/ok",
        logged: "merge_concepts",
        on_disk: |vault| vault.file("vault/third.md").is_none(),
    },
    Landing {
        name: "a delete",
        tool: "delete_concept",
        arguments: |vault| json!({"slug": "third", "confirm": true, "expected_revision": revision(vault, "third")}),
        landed: "/ok",
        logged: "delete_concept",
        on_disk: |vault| vault.file("vault/third.md").is_none(),
    },
    Landing {
        name: "an absorb",
        tool: "absorb_document",
        arguments: |vault| {
            vault.plant("outside/plan.md", PLAN);
            json!({"filePath": vault.path("outside/plan.md").to_string_lossy(),
                "allowOutsideRepo": true, "confirm": true})
        },
        landed: "/ok",
        logged: "absorb_document",
        on_disk: |vault| {
            vault
                .file("outside/plan.md")
                .is_some_and(|text| text != PLAN)
        },
    },
];

/// Has the first whole-vault read after the next write's last file meet `other` being saved.
fn plant_a_save_after_the_write(vault: &Vault) {
    let order = vault.path("orders/vault-read");
    vault.plant(
        "orders/after-commit",
        &format!("{}\nother", order.display()),
    );
}

fn orders_left(vault: &Vault) -> Vec<String> {
    std::fs::read_dir(vault.path("orders")).map_or_default(|entries| {
        entries
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect()
    })
}

fn activity_lines(vault: &Vault) -> Vec<Value> {
    vault
        .file("vault/.ontology-atlas/activity.jsonl")
        .unwrap_or_default()
        .lines()
        .map(|line| serde_json::from_str(line).expect("a whole line"))
        .collect()
}

/// What a landed write got wrong when the vault could not be read again after it.
fn judged(landing: &Landing, vault: &mut Vault) -> Vec<String> {
    let arguments = (landing.arguments)(vault);
    plant_a_save_after_the_write(vault);
    let answer = vault.call(landing.tool, &arguments);
    let name = landing.name;
    let mut wrong = Vec::new();
    let left = orders_left(vault);
    if !left.is_empty() {
        wrong.push(format!(
            "{name}: the read never met the save: {left:?} left"
        ));
    }
    if answer.is_error || answer.body.pointer(landing.landed) != Some(&Value::Bool(true)) {
        wrong.push(format!("{name}: a landed write answered {}", answer.body));
    }
    if !(landing.on_disk)(vault) {
        wrong.push(format!("{name}: the write did not land"));
    }
    let lines = activity_lines(vault);
    let logged = lines.iter().any(|line| line["tool"] == landing.logged);
    if !logged {
        wrong.push(format!("{name}: no activity line: {lines:?}"));
    }
    wrong
}

#[test]
fn a_landed_write_answers_success_and_leaves_its_line_when_the_vault_cannot_be_read_after_it() {
    let mut wrong = Vec::new();
    for landing in &LANDINGS {
        let mut vault = Vault::start(
            &[
                ("notes.md", NOTES),
                ("other.md", OTHER),
                ("third.md", THIRD),
            ],
            &[],
        );
        wrong.extend(judged(landing, &mut vault));
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_note_saved_while_the_vault_is_checked_is_read_again_and_not_answered_as_a_failure() {
    let mut vault = Vault::start(&[("notes.md", NOTES), ("other.md", OTHER)], &[]);
    vault.plant("orders/vault-read", "other");
    let answer = vault.call("validate_vault", &json!({}));
    assert_eq!(orders_left(&vault), [""; 0]);
    assert!(!answer.is_error, "{}", answer.body);
}

/// The texts of the vault that an undo keeps, by their names.
fn kept_texts(vault: &Vault) -> BTreeMap<String, String> {
    fn read_below(folder: &Path, name: &str, texts: &mut BTreeMap<String, String>) {
        for entry in std::fs::read_dir(folder).expect("a folder").flatten() {
            let below = format!("{name}{}", entry.file_name().to_string_lossy());
            if entry.path().is_dir() {
                read_below(&entry.path(), &format!("{below}/"), texts);
            } else if below.ends_with(".md") || below.ends_with(".json") {
                let text = std::fs::read_to_string(entry.path()).expect("a text");
                texts.insert(below, text);
            }
        }
    }
    let mut texts = BTreeMap::new();
    read_below(&vault.path("vault"), "", &mut texts);
    texts
}

/// What `receipts` make of `before`, each over the text it names.
fn followed(before: &BTreeMap<String, String>, receipts: &str) -> BTreeMap<String, String> {
    let hash = |text: &String| confined_files::sha256_hex(text.as_bytes());
    let mut stands: BTreeMap<String, String> =
        (before.iter().map(|(name, text)| (name.clone(), hash(text)))).collect();
    for line in receipts.lines() {
        let receipt: Value = serde_json::from_str(line).expect("a receipt");
        if receipt["finished"] == true {
            continue;
        }
        let path = receipt["path"].as_str().expect("a path");
        let over = stands.remove(path);
        assert_eq!(receipt["before"].as_str(), over.as_deref(), "{line}");
        if let Some(after) = receipt["after"].as_str() {
            stands.insert(path.to_owned(), after.to_owned());
        }
    }
    stands
}

#[test]
fn each_file_a_write_changed_has_a_receipt_of_its_texts_and_the_answer_says_nothing_of_it() {
    let files = [
        ("notes.md", NOTES),
        ("other.md", OTHER),
        ("third.md", THIRD),
        ("shop.md", SHOP),
    ];
    let binds = Landing {
        name: "a project's source",
        tool: "connect_project_source",
        arguments: |vault| {
            vault.plant("code/a.js", "export const a = 1;\n");
            json!({"projectSlug": "shop", "rootPath": vault.path("code"), "confirm": true})
        },
        landed: "/ok",
        logged: "connect_project_source",
        on_disk: |_| true,
    };
    for landing in LANDINGS.iter().chain([&binds]) {
        let folder = tempfile::tempdir().expect("a folder");
        let receipts = folder.path().join("written.jsonl");
        let named = receipts.to_string_lossy();
        // It is made by whoever names it.
        for is_made in [false, true] {
            if is_made {
                std::fs::write(&receipts, "").expect("a file");
            }
            let variable = [("OATLAS_WRITE_RECEIPTS", &*named)];
            let mut vault = Vault::start(&files, &variable);
            let arguments = (landing.arguments)(&mut vault);
            let before = kept_texts(&vault);
            let answer = vault.call(landing.tool, &arguments);
            assert!(!answer.is_error, "{}: {}", landing.name, answer.body);
            assert!(!answer.body.to_string().contains("written.jsonl"));
            if !is_made {
                assert!(!receipts.exists());
                continue;
            }
            let written = std::fs::read_to_string(&receipts).expect("receipts");
            let after = followed(&kept_texts(&vault), "");
            assert_ne!(
                followed(&before, ""),
                after,
                "{}: nothing landed",
                landing.name
            );
            assert_eq!(followed(&before, &written), after, "{}", landing.name);
            let last = written.lines().next_back();
            assert_eq!(last, Some(r#"{"finished":true}"#), "{}", landing.name);
            // One that is refused wrote nothing. A reading call that said so would settle one that writes.
            for (tool, says) in [
                ("list_concepts", ""),
                (landing.tool, "{\"finished\":true}\n"),
            ] {
                let known = std::fs::read_to_string(&receipts).expect("receipts").len();
                let answer = vault.call(tool, &json!({"noSuchArgument": true}));
                assert!(answer.is_error, "{tool}");
                let since = std::fs::read_to_string(&receipts).expect("receipts");
                assert_eq!(&since[known..], says, "{tool}");
            }
        }
    }
}

const SHOP: &str = "---\nuid: 44444444-4444-4444-8444-444444444444\nslug: shop\nkind: project\ntitle: Shop\ndomains: [domains/sales]\n---\n\nA shop.\n";
const SALES: &str = "---\nuid: 55555555-5555-4555-8555-555555555555\nslug: domains/sales\nkind: domain\ntitle: Sales\n---\n\nSelling.\n";

fn open_answers() -> Value {
    ["scope", "domains", "abilities", "evidence", "impact"]
        .map(|id| json!({"id": id, "status": "visible-gap", "answer": "Not answered yet.", "gap": "not read"}))
        .into()
}

/// The tenth path: the answers are written into the project's body, then the vault is read again for
/// the body as stored and the counts of its line.
#[test]
fn finalize_answers_success_and_leaves_its_line_when_the_vault_cannot_be_read_after_the_body() {
    let code = tempfile::tempdir().expect("code");
    std::fs::write(code.path().join("README.md"), "# Shop\n").expect("plant");
    let mut vault = Vault::start(&[("shop.md", SHOP), ("domains/sales.md", SALES)], &[]);
    let bound = vault.call(
        "connect_project_source",
        &json!({"projectSlug": "shop", "rootPath": code.path().to_string_lossy(), "confirm": true}),
    );
    assert_eq!(bound.body["ok"], true, "{:?}", bound.body);
    let before = activity_lines(&vault).len();
    plant_a_save_after_the_write(&vault);
    let answer = vault.call(
        "finalize_project_meaning",
        &json!({"projectSlug": "shop", "answers": open_answers()}),
    );
    assert!(orders_left(&vault).is_empty(), "{:?}", orders_left(&vault));
    let text = vault.file("vault/shop.md").expect("the project");
    assert!(text.contains("## Competency answers"), "{text}");
    assert!(!answer.is_error, "{:?}", answer.body);
    assert_eq!(answer.body["ok"], true, "{:?}", answer.body);
    let lines = activity_lines(&vault);
    assert_eq!(lines.len(), before + 1, "{lines:?}");
    assert_eq!(
        lines[before]["tool"], "finalize_project_meaning",
        "{lines:?}"
    );
}

/// A batch of relations whose row 0 is sound and whose row 1 cannot be read as JSON values.
fn relation_batch_with(unreadable_row: &str) -> String {
    format!(
        r#"{{"jsonrpc":"2.0","id":90,"method":"tools/call","params":{{"name":"add_relations","arguments":{{"relations":[{{"from":"third","to":"notes","type":"relates"}},{unreadable_row}]}}}}}}"#
    ) + "\n"
}

/// A row that cannot be read is refused before any row is written, so the refusal is the whole
/// truth: no relation on disk, no activity line. A row that is read but refused (a target that is
/// no node) is answered beside the rows written, and those leave their line.
#[test]
fn a_relation_batch_reads_every_row_before_it_writes_one() {
    let nested = format!("{}{}", "[".repeat(200), "]".repeat(200));
    let mut wrong = Vec::new();
    for (name, row) in [
        ("a row nested deeper than JSON is read", nested.as_str()),
        ("a row with a number out of range", r#"{"from":1e400}"#),
    ] {
        let mut vault = Vault::start(&[("notes.md", NOTES), ("third.md", THIRD)], &[]);
        vault.send(&relation_batch_with(row));
        let answer = vault.answer();
        if !answer.is_error || answer.body["errorCode"] != "invalid_arguments" {
            wrong.push(format!("{name}: answered {}", answer.body));
        }
        if vault.file("vault/third.md").as_deref() != Some(THIRD) {
            wrong.push(format!(
                "{name}: row 0 was written before the call was refused"
            ));
        }
        let lines = activity_lines(&vault);
        if !lines.is_empty() {
            wrong.push(format!("{name}: a refused call left {lines:?}"));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));

    let mut vault = Vault::start(&[("notes.md", NOTES), ("third.md", THIRD)], &[]);
    let answer = vault.call(
        "add_relations",
        &json!({"relations": [
            {"from": "third", "to": "notes", "type": "relates"},
            {"from": "third", "to": "nowhere", "type": "relates"},
        ]}),
    );
    assert!(!answer.is_error, "{:?}", answer.body);
    assert_eq!(answer.body["relations"][0]["ok"], true, "{:?}", answer.body);
    assert_eq!(
        answer.body["relations"][1]["ok"], false,
        "{:?}",
        answer.body
    );
    assert_eq!(answer.body["relations"][1]["errorCode"], "not_found");
    let lines = activity_lines(&vault);
    assert!(
        lines.iter().any(|line| line["tool"] == "add_relations"
            && line["summary"] == "add_relations 1 rows written"),
        "{lines:?}"
    );
}

fn revised_answers() -> Value {
    ["scope", "domains", "abilities", "evidence", "impact"]
        .map(|id| json!({"id": id, "status": "visible-gap", "answer": "Still open.", "gap": "not read yet"}))
        .into()
}

/// A finalize whose receipt cannot be written after its answers landed says what is written, what
/// is not, and the call that finishes it; that call, made once the receipt file is repaired, is not
/// refused for the answers this one wrote. Once for the first answers, once over answers a guard
/// names.
#[test]
fn a_finalize_stopped_after_its_body_names_what_landed_and_the_call_that_finishes_it() {
    for over_answers in [false, true] {
        let code = tempfile::tempdir().expect("code");
        std::fs::write(code.path().join("README.md"), "# Shop\n").expect("plant");
        let mut vault = Vault::start(&[("shop.md", SHOP), ("domains/sales.md", SALES)], &[]);
        let bound = vault.call(
            "connect_project_source",
            &json!({"projectSlug": "shop", "rootPath": code.path().to_string_lossy(), "confirm": true}),
        );
        assert_eq!(bound.body["ok"], true, "{:?}", bound.body);
        let mut arguments = json!({"projectSlug": "shop", "answers": open_answers()});
        if over_answers {
            let first = vault.call("finalize_project_meaning", &arguments);
            assert_eq!(first.body["ok"], true, "{:?}", first.body);
            arguments = json!({
                "projectSlug": "shop",
                "answers": revised_answers(),
                "expected_revision": revision(&mut vault, "shop"),
            });
        }
        let before = activity_lines(&vault).len();
        vault.plant("vault/.ontology-atlas/project-meaning.json", "{");

        let stopped = vault.call("finalize_project_meaning", &arguments);
        let message = stopped.body["error"]
            .as_str()
            .unwrap_or_default()
            .to_string();
        let text = vault.file("vault/shop.md").expect("the project");
        let landed = if over_answers {
            "Still open."
        } else {
            "Not answered yet."
        };
        assert!(text.contains(landed), "{text}");
        assert!(stopped.is_error, "{:?}", stopped.body);
        for said in [
            "Written: the `## Competency answers` section of \"shop\"",
            "Not written: its meaning receipt",
        ] {
            assert!(message.contains(said), "{over_answers}: {message}");
        }
        let lines = activity_lines(&vault);
        assert_eq!(lines.len(), before + 1, "{lines:?}");
        assert_eq!(lines[before]["tool"], "finalize_project_meaning");

        // A guarded call is handed the revision it wrote; the first answers, read again.
        let now = revision(&mut vault, "shop");
        let named = now.as_str().is_some_and(|now| message.contains(now));
        assert_eq!(named, over_answers, "{over_answers}: {message}");
        std::fs::remove_file(vault.path("vault/.ontology-atlas/project-meaning.json"))
            .expect("repair");
        let finished = vault.call(
            "finalize_project_meaning",
            &json!({"projectSlug": "shop", "expected_revision": now}),
        );
        assert_eq!(
            finished.body["ok"], true,
            "{over_answers}: {:?}",
            finished.body
        );
    }
}

/// A write whose step fails and whose rollback cannot put a file back (another program changed it
/// since the step) leaves the vault changed: its answer is no clean refusal, says so, names the file,
/// and the call leaves its line.
#[test]
fn a_write_whose_rollback_cannot_finish_says_the_vault_is_left_changed_and_leaves_its_line() {
    let mut vault = Vault::start(&[("notes.md", NOTES), ("third.md", THIRD)], &[]);
    let guard = revision(&mut vault, "third");
    // Joined part by part, so the path is written with the platform's separator, as the answer is.
    let notes = vault.path("vault").join("notes.md");
    let third = vault.path("vault").join("third.md");
    vault.plant(
        "orders/before-entry-1",
        &format!("{}\nsomeone else\n", notes.display()),
    );
    vault.plant(
        "orders/after-check-1",
        &format!("{}\nanother\n", third.display()),
    );
    let answer = vault.call(
        "merge_concepts",
        &json!({"fromSlug": "third", "intoSlug": "notes", "confirm": true, "expected_revision": guard}),
    );
    assert!(orders_left(&vault).is_empty(), "{:?}", orders_left(&vault));
    let message = answer.body["error"].as_str().unwrap_or_default();
    assert!(answer.is_error, "{:?}", answer.body);
    assert_eq!(answer.body["errorCode"], "tool_error", "{:?}", answer.body);
    assert!(message.contains("left changed"), "{message}");
    assert!(message.contains(&notes.display().to_string()), "{message}");
    assert!(!message.contains("unchanged"), "{message}");
    let lines = activity_lines(&vault);
    assert!(
        lines.iter().any(|line| line["tool"] == "merge_concepts"),
        "{lines:?}"
    );
}
