//! A read repeated over a vault and a repository nobody touched does none of its whole-vault work
//! again. `validate_vault`'s checks, which read every body and the cited code, are kept by the
//! session and made again only when a vault file, or a repository file they read, changed;
//! `list_concepts`'s whole-vault counts are kept while the vault reads the same. A
//! `query_ontology` `health` looks at each vault file once, however many parts of its answer read
//! the vault, and `find_backlinks`'s table of who names whom is kept while the vault reads the
//! same.
//!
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

fn write(root: &Path, name: &str, text: &str) {
    let file = root.join(name);
    std::fs::create_dir_all(file.parent().expect("a parent")).expect("folder");
    std::fs::write(file, text).expect("write");
}

fn uid(at: usize) -> String {
    format!("00000000-0000-4000-8000-{at:012}")
}

/// A repository with a vault beside it whose capabilities cite its files. A cache trusts only a
/// file older than the racy window, so the scene waits that out before the server starts.
fn scene() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let scene = tempfile::tempdir().expect("temp dir");
    let base = scene.path().canonicalize().expect("real");
    let (repository, vault) = (base.join("repo"), base.join("vault"));
    write(
        &repository,
        "package.json",
        r#"{ "name": "shop", "bin": { "shop": "src/cli.ts" } }"#,
    );
    write(
        &repository,
        "src/cli.ts",
        "export function cli() { return 1; }\n",
    );
    write(&repository, "src/order.ts", "export const order = 1;\n");
    for (at, name) in ["cli", "order", "refund"].into_iter().enumerate() {
        write(
            &vault,
            &format!("capabilities/{name}.md"),
            &format!(
                "---\nkind: capability\nuid: {}\ntitle: {name}\npath: src/{name}.ts\n---\nRuns `{name}` (src/{name}.ts:L1).\n",
                uid(at)
            ),
        );
    }
    write(
        &vault,
        "projects/shop.md",
        &format!(
            "---\nkind: project\nuid: {}\ntitle: Shop\n---\nA shop.\n",
            uid(9)
        ),
    );
    std::thread::sleep(Duration::from_millis(2_200));
    (scene, repository, vault)
}

struct Server {
    live: Live,
    next_id: u32,
}

