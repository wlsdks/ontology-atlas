//! What the vault says of a few nodes is what it says of them when every node is asked about.

#![expect(
    clippy::disallowed_methods,
    reason = "this test plants the files of a temporary vault, which the read then sees"
)]

use std::fs;

use confined_files::VaultRoot;
use vault_document::{
    DocumentCache, DuplicateClaims, LoadedVault, ReferenceIndex, TreeParents, VaultIssueCounts,
    VaultIssues, count_vault_issues,
};

const FIRST_UID: &str = "11111111-1111-4111-8111-111111111111";
const SECOND_UID: &str = "22222222-2222-4222-8222-222222222222";

#[test]
fn the_findings_about_a_few_slugs_are_those_every_slug_gets() {
    let directory = tempfile::tempdir().expect("temp dir");
    let root = VaultRoot::open(directory.path()).expect("vault");
    let files = [
        // Two claim one `slug:`; two claim one identity, once as primary and once as merged.
        (
            "a.md",
            format!("kind: domain\nslug: shared\nuid: {FIRST_UID}\ndomains: [nowhere]"),
        ),
        (
            "b.md",
            format!("kind: domain\nslug: shared\nuid: {SECOND_UID}"),
        ),
        (
            "c.md",
            format!("kind: domain\nuid: {FIRST_UID}\nmerged_uids: [{SECOND_UID}]"),
        ),
        (
            "d.md",
            format!("kind: domain\nmerged_uids: [{SECOND_UID}, {SECOND_UID}]"),
        ),
        ("e.md", "kind: domain\ndomains: [a, missing]".to_string()),
    ];
    for (name, frontmatter) in &files {
        fs::write(
            root.path().join(name),
            format!("---\n{frontmatter}\n---\nBody.\n"),
        )
        .expect("file");
    }
    let loaded = LoadedVault::load(&root, &DocumentCache::new()).expect("load");
    let documents = loaded.documents();
    let index = ReferenceIndex::new(documents);
    let every = VaultIssues::find(documents, &index, true);
    for asked in [
        vec!["c"],
        vec!["a", "e"],
        vec!["b", "d"],
        vec!["a", "b", "c", "d", "e"],
    ] {
        let about = VaultIssues::about(documents, &index, &asked, &DuplicateClaims::of(documents));
        for slug in ["a", "b", "c", "d", "e"] {
            let expected = if asked.contains(&slug) {
                every.for_slug(slug)
            } else {
                &[]
            };
            assert_eq!(
                about.for_slug(slug),
                expected,
                "{slug} when {asked:?} is asked"
            );
        }
    }
    assert!(
        ["a", "b", "c", "d", "e"]
            .iter()
            .all(|slug| !every.for_slug(slug).is_empty()),
        "each planted file has a finding"
    );
}

/// An organization document as the shape writes it: no `kind:`, a claim list, three sections.
const ORGANIZATION_DOCUMENT: &str = "---\ntype: role\ntitle: Claims team lead\nsummary: Approves refunds.\nclaims:\n  - says: held_by\n    value: Kim\n    basis: said\n    by: organization/roles/claims-team-lead\n    when: 2026-11-12\n    source: sources/notes.md\n    quote: \"Kim leads claims\"\n---\n## Summary\n\n## Open questions\n\n## My reading\n";

#[test]
fn an_organization_document_is_not_counted_for_its_missing_kind_and_a_loose_note_still_is() {
    let directory = tempfile::tempdir().expect("temp dir");
    let root = VaultRoot::open(directory.path()).expect("vault");
    fs::write(
        root.path().join("project.md"),
        format!("---\nkind: project\nuid: {FIRST_UID}\ntitle: Shop\n---\nBody.\n"),
    )
    .expect("concept");
    let counted = |root: &VaultRoot| {
        let loaded = LoadedVault::load(root, &DocumentCache::new()).expect("load");
        let documents = loaded.documents();
        count_vault_issues(documents, &ReferenceIndex::new(documents))
    };
    let concept_alone = counted(&root);

    fs::create_dir_all(root.path().join("organization/roles")).expect("folder");
    fs::write(
        root.path().join("organization/roles/claims-team-lead.md"),
        ORGANIZATION_DOCUMENT,
    )
    .expect("organization document");
    let loaded = LoadedVault::load(&root, &DocumentCache::new()).expect("load");
    let organization = loaded
        .documents()
        .iter()
        .find(|document| document.slug() == "organization/roles/claims-team-lead")
        .expect("the organization document is read");
    assert!(
        organization
            .issues()
            .iter()
            .any(|issue| issue.code == "missing-kind"),
        "the single-file check still sees no kind, so the vault count is what forgives it"
    );
    assert_eq!(counted(&root), concept_alone, "{:?}", organization.issues());

    fs::write(
        root.path().join("note.md"),
        "---\ntitle: A note\n---\nBody.\n",
    )
    .expect("note");
    let with_note = VaultIssueCounts {
        warnings: concept_alone.warnings + 1,
        ..concept_alone
    };
    assert_eq!(counted(&root), with_note);
}

/// A parent lists what it holds under any name that means it, as the graph reads the list.
#[test]
fn a_node_a_parent_lists_by_its_short_name_is_not_told_that_it_has_no_parent() {
    let directory = tempfile::tempdir().expect("temp dir");
    let root = VaultRoot::open(directory.path()).expect("vault");
    for (folder, name, text) in [
        (
            "domains",
            "shop.md",
            format!("---\nkind: domain\nuid: {FIRST_UID}\ntitle: Shop\ncapabilities: [card]\n---\nBody.\n"),
        ),
        (
            "capabilities",
            "card.md",
            "---\nkind: capability\nuid: 22222222-2222-4222-8222-222222222222\ntitle: Card\n---\nBody.\n".to_string(),
        ),
    ] {
        fs::create_dir_all(root.path().join(folder)).expect("folder");
        fs::write(root.path().join(folder).join(name), text).expect("note");
    }
    let loaded = LoadedVault::load(&root, &DocumentCache::new()).expect("load");
    let index = ReferenceIndex::new(loaded.documents());
    let parents = TreeParents::of(loaded.documents(), &index);
    let card = loaded
        .documents()
        .iter()
        .find(|document| document.slug() == "capabilities/card")
        .expect("the card's note");
    let parentless = card
        .issues()
        .iter()
        .find(|issue| issue.code == "missing-expected-field")
        .expect("read alone it names no parent");
    assert!(parents.takes_back("capabilities/card", parentless));
    assert!(!parents.takes_back("capabilities/other", parentless));
}
