//! A person's change of `connectors.json`. The page names the change and the version it saw; the text
//! of the file is read, changed and written here, and the page is told the file as it is after.

use std::io::Read;

use atlas_contract::FailureCode;
use vault_records::VaultRecord;
use vault_records::connectors::{
    ConnectorsChangeAsked, ConnectorsFile, ConnectorsRefused, FILE_MAX_BYTES,
};

use super::asked_vault::AskedVault;
use super::granted::GrantedVault;
use super::save_over::Over;
use super::undo_store::person_write;
use super::write::{changed_on_disk, write_vault_bytes_blocking};
use crate::blocking::run_blocking;
use atlas_contract::coded_error::coded;

const RELATIVE_PATH: &str = ".ontology-atlas/connectors.json";

/// Refused as a conflict, with nothing written, when the file is not the version the page saw, or
/// another program writes it before this does.
#[tauri::command]
pub async fn vault_connectors_change(
    vault_path: AskedVault,
    asked: ConnectorsChangeAsked,
) -> Result<ConnectorsFile, String> {
    run_blocking(move || change_connectors(&vault_path, &asked)).await
}

impl GrantedVault {
    /// The servers of the folder as its file has them now. `None` when it does not read.
    pub fn connectors(&self) -> Option<ConnectorsFile> {
        held_of(self).map(|held| ConnectorsFile::of(held.as_deref()))
    }
}

/// The bytes of the file, `Some(None)` for no file.
#[expect(
    clippy::option_option,
    reason = "a file that is not there is not one that does not read"
)]
fn held_of(vault: &GrantedVault) -> Option<Option<Vec<u8>>> {
    let read = vault.read_record(ConnectorsFile::FILE, |file| {
        let mut bytes = Vec::new();
        let mut within = Read::take(file, FILE_MAX_BYTES + 1);
        within.read_to_end(&mut bytes).map(|_| bytes)
    });
    read.inspect_err(|error| log::debug!("{RELATIVE_PATH} was not read: {error}"))
        .ok()
}

