//! The connected-code lines of `serve`: one project measured, kept by the caller as the binding
//! file, and read back from that file.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::io::Write;
use std::process::{Command, Stdio};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde_json::{Value, json};

const STATE: &str = ".ontology-atlas/project-sources.json";

fn answer(request: &Value) -> Value {
    let mut child = Command::new(env!("CARGO_BIN_EXE_site-data"))
        .arg("serve")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    writeln!(child.stdin.take().unwrap(), "{request}").unwrap();
    serde_json::from_slice(&child.wait_with_output().unwrap().stdout).unwrap()
}

fn request(command: &str, state: Option<&str>) -> Value {
    let mut files = json!({
        "shop.md": STANDARD.encode("---\nkind: project\npath: src/pay.ts\n---\n"),
    });
    if let Some(state) = state {
        files[STATE] = json!(STANDARD.encode(state));
    }
    json!({
        "command": command,
        "files": files,
        "projectSlug": "shop",
        "scope": { "documents": [{ "slug": "shop", "nodes": 1 }], "loose": [] },
        "rootPath": "/code",
        "measuredAt": "2026-01-02T03:04:05.000Z",
        "inspection": {
            "rootPath": "/code", "sourceId": "s1", "kind": "git", "revision": "r1",
            "fingerprint": format!("sha256:{}", "a".repeat(64)), "dirty": false,
            "truncated": false, "files": ["src/pay.ts"],
        },
    })
}

#[test]
fn serve_measures_a_project_and_reads_the_binding_file_it_answered() {
    let measured = answer(&request("measure_project_source", None));
    assert_eq!(measured["ok"]["reply"]["kind"], "measured", "{measured}");
    let state = measured["ok"]["state"].as_str().unwrap();

    let read = answer(&request("read_project_source", Some(state)));
    assert_eq!(read["ok"]["view"]["status"], "verified_current");
    assert_eq!(read["ok"]["view"]["measuredAt"], "2026-01-02T03:04:05.000Z");

    let bound = answer(&request("read_project_source_bindings", Some(state)));
    assert_eq!(bound["ok"]["bindings"][0]["rootPath"], "/code");

    let proposed = answer(&request("propose_project_source", None));
    assert_eq!(proposed["ok"]["rootPath"], "/code");
}

#[test]
fn a_file_outside_the_sent_folder_is_refused() {
    let mut asked = request("read_project_source", None);
    asked["files"]["../out.md"] = json!("");
    let refused = answer(&asked);
    assert!(
        refused["error"]
            .as_str()
            .unwrap()
            .starts_with("request-malformed:")
    );
}