impl Server {
    fn start(vault: &Path, repository: &Path) -> Self {
        let mut live = Live::start(&[
            ("OATLAS_VAULT", &vault.to_string_lossy()),
            ("OATLAS_REPO_ROOT", &repository.to_string_lossy()),
        ]);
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

    fn counts(&mut self) -> Value {
        self.call("__test_read_counts", "{}")
    }
}

fn number(counts: &Value, key: &str) -> u64 {
    let count = counts[key].as_u64();
    assert!(count.is_some(), "{key} in {counts}");
    count.unwrap_or_default()
}

#[test]
fn a_repeated_validation_reads_no_file_until_a_note_or_a_cited_file_changes() {
    let (_scene, repository, vault) = scene();
    let mut server = Server::start(&vault, &repository);

    let first = server.call("validate_vault", "{}");
    let after_first = server.counts();
    assert_eq!(number(&after_first, "checksMade"), 1);
    assert!(
        number(&after_first, "bodyReads") >= 4,
        "the first validation reads every body: {after_first}"
    );

    let repeat = server.call("validate_vault", "{}");
    let after_repeat = server.counts();
    assert_eq!(repeat, first, "a kept answer is the answer");
    assert_eq!(
        number(&after_repeat, "checksMade"),
        1,
        "nothing changed, so the checks are not made again"
    );
    assert_eq!(
        number(&after_repeat, "bodyReads"),
        number(&after_first, "bodyReads"),
        "no body is read again"
    );
    assert_eq!(
        number(&after_repeat, "vaultFileReads"),
        number(&after_first, "vaultFileReads"),
        "no vault file is read again"
    );

    // A file the checks read changes: they are made again, and say what the file says now.
    write(&repository, "src/refund.ts", "export const refund = 1;\n");
    let after_new_file = server.call("validate_vault", "{}");
    assert_eq!(number(&server.counts(), "checksMade"), 2);
    assert_ne!(
        after_new_file["pathDrift"], first["pathDrift"],
        "the cited file that was missing is there now"
    );

    // A note changes: the checks are made again from its new read.
    write(
        &vault,
        "capabilities/order.md",
        &format!(
            "---\nkind: capability\nuid: {}\ntitle: order\npath: src/gone.ts\n---\nRuns order.\n",
            uid(1)
        ),
    );
    server.call("validate_vault", "{}");
    assert_eq!(number(&server.counts(), "checksMade"), 3);
}

#[test]
fn a_health_query_looks_at_each_vault_file_once() {
    let (_scene, repository, vault) = scene();
    let mut server = Server::start(&vault, &repository);
    let files = 4;

    server.call("query_ontology", r#"{"operation":"health"}"#);
    let before = number(&server.counts(), "vaultFileLooks");
    server.call("query_ontology", r#"{"operation":"health"}"#);
    let after = number(&server.counts(), "vaultFileLooks");

    assert_eq!(
        after - before,
        files,
        "the validation, the graph and the meaning facts answer from one read of the vault"
    );
}

#[test]
fn a_repeated_listing_counts_the_vault_once_until_a_note_changes() {
    let (_scene, repository, vault) = scene();
    let mut server = Server::start(&vault, &repository);

    let first = server.call("list_concepts", "{}");
    let repeat = server.call("list_concepts", "{}");
    assert_eq!(repeat, first, "a kept count is the count");
    assert_eq!(number(&server.counts(), "vaultCountsMade"), 1);

    write(
        &vault,
        "capabilities/new.md",
        "---\nkind: capability\ntitle: new\n---\nNew.\n",
    );
    let grown = server.call("list_concepts", "{}");
    assert_eq!(number(&server.counts(), "vaultCountsMade"), 2);
    assert_ne!(grown["census"], first["census"], "the new node is counted");
}

#[test]
fn a_repeated_backlink_question_names_its_referrers_once_until_a_note_changes() {
    let (_scene, repository, vault) = scene();
    let mut server = Server::start(&vault, &repository);

    let first = server.call("find_backlinks", r#"{"slug":"capabilities/order"}"#);
    let other = server.call("find_backlinks", r#"{"slug":"projects/shop"}"#);
    let repeat = server.call("find_backlinks", r#"{"slug":"capabilities/order"}"#);
    assert_eq!(repeat, first, "a kept table gives the same referrers");
    assert_ne!(other, first, "one table answers for every target");
    assert_eq!(number(&server.counts(), "referrerTablesMade"), 1);

    write(
        &vault,
        "capabilities/new.md",
        "---\nkind: capability\ntitle: new\ndepends_on: [order]\n---\nNew.\n",
    );
    let grown = server.call("find_backlinks", r#"{"slug":"capabilities/order"}"#);
    assert_eq!(number(&server.counts(), "referrerTablesMade"), 2);
    assert_eq!(
        number(&grown, "total"),
        number(&first, "total") + 1,
        "the new referrer is found: {grown}"
    );
}

#[test]
fn repeated_concept_reads_name_the_vault_once_until_a_note_changes() {
    let (_scene, repository, vault) = scene();
    let mut server = Server::start(&vault, &repository);

    let first = server.call(
        "get_concepts",
        r#"{"slugs":["capabilities/order","order"]}"#,
    );
    let repeat = server.call(
        "get_concepts",
        r#"{"slugs":["capabilities/order","order"]}"#,
    );
    assert_eq!(repeat, first, "kept names give the same concepts");
    server.call("find_backlinks", r#"{"slug":"capabilities/order"}"#);
    assert_eq!(
        number(&server.counts(), "vaultNamesMade"),
        1,
        "the concepts and the backlinks share one naming of the vault"
    );

    write(
        &vault,
        "capabilities/order.md",
        &format!(
            "---\nkind: capability\nuid: {}\ntitle: order\ndepends_on: [gone]\n---\nRuns order.\n",
            uid(1)
        ),
    );
    let changed = server.call("get_concepts", r#"{"slugs":["capabilities/order"]}"#);
    assert_eq!(number(&server.counts(), "vaultNamesMade"), 2);
    let warnings = changed["concepts"][0]["warnings"].to_string();
    assert!(
        warnings.contains("dangling-graph-reference"),
        "the new reference that names nothing is found: {changed}"
    );
}
