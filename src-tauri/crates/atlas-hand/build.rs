//! Names the app's version as `ATLAS_APP_VERSION`, for the helper's first line. The app's manifest is the
//! one place that states it.

use std::{env, path::PathBuf};

fn main() {
    // Asked as the script runs: a compiler cache hands one checkout the script another one built.
    let crate_folder = env::var_os("CARGO_MANIFEST_DIR").expect("Cargo names the crate's folder");
    let manifest = PathBuf::from(crate_folder).join("../../Cargo.toml");
    println!("cargo::rerun-if-changed={}", manifest.display());
    #[expect(
        clippy::disallowed_methods,
        reason = "a build script reads the manifest beside it"
    )]
    let text = std::fs::read_to_string(&manifest).expect("the app's manifest is readable");
    let version = text
        .lines()
        .find_map(|line| line.strip_prefix("version = \"")?.strip_suffix('"'))
        .expect("the app's manifest states its version");
    println!("cargo::rustc-env=ATLAS_APP_VERSION={version}");
}
