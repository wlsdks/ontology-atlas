//! What a test reads of a log, here and in the app.
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::indexing_slicing,
    reason = "only a test calls these"
)]

use super::audit_log_path;
use serde_json::Value;
use std::fs;
use std::path::Path;

/// The requests a log tells, each as one object: the fields of its line, and those of its end.
pub fn requests_in(log: &str) -> Vec<Value> {
    let mut requests: Vec<Value> = Vec::new();
    for line in log.lines() {
        let line: Value = serde_json::from_str(line).unwrap();
        if line.get("closes").is_none() {
            requests.push(line);
            continue;
        }
        let request = requests
            .iter_mut()
            .find(|request| request["id"] == line["closes"])
            .expect("an end names a request above it");
        for field in ["outcome", "httpStatus", "responseChars", "durationMs"] {
            assert!(request.get(field).is_none(), "two ends of one request");
            request[field] = line[field].clone();
        }
    }
    for request in &mut requests {
        request.as_object_mut().unwrap().remove("id");
    }
    requests
}

/// Takes the log away while a request is under way and leaves a folder in its place, so no end can be
/// written.
pub fn block_the_end(vault: &Path) {
    let log = audit_log_path(vault);
    fs::remove_file(&log).unwrap();
    fs::create_dir(&log).unwrap();
}

pub fn only_request(log: &str) -> Value {
    let mut requests = requests_in(log);
    assert_eq!(requests.len(), 1, "{log}");
    requests.remove(0)
}
