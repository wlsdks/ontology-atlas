use super::*;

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
        let _scope = crate::vault::EnforcedScope::granting(std::slice::from_ref(&vault));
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

/// macOS and Linux allow a backslash in a name, and a badly made archive brings such files.
#[cfg(unix)]
#[test]
fn a_backslash_in_a_name_is_a_letter_and_never_a_folder() {
    let folder = crate::test_folder::TestFolder::canonical("backslash-name");
    fs::create_dir_all(folder.join("sources/x")).unwrap();
    let vault = folder.join("");
    let _scope = crate::vault::EnforcedScope::granting(std::slice::from_ref(&vault));
    let root = vault.to_string_lossy().into_owned();
    let asked = ["sources/x\\a.txt", "sources/x\\\u{d68c}.txt"];
    for name in asked {
        fs::write(folder.join(name), b"the one asked for").unwrap();
    }
    let expected = hash_path(&folder.join(asked[0])).unwrap();
    // First alone, then beside the file a replaced backslash would lead to.
    for beside in [false, true] {
        if beside {
            fs::write(folder.join("sources/x/a.txt"), b"another").unwrap();
            fs::write(folder.join("sources/x/\u{d68c}.txt"), b"another").unwrap();
        }
        let hashes = hash_vault_files(root.clone(), asked.map(str::to_string).to_vec()).unwrap();
        for (hash, name) in hashes.iter().zip(asked) {
            assert_eq!(hash.sha256.as_deref(), Some(expected.as_str()), "{name}");
            let source = crate::source_text::SourceFolder::open(&root).unwrap();
            assert_eq!(source.snapshot(name).unwrap().bytes, b"the one asked for");
            assert_eq!(
                GrantedVault::named(&root).unwrap().existing(name).unwrap(),
                folder.join(name)
            );
        }
    }
}
