//! The TypeScript copy of the editor's save messages, generated from the Rust types and committed;
//! this test fails while the two differ. Regenerate with
//! `VAULT_EDIT_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens open_vault::edit::bindings`.

use std::path::Path;

use ts_rs::{Config, TS};

use super::protocol::{
    DisplayName, EditErrorCode, EditReply, HeadingRename, KeptListEntry, KeyUpdate, KeyValue,
    MapMember, MemberValue, MovedListEntry, NewFileReply, NewNodeRequest, ReferrerOutcome,
    RelationRequest, RelationSide,
};

use granted_vault::{EditOf, SaveOver};

const BINDINGS: &str = "src/shared/lib/vault-folder/native-vault/vault-edit-protocol.ts";
const WRITE_ENV: &str = "VAULT_EDIT_WRITE_BINDINGS";

fn declaration<T: TS>(config: &Config) -> String {
    format!(
        "{}export {}\n",
        T::docs().unwrap_or_default(),
        T::decl(config)
    )
}

fn generated_bindings() -> String {
    let config = Config::new();
    [
        format!(
            "// Generated from `src-tauri/crates/granted-vault/src/save_over.rs` and\n// `src-tauri/crates/vault-screens/src/open_vault/edit/protocol.rs` by ts-rs; do not edit. Regenerate with `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens open_vault::edit::bindings`.\n"
        ),
        declaration::<SaveOver>(&config),
        declaration::<EditOf>(&config),
        declaration::<MemberValue>(&config),
        declaration::<MapMember>(&config),
        declaration::<KeyValue>(&config),
        declaration::<KeyUpdate>(&config),
        declaration::<MovedListEntry>(&config),
        declaration::<KeptListEntry>(&config),
        declaration::<ReferrerOutcome>(&config),
        declaration::<EditReply>(&config),
        declaration::<DisplayName>(&config),
        declaration::<NewNodeRequest>(&config),
        declaration::<NewFileReply>(&config),
        declaration::<RelationSide>(&config),
        declaration::<RelationRequest>(&config),
        declaration::<HeadingRename>(&config),
        declaration::<EditErrorCode>(&config),
    ]
    .join("\n")
    .lines()
    .map(|line| format!("{}\n", line.trim_end()))
    .collect()
}

#[test]
fn the_committed_typescript_bindings_match_the_rust_types() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join(BINDINGS);
    let generated = generated_bindings();
    if std::env::var_os(WRITE_ENV).is_some() {
        std::fs::write(&path, &generated).unwrap();
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens open_vault::edit::bindings`"
    );
}

#[test]
fn an_update_reads_every_value_the_editor_sends() {
    let text = r#"[{"key":"a","value":null},{"key":"b","value":true},{"key":"c","value":2.5},
        {"key":"d","value":"x"},{"key":"e","value":["y"]},{"key":"f","value":[{"key":"g","value":"why"}]}]"#;
    let updates: Vec<KeyUpdate> = serde_json::from_str(text).unwrap();
    assert_eq!(updates[0].value, KeyValue::Removed(()));
    assert_eq!(updates[2].value, KeyValue::Number(2.5));
    assert_eq!(updates[4].value, KeyValue::Texts(vec!["y".into()]));
    assert!(matches!(&updates[5].value, KeyValue::Map(members) if members[0].key == "g"));
    assert!(serde_json::from_str::<KeyUpdate>(r#"{"key":"a","value":"x","extra":1}"#).is_err());
}
