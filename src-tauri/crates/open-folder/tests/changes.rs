//! What a saved file sends, and that no message is ever applied to a folder it was not made for.

#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
    reason = "a test file: it makes the folder it opens, and a bad case should fail loudly"
)]

mod support;

use std::fs;

use confined_files::{VAULT_NOTE_MAX_BYTES, VaultRoot};
use name_match::SearchFilter;
use name_match::wire::{Ask, PreparedSnapshot, answer};
use open_folder::{AgentGraphError, Cancellation, FolderEvent, FolderMessage, OpenFolder};
use serde_json::Value;
use support::{Opened, Taken, TestVault, Told, batch, first_difference, json};

const SAVED_AT: u64 = 1_760_000_000_000;

fn shop() -> TestVault {
    TestVault::with(&[
        (
            "atlas.md",
            "---\nkind: project\ntitle: Shop\ndomains: [domains/orders]\n---\n\nA shop.\n",
        ),
        (
            "domains/orders.md",
            "---\nkind: domain\ntitle: Orders\ncapabilities: [pay]\n---\n\nOrders a shop takes.\n",
        ),
        (
            "capabilities/pay.md",
            "---\nkind: capability\ntitle: Pay\n---\n\nTakes money. See [[domains/orders]].\n",
        ),
        ("notes/plain.md", "# Plain\n\nNo kind here.\n"),
    ])
}

fn assert_as_a_fresh_read(opened: &Opened, vault: &TestVault, step: &str) {
    assert_eq!(
        opened.webview.contents,
        vault.open(1).webview.contents,
        "{step}"
    );
    if let Some(difference) = first_difference(&vault.cold(), &opened.webview.lists(), step) {
        panic!("{difference}");
    }
}

#[test]
fn a_saved_body_sends_a_header_and_its_time() {
    let vault = shop();
    let mut opened = vault.open(7);
    let text = fs::read_to_string(vault.root.join("notes/plain.md")).unwrap();
    vault.write("notes/plain.md", format!("{text}\nMore.\n"), SAVED_AT);
    let [message] = opened.change(&["notes/plain.md"]) else {
        panic!("one message")
    };
    let sent = serde_json::to_string(message).unwrap();
    assert!(sent.len() < 100, "{sent}");
    assert_as_a_fresh_read(&opened, &vault, "a saved body");
}

#[test]
fn a_batch_that_changes_nothing_sends_nothing_and_keeps_the_revision() {
    let vault = shop();
    let mut opened = vault.open(1);
    for path in [
        "atlas.md",
        "notes/none.md",
        "notes",
        "todo.txt",
        "../atlas.md",
        "/etc/hosts",
    ] {
        assert!(opened.change(&[path]).is_empty(), "{path}");
    }
    assert_eq!(opened.folder.revision(), 1);
}

#[test]
fn a_saved_title_sends_only_the_rows_that_show_it() {
    let vault = shop();
    let mut opened = vault.open(1);
    vault.write(
        "domains/orders.md",
        "---\nkind: domain\ntitle: Every order\ncapabilities: [pay]\n---\n\nOrders a shop takes.\n",
        SAVED_AT,
    );
    let message = json(&opened.change(&["domains/orders.md"])[0]);
    let lists: Vec<&String> = message.as_object().unwrap().keys().collect();
    assert_eq!(
        lists,
        [
            "concepts",
            "documents",
            "openId",
            "part",
            "parts",
            "revision",
            "tree",
            "type"
        ]
    );
    assert_as_a_fresh_read(&opened, &vault, "a title");
}

#[test]
fn a_change_of_another_revision_or_open_is_never_applied() {
    let vault = shop();
    let mut opened = vault.open(1);
    let before = opened.webview.lists();
    let mut missed: Vec<FolderMessage> = Vec::new();
    for (at, title) in (1..).zip(["First", "Second"]) {
        vault.write("notes/plain.md", format!("# {title}\n"), SAVED_AT + at);
        opened.folder.apply(
            &batch(&["notes/plain.md"]),
            &Cancellation::default(),
            &mut |message: FolderMessage| missed.push(message),
        );
    }
    // The second without the first is a gap, and the first twice is too.
    assert_eq!(opened.webview.take(&json(&missed[1])), Taken::Gap);
    assert_eq!(opened.webview.lists(), before);
    assert_eq!(opened.webview.take(&json(&missed[0])), Taken::Applied);
    assert_eq!(opened.webview.take(&json(&missed[0])), Taken::Gap);

    // The same folder opened again is another open, at the very revision the change names.
    let mut again = vault.open(2);
    let before = again.webview.lists();
    assert_eq!(again.webview.take(&json(&missed[0])), Taken::AnotherOpen);
    assert_eq!(again.webview.lists(), before);

    // What a page asks for after a gap.
    let mut sent = Vec::new();
    opened
        .folder
        .resync(&Cancellation::default(), &mut |message: FolderMessage| {
            sent.push(message);
        });
    assert!(matches!(sent[0].event, FolderEvent::Reset));
    for message in &sent {
        assert_eq!(opened.webview.take(&json(message)), Taken::Applied);
    }
    assert_as_a_fresh_read(&opened, &vault, "after a resync");
}

