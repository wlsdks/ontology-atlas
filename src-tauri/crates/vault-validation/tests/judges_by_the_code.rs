//! A concept is judged by its code: by a file where commits moved it, by an element under every name
//! the map knows it by, and in a vault too large for one call as a whole or not at all.

mod support;

use confined_files::{DiskSource, ScanRoots};
use hardened_git::{RepoPath, Repository};
use support::Mapped;
use vault_validation::{
    EvidenceDrift, EvidenceHistory, KeptHistory, MapCheckRule, evidence_drift, path_drift,
};

fn drift(mapped: &Mapped, kept: &KeptHistory) -> EvidenceDrift {
    drift_read_by(mapped, kept, &Repository::at(mapped.folder()))
}

fn drift_read_by(mapped: &Mapped, kept: &KeptHistory, repository: &Repository) -> EvidenceDrift {
    let folder = mapped.folder();
    let root = ScanRoots::new(folder.to_path_buf(), folder.to_path_buf())
        .expect("roots")
        .allow(folder, "repository")
        .expect("allowed");
    evidence_drift(
        &mapped.documents(),
        Ok(EvidenceHistory {
            repository,
            vault_scope: &RepoPath::new("map").expect("a path"),
            repo_scope: &RepoPath::root(),
            repo_files: &DiskSource::new(&root, 1024 * 1024),
            repo_root: &root,
            kept,
        }),
        "/repository",
    )
}

fn mapped() -> Mapped {
    let mapped = Mapped::new();
    mapped.write("src/pay.ts", "export const pay = 1;\n");
    mapped.write("src/store.ts", "export const store = 'kept';\n");
    mapped.write(
        "map/capabilities/pay.md",
        "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\nelements: [elements/store]\n---\nPays.\n",
    );
    mapped.write(
        "map/elements/store.md",
        "---\nkind: element\ntitle: Store\npath: src/store.ts\n---\nKeeps.\n",
    );
    mapped.commit("2026-01-10");
    mapped.write("lib/pay.ts", "export const pay = 1;\n");
    mapped.write("lib/store.ts", "export const store = 'kept';\n");
    mapped.remove("src/pay.ts");
    mapped.remove("src/store.ts");
    mapped.commit("2026-01-11");
    mapped
}

#[test]
fn a_file_that_only_moved_leaves_its_concept_current_and_says_where_it_went() {
    let mapped = mapped();
    let kept = KeptHistory::default();
    let drift = drift(&mapped, &kept);
    assert_eq!((drift.counts.current, drift.counts.missing), (2, 0));
    let told: Vec<_> = drift
        .relocated
        .iter()
        .map(|row| (&*row.slug, &*row.path, &*row.moved_to))
        .collect();
    assert_eq!(
        told,
        [
            ("capabilities/pay", "src/pay.ts", "lib/pay.ts"),
            ("elements/store", "src/store.ts", "lib/store.ts")
        ]
    );
    assert!(drift.hint.contains("movedTo"), "{}", drift.hint);
    assert!(mapped.check().findings.is_empty());
}

#[test]
fn a_moved_file_changed_since_is_stale_for_the_concept_whose_path_it_is_alone() {
    let mapped = mapped();
    mapped.write("lib/store.ts", "export const store = 'lost';\n");
    mapped.commit("2026-01-12");
    let kept = KeptHistory::default();
    let drift = drift(&mapped, &kept);
    assert_eq!((drift.counts.current, drift.stale.len()), (1, 1));
    let stale = &drift.stale[0];
    assert_eq!(stale.slug, "elements/store");
    assert_eq!(
        (&*stale.moved[0].path, stale.moved[0].moved_to.as_deref()),
        ("src/store.ts", Some("lib/store.ts"))
    );
    let findings = mapped.check().findings;
    assert_eq!(findings.len(), 1);
    assert_eq!(
        (findings[0].rule, &*findings[0].path),
        (MapCheckRule::CodeChanged, "lib/store.ts")
    );
}

/// `src/store.ts` is moved on a branch on the 11th while `main` edits it on the 14th; the document
/// of the store is saved on the 13th, on the side `document_side` names.
fn moved_beside_an_edit(document_side: &str) -> Mapped {
    let mapped = Mapped::new();
    let lines = |last: &str| format!("one\ntwo\nthree\nfour\nfive\n{last}\n");
    let document =
        |says: &str| format!("---\nkind: element\ntitle: Store\npath: src/store.ts\n---\n{says}\n");
    mapped.write("src/store.ts", &lines("six"));
    mapped.write("map/elements/store.md", &document("Keeps."));
    mapped.commit("2026-01-10");
    mapped.git(&["branch", "-M", "main"], "2026-01-10");
    mapped.git(&["switch", "-q", "-c", "move"], "2026-01-11");
    mapped.write("lib/store.ts", &lines("six"));
    mapped.remove("src/store.ts");
    mapped.commit("2026-01-11");
    if document_side == "main" {
        mapped.git(&["switch", "-q", "main"], "2026-01-13");
    }
    mapped.write("map/elements/store.md", &document("Keeps things."));
    mapped.commit("2026-01-13");
    mapped.git(&["switch", "-q", "main"], "2026-01-14");
    mapped.write("src/store.ts", &lines("seven"));
    mapped.commit("2026-01-14");
    mapped.git(
        &["merge", "-q", "--no-ff", "-m", "merge", "move"],
        "2026-01-15",
    );
    mapped
}

