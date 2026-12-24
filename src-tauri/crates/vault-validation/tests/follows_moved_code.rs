//! A concept is judged by its file where commits moved it, and the answer says where that is.

mod support;

use confined_files::{DiskSource, ScanRoots};
use hardened_git::{RepoPath, Repository};
use support::Mapped;
use vault_validation::{EvidenceDrift, EvidenceHistory, KeptHistory, MapCheckRule, evidence_drift};

fn drift(mapped: &Mapped, kept: &KeptHistory) -> EvidenceDrift {
    let folder = mapped.folder();
    let root = ScanRoots::new(folder.to_path_buf(), folder.to_path_buf())
        .expect("roots")
        .allow(folder, "repository")
        .expect("allowed");
    evidence_drift(
        &mapped.documents(),
        Ok(EvidenceHistory {
            repository: &Repository::at(folder),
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