/// The batch is of the folder as it is being read: whatever the read saw of it, the rows end as a
/// fresh read's, and no `changed` comes before `ready`.
#[test]
fn a_batch_that_comes_while_the_folder_is_read_is_applied_after_it() {
    for read_before_the_edit in [0, 1_000, 2_000] {
        let vault = shop();
        for at in 0..3_000 {
            vault.write(&format!("notes/n{at}.md"), "# Note\n", SAVED_AT);
        }
        let mut opened = Opened::unread(&vault, 3);
        let mut edited = false;
        opened
            .folder
            .open(&Cancellation::default(), &mut |message: FolderMessage| {
                let is_due = match message.event {
                    FolderEvent::Progress { read, .. } => read >= read_before_the_edit,
                    _ => true,
                };
                if is_due && !std::mem::replace(&mut edited, true) {
                    vault.write("notes/plain.md", "# Written meanwhile\n", SAVED_AT);
                    vault.write("domains/new.md", "---\nkind: domain\n---\n", SAVED_AT);
                    vault.remove("capabilities/pay.md");
                }
                opened.messages.push(message);
            });
        opened.receive();
        assert!(edited);
        assert_eq!(opened.types().last().map(String::as_str), Some("ready"));
        assert!(!opened.types().contains(&"changed".to_string()));
        opened.change(&["notes/plain.md", "domains/new.md", "capabilities/pay.md"]);
        assert_as_a_fresh_read(&opened, &vault, "a batch meanwhile");
    }
}

#[test]
fn a_folder_that_disappears_fails_once_and_reads_again_when_it_is_back() {
    let vault = shop();
    let mut opened = vault.open(1);
    let away = vault.root.with_extension("away");
    fs::rename(&vault.root, &away).unwrap();
    opened.change(&["atlas.md"]);
    assert_eq!(opened.types(), ["failed"]);
    assert_eq!(opened.webview.failed.as_deref(), Some("folder-gone"));
    assert!(opened.change(&["atlas.md"]).is_empty());

    fs::rename(&away, &vault.root).unwrap();
    opened.messages.clear();
    opened
        .folder
        .resync(&Cancellation::default(), &mut |message: FolderMessage| {
            opened.messages.push(message);
        });
    opened.receive();
    assert_as_a_fresh_read(&opened, &vault, "back again");
}

#[cfg(unix)]
#[test]
fn a_file_replaced_by_a_link_leaves_and_nothing_is_read_through_it() {
    let vault = shop();
    let outside = vault.root.with_extension("outside");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("secret.md"), "# Secret\n").unwrap();
    let mut opened = vault.open(1);

    vault.remove("capabilities/pay.md");
    fs::create_dir_all(vault.root.join("capabilities")).unwrap();
    std::os::unix::fs::symlink(
        outside.join("secret.md"),
        vault.root.join("capabilities/pay.md"),
    )
    .unwrap();
    std::os::unix::fs::symlink(&outside, vault.root.join("linked")).unwrap();
    opened.change(&["capabilities/pay.md", "linked", "linked/secret.md"]);
    let lists = opened.webview.lists().to_string();
    assert!(
        !lists.contains("Secret") && !lists.contains("capabilities/pay.md"),
        "{lists}"
    );
    assert_as_a_fresh_read(&opened, &vault, "a link");
}

#[test]
fn a_note_lists_the_concepts_every_relation_names_it_from() {
    let vault = TestVault::with(&[
        ("domains/pay.md", "---\nkind: domain\ntitle: Pay\n---\n"),
        (
            "capabilities/refund.md",
            "---\nkind: capability\ntitle: Refund\nbroader: [domains/pay]\n---\n",
        ),
        (
            "capabilities/void.md",
            "---\nkind: capability\ntitle: Void\ndepends_on: [domains/pay]\n---\n",
        ),
    ]);
    let lists = vault.open(1).webview.lists();
    assert_eq!(
        lists["backlinks"]["domains/pay"],
        serde_json::json!(["capabilities/refund", "capabilities/void"]),
        "{lists}"
    );
}