#[test]
fn an_edit_of_the_earlier_name_merged_after_the_document_makes_it_stale() {
    for document_side in ["move", "main"] {
        let mapped = moved_beside_an_edit(document_side);
        let drift = drift(&mapped, &KeptHistory::default());
        let stale: Vec<_> = drift
            .stale
            .iter()
            .map(|row| (&*row.slug, row.moved[0].moved_to.as_deref()))
            .collect();
        assert_eq!(
            stale,
            [("elements/store", Some("lib/store.ts"))],
            "{document_side}"
        );
    }
}

#[test]
fn a_moved_concept_goes_by_the_slug_its_document_gives() {
    let mapped = Mapped::new();
    mapped.write("src/pay.ts", "export const pay = 1;\n");
    mapped.write(
        "map/capabilities/pay.md",
        "---\nslug: capabilities/charge\nkind: capability\ntitle: Pay\npath: src/pay.ts\n---\nPays.\n",
    );
    mapped.commit("2026-01-10");
    mapped.write("lib/pay.ts", "export const pay = 1;\n");
    mapped.remove("src/pay.ts");
    mapped.commit("2026-01-11");
    let drift = drift(&mapped, &KeptHistory::default());
    assert_eq!(drift.relocated[0].slug, "capabilities/charge");
}

#[test]
fn a_history_that_could_not_be_read_is_not_an_answer_about_the_evidence() {
    let mapped = mapped();
    let unread = Repository::at(mapped.folder()).stopping_when(|| true);
    let drift = drift_read_by(&mapped, &KeptHistory::default(), &unread);
    assert!(!drift.checked);
    assert_eq!(drift.reason.as_deref(), Some("git-read-failed"));
}

#[test]
fn a_repository_before_its_first_commit_is_read_and_dates_nothing() {
    let mapped = Mapped::new();
    mapped.write("src/pay.ts", "export const pay = 1;\n");
    mapped.write(
        "map/capabilities/pay.md",
        "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\n---\nPays.\n",
    );
    let drift = drift(&mapped, &KeptHistory::default());
    assert!(drift.checked);
    assert_eq!((drift.counts.current, drift.counts.unknown), (0, 1));
}

#[test]
fn a_branch_whose_record_is_damaged_is_not_one_before_its_first_commit() {
    let mapped = mapped();
    mapped.write(".git/refs/heads/main", "garbage\n");
    let drift = drift(&mapped, &KeptHistory::default());
    assert!(!drift.checked);
    assert_eq!(drift.reason.as_deref(), Some("git-read-failed"));
}

#[test]
fn an_element_listed_by_a_short_name_brings_its_code() {
    for name in ["elements/shop/store", "store", "shop/store", "the-store"] {
        let mapped = Mapped::new();
        mapped.write("src/store.ts", "export const store = 1;\n");
        mapped.write(
            "map/elements/shop/store.md",
            "---\nkind: element\nslug: the-store\ntitle: Store\npath: src/store.ts\n---\nKeeps.\n",
        );
        mapped.write(
            "map/capabilities/pay.md",
            &format!("---\nkind: capability\ntitle: Pay\nelements: [{name}]\n---\nPays.\n"),
        );
        mapped.commit("2026-01-10");
        mapped.write("src/store.ts", "export const store = 2;\n");
        mapped.commit("2026-02-10");

        let drift = drift(&mapped, &KeptHistory::default());
        let stale: Vec<&str> = drift.stale.iter().map(|row| &*row.slug).collect();
        assert_eq!(stale, ["capabilities/pay", "the-store"], "{name}");

        let folder = mapped.folder().to_path_buf();
        let root = ScanRoots::new(folder.clone(), folder.clone())
            .expect("roots")
            .allow(&folder, "repository")
            .expect("allowed");
        let source = DiskSource::new(&root, 1024 * 1024);
        let paths = path_drift(&mapped.documents(), &source, "/repository");
        assert_eq!((paths.paths_checked, paths.drifts.len()), (1, 0), "{name}");
    }
}

#[test]
fn of_more_concepts_than_one_call_dates_the_first_are_judged_and_the_rest_told() {
    const CONCEPTS: usize = 600;
    const LOOKED_AT: usize = 256;
    let mapped = Mapped::new();
    for n in 0..CONCEPTS {
        mapped.write(&format!("src/f{n:03}.ts"), "export const value = 1;\n");
        mapped.write(
            &format!("map/capabilities/c{n:03}.md"),
            &format!(
                "---\nkind: capability\ntitle: Concept {n}\npath: src/f{n:03}.ts\n---\nDoes {n}.\n"
            ),
        );
    }
    mapped.commit("2026-01-10");
    mapped.write("src/f007.ts", "export const value = 2;\n");
    mapped.commit("2026-02-10");

    let drift = drift(&mapped, &KeptHistory::default());
    let stale: Vec<&str> = drift.stale.iter().map(|row| &*row.slug).collect();
    assert_eq!(stale, ["capabilities/c007"]);
    assert_eq!(drift.counts.current, LOOKED_AT - 1);
    assert_eq!(drift.counts.unknown, CONCEPTS - LOOKED_AT);
    let told = format!("{} concept(s) were NOT looked at", CONCEPTS - LOOKED_AT);
    assert!(drift.hint.contains(&told), "{}", drift.hint);
}