fn change_connectors(
    vault_path: &AskedVault,
    asked: &ConnectorsChangeAsked,
) -> Result<ConnectorsFile, String> {
    let vault = vault_path
        .granted()
        .map_err(|refused| refused.code().to_string())?;
    let held = held_of(&vault).ok_or_else(|| coded("vault-record-unreadable", ""))?;
    let held = held.as_deref();
    let refusal = |refused: ConnectorsRefused| {
        let code = refused.code();
        coded(code, refused.detail())
    };
    // A newer or a damaged file is said to be that, whichever version the page saw.
    let made = asked.over(held).map_err(refusal)?;
    if !asked.is_made_on(held) {
        return Err(changed_on_disk(RELATIVE_PATH, None, None).to_string());
    }
    let Some(text) = made else {
        return Ok(ConnectorsFile::of(held));
    };
    vault
        .sidecar()
        .create_folder()
        .map_err(|error| error.to_string())?;
    let root = vault.to_string_lossy();
    person_write(&root, RELATIVE_PATH, || {
        write_vault_bytes_blocking(
            root.to_string(),
            RELATIVE_PATH.into(),
            text.as_bytes(),
            None,
            held.map_or(Over::NewFile, Over::Bytes),
        )
    })?;
    Ok(ConnectorsFile::of(Some(text.as_bytes())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::another_writer::AnotherWriter;
    use crate::test_folder::TestFolder;
    use serde_json::{Value, json};
    use std::fs::{self, File};

    const PLANTED: &str = "ntn_planted_by_hand";

    fn vault_with(text: Option<&str>) -> TestFolder {
        let root = TestFolder::canonical("connectors-change");
        if let Some(text) = text {
            fs::create_dir(root.join(".ontology-atlas")).unwrap();
            fs::write(root.join(RELATIVE_PATH), text).unwrap();
        }
        root
    }

    fn server(id: &str, command: &str) -> Value {
        json!({
            "id": id, "name": id, "transport": "stdio", "command": command, "args": [], "env": [],
            "headers": [], "enabled": false,
        })
    }

    /// The page's request, made on what the file is told as now.
    fn change(root: &TestFolder, change: &Value) -> Result<ConnectorsFile, String> {
        let held = File::open(root.join(RELATIVE_PATH)).ok().map(|file| {
            let mut bytes = Vec::new();
            file.take(FILE_MAX_BYTES + 1)
                .read_to_end(&mut bytes)
                .unwrap();
            bytes
        });
        let told = serde_json::to_value(ConnectorsFile::of(held.as_deref())).unwrap();
        let rows = told.get("rows").and_then(Value::as_array);
        let shown = rows
            .and_then(|rows| rows.iter().find(|row| row["server"]["id"] == change["id"]))
            .map(|row| &row["version"]);
        let asked = json!({ "change": change, "seen": told.get("version"), "shown": shown });
        change_connectors(
            &AskedVault::from(root.as_path()),
            &serde_json::from_value(asked).unwrap(),
        )
    }

    fn save(mut server: Value) -> Value {
        server["kind"] = json!("save");
        server
    }

    fn text_in(root: &TestFolder) -> String {
        fs::read_to_string(root.join(RELATIVE_PATH)).unwrap()
    }

    #[test]
    fn the_first_server_makes_the_file_and_the_folders_ignore_rule() {
        let root = vault_with(None);
        let absent = change(&root, &json!({ "kind": "remove", "id": "a" })).unwrap();
        assert_eq!(absent, ConnectorsFile::Absent);
        assert!(!root.join(".ontology-atlas").exists());

        let told = change(&root, &save(server("a", "/bin/a"))).unwrap();
        assert_eq!(told, ConnectorsFile::of(Some(text_in(&root).as_bytes())));
        let ignore = fs::read_to_string(root.join(".ontology-atlas/.gitignore")).unwrap();
        assert!(ignore.contains("\n*\n"));
    }

    /// Another program writes between the read and the rename, and before the page's version is read.
    #[test]
    fn a_change_another_program_came_before_is_refused_and_its_file_stays() {
        let before = json!({ "version": 1, "connectors": [server("a", "/bin/a")] }).to_string();
        let theirs = json!({ "version": 1, "connectors": [server("b", "/bin/b")] }).to_string();
        let asked = save(server("c", "/bin/c"));

        for held in [Some(before.as_str()), None] {
            let root = vault_with(held);
            fs::create_dir_all(root.join(".ontology-atlas")).unwrap();
            let (path, text) = (root.join(RELATIVE_PATH), theirs.clone());
            let other = AnotherWriter::at(&root, 0, move || fs::write(&path, text).unwrap());
            let refused = change(&root, &asked).unwrap_err();
            assert!(other.came());
            assert!(refused.starts_with("Vault conflict"), "{refused}");
            assert_eq!(text_in(&root), theirs);
        }

        let root = vault_with(Some(&theirs));
        for seen in [json!(null), json!("another version")] {
            let request = json!({ "change": asked, "seen": seen });
            let refused = change_connectors(
                &AskedVault::from(root.as_path()),
                &serde_json::from_value(request).unwrap(),
            );
            assert!(refused.unwrap_err().starts_with("Vault conflict"));
            assert_eq!(text_in(&root), theirs);
        }
    }

    /// Not in an answer, not in a refusal; and what is not this change's stays in the file.
    #[test]
    fn a_token_typed_by_hand_crosses_with_no_change_and_no_unknown_key_is_lost() {
        let mut typed = server("typed", "/bin/typed");
        typed["env"] = json!([{ "name": "NOTION_TOKEN", "value": PLANTED, "why": "slow" }]);
        typed["timeout"] = json!(30);
        let whole = json!({
            "version": 1, "theme": "dark",
            "connectors": [typed, { "id": "old", "transport": "sse" }, server("a", "/bin/a")],
        });
        let root = vault_with(Some(&whole.to_string()));
        let mut told = Vec::new();
        let mut plain = server("a", "/bin/a");
        plain["env"] = json!([{ "name": "API_KEY", "value": "typed-in-a-form" }]);
        told.push(change(&root, &save(plain)).unwrap_err());
        assert_eq!(told[0], "connectors-plain-secret: a.API_KEY");
        for asked in [
            save(server("b", "/bin/b")),
            json!({ "kind": "switch", "id": "typed", "isOn": true }),
            json!({ "kind": "remove", "id": "a" }),
        ] {
            let after = change(&root, &asked).unwrap();
            told.push(serde_json::to_string(&after).unwrap());
        }
        assert!(!told.join("").contains(PLANTED), "{told:?}");
        assert!(told[2].contains("\"hasPlainSecret\":true"));

        let kept: Value = serde_json::from_str(&text_in(&root)).unwrap();
        typed_stays(&kept, &whole);
        assert_eq!(kept["connectors"][2]["id"], "b");
    }

    fn typed_stays(kept: &Value, whole: &Value) {
        assert_eq!(kept["theme"], whole["theme"]);
        assert_eq!(kept["connectors"][1], whole["connectors"][1]);
        let mut typed = whole["connectors"][0].clone();
        typed["enabled"] = json!(true);
        assert_eq!(kept["connectors"][0], typed);
    }

    #[test]
    fn a_folder_nobody_granted_is_refused_and_nothing_is_made_in_it() {
        let (granted, elsewhere) = (vault_with(None), vault_with(None));
        let scope = crate::grants::EnforcedScope::granting(std::slice::from_ref(&*granted));
        let refused = change(&elsewhere, &save(server("a", "/bin/a"))).unwrap_err();
        drop(scope);
        assert_eq!(refused, "vault-root-not-granted");
        assert!(!elsewhere.join(".ontology-atlas").exists());
    }

    /// A sparse file of 4 GB: read whole, it would take the memory of the app.
    #[test]
    fn a_file_past_the_limit_is_refused_and_not_read_to_its_end() {
        let root = vault_with(Some("{\"version\":1,\"connectors\":[]}"));
        let file = File::options()
            .write(true)
            .open(root.join(RELATIVE_PATH))
            .unwrap();
        file.set_len(4 << 30).unwrap();
        let started = std::time::Instant::now();
        assert_eq!(
            change(&root, &save(server("a", "/bin/a"))).unwrap_err(),
            "connectors-damaged"
        );
        assert!(started.elapsed().as_millis() < 500);
    }

    #[test]
    fn a_newer_connectors_file_is_kept_as_it_is() {
        let newer = include_str!("../../../tests/fixtures/format-plus-one/connectors.json");
        for (text, code) in [
            (newer, "written-by-newer-atlas"),
            ("{ not our file", "connectors-damaged"),
        ] {
            let root = vault_with(Some(text));
            for asked in [
                save(server("a", "/bin/a")),
                json!({ "kind": "switch", "id": "a", "isOn": true }),
                json!({ "kind": "remove", "id": "a" }),
            ] {
                assert_eq!(change(&root, &asked).unwrap_err(), code);
                assert_eq!(text_in(&root), text);
            }
        }
    }
}