#[test]
fn no_hidden_file_is_read_whether_listed_or_named_by_a_batch() {
    let vault = shop();
    let mut opened = vault.open(1);
    for path in [".draft.md", ".obsidian/note.md", "notes/.trash/old.md"] {
        vault.write(path, "# Hidden words\n", SAVED_AT);
        assert!(opened.change(&[path]).is_empty(), "{path}");
    }
    assert!(!vault.cold().to_string().contains("Hidden words"));
}

#[test]
fn folders_and_skipped_folders_come_and_go_with_what_they_hold() {
    let vault = shop();
    let mut opened = vault.open(1);
    let mut step = |name: &str, paths: &[&str], edit: &dyn Fn()| {
        edit();
        opened.change(paths);
        assert_as_a_fresh_read(&opened, &vault, name);
    };
    let at = |path: &str| vault.root.join(path);
    step("a folder moved, named alone", &["notes", "prose"], &|| {
        fs::rename(at("notes"), at("prose")).unwrap();
    });
    step("a note beside a folder of its name", &["prose.md"], &|| {
        vault.write("prose.md", "# Prose\n", SAVED_AT);
    });
    step("that note gone", &["prose.md"], &|| {
        vault.remove("prose.md");
    });
    step("build output", &["dist/a.js"], &|| {
        vault.write("dist/a.js", "1", SAVED_AT);
    });
    step("a note in it", &["dist/deep/b.md"], &|| {
        vault.write("dist/deep/b.md", "# B\n", SAVED_AT);
    });
    step("its notes gone", &["dist/deep/b.md"], &|| {
        vault.remove("dist/deep/b.md");
    });
    step("a declared cache", &["prose/CACHEDIR.TAG"], &|| {
        vault.write("prose/CACHEDIR.TAG", "x", SAVED_AT);
    });
    step("a note in the cache", &["prose/more.md"], &|| {
        vault.write("prose/more.md", "# More\n", SAVED_AT);
    });
    step("no cache any more", &["prose/CACHEDIR.TAG"], &|| {
        fs::remove_file(at("prose/CACHEDIR.TAG")).unwrap();
    });
    step(
        "a source and an image",
        &["sources/a.pdf", "sources/b.md", "i.png"],
        &|| {
            vault.write("sources/a.pdf", "pdf", SAVED_AT);
            vault.write("sources/b.md", "# Source\n", SAVED_AT);
            vault.write("i.png", "png", SAVED_AT);
        },
    );
    step("both gone", &["sources/a.pdf", "i.png"], &|| {
        fs::remove_file(at("sources/a.pdf")).unwrap();
        fs::remove_file(at("i.png")).unwrap();
    });
    step(
        "only the letters' case",
        &["prose/plain.md", "prose/Plain.md"],
        &|| {
            fs::rename(at("prose/plain.md"), at("prose/Plain.md")).unwrap();
        },
    );
    let deep = format!("{}/x.md", ["d"; 14].join("/"));
    step("too deep to list", &[&deep], &|| {
        vault.write(&deep, "# Deep\n", SAVED_AT);
    });
}

/// A folder the system would not list for a moment (no permission, too many open files) says nothing of
/// the notes in it.
#[cfg(unix)]
#[test]
fn the_files_of_a_folder_that_cannot_be_listed_stay_until_it_can() {
    use std::os::unix::fs::PermissionsExt;
    let vault = shop();
    vault.write("sources/plan.pdf", "pdf", SAVED_AT);
    vault.write("notes/shop.png", "png", SAVED_AT);
    let mut opened = vault.open(7);
    let before = opened.webview.lists();
    let allow = |mode| {
        for folder in ["notes", "sources"] {
            let permissions = fs::Permissions::from_mode(mode);
            fs::set_permissions(vault.root.join(folder), permissions).unwrap();
        }
    };

    allow(0o000);
    if fs::read_dir(vault.root.join("notes")).is_ok() {
        return; // Root may list every folder.
    }
    vault.write(
        "capabilities/refund.md",
        "---\nkind: capability\n---\n",
        SAVED_AT,
    );
    opened.rescan();
    let while_unlisted = opened.webview.lists();
    allow(0o755);

    vault.remove("capabilities/refund.md");
    opened.rescan();
    assert_eq!(opened.webview.lists(), before);
    let text = while_unlisted.to_string();
    for path in [
        "notes/plain",
        "sources/plan.pdf",
        "notes/shop.png",
        "capabilities/refund",
    ] {
        assert!(text.contains(path), "{path} left the map");
    }

    vault.remove("notes/plain.md");
    opened.rescan();
    assert!(!opened.webview.lists().to_string().contains("notes/plain"));
}

