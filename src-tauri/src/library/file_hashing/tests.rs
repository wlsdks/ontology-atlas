use super::*;

/// Stored library hashes stay valid only while this digest is byte-for-byte unchanged.
#[test]
fn copy_hashing_keeps_the_recorded_sha256_across_chunks() {
    let input: Vec<u8> = (0..200_000_u32).map(|i| (i % 251) as u8).collect();
    let mut copied = Vec::new();
    let (hash, length) = copy_hashing(&mut input.as_slice(), &mut copied).unwrap();
    assert_eq!(
        hash,
        "e24bc62381f1224fbbb74688663f8f9743b9680b193edd666835e97b06e730eb"
    );
    assert_eq!(length, 200_000);
    assert_eq!(copied, input);
}

#[test]
fn a_call_names_no_more_files_than_its_limit() {
    let folder = tempfile::tempdir().unwrap();
    let hash = |count| {
        let root = folder.path().to_string_lossy().into_owned();
        hash_vault_files(root, vec!["gone.md".to_string(); count])
    };
    assert_eq!(
        hash(FILES_PER_HASH_CALL_MAX).unwrap().len(),
        FILES_PER_HASH_CALL_MAX
    );
    assert_eq!(
        hash(FILES_PER_HASH_CALL_MAX + 1).err().unwrap(),
        TOO_MANY_FILES
    );
}

/// A page names a file composed; the disk may hold the name decomposed, or the other way round.
#[test]
fn a_file_is_hashed_and_read_by_either_form_of_its_name() {
    let folder = crate::test_folder::TestFolder::canonical("either-form");
    let forms = [
        "sources/\u{d68c}\u{c758}.md",
        "sources/\u{1112}\u{116c}\u{110b}\u{1174}.md",
    ];
    for on_disk in forms {
        let vault = folder.join(if on_disk == forms[0] {
            "composed"
        } else {
            "decomposed"
        });
        fs::create_dir_all(vault.join("sources")).unwrap();
        fs::write(vault.join(on_disk), b"minutes").unwrap();
        let _scope = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault));
        let root = vault.to_string_lossy().into_owned();
        let asked = forms.map(str::to_string).to_vec();
        let hashes = hash_vault_files(root.clone(), asked).unwrap();
        let expected = hash_path(&vault.join(on_disk)).unwrap();
        for (hash, asked) in hashes.iter().zip(forms) {
            assert_eq!(hash.relative_path, asked);
            assert_eq!(hash.sha256.as_deref(), Some(expected.as_str()));
            let source = crate::source_text::SourceFolder::open(&root).unwrap();
            assert_eq!(source.snapshot(asked).unwrap().bytes, b"minutes");
        }
    }
}
