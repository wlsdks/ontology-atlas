//! `validate_wiki` keeps each page's own check for the session: a repeated call over a folder
//! nobody touched judges no page again, an edited page is judged again on its own, and a change to
//! what every page is judged against (the raw sources, the concepts) judges every page again. After
//! each change the kept answer is the answer a server that kept nothing gives.
//!
//! The vault is written just before each server starts, inside the document cache's settle
//! window, as an agent's write and check are: a kept check is reused through the cache's reread.
//! Each test runs its own server and reads its counts through the test build's `__test_read_counts`.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    reason = "these tests start the program, plant a vault and read answers by key"
)]

mod support;

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::Value;
use support::{Live, call, initialize};

const ANSWER_WAIT: Duration = Duration::from_secs(60);
const PAGES: u64 = 3;

fn write(root: &Path, name: &str, text: &str) {
    let file = root.join(name);
    std::fs::create_dir_all(file.parent().expect("a parent")).expect("folder");
    std::fs::write(file, text).expect("write");
}

fn page(name: &str, source: &str, describes: &str) -> String {
    format!(
        "---\ntitle: \"{name}\"\ncreated_by: \"agent:test\"\ncompiled_at: 2026-07-11T02:00:00.000Z\nsources: [\"{source}\"]\nsource_hash: {{ \"{source}\": \"502a1f4325ba8cc2aaff3e20e094f7bbf2ba5d927a8fec067e60ce6b57a10552\" }}\nstatus: draft\nsummary: \"What {name} says.\"\ndescribes: [\"{describes}\"]\n---\n\n## Summary\nWhat {name} says.\n## Facts\n- A fact. [[src:{source}#l1]]\n## Decisions\n## Open questions\n## Not in sources\n"
    )
}

fn checkout(frontmatter: &str) -> String {
    format!(
        "---\n{frontmatter}uid: 00000000-0000-4000-8000-000000000001\ntitle: Checkout\n---\nTakes payment.\n"
    )
}

/// A vault with one concept, two raw sources and three wiki pages, one citing a source that is
/// not there yet and one describing a concept that is not there yet.
fn scene() -> (tempfile::TempDir, PathBuf) {
    let scene = tempfile::tempdir().expect("temp dir");
    let vault = scene.path().canonicalize().expect("real").join("vault");
    write(
        &vault,
        "capabilities/checkout.md",
        &checkout("kind: capability\n"),
    );
    write(&vault, "sources/notes/a.txt", "a\n");
    write(&vault, "sources/notes/b.txt", "b\n");
    write(
        &vault,
        "wiki/alpha.md",
        &page("Alpha", "sources/notes/a.txt", "capabilities/checkout"),
    );
    write(
        &vault,
        "wiki/beta.md",
        &page("Beta", "sources/notes/b.txt", "capabilities/refund"),
    );
    write(
        &vault,
        "wiki/gamma.md",
        &page("Gamma", "sources/notes/c.txt", "capabilities/checkout"),
    );
    (scene, vault)
}

struct Server {
    live: Live,
    next_id: u32,
}

impl Server {
    fn start(vault: &Path) -> Self {
        let mut live = Live::start(&[("OATLAS_VAULT", &vault.to_string_lossy())]);
        live.send(&initialize("2025-06-18"));
        live.next_line(ANSWER_WAIT).expect("initialized");
        Self { live, next_id: 2 }
    }

    fn call(&mut self, name: &str, arguments: &str) -> Value {
        self.live.send(&call(self.next_id, name, arguments));
        self.next_id += 1;
        let line = self.live.next_line(ANSWER_WAIT).expect("an answer");
        let answer: Value = serde_json::from_str(&line).expect("json");
        assert_ne!(answer["result"]["isError"], true, "{name} failed: {line}");
        answer["result"]["structuredContent"].clone()
    }

    fn judged(&mut self) -> u64 {
        let counts = self.call("__test_read_counts", "{}");
        let judged = counts["wikiPagesJudged"].as_u64();
        assert!(judged.is_some(), "wikiPagesJudged in {counts}");
        judged.unwrap_or_default()
    }
}