#[test]
fn a_note_too_large_to_read_is_named_and_never_read() {
    let vault = shop();
    let mut opened = vault.open(1);
    let large = fs::File::create(vault.root.join("notes/large.md")).unwrap();
    large.set_len(VAULT_NOTE_MAX_BYTES + 1).unwrap();
    opened.change(&["notes/large.md"]);
    assert_eq!(
        opened.webview.lists()["walk"]["unreadNotes"],
        Value::from(vec!["notes/large.md"])
    );
    assert_as_a_fresh_read(&opened, &vault, "a large note");
    vault.write("notes/large.md", "# Small again\n", SAVED_AT);
    opened.change(&["notes/large.md"]);
    assert_as_a_fresh_read(&opened, &vault, "a note small again");
}

#[test]
fn a_cancelled_read_says_nothing_more() {
    let vault = shop();
    let mut folder = OpenFolder::new(VaultRoot::open(&vault.root).unwrap(), 1);
    let cancellation = Cancellation::default();
    let mut kinds = Vec::new();
    folder.open(&cancellation, &mut |message: FolderMessage| {
        cancellation.cancel();
        kinds.push(json(&message)["type"].clone());
    });
    assert_eq!(kinds, ["progress"]);
}

/// Every message of a large folder stays within the sizes a page takes in one go, and a folder
/// mostly rewritten comes whole under the next revision.
#[test]
fn a_large_folder_comes_in_small_messages_and_a_rewritten_one_comes_whole() {
    let notes: Vec<(String, String)> = (0..5_000)
        .map(|at| {
            (
                format!("capabilities/c{at}.md"),
                format!(
                    "---\nkind: capability\ndepends_on: [c{}, c{}, c{}]\n---\n",
                    (at + 1) % 5_000,
                    (at + 2) % 5_000,
                    (at + 3) % 5_000
                ),
            )
        })
        .collect();
    let files: Vec<(&str, &str)> = notes
        .iter()
        .map(|(path, text)| (path.as_str(), text.as_str()))
        .collect();
    let vault = TestVault::with(&files);
    let mut opened = vault.open(1);
    let parts: Vec<Value> = opened.messages.iter().map(json).collect();
    for part in &parts {
        let rows = |list: &str| -> usize {
            part[list]
                .as_array()
                .into_iter()
                .flatten()
                .map(|splice| splice["rows"].as_array().unwrap().len())
                .sum()
        };
        assert!(rows("documents") + rows("concepts") + rows("tree") <= 2_000);
        assert!(rows("relations") + rows("backlinks") <= 8_000);
    }
    assert!(parts.len() > 8, "{}", parts.len());

    let mut paths = Vec::new();
    for (at, (path, _)) in (0..).zip(&notes).take(2_500) {
        vault.write(path, format!("# Plain {at}\n"), SAVED_AT);
        paths.push(path.as_str());
    }
    opened.change(&paths);
    let types = opened.types();
    assert_eq!(types.first().map(String::as_str), Some("reset"));
    assert_eq!(types.last().map(String::as_str), Some("ready"));
    assert_eq!(opened.folder.revision(), 2);
    assert_as_a_fresh_read(&opened, &vault, "rewritten");
}

/// A watcher batch past its cap names no path: the page gets `reset` and the folder again under one
/// new revision, and a rescan that finds nothing changed sends nothing.
#[test]
fn a_rescan_comes_as_reset_then_the_folder_under_one_new_revision() {
    let vault = shop();
    let mut opened = vault.open(3);
    assert!(opened.rescan().is_empty());
    assert_eq!(opened.folder.revision(), 1);

    vault.write(
        "capabilities/refund.md",
        "---\nkind: capability\ntitle: Refund\n---\n",
        SAVED_AT,
    );
    vault.remove("notes/plain.md");
    opened.rescan();
    let types = opened.types();
    assert_eq!(types.first().map(String::as_str), Some("reset"));
    assert_eq!(types.last().map(String::as_str), Some("ready"));
    assert!(
        opened
            .messages
            .iter()
            .all(|message| (message.open_id, message.revision) == (3, 2))
    );
    assert_eq!(opened.folder.revision(), 2);
    assert_as_a_fresh_read(&opened, &vault, "after a rescan");
}

