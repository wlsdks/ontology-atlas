//! The grant from outside the crate, where `cfg(test)` does not reach. Run for this crate alone
//! (`cargo test -p granted-vault`), it links the crate as a person's app does: without the stand-in.

use granted_vault::launch::GRANTS_STAND_IN;
use granted_vault::{GrantedSource, GrantedVault, is_source_granted, is_vault_granted};

#[test]
fn a_folder_nobody_granted_opens_only_in_a_build_for_tests() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let folder = confined_files::real_path(folder.path()).expect("its real path");
    let named = folder.to_string_lossy();
    let answers = [
        ("a vault by name", GrantedVault::named(&named).is_ok()),
        (
            "a vault, coded",
            GrantedVault::named_or_code(&named).is_ok(),
        ),
        ("a code folder", GrantedSource::named(&named).is_ok()),
        ("a vault's path", is_vault_granted(&folder)),
        ("a code folder's path", is_source_granted(&folder)),
    ];
    for (door, is_open) in answers {
        assert_eq!(is_open, GRANTS_STAND_IN, "[R-VAL-5] {door}");
    }
}
