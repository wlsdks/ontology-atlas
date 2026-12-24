mod file_guards;
#[cfg(any(unix, windows))]
mod lock_retry;

use super::log_file::{AUDIT_FILE_C, SIDECAR_DIR_C};
use super::*;
use serde_json::Value;
use std::fs;

#[test]
fn names_stay_in_step() {
    assert_eq!(SIDECAR_DIR_C.to_str(), Ok(SIDECAR_DIR));
    assert_eq!(AUDIT_FILE_C.to_str(), Ok(AUDIT_FILE));
}

/// Long enough for another writer's one line, short enough to wait out in a test.
const SHORT: Duration = Duration::from_millis(500);

fn temp_vault(tag: &str) -> crate::test_folder::TestFolder {
    let dir = crate::test_folder::TestFolder::new(&format!("llm-audit-{tag}"));
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// The requests a log tells, each as one object: the fields of its line, and those of its end.
pub(crate) fn requests_in(log: &str) -> Vec<Value> {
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

/// Holds the log as a build up to 2.17.13 does from before its send to after the answer, until dropped.
#[cfg(any(unix, windows))]
pub(crate) fn held_by_an_older_build(vault: &Path) -> impl Drop + Send + use<> {
    let canonical = canonical_vault_dir(vault).unwrap();
    LockedLog(open_audit_file(&canonical, SHORT).unwrap().1)
}

/// Takes the log away while a request is under way and leaves a folder in its place, so no end can be
/// written.
pub(crate) fn block_the_end(vault: &Path) {
    let log = audit_log_path(vault);
    fs::remove_file(&log).unwrap();
    fs::create_dir(&log).unwrap();
}

pub(crate) fn only_request(log: &str) -> Value {
    let mut requests = requests_in(log);
    assert_eq!(requests.len(), 1, "{log}");
    requests.remove(0)
}

fn verify_draft() -> AuditDraft {
    AuditDraft {
        v: 1,
        at: "2026-07-26T09:12:33.120Z".into(),
        provider: "anthropic".into(),
        host: "api.anthropic.com".into(),
        model: None,
        purpose: AuditPurpose::Verify,
        question: None,
        scope: AuditScope {
            nodes: vec![],
            prompt_chars: 0,
            vault_chars: 0,
        },
        tools: None,
        tool_replies: Vec::new(),
        payload_sha256: sha256_hex(""),
        embed: None,
        download: None,
    }
}

#[test]
fn a_verify_line_still_has_no_tools_key_at_all() {
    // An empty array would claim "0 tools were used" and change the on-disk shape.
    let line = serde_json::to_string(&verify_draft()).unwrap();
    assert!(!line.contains("\"tools\""), "{line}");
}

/// The source briefing's log is this one under the app's own folder, and nothing of it is read.
#[cfg(any(unix, windows))]
#[test]
fn a_newer_source_briefing_log_is_kept_as_it_is() {
    let folder = temp_vault("newer-source-briefing");
    let newer = "{\"v\":2,\"when\":\"2027\"}\n";
    fs::create_dir(folder.join(SIDECAR_DIR)).unwrap();
    fs::write(audit_log_path(&folder), newer).unwrap();
    let reservation = reserve(&folder, verify_draft(), SHORT).unwrap();
    record_end(reservation, &ok_outcome(), END_WAIT).unwrap();
    let held = fs::read_to_string(audit_log_path(&folder)).unwrap();
    let own = held.strip_prefix(newer).expect("the newer line is kept");
    assert_eq!(own.lines().count(), 2);
}

#[cfg(any(unix, windows))]
#[test]
fn an_agent_line_records_which_tools_rode_along() {
    let vault = temp_vault("tools");
    let mut draft = verify_draft();
    draft.purpose = AuditPurpose::Agent;
    draft.question = Some("빠진 관계 이어줘".into());
    draft.tools = Some(vec![AuditToolRef {
        name: "get_concept".into(),
        target: "capabilities/payment".into(),
    }]);
    let reservation = reserve(&vault, draft, SHORT).unwrap();
    record_end(reservation, &ok_outcome(), END_WAIT).unwrap();
    let raw = fs::read_to_string(audit_log_path(&vault)).unwrap();
    let line = only_request(&raw);
    assert_eq!(line["purpose"], "agent");
    assert_eq!(line["tools"][0]["name"], "get_concept");
    assert_eq!(line["tools"][0]["target"], "capabilities/payment");
    assert_eq!(line["responseChars"], 42);
    assert!(line.get("responseBody").is_none());
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn sha256_matches_the_published_test_vectors() {
    assert_eq!(
        sha256_hex(""),
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    assert_eq!(
        sha256_hex("abc"),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
}

#[cfg(any(unix, windows))]
#[test]
fn reserved_line_is_on_disk_before_anything_is_sent() {
    let vault = temp_vault("reserve");
    let reservation = reserve(&vault, verify_draft(), SHORT).unwrap();
    let raw = fs::read_to_string(audit_log_path(&vault)).unwrap();
    let parsed: Value = serde_json::from_str(raw.trim()).unwrap();
    assert_eq!(parsed["purpose"], "verify");
    assert!(parsed.get("outcome").is_none());
    assert_eq!(parsed["id"], reservation.id);
    fs::remove_dir_all(&vault).ok();
}

/// The log names every model a vault's text went to; a vault that is its own repository must not
/// stage it, including one whose folder an older build made without the ignore file.
#[cfg(any(unix, windows))]
#[test]
fn the_audit_log_leaves_the_ignore_file_that_keeps_it_out_of_git() {
    for made_before in [false, true] {
        let vault = temp_vault("ignored");
        if made_before {
            fs::create_dir(vault.join(SIDECAR_DIR)).unwrap();
        }
        reserve(&vault, verify_draft(), SHORT).unwrap();
        assert_eq!(
            fs::read_to_string(vault.join(SIDECAR_DIR).join(".gitignore")).unwrap(),
            ::confined_files::SIDECAR_IGNORE_TEXT,
            "folder made before: {made_before}"
        );
        fs::remove_dir_all(&vault).ok();
    }
}

#[test]
fn reserve_fails_loudly_when_the_vault_cannot_hold_the_log() {
    // A file where the sidecar goes must fail the reservation, so nothing is sent.
    let vault = temp_vault("blocked");
    fs::write(vault.join(SIDECAR_DIR), b"not a directory").unwrap();
    assert!(reserve(&vault, verify_draft(), SHORT).is_err());
    fs::remove_dir_all(&vault).ok();
}

#[cfg(not(any(unix, windows)))]
#[test]
fn unsupported_native_platforms_fail_before_creating_or_sending_anything() {
    let vault = temp_vault("unsupported-platform");
    let result = reserve(&vault, verify_draft(), SHORT);

    assert!(result.is_err());
    assert!(
        !vault.join(SIDECAR_DIR).exists(),
        "an unverified platform must not create the audit path"
    );
    fs::remove_dir_all(&vault).ok();
}

fn ok_outcome() -> AuditOutcome {
    AuditOutcome {
        outcome: AuditEnd::Ok,
        http_status: Some(200),
        response_chars: 42,
        duration_ms: 640,
    }
}

/// One entry of every shape a sender writes, so each optional field is met.
fn one_of_each() -> Vec<AuditDraft> {
    let mut agent = verify_draft();
    agent.model = Some("a \"quoted\" 모델\n".into());
    agent.question = Some("ends with a brace }".into());
    agent.tools = Some(vec![AuditToolRef {
        name: "get_concept".into(),
        target: "capabilities/payment".into(),
    }]);
    agent.tool_replies = vec![AuditToolReply {
        tool: "get_concept".into(),
        chars: 7,
        sha256: sha256_hex("reply"),
    }];
    let mut toolless = verify_draft();
    toolless.tools = Some(Vec::new());
    let mut build = verify_draft();
    build.embed = Some(AuditEmbedRun {
        run: "1".into(),
        phase: "close".into(),
        files_planned: 1,
        passages_planned: 2,
        chars_planned: 10,
        passages_sent: 2,
        chars_sent: 10,
        ended: Some("complete".into()),
    });
    let mut download = verify_draft();
    download.download = Some(AuditDownload {
        run: "2".into(),
        phase: "close".into(),
        source: "hugging-face".into(),
        revision: Some("main".into()),
        bytes: Some(u64::MAX),
        ended: Some("complete".into()),
        hosts: vec!["huggingface.co".into()],
    });
    vec![verify_draft(), agent, toolless, build, download]
}

#[cfg(any(unix, windows))]
#[test]
fn two_requests_in_flight_both_get_their_end_in_either_order() {
    let vault = temp_vault("in-flight");
    let first = reserve(&vault, verify_draft(), SHORT).unwrap();
    let mut agent = verify_draft();
    agent.purpose = AuditPurpose::Agent;
    let second = reserve(&vault, agent, SHORT).unwrap();
    assert_ne!(first.id, second.id);
    let denied = AuditOutcome {
        outcome: AuditEnd::Denied,
        ..ok_outcome()
    };
    record_end(second, &denied, END_WAIT).unwrap();
    record_end(first, &ok_outcome(), END_WAIT).unwrap();
    let requests = requests_in(&fs::read_to_string(audit_log_path(&vault)).unwrap());
    let ended: Vec<_> = requests
        .iter()
        .map(|request| (&request["purpose"], &request["outcome"]))
        .collect();
    let text = |text: &str| Value::from(text);
    assert_eq!(
        ended,
        [
            (&text("verify"), &text("ok")),
            (&text("agent"), &text("denied"))
        ]
    );
}

/// R-PERS-2, and what a build up to 2.17.13 needs to pass over an end.
#[cfg(any(unix, windows))]
#[test]
fn every_entry_is_ended_by_a_line_of_its_own_and_nothing_written_before_it_changes() {
    let vault = temp_vault("adds-only");
    let log = || fs::read_to_string(audit_log_path(&vault)).unwrap_or_default();
    let mut before = String::new();
    let mut added = |lines: usize| {
        let after = log();
        let rest = after.strip_prefix(&before).expect("only added to");
        assert!(rest.ends_with('\n'));
        assert_eq!(rest.lines().count(), lines, "{rest}");
        let line: Value = serde_json::from_str(rest.trim()).unwrap();
        before = after;
        line
    };
    for draft in one_of_each() {
        let whole = serde_json::to_value(&draft).unwrap();
        let reservation = reserve(&vault, draft, SHORT).unwrap();
        let mut start = added(1);
        let id = start.as_object_mut().unwrap().remove("id").unwrap();
        assert_eq!(start, whole);

        record_end(reservation, &ok_outcome(), END_WAIT).unwrap();
        let mut end = added(1);
        let at = end.as_object_mut().unwrap().remove("at").unwrap();
        assert!(at.is_string());
        assert_eq!(
            end,
            serde_json::json!({ "v": 1, "closes": id, "host": "api.anthropic.com", "outcome": "ok", "httpStatus": 200, "responseChars": 42, "durationMs": 640 })
        );
    }
}

/// A crash can leave a line cut for good.
#[cfg(any(unix, windows))]
#[test]
fn a_line_after_one_left_cut_starts_its_own() {
    let vault = temp_vault("after-a-cut");
    let path = audit_log_path(&vault);
    let cut = || {
        let log = fs::OpenOptions::new().write(true).open(&path).unwrap();
        log.set_len(log.metadata().unwrap().len() - 2).unwrap();
    };
    let on_its_way = reserve(&vault, verify_draft(), SHORT).unwrap();
    reserve(&vault, verify_draft(), SHORT).unwrap();
    cut();
    record_end(on_its_way, &ok_outcome(), END_WAIT).unwrap();
    cut();
    reserve(&vault, verify_draft(), SHORT).unwrap();
    let log = fs::read_to_string(&path).unwrap();
    let reads: Vec<_> = log
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).is_ok())
        .collect();
    assert_eq!(reads, [true, false, false, true], "{log}");
}

#[test]
fn a_line_the_disk_has_no_room_for_leaves_the_log_as_it_was() {
    let vault = temp_vault("no-room");
    let path = vault.join("log");
    fs::write(&path, "whole\n").unwrap();
    // As the log is opened: Windows shortens no file opened only to append.
    let mut file = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(&path)
        .unwrap();
    file.seek(SeekFrom::End(0)).unwrap();
    let error = add_or_leave(&mut file, |file| {
        file.write_all(b"half a li")?;
        Err(std::io::Error::other("no room"))
    })
    .unwrap_err();
    assert_eq!(error.to_string(), "no room");
    assert_eq!(fs::read_to_string(&path).unwrap(), "whole\n");
}

/// The lines of the shared fixture this module writes: a request's own, and its end.
fn fixture_request(purpose: &str, outcome: &str) -> [Value; 2] {
    let lines: Vec<Value> = include_str!("../../../tests/fixtures/llm-audit-log.sample.jsonl")
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let start = |line: &&Value| line["purpose"] == purpose && line.get("id").is_some();
    let start = lines.iter().find(start).expect("a start");
    let end = |line: &&Value| line["closes"] == start["id"] && line["outcome"] == outcome;
    [
        start.clone(),
        lines.iter().find(end).expect("an end").clone(),
    ]
}

/// What `log` holds, against the fixture's lines for the same request but for its id and its times.
pub(crate) fn assert_is_the_fixture_request(log: &str, purpose: &str, outcome: &str) {
    let mut written: Vec<Value> = log
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let mut expected = fixture_request(purpose, outcome);
    assert_eq!(written.len(), 2, "{log}");
    assert_eq!(written[0]["id"], written[1]["closes"]);
    for line in written.iter_mut().chain(&mut expected) {
        for volatile in ["at", "id", "closes", "durationMs"] {
            if let Some(value) = line.get_mut(volatile) {
                *value = Value::Null;
            }
        }
    }
    assert_eq!(written, expected);
}

/// Writer and reader (`vault-records/src/sent.rs`) share this fixture; update the reader's test with it.
#[cfg(any(unix, windows))]
#[test]
fn writer_matches_the_shared_reader_fixture() {
    let vault = temp_vault("fixture");
    let reservation = reserve(&vault, verify_draft(), SHORT).unwrap();
    let denied = AuditOutcome {
        outcome: AuditEnd::Denied,
        http_status: Some(401),
        ..ok_outcome()
    };
    record_end(reservation, &denied, END_WAIT).unwrap();
    let log = fs::read_to_string(audit_log_path(&vault)).unwrap();
    assert_is_the_fixture_request(&log, "verify", "denied");
}