/// What a server that has kept nothing answers for the vault as it is now.
fn fresh_answer(vault: &Path, arguments: &str) -> Value {
    Server::start(vault).call("validate_wiki", arguments)
}

/// Starts a server on a fresh scene, checks the folder once, makes `change` and checks again:
/// the second answer differs from the first, equals a fresh server's, and judged `judged` pages.
fn after_change(change: impl FnOnce(&Path), judged: u64) {
    let (_scene, vault) = scene();
    let mut server = Server::start(&vault);
    let first = server.call("validate_wiki", "{}");
    assert_eq!(server.judged(), PAGES);

    change(&vault);
    let answer = server.call("validate_wiki", "{}");
    assert_ne!(answer, first, "the change is seen");
    assert_eq!(answer, fresh_answer(&vault, "{}"));
    assert_eq!(server.judged(), PAGES + judged);
}

#[test]
fn a_repeated_wiki_check_judges_no_page_again() {
    let (_scene, vault) = scene();
    let mut server = Server::start(&vault);

    let first = server.call("validate_wiki", "{}");
    assert_eq!(server.judged(), PAGES);
    assert_eq!(server.call("validate_wiki", "{}"), first);
    assert_eq!(server.judged(), PAGES, "a repeat judges no page");
}

#[test]
fn an_edited_page_is_the_only_one_judged_again() {
    after_change(
        |vault| {
            write(
                vault,
                "wiki/alpha.md",
                &page("Alpha", "sources/notes/a.txt", "capabilities/missing"),
            );
        },
        1,
    );
}

/// Every document names a concept a page could describe, so a page gone changes them all.
#[test]
fn a_removed_page_leaves_the_folder_and_the_others_are_judged_again() {
    after_change(
        |vault| std::fs::remove_file(vault.join("wiki/beta.md")).expect("remove"),
        PAGES - 1,
    );
}

#[test]
fn a_new_raw_source_judges_every_page_again() {
    after_change(|vault| write(vault, "sources/notes/c.txt", "c\n"), PAGES);
}

/// As many sources as before, so only the names tell the change.
#[test]
fn a_renamed_raw_source_judges_every_page_again() {
    after_change(
        |vault| {
            std::fs::rename(
                vault.join("sources/notes/b.txt"),
                vault.join("sources/notes/c.txt"),
            )
            .expect("rename");
        },
        PAGES,
    );
}

#[test]
fn a_new_concept_judges_every_page_again() {
    after_change(
        |vault| {
            write(
                vault,
                "capabilities/refund.md",
                "---\nkind: capability\nuid: 00000000-0000-4000-8000-000000000002\ntitle: Refund\n---\nGives money back.\n",
            );
        },
        PAGES,
    );
}

/// As many documents as before, so only the concept's kind tells the change.
#[test]
fn a_concept_that_loses_its_kind_judges_every_page_again() {
    after_change(
        |vault| write(vault, "capabilities/checkout.md", &checkout("")),
        PAGES,
    );
}

#[test]
fn named_pages_answer_from_the_same_kept_checks() {
    let (_scene, vault) = scene();
    let mut server = Server::start(&vault);
    let arguments = r#"{"paths":["wiki/gamma.md","wiki/alpha.md","notes/x.md"]}"#;

    server.call("validate_wiki", "{}");
    let named = server.call("validate_wiki", arguments);
    assert_eq!(server.judged(), PAGES);
    assert_eq!(named, fresh_answer(&vault, arguments));
}

#[test]
fn a_page_named_without_its_ending_is_judged_against_the_folder_too() {
    let (_scene, vault) = scene();
    write(
        &vault,
        "wiki/orphan.md",
        "---\ntitle: Orphan\n---\n\nSee [[wiki/not-there]].\n",
    );
    let mut server = Server::start(&vault);
    let mut problems = |path: &str| {
        let answer = server.call("validate_wiki", &format!(r#"{{"paths":["{path}"]}}"#));
        answer.to_string().matches("\"code\"").count()
    };
    let with_ending = problems("wiki/orphan.md");
    assert!(with_ending > 1);
    assert_eq!(problems("wiki/orphan"), with_ending);
}
