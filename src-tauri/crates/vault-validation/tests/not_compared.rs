//! What the map check cannot compare it counts as not compared, and goes on with the rest.

mod support;

use support::Mapped;
use vault_validation::{MapCheckFinding, MapCheckRule};

fn concept(kind: &str, extra: &str, body: &str) -> String {
    format!("---\nkind: {kind}\ntitle: Concept\n{extra}---\n{body}\n")
}

fn rows(findings: &[MapCheckFinding]) -> Vec<(MapCheckRule, &str)> {
    findings
        .iter()
        .map(|finding| (finding.rule, finding.concept_id.as_str()))
        .collect()
}

#[test]
fn a_concept_that_cites_a_folder_which_changed_is_not_compared_and_keeps_its_other_findings() {
    let mapped = Mapped::new();
    for file in ["pay/a.ts", "ship/a.ts", "old.ts"] {
        mapped.write(&format!("src/{file}"), "export const a = 1;\n");
    }
    let cites = |path: &str, body: &str| concept("capability", &format!("path: {path}\n"), body);
    mapped.write("map/capabilities/changed.md", &cites("src/pay", "Pays."));
    mapped.write(
        "map/capabilities/names.md",
        &cites("src/pay", "Was `src/old.ts`."),
    );
    mapped.write("map/capabilities/quiet.md", &cites("src/ship", "Ships."));
    mapped.commit("2026-01-01");
    mapped.write("src/pay/a.ts", "export const a = 2;\n");
    mapped.remove("src/old.ts");
    mapped.commit("2026-01-20");

    let check = mapped.check();

    assert_eq!((check.concepts, check.compared), (3, 1));
    assert_eq!(
        check.left_out,
        ["capabilities/changed", "capabilities/names"]
    );
    assert_eq!(
        rows(&check.findings),
        [(MapCheckRule::NamesGoneFile, "capabilities/names")]
    );
}

#[cfg(unix)]
#[expect(
    clippy::disallowed_methods,
    reason = "the test takes a note's permission to be read"
)]
#[test]
fn a_note_that_cannot_be_read_is_not_compared_nor_is_what_cites_code_through_it() {
    use std::os::unix::fs::PermissionsExt;

    let mapped = Mapped::new();
    mapped.write("src/pay.ts", "export const a = 1;\n");
    mapped.write(
        "map/capabilities/pay.md",
        &concept("capability", "path: src/pay.ts\n", "Pays."),
    );
    mapped.write(
        "map/elements/ledger.md",
        &concept("element", "path: src/pay.ts\n", "A ledger."),
    );
    mapped.write(
        "map/capabilities/book.md",
        &concept("capability", "elements: [elements/ledger]\n", "Books."),
    );
    mapped.commit("2026-01-01");
    mapped.write("src/pay.ts", "export const a = 2;\n");
    mapped.commit("2026-01-20");
    let note = mapped.folder().join("map/elements/ledger.md");
    std::fs::set_permissions(&note, std::fs::Permissions::from_mode(0o000)).expect("chmod");

    let check = mapped.check();

    assert_eq!((check.concepts, check.compared), (3, 1));
    assert_eq!(check.left_out, ["capabilities/book", "elements/ledger"]);
    assert_eq!(
        rows(&check.findings),
        [(MapCheckRule::CodeChanged, "capabilities/pay")]
    );
}
