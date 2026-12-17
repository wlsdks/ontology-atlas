//! What Git cannot say here: a shallow clone, whose oldest commit looks as if it had added every
//! file, and a partial clone, which lacks the text of old files. Neither may read as "nothing
//! changed".

mod support;

use hardened_git::{RepoPath, Repository};
use source_scan::{DATING_WINDOW_COMMITS, Dating, WantedPath};
use support::Mapped;
use vault_validation::{KeptHistory, MapCheckRule, StaleSummary, summary_freshness};

fn code(value: u8) -> String {
    format!("export const value = {value};\n")
}

fn area(members: &str, body: &str) -> String {
    format!("---\nkind: domain\ntitle: Area\ncapabilities: [{members}]\n---\n{body}\n")
}

const PAY: &str = "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\n---\nPays.\n";

/// A concept whose code changed after it, an area behind its list, and a last commit that touches
/// neither.
fn drifted() -> Mapped {
    let mapped = Mapped::new();
    mapped.write("src/pay.ts", &code(1));
    mapped.write("map/capabilities/pay.md", PAY);
    mapped.write("map/domains/shop.md", &area("", "Old."));
    mapped.commit("2026-01-01");
    mapped.write("map/domains/shop.md", &area("", "The shop."));
    mapped.commit("2026-01-02");
    mapped.write(
        "map/domains/shop.md",
        &area("capabilities/pay", "The shop."),
    );
    mapped.write("src/pay.ts", &code(2));
    mapped.commit("2026-01-20");
    mapped.write("other.txt", "other\n");
    mapped.commit("2026-01-21");
    mapped
}

#[test]
fn the_commit_a_shallow_clone_ends_at_dates_nothing_so_nothing_is_called_compared() {
    let whole = drifted();
    let rules = |mapped: &Mapped| -> Vec<MapCheckRule> {
        let findings = mapped.check().findings;
        findings.iter().map(|finding| finding.rule).collect()
    };
    let found = [MapCheckRule::DescriptionBehind, MapCheckRule::CodeChanged];
    assert_eq!(rules(&whole), found);

    let cut = whole.shallow_clone(1).check();
    assert_eq!(cut.findings, []);
    assert_eq!((cut.concepts, cut.compared, cut.left_out.len()), (2, 0, 2));

    // Deep enough for every date: the clone answers as the whole history does.
    assert_eq!(rules(&whole.shallow_clone(5)), found);
}

/// The document is dated, by a new title, but not the description nor the list: the commit the
/// clone ends at already held both.
#[test]
fn an_area_whose_description_is_older_than_a_shallow_clone_is_not_compared() {
    let mapped = drifted();
    let renamed = area("capabilities/pay", "The shop.").replace("title: Area", "title: Shop");
    mapped.write("map/domains/shop.md", &renamed);
    mapped.commit("2026-01-22");
    let clone = mapped.shallow_clone(2);
    let check = clone.check();
    assert_eq!(check.findings, []);
    assert_eq!((check.concepts, check.compared), (2, 0));

    // `validate_vault` and the map ask the same two functions.
    let repository = Repository::at(clone.folder());
    let kept = KeptHistory::default();
    let asked = [WantedPath {
        key: "src/pay.ts".to_string(),
        resolved: RepoPath::new("src/pay.ts").expect("a path"),
        dating: Dating::NewestCommit,
    }];
    let dated = kept
        .dating(&repository, &asked, DATING_WINDOW_COMMITS)
        .expect("dated");
    assert_eq!(*dated, vec![None]);
    let documents = clone.documents();
    let scope = RepoPath::new("map").expect("a path");
    let freshness = summary_freshness(&documents, Ok((&repository, &scope)), &kept);
    assert!(
        matches!(freshness.stale.as_slice(), [StaleSummary::ShortHistory { slug, .. }] if slug == "domains/shop"),
        "{freshness:?}"
    );
    assert!(
        freshness.hint.starts_with("0 of 1 summary node(s)")
            && freshness.hint.contains("does not go back far enough"),
        "{}",
        freshness.hint
    );
}

/// A revision whose text is not here leaves its area unread; one that deleted the file has no text
/// anywhere and is passed over.
#[test]
fn an_area_with_a_past_text_git_does_not_have_is_not_compared() {
    let whole = drifted();
    whole.remove("map/domains/shop.md");
    whole.commit("2026-01-22");
    whole.write(
        "map/domains/shop.md",
        &area("capabilities/pay", "The shop."),
    );
    whole.commit("2026-01-23");
    let check = whole.check();
    assert_eq!(
        (check.concepts, check.compared),
        (2, 2),
        "a deletion is read"
    );
    assert_eq!(check.findings[0].rule, MapCheckRule::DescriptionBehind);

    // As a partial clone leaves it: the commits and folders are here, one old text is not.
    whole.lose_object("HEAD~4:map/domains/shop.md");
    let check = whole.check();
    assert_eq!((check.concepts, check.compared), (2, 1));
    let rules: Vec<MapCheckRule> = check.findings.iter().map(|finding| finding.rule).collect();
    assert_eq!(rules, [MapCheckRule::CodeChanged]);
}
