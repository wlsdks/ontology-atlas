//! The `errorCode` of every situation a write or a lookup can fail in, one code per meaning: the
//! table of `docs/specs/2026-12-16-mcp-write-revision.md`, section C. Each row plants its situation
//! in a vault of its own and asks the server.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program and plant and read the files a write leaves"
)]

mod support;

use serde_json::{Value, json};
use support::vault::{Answer, Vault};

const NOTES: &str = "---\nuid: 11111111-1111-4111-8111-111111111111\nslug: notes\nkind: document\ntitle: Notes\nrelates: [other]\n---\n\nBody.\n";
const OTHER: &str = "---\nuid: 22222222-2222-4222-8222-222222222222\nslug: other\nkind: document\ntitle: Other\n---\n\nLinks to [[notes]] and [[gone]].\n";
const THIRD: &str = "---\nuid: 33333333-3333-4333-8333-333333333333\nslug: third\nkind: document\ntitle: Third\n---\n\nThird.\n";
const SHOP: &str = "---\nuid: 44444444-4444-4444-8444-444444444444\nslug: shop\nkind: project\ntitle: Shop\n---\n\nA shop.\n";
const PLAN: &str = "# Plan\n\n## Rules\n\nAlways name the decision owner.\n";
const ELSEWHERE: &str = "Written by another program.\n";

/// One situation: what is planted, the call that meets it and the answer it must get.
struct Situation {
    name: &'static str,
    plant: fn(&Vault),
    environment: &'static [(&'static str, &'static str)],
    tool: &'static str,
    arguments: fn(&Vault) -> Value,
    /// Where the answer holds the failure: the whole answer, or one row of a batch.
    at: &'static str,
    expected: Expected,
}

enum Expected {
    Code(&'static str),
    /// A success with these fields.
    Fields(fn() -> Value),
}

impl Default for Situation {
    fn default() -> Self {
        Self {
            name: "",
            plant: |_| {},
            environment: &[],
            tool: "patch_concept",
            arguments: |_| json!({}),
            at: "",
            expected: Expected::Code(""),
        }
    }
}

fn refused(
    name: &'static str,
    tool: &'static str,
    arguments: fn(&Vault) -> Value,
    code: &'static str,
) -> Situation {
    Situation {
        name,
        tool,
        arguments,
        expected: Expected::Code(code),
        ..Situation::default()
    }
}

fn answered(
    name: &'static str,
    tool: &'static str,
    arguments: fn(&Vault) -> Value,
    fields: fn() -> Value,
) -> Situation {
    Situation {
        name,
        tool,
        arguments,
        expected: Expected::Fields(fields),
        ..Situation::default()
    }
}

impl Situation {
    fn planted(mut self, plant: fn(&Vault)) -> Self {
        self.plant = plant;
        self
    }

    fn at(mut self, at: &'static str) -> Self {
        self.at = at;
        self
    }