/// A xorshift draw, so a failure names the same steps every time.
struct Draws(u64);

impl Draws {
    fn below(&mut self, limit: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        usize::try_from(self.0 % u64::try_from(limit).unwrap()).unwrap()
    }

    fn pick<'a>(&mut self, items: &[&'a str]) -> &'a str {
        items[self.below(items.len())]
    }
}

const PATHS: [&str; 16] = [
    "atlas.md",
    "domains/orders.md",
    "domains/Orders.md",
    "capabilities/pay.md",
    "capabilities/deep/pay.md",
    "capabilities/deep.md",
    "elements/pay.md",
    "projects/shop.md",
    "projects/\u{acb0}\u{c81c}.md",
    "notes/\u{acb0}\u{c81c}.md",
    "notes/a.md",
    "notes/b.md",
    "sources/a.pdf",
    "i.png",
    "dist/a.md",
    "notes/x/CACHEDIR.TAG",
];
const LINES: [&str; 16] = [
    "kind: project",
    "kind: domain",
    "kind: capability",
    "kind: element",
    "slug: pay",
    "title: Pay (now)",
    "display_ko: \u{acb0}\u{c81c}",
    "domain: orders",
    "domains: [domains/orders, new]",
    "capabilities: [pay, capabilities/deep/pay]",
    "elements: [src/pay/index.ts]",
    "relates: [a, b, \u{acb0}\u{c81c}]",
    "depends_on: [pay, elements/pay, b]",
    "relation_notes: { pay: because }",
    "tags: [one, two]",
    "description: Takes money",
];

#[test]
fn two_hundred_random_batches_leave_the_folder_as_a_fresh_read_makes_it() {
    for seed in [1, 0x9e37_79b9_7f4a_7c15] {
        let mut draws = Draws(seed);
        let vault = shop();
        let mut opened = vault.open(1);
        for batch in 0..100 {
            let mut paths = Vec::new();
            for _ in 0..=draws.below(4) {
                let path = draws.pick(&PATHS);
                // `a/b.md` may have made a file of what is a folder now, or the other way round.
                if draws.below(4) == 0 {
                    if vault.root.join(path).exists() {
                        vault.remove(path);
                    }
                } else {
                    let lines: Vec<&str> =
                        (0..draws.below(6)).map(|_| draws.pick(&LINES)).collect();
                    let body = draws.pick(&[
                        "# Heading\n",
                        "Links [[pay]] and [a](a.md).\n",
                        "## Definition\n\nOne.\n",
                        "",
                    ]);
                    vault.write(
                        path,
                        format!("---\n{}\n---\n{body}", lines.join("\n")),
                        SAVED_AT + batch,
                    );
                }
                paths.push(path);
            }
            opened.change(&paths);
            assert_as_a_fresh_read(
                &opened,
                &vault,
                &format!("seed {seed}, batch {batch}, {paths:?}"),
            );
        }
    }
}

const ORDERS: &str =
    "---\nkind: domain\nuid: 11111111-1111-4111-8111-111111111111\ntitle: Orders\n---\n";

#[test]
fn the_agents_graph_is_of_the_revision_held_or_is_refused() {
    let vault = TestVault::with(&[("domains/orders.md", ORDERS)]);
    let mut opened = Opened::unread(&vault, 1);
    assert!(matches!(
        opened.folder.agent_graph(),
        Err(AgentGraphError::NotHeld)
    ));
    opened = vault.open(1);
    let first = opened
        .folder
        .agent_graph()
        .unwrap()
        .graph_hash()
        .to_string();

    vault.write(
        "domains/orders.md",
        ORDERS.replace("Orders", "Every order"),
        SAVED_AT,
    );
    assert!(matches!(
        opened.folder.agent_graph(),
        Err(AgentGraphError::Stale)
    ));
    opened.change(&["domains/orders.md"]);
    let second = opened
        .folder
        .agent_graph()
        .unwrap()
        .graph_hash()
        .to_string();
    assert_ne!(first, second);
    let mut cold = vault.open(1);
    assert_eq!(cold.folder.agent_graph().unwrap().graph_hash(), second);
}

