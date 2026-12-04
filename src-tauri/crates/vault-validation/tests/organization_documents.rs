//! An organization folder's documents and deliverables are not concepts: the validation reports no
//! missing `kind:` for them, and still reports it for a loose note beside them.

#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "this test plants the files of a temporary vault, which the read then sees"
)]

use std::fs;

use confined_files::VaultRoot;
use vault_document::{DocumentCache, LoadedVault, ReferenceIndex};
use vault_validation::collect_issues;

const ORGANIZATION_DOCUMENT: &str = "---\ntype: decision\ntitle: Approving a refund above 500\nsummary: Who signs a large refund.\nclaims:\n  - says: decided_by\n    to: organization/roles/finance-lead\n    basis: written\n    when: 2025-06-01\n    source: sources/manual.md\n    quote: \"approved by the claims team lead\"\n---\n## Summary\n\n## Open questions\n\n## My reading\n";

#[test]
fn an_organization_document_and_a_deliverable_have_no_missing_kind_finding_and_a_loose_note_keeps_its_own(
) {
    let directory = tempfile::tempdir().expect("temp dir");
    let root = VaultRoot::open(directory.path()).expect("vault");
    fs::write(
        root.path().join("project.md"),
        "---\nkind: project\nuid: 11111111-1111-4111-8111-111111111111\ntitle: Shop\n---\nBody.\n",
    )
    .expect("concept");
    fs::create_dir_all(root.path().join("organization/decisions")).expect("folder");
    fs::write(
        root.path()
            .join("organization/decisions/refund-above-500.md"),
        ORGANIZATION_DOCUMENT,
    )
    .expect("organization document");
    fs::create_dir_all(root.path().join("deliverables")).expect("deliverables");
    fs::write(
        root.path().join("deliverables/2026-11-25-weekly.md"),
        "---\ntype: weekly\ntitle: Week\nwritten: 2026-11-25\n---\n\n## Where things stand\n\n- Refunds wait.\n",
    )
    .expect("deliverable");
    fs::write(
        root.path().join("note.md"),
        "---\ntitle: A note\n---\nBody.\n",
    )
    .expect("note");

    let loaded = LoadedVault::load(&root, &DocumentCache::new()).expect("load");
    let documents = loaded.documents();
    let collection = collect_issues(
        documents,
        &ReferenceIndex::new(documents),
        None,
        Vec::new(),
        Vec::new(),
    );
    let codes = |slug: &str| -> Vec<&str> {
        collection
            .by_slug
            .get(slug)
            .map(|issues| issues.iter().map(|issue| issue.code).collect())
            .unwrap_or_default()
    };
    assert!(
        !codes("organization/decisions/refund-above-500").contains(&"missing-kind"),
        "{:?}",
        codes("organization/decisions/refund-above-500")
    );
    assert!(
        !codes("deliverables/2026-11-25-weekly").contains(&"missing-kind"),
        "{:?}",
        codes("deliverables/2026-11-25-weekly")
    );
    assert!(
        codes("note").contains(&"missing-kind"),
        "{:?}",
        codes("note")
    );
}
