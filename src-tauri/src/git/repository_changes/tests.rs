use serde_json::{Value, json};

use super::*;
use crate::git::repository_files::planted::{Planted, numbered};

#[cfg(target_os = "macos")]
mod recorded;

impl Planted {
    fn changes(&self) -> Value {
        self.changes_of(&self.vault())
    }

    fn changes_of(&self, vault: &str) -> Value {
        let answer = git_repository_changes(vault.to_string()).expect("the read goes well");
        serde_json::to_value(answer).unwrap()
    }

    fn row(&self, path: &str) -> Value {
        let changes = self.changes();
        let rows = changes["rows"].as_array().unwrap();
        let found: Vec<&Value> = rows.iter().filter(|row| row["path"] == path).collect();
        assert_eq!(found.len(), 1, "rows of {path} in {:?}", paths(&changes));
        found[0].clone()
    }

    fn lines(&self, commit: Option<&str>, paths: &[&str], open: &[&str]) -> Value {
        let files = paths.iter().map(|path| FileAsked {
            path: (*path).to_string(),
        });
        let open = open.iter().map(|path| (*path).to_string()).collect();
        let answer = git_file_lines(
            self.vault(),
            commit.map(str::to_string),
            files.collect(),
            open,
        );
        serde_json::to_value(answer.expect("the read goes well")).unwrap()
    }
}

fn paths(changes: &Value) -> Vec<&str> {
    let rows = changes["rows"].as_array().unwrap();
    rows.iter()
        .map(|row| row["path"].as_str().unwrap())
        .collect()
}
