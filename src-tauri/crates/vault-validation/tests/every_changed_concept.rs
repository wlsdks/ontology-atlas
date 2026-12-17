//! The map check returns a row for every concept whose code changed, past one page of the dating
//! walk and past the 50 rows `validate_vault` shows, and claims nothing of a concept it could not
//! date.

mod support;

use support::Mapped;
use vault_validation::{MapCheckFinding, MapCheckRule};

const CONCEPTS: usize = 600;
const FILES: usize = 700;
const CHANGED: usize = 120;

fn code(value: &str) -> String {
    format!("export const value = {value};\n")
}

/// Concept `n` cites file `n`; the first hundred cite file `600 + n` as well. Citations are
/// `elements:` entries, which a capability may list by path.
fn concept(n: usize) -> String {
    let mut cited = vec![format!("src/f{n:03}.ts")];
    if n < FILES - CONCEPTS {
        cited.push(format!("src/f{:03}.ts", CONCEPTS + n));
    }
    format!(
        "---\nkind: capability\ntitle: Concept {n}\nelements: [{}]\n---\nBody {n}.\n",
        cited.join(", ")
    )
}

#[test]
fn every_concept_with_changed_code_has_its_row_and_an_undated_one_is_counted_and_has_none() {
    let mapped = Mapped::new();
    for file in 0..FILES {
        mapped.write(&format!("src/f{file:03}.ts"), &code(&file.to_string()));
    }
    // One document is not in Git, one cites a file that is not, one cites a hidden file that is;
    // the last two also cite code that changes.
    mapped.write(".tools/build.ts", &code("0"));
    mapped.write("src/local.ts", &code("0"));
    let undated_document = "map/capabilities/c599.md";
    for n in 0..CONCEPTS {
        let text = match n {
            598 => concept(n).replace("src/f598.ts", "src/f598.ts, src/local.ts"),
            597 => concept(n).replace("src/f597.ts", "src/f597.ts, .tools/build.ts"),
            _ => concept(n),
        };
        mapped.write(&format!("map/capabilities/c{n:03}.md"), &text);
    }
    mapped.git(&["add", "-A"], "2026-01-10");
    mapped.git(
        &["reset", "-q", "--", undated_document, "src/local.ts"],
        "2026-01-10",
    );
    mapped.git(&["commit", "-q", "-m", "all"], "2026-01-10");
    // Files 400 to 519, one concept each, beside those the undated concepts cite.
    let changed = 400..400 + CHANGED;
    for file in changed.clone().chain(597..CONCEPTS) {
        let path = format!("src/f{file:03}.ts");
        mapped.write(&path, &code(&format!("{file} + 1")));
        mapped.git(&["add", &path], "2026-02-10");
    }
    mapped.git(&["commit", "-q", "-m", "code"], "2026-02-10");

    let check = mapped.check();

    let expected: Vec<MapCheckFinding> = changed
        .map(|n| MapCheckFinding {
            rule: MapCheckRule::CodeChanged,
            concept_id: format!("capabilities/c{n:03}"),
            path: format!("src/f{n:03}.ts"),
            date: Some("2026-02-10T09:00:00.000Z".to_string()),
            days_behind: None,
        })
        .collect();
    assert_eq!(check.findings.len(), CHANGED);
    assert_eq!(check.findings, expected);
    assert_eq!(
        (check.concepts, check.compared, check.left_out.len()),
        (CONCEPTS, CONCEPTS - 3, 3)
    );
    assert!(check.has_code);
}

#[test]
fn a_gone_citation_and_a_description_behind_its_list_are_rows_and_a_short_history_is_none() {
    let mapped = Mapped::new();
    mapped.write("src/gone.ts", &code("1"));
    mapped.write(
        "map/capabilities/cites.md",
        "---\nkind: capability\ntitle: Cites\npath: src/gone.ts\n---\nBody.\n",
    );
    let area = |members: &str, body: &str| {
        format!("---\nkind: domain\ntitle: Area\ncapabilities: [{members}]\n---\n{body}\n")
    };
    mapped.write("map/domains/behind.md", &area("capabilities/cites", "Old."));
    mapped.write("map/domains/short.md", &area("capabilities/cites", "One."));
    mapped.write(
        "map/shop.md",
        "---\nkind: project\ntitle: Shop\n---\nBody.\n",
    );
    mapped.commit("2026-01-01");
    mapped.write("map/domains/behind.md", &area("capabilities/cites", "New."));
    mapped.commit("2026-01-02");
    mapped.write(
        "map/domains/behind.md",
        &area("capabilities/cites, capabilities/more", "New."),
    );
    mapped.remove("src/gone.ts");
    mapped.commit("2026-01-21");

    let check = mapped.check();

    assert_eq!(
        check.findings,
        [
            MapCheckFinding {
                rule: MapCheckRule::DescriptionBehind,
                concept_id: "domains/behind".to_string(),
                path: String::new(),
                date: Some("2026-01-21T09:00:00.000Z".to_string()),
                days_behind: Some(19),
            },
            MapCheckFinding {
                rule: MapCheckRule::CitedFileGone,
                concept_id: "capabilities/cites".to_string(),
                path: "src/gone.ts".to_string(),
                date: Some("2026-01-21T09:00:00.000Z".to_string()),
                days_behind: None,
            },
        ]
    );
    assert_eq!((check.concepts, check.compared), (4, 4));
}
