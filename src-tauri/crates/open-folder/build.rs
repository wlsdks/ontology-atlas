//! Names the code that makes a note's row (`src/producer.rs`) as `OPEN_FOLDER_ROWS_PRODUCER`.

use std::path::Path;

#[path = "src/producer.rs"]
mod producer;

fn main() {
    let here = Path::new(env!("CARGO_MANIFEST_DIR"));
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
