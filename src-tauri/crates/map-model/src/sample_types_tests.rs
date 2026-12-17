//! The TypeScript types of the sample page's graph file, generated from the Rust ones by `ts-rs`
//! and committed; this test fails while the two differ. Regenerate with
//! `SAMPLE_GRAPH_WRITE_TYPES=1 cargo test --manifest-path src-tauri/Cargo.toml -p map-model sample_types`.
#![allow(
    clippy::disallowed_methods,
    reason = "a test reads and writes the one committed file it is about"
)]

use std::path::Path;

use ts_rs::{Config, TS};

use crate::{ConceptKind, RelationType, SampleConcept, SampleGraph};

const TYPES: &str = "src/views/sample-map/lib/graph/sample-graph-types.ts";
const WRITE_ENV: &str = "SAMPLE_GRAPH_WRITE_TYPES";

fn declaration<T: TS>(config: &Config) -> String {
    format!(
        "{}export {}\n",
        T::docs().unwrap_or_default(),
        T::decl(config)
    )
}

fn generated_types() -> String {
    let config = Config::new().with_large_int("number");
    let head = format!(
        "// Generated from `src-tauri/crates/map-model/src/sample.rs` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p map-model sample_types`.\n"
    );
    [
        head,
        declaration::<ConceptKind>(&config),
        declaration::<RelationType>(&config),
        declaration::<SampleConcept<'_>>(&config),
        declaration::<SampleGraph<'_>>(&config),
    ]
    .join("\n")
    .lines()
    .map(|line| format!("{}\n", line.trim_end()))
    .collect()
}

#[test]
fn the_committed_types_match_the_rust_ones() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join(TYPES);
    let generated = generated_types();
    if std::env::var_os(WRITE_ENV).is_some() {
        std::fs::write(&path, &generated).unwrap();
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "{TYPES} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p map-model sample_types`"
    );
}
