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
