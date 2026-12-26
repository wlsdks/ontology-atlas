//! Names the app's version as `ATLAS_APP_VERSION`, for the helper's first line. The app's manifest is the
//! one place that states it.

use std::path::Path;

fn main() {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../Cargo.toml");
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
