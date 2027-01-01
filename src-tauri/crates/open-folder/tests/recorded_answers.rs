//! The folder Rust holds is the folder the WebView's TypeScript made of the same files:
//! `tests/goldens/*.json.gz`, recorded from it before it was deleted.
//! The digests of `backlinks` were recorded again from Rust when a note began to list the concepts
//! that name it in `broader` and `depends_on`, which the TypeScript left out, and again when a link
//! that leads out of the vault stopped counting as one to the note of that name inside it.

#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
    reason = "a test file: it makes the folder it opens, and a bad case should fail loudly"
)]

mod support;

use std::io::Read;

use serde_json::Value;
use sha2::{Digest, Sha256};
use support::{TestVault, canonical_json, first_difference};

fn golden(name: &str) -> Value {
    let path = format!(
        "{}/tests/goldens/{name}.json.gz",
        env!("CARGO_MANIFEST_DIR")
    );
    let mut text = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(path).unwrap())
        .read_to_string(&mut text)
        .unwrap();
    serde_json::from_str(&text).unwrap()
}

fn write(vault: &TestVault, file: &Value) {
    let path = file["path"].as_str().unwrap();
    let mtime = file["mtime"].as_u64().unwrap();
    match file["text"].as_str() {
        Some(text) => vault.write(path, text, mtime),
        None => vault.write(path, from_base64(file["base64"].as_str().unwrap()), mtime),
    }
}

fn from_base64(text: &str) -> Vec<u8> {
    const DIGITS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut bytes = Vec::new();
    let (mut held, mut bits) = (0u32, 0);
    for digit in text.bytes().take_while(|byte| *byte != b'=') {
        let value = DIGITS.iter().position(|held| *held == digit).unwrap();
        held = (held << 6) | u32::try_from(value).unwrap();
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            bytes.push((held >> bits & 0xff).try_into().unwrap());
        }
    }
    bytes
}

fn vault_of(golden: &Value) -> TestVault {
    let vault = TestVault::empty();
    for file in golden["input"].as_array().unwrap() {
        write(&vault, file);
    }
    vault
}

/// `lists` without the fields the recordings do not have: the note a project is written in, which
/// containers only list a concept, whether a note's frontmatter never
/// closes, and whether it is UTF-8.
fn as_recorded(mut lists: Value) -> Value {
    for project in lists["projects"].as_array_mut().unwrap() {
        let source = project.as_object_mut().unwrap().remove("source");
        assert!(source.is_some_and(|source| source.is_string()));
    }
    for relation in lists["relations"].as_array_mut().unwrap() {
        relation.as_object_mut().unwrap().remove("listedOnly");
    }
    for document in lists["documents"].as_array_mut().unwrap() {
        let document = document.as_object_mut().unwrap();
        document.remove("frontmatterUnclosed");
        document.remove("notUtf8");
    }
    lists
}

fn assert_held_as_recorded(name: &str) {
    let golden = golden(name);
    let found = as_recorded(vault_of(&golden).cold());
    if let Some(difference) = first_difference(&golden["held"], &found, name) {
        panic!("{difference}");
    }
}

/// A digest of each list, as the golden writer makes it.
fn digests(lists: &Value) -> Vec<(String, String)> {
    let digest = |list: &Value| {
        Sha256::digest(canonical_json(list))
            .iter()
            .take(8)
            .map(|byte| format!("{byte:02x}"))
            .collect()
    };
    lists
        .as_object()
        .unwrap()
        .iter()
        .map(|(name, list)| (name.clone(), digest(list)))
        .collect()
}

fn assert_digests(expected: &Value, found: &Value, at: &str) {
    for (list, digest) in digests(found) {
        assert_eq!(
            expected[&list].as_str(),
            Some(digest.as_str()),
            "{at}: {list}"
        );
    }
}

#[test]
fn the_repositorys_own_ontology_is_held_as_recorded() {
    assert_held_as_recorded("docs-ontology");
}

#[test]
fn each_sample_is_held_as_recorded() {
    for name in ["storefront-en", "storefront-ko", "starter-vault-ko"] {
        assert_held_as_recorded(name);
    }
}

#[test]
fn every_edge_case_is_held_as_recorded() {
    assert_held_as_recorded("edge-cases");
}

#[test]
fn two_thousand_generated_notes_are_held_as_recorded() {
    let golden = golden("generated-2000");
    let found = as_recorded(vault_of(&golden).cold());
    assert_digests(&golden["digests"], &found, "generated");
}

#[test]
fn each_of_fifty_recorded_batches_leaves_the_folder_as_a_fresh_read_made_it() {
    let golden = golden("saved-batches");
    let vault = vault_of(&golden);
    let mut opened = vault.open(1);
    for (at, (batch, after)) in golden["batches"]
        .as_array()
        .unwrap()
        .iter()
        .zip(golden["after"].as_array().unwrap())
        .enumerate()
    {
        let mut paths = Vec::new();
        for file in batch.as_array().unwrap() {
            let path = file["path"].as_str().unwrap();
            if file.get("mtime").is_some() {
                write(&vault, file);
            } else if vault.root.join(path).exists() {
                vault.remove(path);
            }
            paths.push(path);
        }
        opened.change(&paths);
        let found = as_recorded(opened.webview.lists());
        assert_digests(after, &found, &format!("batch {at}"));
    }
}
