//! A text that names a deleted file is a finding; a text that names anything else is not, and a
//! hidden or credential name never reaches the answer.

mod support;

use support::Mapped;
use vault_validation::{MapCheckFinding, MapCheckRule};

#[test]
fn only_a_file_git_says_was_deleted_is_a_finding_and_no_credential_name_is_repeated() {
    let mapped = Mapped::new();
    mapped.write("src/deleted.ts", "export const a = 1;\n");
    mapped.write("src/kept.ts", "export const b = 1;\n");
    mapped.write("src/returned.ts", "export const c = 1;\n");
    mapped.write("src/hidden/lib/inner.ts", "export const d = 1;\n");
    mapped.write("secrets/.env", "TOKEN=planted\n");
    mapped.write("deploy/server.pem", "planted\n");
    mapped.commit("2026-01-10");
    for path in [
        "src/deleted.ts",
        "src/returned.ts",
        "secrets/.env",
        "deploy/server.pem",
    ] {
        mapped.remove(path);
    }
    mapped.commit("2026-01-20");
    let long = format!("src/{}.ts", "a".repeat(293));
    assert_eq!(long.len(), 300);
    for (name, text) in [
        ("names-it", "Read `src/deleted.ts` first."),
        ("names-its-lines", "The rule is in src/deleted.ts:L12-L30."),
        ("relative-to-a-module", "See `lib/inner.ts`."),
        ("never-in-git", "See `src/imagined.ts`."),
        ("there-now", "See `src/kept.ts`."),
        ("deleted-and-back", "See `src/returned.ts`."),
        (
            "private-names",
            "See `secrets/.env` and `deploy/server.pem`.",
        ),
        ("climbs", "See `src/../src/deleted.ts`."),
        ("absolute", "See `/src/deleted.ts`."),
        ("long", &format!("See `{long}`.")),
    ] {
        mapped.write(
            &format!("map/capabilities/{name}.md"),
            &format!("---\nkind: capability\ntitle: {name}\n---\n{text}\n"),
        );
    }
    // A narrative is a concept too; the vault's own README is not.
    for (name, kind) in [("history", "document"), ("README", "vault-readme")] {
        mapped.write(
            &format!("map/{name}.md"),
            &format!("---\nkind: {kind}\ntitle: {name}\n---\nIt began in `src/deleted.ts`.\n"),
        );
    }
    mapped.commit("2026-01-30");
    // Back on disk and not committed: Git still says deleted, and the disk decides.
    mapped.write("src/returned.ts", "export const c = 1;\n");

    let check = mapped.check();

    let finding = |concept: &str| MapCheckFinding {
        rule: MapCheckRule::NamesGoneFile,
        concept_id: concept.to_string(),
        path: "src/deleted.ts".to_string(),
        date: Some("2026-01-20T09:00:00.000Z".to_string()),
        days_behind: None,
    };
    assert_eq!(
        check.findings,
        [
            finding("capabilities/names-it"),
            finding("capabilities/names-its-lines"),
            finding("history")
        ]
    );
    assert_eq!((check.concepts, check.compared), (11, 11));
    assert!(!check.has_code);
    let said = format!("{check:?}");
    assert!(!said.contains(".env") && !said.contains(".pem"), "{said}");
}

#[test]
fn a_file_a_commit_moved_is_not_told_as_deleted_until_its_new_name_is_too() {
    let mapped = Mapped::new();
    let text = "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n";
    mapped.write("src/before.ts", text);
    mapped.write(
        "map/capabilities/names-it.md",
        "---\nkind: capability\ntitle: names-it\n---\nRead `src/before.ts` first.\n",
    );
    mapped.commit("2026-01-10");
    mapped.remove("src/before.ts");
    mapped.write("src/after.ts", text);
    mapped.commit("2026-01-20");
    assert_eq!(mapped.check().findings, []);

    mapped.remove("src/after.ts");
    mapped.commit("2026-01-30");
    assert_eq!(mapped.check().findings.len(), 1);
}

/// The newest commit that touched the path decides: one whose deletion was never committed, or
/// that a later commit only changed, was not deleted as far as Git knows.
#[test]
fn a_file_missing_from_the_folder_whose_newest_commit_did_not_delete_it_is_no_finding() {
    let mapped = Mapped::new();
    mapped.write("src/a.ts", "export const a = 1;\n");
    mapped.write(
        "map/elements/a.md",
        "---\nkind: element\ntitle: A\n---\nSee `src/a.ts`.\n",
    );
    mapped.commit("2026-01-10");
    mapped.remove("src/a.ts");
    assert_eq!(mapped.check().findings, []);
    mapped.commit("2026-01-11");
    assert_eq!(mapped.check().findings.len(), 1);
}

/// A concept that cites a file and repeats its name in its text is listed once for it.
#[test]
fn a_gone_file_a_concept_both_cites_and_names_is_one_row() {
    let mapped = Mapped::new();
    for name in ["cited", "named"] {
        mapped.write(&format!("src/{name}.ts"), "export const a = 1;\n");
    }
    mapped.write(
        "map/capabilities/pay.md",
        "---\nkind: capability\ntitle: Pay\npath: src/cited.ts\n---\n(src/cited.ts) and [it](src/named.ts).\n",
    );
    mapped.commit("2026-01-10");
    mapped.remove("src/cited.ts");
    mapped.remove("src/named.ts");
    mapped.commit("2026-01-20");
    let rows: Vec<(MapCheckRule, String)> = mapped
        .check()
        .findings
        .into_iter()
        .map(|finding| (finding.rule, finding.path))
        .collect();
    assert_eq!(
        rows,
        [
            (MapCheckRule::NamesGoneFile, "src/named.ts".to_string()),
            (MapCheckRule::CitedFileGone, "src/cited.ts".to_string()),
        ]
    );
}
