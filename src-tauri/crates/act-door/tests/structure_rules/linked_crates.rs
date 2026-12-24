//! T25: a crate the app links is named by its code. Cargo and clippy build one nothing uses, so a
//! feature that is taken out would leave its crate, and that crate's own, in every build.

use std::collections::BTreeSet;

use crate::tree_names::File;

/// O(names spelled in the app's files).
pub fn offences(linked: &BTreeSet<String>, files: &[File]) -> Vec<String> {
    let of_the_app = files.iter().filter(|file| file.place.starts_with("src/"));
    let named: BTreeSet<&str> = of_the_app
        .flat_map(|file| file.paths.iter().flatten())
        .map(String::as_str)
        .collect();
    linked
        .iter()
        .filter(|name| !named.contains(name.replace('-', "_").as_str()))
        .map(|name| {
            format!(
                "[T25] nothing in `src/` names the crate `{name}`: take it out of \
                 `src-tauri/Cargo.toml`, then run `pnpm notice:build`"
            )
        })
        .collect()
}
