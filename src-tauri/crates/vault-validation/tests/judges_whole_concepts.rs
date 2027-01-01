//! The code of an element is found by every name the map knows the element by, and where a vault is
//! too large for one call the concepts that were looked at are judged whole and the rest are told.

mod support;

use confined_files::{DiskSource, ScanRoots};
use hardened_git::Repository;
use support::Mapped;
use vault_validation::{EvidenceDrift, KeptHistory, path_drift};

fn drift(mapped: &Mapped) -> EvidenceDrift {
    mapped.drift(&KeptHistory::default(), &Repository::at(mapped.folder()))
}

#[test]
fn an_element_listed_by_a_short_name_brings_its_code() {
    for name in ["elements/shop/store", "store", "shop/store", "the-store"] {
        let mapped = Mapped::new();
        mapped.write("src/store.ts", "export const store = 1;\n");
        mapped.write(
            "map/elements/shop/store.md",
            "---\nkind: element\nslug: the-store\ntitle: Store\npath: src/store.ts\n---\nKeeps.\n",
        );
        mapped.write(
            "map/capabilities/pay.md",
            &format!("---\nkind: capability\ntitle: Pay\nelements: [{name}]\n---\nPays.\n"),
        );
        mapped.commit("2026-01-10");
        mapped.write("src/store.ts", "export const store = 2;\n");
        mapped.commit("2026-02-10");

        let drift = drift(&mapped);
        let stale: Vec<&str> = drift.stale.iter().map(|row| &*row.slug).collect();
        assert_eq!(stale, ["capabilities/pay", "the-store"], "{name}");

        let folder = mapped.folder().to_path_buf();
        let root = ScanRoots::new(folder.clone(), folder.clone())
            .expect("roots")
            .allow(&folder, "repository")
            .expect("allowed");
        let source = DiskSource::new(&root, 1024 * 1024);
        let paths = path_drift(&mapped.documents(), &source, "/repository");
        assert_eq!((paths.paths_checked, paths.drifts.len()), (1, 0), "{name}");
    }
}

#[test]
fn of_more_concepts_than_one_call_dates_the_first_are_judged_and_the_rest_told() {
    const CONCEPTS: usize = 600;
    const LOOKED_AT: usize = 256;
    let mapped = Mapped::new();
    for n in 0..CONCEPTS {
        mapped.write(&format!("src/f{n:03}.ts"), "export const value = 1;\n");
        mapped.write(
            &format!("map/capabilities/c{n:03}.md"),
            &format!(
                "---\nkind: capability\ntitle: Concept {n}\npath: src/f{n:03}.ts\n---\nDoes {n}.\n"
            ),
        );
    }
    mapped.commit("2026-01-10");
    mapped.write("src/f007.ts", "export const value = 2;\n");
    mapped.commit("2026-02-10");

    let drift = drift(&mapped);
    let stale: Vec<&str> = drift.stale.iter().map(|row| &*row.slug).collect();
    assert_eq!(stale, ["capabilities/c007"]);
    assert_eq!(drift.counts.current, LOOKED_AT - 1);
    assert_eq!(drift.counts.unknown, CONCEPTS - LOOKED_AT);
    let told = format!("{} concept(s) were NOT looked at", CONCEPTS - LOOKED_AT);
    assert!(drift.hint.contains(&told), "{}", drift.hint);
}
