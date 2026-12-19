//! Every tool that writes a person's note, on generated notes, while another program writes the same
//! files at every point where it can: after the agent's read, before each file of the plan, between a
//! file's check and its write, and once the plan is applied. No line anybody wrote may go unless the
//! call asked for that or its answer gives it back.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    reason = "this test starts the program, plants and reads the files a write leaves, and reads answers by key"
)]

mod support;

#[path = "support/odd_notes.rs"]
mod odd_notes;

use odd_notes::{Files, Notes, files_in, lost_lines};
use serde_json::{Value, json};
use support::vault::Vault;

const SEARCH: &str = "elements/search";
const FIND: &str = "capabilities/find";
const LOOKUP: &str = "elements/lookup";
const UIDS: [&str; 3] = [
    "0f1e2d3c-4b5a-4678-9abc-def012345678",
    "1f1e2d3c-4b5a-4678-9abc-def012345678",
    "2f1e2d3c-4b5a-4678-9abc-def012345678",
];
const RULES: &str = "outside/plan.md";

struct Write {
    tool: &'static str,
    arguments: fn(&Vault) -> Value,
    /// The arguments that can say which version of `elements/search` the agent read: its revision,
    /// and its time.
    guards: &'static [&'static str],
    /// The notes another program changes, each in a run of its own.
    others: &'static [&'static str],
    /// Whether the call asked for this line, of the note the agent read, to change.
    asked: fn(&str, &str) -> bool,
}

const WRITES: [Write; 11] = [
    Write {
        tool: "patch_concept",
        arguments: |_| json!({"slug": SEARCH, "frontmatter": {"title": "Find things", "description": "New"}}),
        guards: &["expected_revision", "expected_mtime"],
        others: &[SEARCH],
        asked: |line, _| line.starts_with("title:"),
    },
    Write {
        tool: "patch_concept",
        arguments: |_| json!({"slug": SEARCH, "body": "Written again.\n"}),
        guards: &["expected_revision", "expected_mtime"],
        others: &[SEARCH],
        asked: |line, read| body_of(read).contains(line),
    },
    Write {
        tool: "patch_concept",
        arguments: |_| {
            json!({"patches": [
                {"slug": SEARCH, "frontmatter": {"description": "New"}},
                {"slug": FIND, "frontmatter": {"description": "New"}},
            ]})
        },
        guards: &[],
        others: &[SEARCH, FIND],
        asked: |_, _| false,
    },
    Write {
        tool: "add_concepts",
        arguments: |_| json!({"concepts": [{"slug": LOOKUP, "kind": "element", "title": "Look up"}]}),
        guards: &[],
        others: &[LOOKUP],
        asked: |_, _| false,
    },
    Write {
        tool: "add_relations",
        arguments: |_| json!({"relations": [{"from": SEARCH, "to": FIND, "type": "relates", "why": "Both look."}]}),
        guards: &[],
        others: &[SEARCH],
        asked: |_, _| false,
    },
    Write {
        tool: "remove_relation",
        arguments: |_| json!({"from": FIND, "to": SEARCH, "type": "contains", "confirm": true}),
        guards: &[],
        others: &[FIND],
        asked: |line, _| line.contains(SEARCH),
    },
    Write {
        tool: "rename_concept",
        arguments: |_| json!({"oldSlug": SEARCH, "newSlug": LOOKUP, "confirm": true}),
        guards: &["expected_revision", "expected_mtime"],
        others: &[SEARCH, FIND, LOOKUP],
        asked: |line, _| line.contains(SEARCH),
    },
    Write {
        tool: "rename_concept",
        arguments: |_| json!({"oldSlug": SEARCH, "newKind": "capability", "domain": "domains/shop", "confirm": true}),
        guards: &["expected_revision", "expected_mtime"],
        others: &[SEARCH, FIND],
        asked: |line, _| line.contains(SEARCH) || line.starts_with("kind:"),
    },
    Write {
        tool: "merge_concepts",
        arguments: |_| json!({"fromSlug": SEARCH, "intoSlug": "elements/query", "confirm": true}),
        guards: &["expected_revision", "expected_mtime"],
        others: &[SEARCH, "elements/query", FIND],
        // The merged note goes as asked; what its file held is in the answer, the body as it was.
        asked: |line, read| read.contains(line) || line.contains(SEARCH),
    },
    Write {
        tool: "delete_concept",
        arguments: |_| json!({"slug": SEARCH, "confirm": true, "force": true}),
        guards: &["expected_revision", "expected_mtime"],
        others: &[SEARCH],
        asked: |line, read| read.contains(line),
    },
    Write {
        tool: "absorb_document",
        arguments: |vault| json!({"filePath": vault.path(RULES).to_string_lossy(), "allowOutsideRepo": true, "confirm": true}),
        guards: &[],
        others: &[RULES],
        asked: |_, _| false,
    },
];

fn body_of(text: &str) -> &str {
    text.rfind("# 제목").map_or("", |at| &text[at..])
}

/// Where a run's file is, below the folder that holds the vault.
fn place(name: &str) -> String {
    if name == RULES {
        name.to_string()
    } else {
        format!("vault/{name}.md")
    }
}