#[test]
fn the_names_a_search_reads_are_told_for_every_revision_and_are_a_fresh_reads() {
    let vault = shop();
    let mut folder = OpenFolder::new(VaultRoot::open(&vault.root).unwrap(), 1);
    let mut told = Told::default();
    folder.open(&Cancellation::default(), &mut told);
    let search = |names: &PreparedSnapshot, query: &str| {
        let ask = Ask::Search {
            query: query.into(),
            filter: SearchFilter::default(),
            limit: 20,
        };
        answer(names, &ask, || false).ok()
    };
    for (at, (path, text)) in (2..).zip([
        ("notes/plain.md", "# Plain\n\nOnly the body.\n"),
        (
            "domains/orders.md",
            "---\nkind: domain\ntitle: Baskets\n---\n",
        ),
        (
            "domains/baskets.md",
            "---\nkind: domain\ntitle: Old baskets\n---\n",
        ),
    ]) {
        vault.write(path, text, SAVED_AT);
        folder.apply(&batch(&[path]), &Cancellation::default(), &mut told);
        let mut cold = Told::default();
        OpenFolder::new(VaultRoot::open(&vault.root).unwrap(), 1)
            .open(&Cancellation::default(), &mut cold);
        for query in ["baskets", "orders", "pay"] {
            assert_eq!(
                search(&told.names[&at], query),
                search(&cold.names[&1], query),
                "{path} {query}"
            );
        }
    }
}

/// A folder let go while its page takes one of several parts: nothing follows, neither a part nor
/// the names nor `ready`. A slow read may send a batch of one part before it, which is let pass.
#[test]
fn an_open_let_go_at_a_part_sends_no_other() {
    let files: Vec<(String, String)> = (0..2_000)
        .map(|at| {
            (
                format!("domains/d{at}.md"),
                format!("---\nkind: domain\ntitle: Domain {at}\n---\n\nIt holds {at}.\n"),
            )
        })
        .collect();
    let files: Vec<(&str, &str)> = files
        .iter()
        .map(|(path, text)| (path.as_str(), text.as_str()))
        .collect();
    let vault = TestVault::with(&files);
    let mut folder = OpenFolder::new(VaultRoot::open(&vault.root).unwrap(), 1);
    let cancellation = Cancellation::default();
    let comes_in_parts = |message: &FolderMessage| matches!(&message.event, FolderEvent::Rows(part) if part.parts > 1);
    let mut sent = Vec::new();
    folder.open(&cancellation, &mut |message: FolderMessage| {
        if comes_in_parts(&message) {
            cancellation.cancel();
        }
        sent.push(message);
    });
    let after = sent
        .iter()
        .skip_while(|message| !comes_in_parts(message))
        .count();
    assert_eq!(after, 1, "only the part being taken was sent");
    assert!(folder.notes().is_empty(), "a folder let go is not held");

    let mut folder = OpenFolder::new(VaultRoot::open(&vault.root).unwrap(), 2);
    folder.open(&Cancellation::default(), &mut |_: FolderMessage| {});
    let cancellation = Cancellation::default();
    let mut parts = 0;
    folder.resync(&cancellation, &mut |message: FolderMessage| {
        if matches!(message.event, FolderEvent::Rows(_)) {
            parts += 1;
            cancellation.cancel();
        }
    });
    assert_eq!(parts, 1, "a folder sent again stops too");
}

/// A screen asks about a folder a person wrote by hand, whose notes have no `uid`: the graph held
/// answers for it, where the agents' graph refuses it.
#[test]
fn a_folder_without_uids_still_has_the_graph_a_screen_asks() {
    let vault = TestVault::with(&[
        (
            "domains/orders.md",
            "---\nkind: domain\ntitle: Orders\n---\n",
        ),
        (
            "capabilities/pay.md",
            "---\nkind: capability\ntitle: Pay\ndomain: orders\ndepends_on: [ledger]\n---\n",
        ),
    ]);
    let mut opened = vault.open(7);
    let folder = &mut opened.folder;

    let is_held = |from: &str, to: &str| {
        folder
            .relations()
            .iter()
            .any(|relation| relation.from.ends_with(from) && relation.to.ends_with(to))
    };
    assert!(is_held("orders", "pay"), "{:?}", folder.relations());
    assert!(is_held("pay", "ledger"), "{:?}", folder.relations());
    assert_eq!(
        folder.concepts().len(),
        3,
        "the name no note defines is a node"
    );
    assert!(folder.agent_graph().is_err());
}
