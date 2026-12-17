//! `site-data graph` over the website's own sample gives the graph files the page ships with, and
//! a sample its map could not show is refused with the reason.
#![allow(
    clippy::unwrap_used,
    clippy::disallowed_methods,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::path::{Path, PathBuf};

use serde_json::Value;
use site_data::{run, Exit};

const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../..");

/// The graph, or why there is none.
fn graph(vault: &Path, locale: &str, translation: Option<&Path>) -> Result<Value, String> {
    let mut args = vec!["graph".to_string(), "--vault".to_string()];
    args.extend([
        vault.display().to_string(),
        "--locale".into(),
        locale.into(),
    ]);
    if let Some(folder) = translation {
        args.extend(["--translation".into(), folder.display().to_string()]);
    }
    let (mut output, mut errors) = (Vec::new(), Vec::new());
    match run(&args, &mut std::io::empty(), &mut output, &mut errors) {
        Exit::Answered => Ok(serde_json::from_slice(&output).unwrap()),
        exit => {
            assert_eq!(exit, Exit::Refused);
            Err(String::from_utf8(errors).unwrap())
        }
    }
}

#[test]
fn the_committed_files_are_what_the_sample_gives() {
    let root = Path::new(ROOT);
    for locale in ["en", "ko", "ja", "zh"] {
        let translation = root.join(format!("samples/storefront.{locale}"));
        let translation = translation.is_dir().then_some(translation);
        let made = graph(
            &root.join("samples/storefront"),
            locale,
            translation.as_deref(),
        )
        .unwrap();
        let file = root.join(format!(
            "src/views/sample-map/lib/graph/storefront.{locale}.json"
        ));
        let mut committed: Value = serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap();
        committed.as_object_mut().unwrap().remove("inputs");
        assert_eq!(made["concepts"].as_array().unwrap().len(), 125);
        assert!(
            made == committed,
            "storefront.{locale}.json is not the sample's graph: run `pnpm sample:graph`, then `pnpm sample:layout`"
        );
    }
}

/// A folder of notes that is removed with the test.
struct Notes(PathBuf);

impl Notes {
    fn of(name: &str, notes: &[(&str, &str)]) -> Self {
        let folder =
            std::env::temp_dir().join(format!("sample-graph-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        for (file, frontmatter) in notes {
            let file = folder.join(file);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, format!("---\n{frontmatter}\n---\n")).unwrap();
        }
        Self(folder)
    }

    fn refusal(&self) -> String {
        graph(&self.0, "en", None).unwrap_err()
    }
}

impl Drop for Notes {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn a_sample_the_map_could_not_show_is_refused() {
    let order = (
        "domains/order.md",
        "kind: domain\ntitle: Orders\ndescription: What an order is.",
    );
    assert!(Notes::of("empty", &[])
        .refusal()
        .contains("holds no concept"));
    let only_a_page = Notes::of("page", &[("readme.md", "kind: document\ntitle: Read me")]);
    assert!(only_a_page.refusal().contains("holds no concept"));
    let silent = Notes::of(
        "silent",
        &[order, ("domains/cart.md", "kind: domain\ntitle: Cart")],
    );
    assert!(silent.refusal().contains("domains/cart has no description"));
    let lost = "kind: capability\ntitle: Cart\ndescription: Holds goods.\ndomain: domains/gone";
    let lost = Notes::of("lost", &[order, ("capabilities/cart.md", lost)]);
    assert!(lost
        .refusal()
        .contains("capabilities/cart names domains/gone"));
    let twice = Notes::of("twice", &[order, ("old/order.md", order.1)]);
    assert!(twice
        .refusal()
        .contains("domain:order is the id of two notes"));
}

#[test]
fn names_come_from_the_language_then_the_short_name_then_the_title() {
    let notes = Notes::of(
        "names",
        &[
            ("domains/a.md", "kind: domain\ntitle: A (long)\ndisplay_ko: ga\ndescription: a"),
            ("domains/b.md", "kind: domain\ntitle: B (long)\ndisplay: Bee\ndescription: b"),
            ("shop.md", "kind: project\nslug: my-shop\ntitle: Shop\ndescription: s\ncapabilities: []\ndomains: [a, b, a]"),
        ],
    );
    let names = |locale| -> Vec<String> {
        let graph = graph(&notes.0, locale, None).unwrap();
        let concepts = graph["concepts"].as_array().unwrap();
        concepts
            .iter()
            .map(|concept| concept["name"].as_str().unwrap().to_string())
            .collect()
    };
    assert_eq!(names("ko"), ["ga", "Bee", "Shop"]);
    assert_eq!(names("ja"), ["A", "Bee", "Shop"]);
    let graph = graph(&notes.0, "en", None).unwrap();
    assert_eq!(graph["concepts"][2]["id"], "project:my-shop");
    assert_eq!(
        graph["relations"],
        serde_json::json!([[2, 0, "contains"], [2, 1, "contains"]])
    );
}

#[test]
fn each_key_draws_its_relation_in_the_order_a_note_is_read() {
    let hub = "kind: element\ntitle: Hub\ndescription: h\nbroader: [a]\ndepends_on: [a, b]\ndependencies: [b]\ndescribes: [a]\nrelates: [a]\ncontains: [a]\nelements: [b]\ncapabilities: [c]\ndomains: [d]\ndomain: d";
    let plain = "kind: element\ntitle: One\ndescription: o";
    let notes = Notes::of(
        "keys",
        &[
            ("a.md", plain),
            ("b.md", plain),
            ("c.md", plain),
            ("d.md", plain),
            ("e.md", hub),
        ],
    );
    let expected = serde_json::json!([
        [3, 4, "contains"],
        [4, 3, "contains"],
        [4, 2, "contains"],
        [4, 1, "contains"],
        [4, 0, "contains"],
        [4, 0, "related_to"],
        [4, 0, "describes"],
        [4, 1, "depends_on"],
        [4, 0, "depends_on"],
        [4, 0, "is_a"],
    ]);
    assert_eq!(graph(&notes.0, "en", None).unwrap()["relations"], expected);
}