    fn in_environment(mut self, environment: &'static [(&'static str, &'static str)]) -> Self {
        self.environment = environment;
        self
    }
}

fn absorb(vault: &Vault) -> Value {
    json!({
        "filePath": vault.path("outside/plan.md").to_string_lossy(),
        "allowOutsideRepo": true,
        "confirm": true
    })
}

fn changed_files() -> Vec<Situation> {
    vec![
        refused(
            "a stale guard",
            "patch_concept",
            |_| json!({"slug": "notes", "body": "x", "expected_mtime": 1}),
            "vault_conflict",
        ),
        refused(
            "a stale guard in a row of patches",
            "patch_concept",
            |_| json!({"patches": [{"slug": "notes", "body": "x", "expected_mtime": 1}]}),
            "vault_conflict",
        ),
        refused(
            "a file changed while the call was writing",
            "patch_concept",
            |_| json!({"slug": "notes", "frontmatter": {"description": "x"}}),
            "vault_conflict",
        )
        .planted(|vault| vault.plant_before_entry(0, "vault/notes.md", ELSEWHERE)),
        refused(
            "a file changed while a batch was writing",
            "patch_concept",
            |_| {
                json!({"patches": [
                    {"slug": "third", "frontmatter": {"description": "x"}},
                    {"slug": "notes", "frontmatter": {"description": "x"}}
                ]})
            },
            "vault_conflict",
        )
        .planted(|vault| vault.plant_before_entry(1, "vault/notes.md", ELSEWHERE)),
        refused(
            "a file changed while a read was reading it",
            "list_concepts",
            |_| json!({}),
            "vault_conflict",
        )
        .planted(|vault| vault.plant("orders/vault-read", "other")),
        refused(
            "a file changed while a write was reading it",
            "patch_concept",
            |_| json!({"slug": "notes", "frontmatter": {"description": "x"}}),
            "vault_conflict",
        )
        .planted(|vault| vault.plant("orders/vault-read", "other")),
        refused(
            "an absorbed file changed while the call was writing",
            "absorb_document",
            absorb,
            "vault_conflict",
        )
        .planted(|vault| {
            vault.plant("outside/plan.md", "# Plan\n\nNothing to absorb here.\n");
            vault.plant_before_entry(1, "outside/plan.md", ELSEWHERE);
        }),
    ]
}

fn taken_names() -> Vec<Situation> {
    vec![
        refused(
            "a new node whose name appeared while the call was writing",
            "add_concepts",
            |_| json!({"concepts": [{"slug": "fresh", "kind": "document", "title": "Fresh"}]}),
            "already_exists",
        )
        .at("/concepts/0")
        .planted(|vault| vault.plant_before_entry(0, "vault/fresh.md", ELSEWHERE)),
        refused(
            "a new node whose name is taken",
            "add_concepts",
            |_| json!({"concepts": [{"slug": "notes", "kind": "document", "title": "Fresh"}]}),
            "already_exists",
        )
        .at("/concepts/0"),
        refused(
            "a rename to a taken name",
            "rename_concept",
            |_| json!({"oldSlug": "notes", "newSlug": "other", "confirm": true}),
            "already_exists",
        ),
        refused(
            "a rename to a name that appeared while the call was writing",
            "rename_concept",
            |_| json!({"oldSlug": "notes", "newSlug": "fresh", "confirm": true}),
            "already_exists",
        )
        .planted(|vault| vault.plant_before_entry(0, "vault/fresh.md", ELSEWHERE)),
        refused(
            "a rename to a taken name in other letter case",
            "rename_concept",
            |_| json!({"oldSlug": "notes", "newSlug": "OTHER", "confirm": true}),
            "already_exists",
        ),
        refused(
            "a change of kind to a taken name",
            "rename_concept",
            |_| json!({"oldSlug": "notes", "newKind": "project", "newSlug": "other", "confirm": true}),
            "already_exists",
        ),
        refused(
            "a backup that is already there",
            "absorb_document",
            absorb,
            "already_exists",
        )
        .planted(|vault| {
            vault.plant("outside/plan.md", PLAN);
            vault.plant("outside/plan.md.pre-absorb.bak", "kept");
        }),
    ]
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn argument_mistakes() -> Vec<Situation> {
    const INVALID: &str = "invalid_arguments";
    vec![
        refused(
            "a rename to the same name",
            "rename_concept",
            |_| json!({"oldSlug": "notes", "newSlug": "notes"}),
            INVALID,
        ),
        refused(
            "a rename that changes letter case alone",
            "rename_concept",
            |_| json!({"oldSlug": "notes", "newSlug": "Notes"}),
            INVALID,
        ),
        refused(
            "a merge of a node into itself",
            "merge_concepts",
            |_| json!({"fromSlug": "notes", "intoSlug": "notes"}),
            INVALID,
        ),
        refused(
            "a merge of two spellings of one node",
            "merge_concepts",
            |_| json!({"fromSlug": "notes", "intoSlug": "NOTES"}),
            INVALID,
        ),
        refused(
            "a slug repeated in a batch of new nodes",
            "add_concepts",
            |_| {
                json!({"concepts": [
                    {"slug": "fresh", "kind": "document", "title": "One"},
                    {"slug": "fresh", "kind": "document", "title": "Two"}
                ]})
            },
            INVALID,
        )
        .at("/concepts/1"),
        refused(
            "slug beside patches",
            "patch_concept",
            |_| json!({"slug": "notes", "patches": [{"slug": "notes", "body": "x"}]}),
            INVALID,
        ),
        refused(
            "no patch in patches",
            "patch_concept",
            |_| json!({"patches": []}),
            INVALID,
        ),
        refused(
            "more patches than one call takes",
            "patch_concept",
            |_| {
                let patches: Vec<Value> = (0..21)
                    .map(|index| json!({"slug": format!("n{index}"), "body": "x"}))
                    .collect();
                json!({ "patches": patches })
            },
            INVALID,
        ),
        refused(
            "one node in two patches",
            "patch_concept",
            |_| json!({"patches": [{"slug": "notes", "body": "x"}, {"slug": "notes", "body": "y"}]}),
            INVALID,
        ),
        refused(
            "a slug outside the vault",
            "patch_concept",
            |_| json!({"slug": "../notes", "body": "x"}),
            INVALID,
        ),
        refused(
            "a slug two nodes end in, in a write",
            "add_relations",
            |_| json!({"relations": [{"from": "dup", "to": "notes", "type": "relates"}]}),
            INVALID,
        )
        .at("/relations/0")
        .planted(plant_two_tails),
        refused(
            "a slug two nodes end in, in a read",
            "get_concepts",
            |_| json!({"slugs": ["dup"]}),
            INVALID,
        )
        .at("/concepts/0")
        .planted(plant_two_tails),
        refused(
            "a slug under organization/",
            "add_concepts",
            |_| json!({"concepts": [{"slug": "organization/x", "kind": "document", "title": "X"}]}),
            INVALID,
        )
        .at("/concepts/0"),
        refused(
            "a frontmatter value nested deeper than a file holds",
            "patch_concept",
            |_| json!({"slug": "notes", "frontmatter": {"weird": {"a": ["b"]}}}),
            INVALID,
        ),
        refused(
            "a source folder that is not absolute",
            "connect_project_source",
            |_| json!({"projectSlug": "notes", "rootPath": "code"}),
            INVALID,
        ),
        refused(
            "project domains on a node that is no project",
            "add_concepts",
            |_| json!({"concepts": [{"slug": "fresh", "kind": "document", "title": "F", "domains": ["d"]}]}),
            INVALID,
        )
        .at("/concepts/0"),
        refused(
            "a new slug that nests a path under its kind's folder",
            "add_concepts",
            |_| json!({"concepts": [{"slug": "capabilities/a/b", "kind": "capability", "title": "B", "domain": "domains/core"}]}),
            INVALID,
        )
        .at("/concepts/0"),
        refused(
            "a rename to a slug that nests a path",
            "rename_concept",
            |_| json!({"oldSlug": "capabilities/cap", "newSlug": "capabilities/a/b", "confirm": true}),
            INVALID,
        )
        .planted(plant_a_capability),
        refused(
            "a change of kind to a slug that nests a path",
            "rename_concept",
            |_| json!({"oldSlug": "third", "newKind": "capability", "newSlug": "capabilities/a/b", "domain": "domains/core", "confirm": true}),
            INVALID,
        )
        .planted(plant_a_capability),
        refused(
            "a change of kind to a capability with no domain",
            "rename_concept",
            |_| json!({"oldSlug": "third", "newKind": "capability"}),
            INVALID,
        ),
        refused(
            "sourceOnly without sourceReads",
            "analyze_repo_structure",
            |_| json!({"sourceOnly": true}),
            INVALID,
        ),
        refused(
            "a source root that is a file",
            "infer_imports",
            |vault| json!({"rootPath": vault.path("vault/notes.md").to_string_lossy()}),
            INVALID,
        ),
        refused(
            "a wiki cursor that is no page path",
            "validate_wiki",
            |_| json!({"afterPath": 5}),
            INVALID,
        ),
        refused(
            "a wiki cursor beside an offset",
            "validate_wiki",
            |_| json!({"afterPath": "wiki/a", "offset": 1}),
            INVALID,
        ),
        refused(
            "named wiki pages beside a page limit",
            "validate_wiki",
            |_| json!({"paths": ["wiki/a"], "limit": 1}),
            INVALID,
        ),
        refused(
            "a finalize of a node that is no project",
            "finalize_project_meaning",
            |_| json!({"projectSlug": "notes"}),
            INVALID,
        ),
        refused(
            "a source connected to a node that is no project",
            "connect_project_source",
            |_| json!({"projectSlug": "notes"}),
            INVALID,
        ),
        refused(
            "more wiki pages than one call names",
            "validate_wiki",
            |_| json!({"paths": (0..51).map(|page| format!("wiki/p{page}.md")).collect::<Vec<_>>()}),
            INVALID,
        ),
        refused(
            "more source reads than one call holds",
            "analyze_repo_structure",
            |_| json!({"sourceReads": vec![json!({"path": "a.ts"}); 17]}),
            INVALID,
        ),
        refused(
            "a source read by symbol that also names a start line",
            "analyze_repo_structure",
            |_| json!({"sourceReads": [{"path": "a.ts", "symbol": "a", "startLine": 1}]}),
            INVALID,
        ),
        refused(
            "a filter that cannot be read",
            "list_concepts",
            |_| json!({"filter": "((("}),
            INVALID,
        ),
    ]
}

fn plant_a_capability(vault: &Vault) {
    vault.plant(
        "vault/domains/core.md",
        "---\nuid: 66666666-6666-4666-8666-666666666666\nslug: domains/core\nkind: domain\ntitle: Core\n---\n\nCore.\n",
    );
    vault.plant(
        "vault/capabilities/cap.md",
        "---\nuid: 77777777-7777-4777-8777-777777777777\nslug: capabilities/cap\nkind: capability\ntitle: Cap\ndomain: domains/core\n---\n\nCap.\n",
    );
}

fn plant_two_tails(vault: &Vault) {
    for (folder, digit) in [("a", "4"), ("b", "5")] {
        let uid = format!("{digit}4444444-4444-4444-8444-444444444444");
        vault.plant(
            &format!("vault/{folder}/dup.md"),
            &format!("---\nuid: {uid}\nslug: {folder}/dup\nkind: document\ntitle: {folder}\n---\n\nBody.\n"),
        );
    }
}

fn missing_guards() -> Vec<Situation> {
    vec![
        refused(
            "a body replaced without a guard",
            "patch_concept",
            |_| json!({"slug": "notes", "body": "x"}),
            "guard_required",
        ),
        refused(
            "a body replaced without a guard in a row of patches",
            "patch_concept",
            |_| json!({"patches": [{"slug": "notes", "body": "x"}]}),
            "guard_required",
        ),
        refused(
            "a delete without a guard",
            "delete_concept",
            |_| json!({"slug": "third", "confirm": true}),
            "guard_required",
        ),
        refused(
            "a merge without a guard",
            "merge_concepts",
            |_| json!({"fromSlug": "third", "intoSlug": "notes", "confirm": true}),
            "guard_required",
        ),
        refused(
            "a rename over a file without a guard",
            "rename_concept",
            |_| json!({"oldSlug": "notes", "newSlug": "third", "overwrite": true, "confirm": true}),
            "guard_required",
        ),
        refused(
            "a change of kind with a body and no guard",
            "rename_concept",
            |_| json!({"oldSlug": "third", "newKind": "project", "body": "x", "confirm": true}),
            "guard_required",
        ),
        refused(
            "a finalize without answers and without a guard",
            "finalize_project_meaning",
            |_| json!({"projectSlug": "shop"}),
            "guard_required",
        )
        .planted(|vault| vault.plant("vault/shop.md", SHOP)),
    ]
}

fn caps_and_modes() -> Vec<Situation> {
    const READ_ONLY: &[(&str, &str)] = &[("OATLAS_READ_ONLY", "1")];
    vec![
        refused(
            "a write to a read-only server",
            "patch_concept",
            |_| json!({"slug": "notes", "body": "x"}),
            "read_only",
        )
        .in_environment(READ_ONLY),
        refused(
            "a retired write tool on a read-only server",
            "add_concept",
            |_| json!({"slug": "fresh", "kind": "document", "title": "Fresh"}),
            "read_only",
        )
        .in_environment(READ_ONLY),
        refused(
            "a title over its cap",
            "patch_concept",
            |vault| json!({"slug": "notes", "frontmatter": {"title": "x".repeat(201)}, "expected_mtime": vault.modified_ms("vault/notes.md")}),
            "too_large",
        ),
        refused(
            "a body over its cap",
            "patch_concept",
            |vault| json!({"slug": "notes", "body": "x".repeat(24_577), "expected_mtime": vault.modified_ms("vault/notes.md")}),
            "too_large",
        ),
        refused(
            "a why over its cap",
            "add_relations",
            |_| json!({"relations": [{"from": "other", "to": "third", "type": "relates", "why": "x".repeat(301)}]}),
            "too_large",
        )
        .at("/relations/0"),
        refused(
            "a replacement's why over its cap",
            "remove_relation",
            |_| json!({"from": "notes", "to": "other", "type": "relates", "confirm": true,
                "replaceWith": {"to": "third", "type": "relates", "why": "x".repeat(301)}}),
            "too_large",
        ),
    ]
}

fn missing_things() -> Vec<Situation> {
    vec![
        answered(
            "the referrers of a deleted node a page still links to",
            "find_backlinks",
            |_| json!({"slug": "gone"}),
            || json!({"target": "gone", "exists": false, "total": 1}),
        ),
        answered(
            "the referrers of a slug nothing names",
            "find_backlinks",
            |_| json!({"slug": "nots"}),
            || json!({"target": "nots", "exists": false, "total": 0, "matches": []}),
        ),
        answered(
            "the referrers of a node that is there",
            "find_backlinks",
            |_| json!({"slug": "notes"}),
            || json!({"target": "notes", "exists": null, "total": 1}),
        ),
        answered(
            "a confirmed removal of an edge that is not there",
            "remove_relation",
            |_| json!({"from": "notes", "to": "third", "type": "relates", "confirm": true}),
            || {
                json!({"ok": true, "changed": false, "alreadyAbsent": true, "exists": false,
                    "dryRun": false, "blockedReasons": []})
            },
        ),
        answered(
            "a preview of removing an edge that is not there",
            "remove_relation",
            |_| json!({"from": "notes", "to": "third", "type": "relates"}),
            || {
                json!({"ok": false, "changed": false, "alreadyAbsent": null, "exists": false,
                    "dryRun": true, "canConfirm": false})
            },
        ),
        refused(
            "a project that is not there",
            "connect_project_source",
            |_| json!({"projectSlug": "nowhere"}),
            "not_found",
        ),
    ]
}

fn judge(situation: &Situation, answer: &Answer) -> Vec<String> {
    let mut wrong = Vec::new();
    let name = situation.name;
    if answer
        .body
        .to_string()
        .contains(r#""errorCode":"conflict""#)
        || answer.body.to_string().contains("legacyErrorCode")
    {
        wrong.push(format!("{name}: a retired code: {}", answer.body));
    }
    let Some(found) = answer.body.pointer(situation.at) else {
        return vec![format!(
            "{name}: nothing at {}: {}",
            situation.at, answer.body
        )];
    };
    match &situation.expected {
        Expected::Code(code) => {
            if found["errorCode"] != *code || found["ok"] != false {
                wrong.push(format!("{name}: expected {code}, got {found}"));
            }
            if answer.is_error != situation.at.is_empty() {
                wrong.push(format!("{name}: isError is {}", answer.is_error));
            }
        }
        Expected::Fields(fields) => {
            if answer.is_error {
                wrong.push(format!("{name}: is an error: {found}"));
            }
            for (key, value) in fields().as_object().into_iter().flatten() {
                if found.get(key).unwrap_or(&Value::Null) != value {
                    wrong.push(format!("{name}: {key} is not {value}: {found}"));
                }
            }
        }
    }
    wrong
}

/// Every row but one of the table: an `EEXIST` from the system cannot be planted through a call, and
/// `write_checkpoint`'s unit test holds its code.
#[test]
fn each_situation_answers_its_one_code() {
    let rows: Vec<Situation> = [
        changed_files(),
        missing_guards(),
        taken_names(),
        argument_mistakes(),
        caps_and_modes(),
        missing_things(),
    ]
    .into_iter()
    .flatten()
    .collect();
    let mut wrong: Vec<String> = Vec::new();
    for situation in &rows {
        let mut vault = Vault::start(
            &[
                ("notes.md", NOTES),
                ("other.md", OTHER),
                ("third.md", THIRD),
            ],
            situation.environment,
        );
        (situation.plant)(&vault);
        let arguments = (situation.arguments)(&vault);
        let answer = vault.call(situation.tool, &arguments);
        wrong.extend(judge(situation, &answer));
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// What another program wrote in the middle of a call is still there after the refusal, and the
/// call's own earlier files are as they were.
#[test]
fn a_write_refused_midway_keeps_the_other_programs_text_and_puts_its_own_back() {
    let mut vault = Vault::start(&[("notes.md", NOTES), ("third.md", THIRD)], &[]);
    vault.plant_before_entry(1, "vault/notes.md", ELSEWHERE);
    let answer = vault.call(
        "patch_concept",
        &json!({"patches": [
            {"slug": "third", "frontmatter": {"description": "x"}},
            {"slug": "notes", "frontmatter": {"description": "x"}}
        ]}),
    );
    assert_eq!(answer.body["errorCode"], "vault_conflict", "{answer:?}");
    assert_eq!(vault.file("vault/third.md").as_deref(), Some(THIRD));
    assert_eq!(vault.file("vault/notes.md").as_deref(), Some(ELSEWHERE));

    vault.plant_before_entry(0, "vault/fresh.md", ELSEWHERE);
    let created = vault.call(
        "add_concepts",
        &json!({"concepts": [{"slug": "fresh", "kind": "document", "title": "Fresh"}]}),
    );
    assert_eq!(
        created.body["concepts"][0]["errorCode"], "already_exists",
        "{created:?}"
    );
    assert_eq!(vault.file("vault/fresh.md").as_deref(), Some(ELSEWHERE));
}

/// The table's last `vault_conflict`: a link that leads to another file than the one a person said
/// yes to.
#[cfg(unix)]
#[test]
fn a_document_other_than_the_one_the_card_named_is_a_vault_conflict() {
    let mut vault = Vault::start_with(
        &[("notes.md", NOTES)],
        &[("OATLAS_WRITE_CONSENT", "1")],
        r#"{"elicitation":{}}"#,
    );
    vault.plant("outside/plan.md", PLAN);
    vault.plant("outside/private.md", "# Private\n");
    let link = vault.path("outside/link.md");
    std::os::unix::fs::symlink(vault.path("outside/plan.md"), &link).expect("link");
    vault.ask(
        "absorb_document",
        &json!({"filePath": link.to_string_lossy(), "allowOutsideRepo": true, "confirm": true}),
    );
    let question = vault.next_message();
    assert_eq!(question["method"], "elicitation/create", "{question}");
    let retargeted = vault.path("outside/link-now.md");
    std::os::unix::fs::symlink(vault.path("outside/private.md"), &retargeted).expect("link");
    vault.replace("outside/link-now.md", "outside/link.md");
    vault.send(&format!(
        "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{{\"action\":\"accept\"}}}}\n",
        question["id"]
    ));
    let answer = vault.answer();
    assert_eq!(answer.body["errorCode"], "vault_conflict", "{answer:?}");
    assert_eq!(
        vault.file("outside/private.md").as_deref(),
        Some("# Private\n")
    );
}
