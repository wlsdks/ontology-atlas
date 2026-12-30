//! Names the code that makes a note's row (`src/producer.rs`) as `OPEN_FOLDER_ROWS_PRODUCER`.

use std::path::PathBuf;

#[path = "src/producer.rs"]
mod producer;

fn main() {
    // Asked as it runs: a compiler cache hands one checkout the script another one built.
    let here = PathBuf::from(
        std::env::var_os("CARGO_MANIFEST_DIR").expect("cargo names the crate's folder"),
    );
    let crates = here.join("..");
    let lock = here.join("../../Cargo.lock");
    for folder in producer::ROW_MAKERS {
        println!("cargo::rerun-if-changed={}", crates.join(folder).display());
    }
    println!("cargo::rerun-if-changed={}", lock.display());
    let name = producer::producer_name(&crates, &producer::ROW_MAKERS, &lock)
        .expect("the row makers' sources and the lockfile are readable");
    println!("cargo::rustc-env=OPEN_FOLDER_ROWS_PRODUCER={name}");
}