/// Every string of an answer, one a line: what it gives back, without JSON's escapes.
fn words_of(answer: &Value, into: &mut String) {
    match answer {
        Value::String(text) => {
            into.push_str(text);
            into.push('\n');
        }
        Value::Array(entries) => entries.iter().for_each(|entry| words_of(entry, into)),
        Value::Object(fields) => fields.values().for_each(|entry| words_of(entry, into)),
        _ => {}
    }
}

/// The files of the run, without the app's own records below dot folders.
fn peoples_files(vault: &Vault) -> Files {
    let mut files = files_in(&vault.path("vault"));
    files.extend(files_in(&vault.path("outside")));
    files.retain(|name, _| !name.starts_with('.'));
    files
}

/// Runs `write` while another program writes to `name` at `moment`, and says whether it came to that.
fn while_another(
    vault: &mut Vault,
    write: &Write,
    name: &str,
    moment: &str,
    guard: Option<&str>,
    seed: u64,
) -> bool {
    for folder in ["vault", "outside", "orders"] {
        for file in files_in(&vault.path(folder)).keys() {
            std::fs::remove_file(vault.path(folder).join(file)).expect("a clean folder");
        }
    }
    let mut notes = Notes::seeded(seed);
    let search = notes.note(
        UIDS[0],
        &["slug: elements/search", "kind: element", "title: Search"],
    );
    let find = [
        "slug: capabilities/find",
        "kind: capability",
        "title: Find",
        "elements: [elements/search]",
    ];
    for (note, text) in [
        (SEARCH, search.clone()),
        (FIND, notes.note(UIDS[1], &find)),
        ("elements/query", notes.note(UIDS[2], &["slug: elements/query", "kind: element", "title: Query"])),
        (RULES, "# Rules\n\n## 이름 짓기\n\n- Always name a thing once.\n\n## Flow\n\n- Never push to main.\n".to_string()),
    ] {
        vault.plant(&place(note), &text);
    }
    let read = vault.call("get_concepts", &json!({"slugs": [SEARCH], "body": "full"}));
    let read = &read.body["concepts"][0];
    assert!(read["revision"].is_string(), "{read}");

    let mut kept = peoples_files(vault);
    let before = vault
        .file(&place(name))
        .unwrap_or_else(|| notes.note(UIDS[2], &["title: Theirs"]));
    let theirs = notes.changed_by_another(&before);
    if moment == "before-call" {
        // Within one tick of the clock that stamps files, the new text keeps the old time.
        let time = vault
            .time_of(&place(name))
            .filter(|_| seed.is_multiple_of(2));
        vault.plant(&place(name), &theirs);
        if let Some(time) = time {
            vault.set_time(&place(name), time);
        }
    } else {
        let order = format!("{}\n{theirs}", vault.path(&place(name)).display());
        vault.plant(&format!("orders/{moment}"), &order);
    }
    let mut arguments = (write.arguments)(vault);
    if let Some(guard) = guard {
        arguments[guard] = match guard {
            "expected_mtime" => read["mtime"].clone(),
            _ => read["revision"].clone(),
        };
    }
    let answer = vault.call(write.tool, &arguments);

    let came = files_in(&vault.path("orders")).is_empty();
    if came {
        let file = place(name);
        let file = file
            .split_once('/')
            .map_or(file.as_str(), |(_, below)| below);
        kept.insert(file.to_string(), theirs.into_bytes());
    }
    let mut given_back = String::new();
    words_of(&answer.body, &mut given_back);
    let lost = lost_lines(&kept, &peoples_files(vault), &given_back, &|line| {
        (write.asked)(line, &search)
    });
    let run = format!(
        "{} {arguments}, while another program writes {name} at {moment} (seed {seed})",
        write.tool
    );
    let answered: String = answer.body.to_string().chars().take(1_500).collect();
    assert!(
        lost.is_empty(),
        "{run}: {lost:#?} went and the answer was {answered}"
    );
    // A call that replaces text without saying which version it read may be refused: that is telling.
    if !came && (guard.is_some() || write.guards.is_empty()) {
        assert!(
            !answer.is_error,
            "{} alone (seed {seed}): {answered}",
            write.tool
        );
    }
    came
}

#[test]
fn no_tool_drops_a_line_another_program_wrote_meanwhile() {
    std::thread::scope(|scope| {
        for (index, write) in WRITES.iter().enumerate() {
            scope.spawn(move || every_moment_of(write, index as u64 * 1_000));
        }
    });
}

fn every_moment_of(write: &Write, mut seed: u64) {
    let mut vault = Vault::start(&[], &[]);
    std::fs::create_dir(vault.path("outside")).expect("folder");
    let said = write.guards.iter().map(|guard| Some(*guard));
    let said: Vec<Option<&str>> = said.chain([None]).collect();
    for name in write.others {
        for &guard in &said {
            let mut run = |moment: &str| {
                seed += 1;
                while_another(&mut vault, write, name, moment, guard, seed)
            };
            run("before-call");
            let mut entry = 0;
            while run(&format!("before-entry-{entry}")) {
                run(&format!("after-check-{entry}"));
                entry += 1;
                // The file the call makes is there now: a program that replaces it unread from here
                // on is the one that drops its lines.
                if *name == LOOKUP {
                    break;
                }
            }
            let may_be_refused = !write.guards.is_empty() && guard.is_none();
            assert!(entry > 0 || may_be_refused, "{} writes nothing", write.tool);
            if *name != LOOKUP {
                run("after-commit");
            }
        }
    }
}
