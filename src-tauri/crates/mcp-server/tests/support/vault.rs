//! A server over a vault of a test's own files, asked one tool call at a time.

use std::path::PathBuf;
use std::time::{Duration, SystemTime};

use serde_json::Value;

use super::{INITIALIZED, Live, call, request};

const WAIT: Duration = Duration::from_secs(10);

pub struct Vault {
    live: Live,
    /// Holds the vault and, beside it, what a test keeps out of the vault. Not a hidden name,
    /// which `absorb_document` refuses.
    base: tempfile::TempDir,
    next_id: u32,
}

/// What a call answered: its structured content, and whether it is a tool error.
#[derive(Debug)]
pub struct Answer {
    pub body: Value,
    pub is_error: bool,
}

impl Vault {
    pub fn start(files: &[(&str, &str)], environment: &[(&str, &str)]) -> Self {
        Self::start_with(files, environment, "{}")
    }

    /// `environment` is added to the vault's own folder and the folder planted edits are read from;
    /// `capabilities` is what the client says it offers.
    pub fn start_with(
        files: &[(&str, &str)],
        environment: &[(&str, &str)],
        capabilities: &str,
    ) -> Self {
        let base = tempfile::Builder::new()
            .prefix("codes-")
            .tempdir()
            .expect("base");
        for folder in ["vault", "orders"] {
            std::fs::create_dir(base.path().join(folder)).expect("folder");
        }
        let vault = base.path().join("vault").to_string_lossy().into_owned();
        let orders = base.path().join("orders").to_string_lossy().into_owned();
        for (relative, text) in files {
            write(&base.path().join("vault").join(relative), text);
        }
        let mut variables = vec![
            ("OATLAS_VAULT", vault.as_str()),
            ("ATLAS_TEST_PLANTED_EDITS", orders.as_str()),
        ];
        variables.extend_from_slice(environment);
        let mut live = Live::start(&variables);
        live.send(&request(
            1,
            "initialize",
            &format!(
                r#"{{"protocolVersion":"2025-06-18","capabilities":{capabilities},"clientInfo":{{"name":"vault-test","version":"1"}}}}"#
            ),
        ));
        live.send(INITIALIZED);
        live.next_line(WAIT).expect("initialize is answered");
        Self {
            live,
            base,
            next_id: 2,
        }
    }

    pub fn call(&mut self, tool: &str, arguments: &Value) -> Answer {
        self.ask(tool, arguments);
        self.answer()
    }

    pub fn ask(&mut self, tool: &str, arguments: &Value) {
        let id = self.next_id;
        self.next_id += 1;
        self.live.send(&call(id, tool, &arguments.to_string()));
    }

    pub fn send(&mut self, line: &str) {
        self.live.send(line);
    }

    pub fn next_message(&mut self) -> Value {
        let line = self.live.next_line(WAIT).expect("an answer");
        serde_json::from_str(&line).expect("json")
    }

    pub fn answer(&mut self) -> Answer {
        let message = self.next_message();
        Answer {
            is_error: message.pointer("/result/isError") == Some(&Value::Bool(true)),
            body: message
                .pointer("/result/structuredContent")
                .cloned()
                .expect("a structured answer"),
        }
    }

    /// A path of the vault (`vault/notes.md`) or beside it (`outside/plan.md`).
    pub fn path(&self, relative: &str) -> PathBuf {
        self.base.path().join(relative)
    }

    pub fn plant(&self, relative: &str, text: &str) {
        write(&self.path(relative), text);
    }

    /// Has another program write `text` to `relative` right before the next write applies the
    /// entry `index` of its plan.
    pub fn plant_before_entry(&self, index: usize, relative: &str, text: &str) {
        let path = self.path(relative);
        self.plant(
            &format!("orders/before-entry-{index}"),
            &format!("{}\n{text}", path.display()),
        );
    }

    /// The time `relative` has now, as `expected_mtime` takes it.
    pub fn modified_ms(&self, relative: &str) -> f64 {
        let modified = std::fs::metadata(self.path(relative))
            .and_then(|metadata| metadata.modified())
            .expect("the file's time");
        let since = modified
            .duration_since(std::time::UNIX_EPOCH)
            .expect("a time after 1970");
        since.as_secs_f64() * 1000.0
    }

    /// The time `relative` has now, `None` while there is no file.
    pub fn time_of(&self, relative: &str) -> Option<SystemTime> {
        std::fs::metadata(self.path(relative))
            .and_then(|metadata| metadata.modified())
            .ok()
    }

    pub fn set_time(&self, relative: &str, time: SystemTime) {
        std::fs::File::options()
            .write(true)
            .open(self.path(relative))
            .and_then(|file| file.set_modified(time))
            .expect("the file's time set back");
    }

    /// Moves `from` over `to`, as a program that swaps a link does.
    pub fn replace(&self, from: &str, to: &str) {
        std::fs::rename(self.path(from), self.path(to)).expect("replace");
    }

    pub fn file(&self, relative: &str) -> Option<String> {
        std::fs::read_to_string(self.path(relative)).ok()
    }
}

fn write(path: &std::path::Path, text: &str) {
    std::fs::create_dir_all(path.parent().expect("a folder")).expect("folder");
    std::fs::write(path, text).expect("plant");
}
