//! A name an agent types is answered with a name the file can be opened by, on a disk that tells
//! the Unicode forms of a name apart (Linux, NTFS) as on one that does not (macOS).

#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "this test plants the files of a temporary vault, which the read then sees"
)]

use std::fs;

use confined_files::VaultRoot;
use vault_document::{AmbiguousName, DocumentCache, LoadedVault, ReferenceIndex, VaultNames};

/// The Hangul syllables U+C6D0 U+C7A5 as their six jamo, as a Mac spells a name it creates.
const DECOMPOSED: &str = "\u{110B}\u{116F}\u{11AB}\u{110C}\u{1161}\u{11BC}";
const COMPOSED: &str = "\u{C6D0}\u{C7A5}";

#[test]
fn a_name_typed_as_the_disk_spells_it_is_answered_in_that_spelling() {
    let directory = tempfile::tempdir().expect("temp dir");
    let root = VaultRoot::open(directory.path()).expect("vault");
    fs::create_dir_all(root.path().join("domains")).expect("folder");
    fs::write(
        root.path().join(format!("domains/{DECOMPOSED}.md")),
        "---\nkind: domain\n---\nBody.\n",
    )
    .expect("file");
    let loaded = LoadedVault::load(&root, &DocumentCache::new()).expect("load");
    let composed = format!("domains/{COMPOSED}");
    assert_eq!(
        loaded
            .documents()
            .iter()
            .map(|document| document.slug())
            .collect::<Vec<_>>(),
        [composed.as_str()],
        "the walk lists the slug composed"
    );

    let typed = format!("domains/{DECOMPOSED}");
    let answered = ReferenceIndex::new(loaded.documents())
        .resolve_typed(&root, &typed)
        .expect("not ambiguous")
        .expect("names the document");
    // The composed slug names no file where the disk tells the forms apart; the disk's spelling
    // names the file everywhere.
    assert_eq!(answered, typed);
    let read = LoadedVault::read_named(&root, &answered)
        .expect("readable")
        .expect("the file is there");
    assert_eq!(read.slug(), composed);
}

#[test]
fn a_name_several_documents_end_in_is_refused_naming_each_in_vault_order() {
    let directory = tempfile::tempdir().expect("temp dir");
    let root = VaultRoot::open(directory.path()).expect("vault");
    for folder in ["c", "a", "b"] {
        fs::create_dir_all(root.path().join(folder)).expect("folder");
        fs::write(
            root.path().join(format!("{folder}/ledger.md")),
            "---\nkind: element\n---\nBody.\n",
        )
        .expect("file");
    }
    let loaded = LoadedVault::load(&root, &DocumentCache::new()).expect("load");
    let documents = loaded.documents();
    let refused = Err(AmbiguousName(
        "Ambiguous tail slug alias \"ledger\" matches: a/ledger, b/ledger, c/ledger. Use an exact vault-relative slug."
            .to_string(),
    ));
    assert_eq!(
        ReferenceIndex::new(documents).resolve_typed(&root, "ledger"),
        refused
    );
    assert_eq!(
        VaultNames::new(documents).resolve_typed(&root, documents, "ledger"),
        refused,
        "kept names refuse it in the same words"
    );
}
