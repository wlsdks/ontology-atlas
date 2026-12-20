//! A brought note vault lands under `sources/obsidian/<vault>/` as raw sources, and a note there
//! that happens to carry `kind: element` stays a source: `list_concepts`' census reads the same as
//! without it, and `get_concepts` answers it by neither slug, path nor uid
//! (docs/specs/2026-12-20-obsidian-vault-import.md, criterion 7). The same note in the vault's own
//! folder does count, so the comparison can tell the two apart.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    reason = "this test plants a vault's files, starts the program, and reads answers by key"
)]

mod support;

use serde_json::{Value, json};
use support::vault::Vault;

const NODE: &str = "---\nuid: 11111111-1111-4111-8111-111111111111\nslug: billing\nkind: domain\ntitle: Billing\n---\n\nBilling.\n";
const UID: &str = "55555555-5555-4555-8555-555555555555";
const NOTE: &str = "---\nuid: 55555555-5555-4555-8555-555555555555\nslug: kim-minji\nkind: element\ntitle: Kim Minji\naliases: [Minji]\n---\n\nWorks on [[Project Alpha]].\n";
const LANDED: &str = "sources/obsidian/obsidian-vault/People/Kim Minji.md";

/// The census `list_concepts` gives for a vault of these files.
fn census_of(files: &[(&str, &str)]) -> (Vault, Value) {
    let mut vault = Vault::start(files, &[]);
    let answer = vault.call("list_concepts", &json!({"limit": 50}));
    assert!(!answer.is_error, "{answer:?}");
    let census = answer.body["census"].clone();
    (vault, census)
}

#[test]
fn an_element_note_under_sources_leaves_the_census_and_is_no_concept() {
    let (_, before) = census_of(&[("billing.md", NODE)]);
    let (mut vault, after) = census_of(&[("billing.md", NODE), (LANDED, NOTE)]);
    assert_eq!(after, before, "a note under sources/ changed the census");

    let (_, in_the_vault) = census_of(&[("billing.md", NODE), ("kim-minji.md", NOTE)]);
    assert_ne!(
        in_the_vault, before,
        "the same note outside sources/ must count, or this test compares nothing"
    );

    let slug_path = LANDED.trim_end_matches(".md");
    for arguments in [
        json!({"slugs": ["kim-minji", slug_path]}),
        json!({"uids": [UID]}),
    ] {
        let answer = vault.call("get_concepts", &arguments);
        let rows = answer.body["concepts"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        assert!(!rows.is_empty(), "{arguments}: {answer:?}");
        for row in rows {
            assert_eq!(
                row["ok"], false,
                "{arguments} answered a note under sources/: {row}"
            );
        }
    }
}
