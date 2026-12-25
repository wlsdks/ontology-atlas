use std::path::Path;

use atlas_contract::{Budget, Fetches, Halt};
use serde_json::json;

use super::super::asked_page_tests::{Page, with_record};
use super::*;
use crate::llm_audit::{
    AuditDraft, AuditEnd, AuditOutcome, AuditPurpose, AuditReservation, AuditScope, START_WAIT,
    audit_log_path, record_end, reserve,
};
use crate::test_folder::TestFolder;
use crate::vault::grants::EnforcedScope;
use crate::vault::reads::Reads;

const LOG: &str = "vault_sent_log";
const FILE: &str = "llm-audit.jsonl";
const FIXTURE: &str = include_str!("../../../../tests/fixtures/llm-audit-log.sample.jsonl");

fn asked(vault: &Path) -> Result<vault_records::sent::SentLog, Halt<SentLogFailure>> {
    let input = serde_json::from_value(json!({ "vaultPath": vault })).unwrap();
    Fetches::<VaultSentLog>::fetch(
        &Reads::alone(),
        input,
        &Budget::of(std::time::Duration::ZERO),
    )
}

#[test]
fn a_vault_that_sent_nothing_says_so_and_one_with_a_log_tells_its_requests() {
    let vault = TestFolder::canonical("sent-log");
    let page = Page::granting(&vault);
    assert_eq!(
        page.answer_of(LOG, &vault).unwrap(),
        json!({ "rows": [], "total": 0, "newer": 0, "damaged": 0 })
    );
    with_record(&vault, FILE, FIXTURE);
    let told = page.answer_of(LOG, &vault).unwrap();
    assert_eq!(told["total"], 11);
    assert_eq!(told["rows"].as_array().map(Vec::len), Some(5));
}

/// T22: the lines of a newer Atlas are counted, and stay as they are.
#[test]
fn a_newer_sent_log_is_kept_as_it_is() {
    let vault = TestFolder::canonical("sent-log-newer");
    let log = format!("{FIXTURE}{{\"v\":2,\"when\":\"2027\"}}\nbroken\n");
    with_record(&vault, FILE, &log);
    let told = Page::granting(&vault).answer_of(LOG, &vault).unwrap();
    assert_eq!(
        (&told["total"], &told["newer"], &told["damaged"]),
        (&json!(11), &json!(1), &json!(1)),
        "[T22] a line of a newer format is counted, never left out in silence"
    );
    assert_eq!(
        std::fs::read_to_string(vault.join(".ontology-atlas").join(FILE)).unwrap(),
        log
    );
}

#[test]
fn a_log_that_cannot_be_read_is_a_failure_and_never_an_empty_one() {
    let base = TestFolder::canonical("sent-log-failures");
    let vault = base.join("vault");
    std::fs::create_dir(&vault).unwrap();
    let page = Page::granting(&vault);
    assert_eq!(
        page.failure_of(LOG, &base)["code"],
        "vault-root-not-granted"
    );
    std::fs::create_dir_all(vault.join(".ontology-atlas").join(FILE)).unwrap();
    assert_eq!(
        page.failure_of(LOG, &vault),
        json!({ "code": "sent-log-unreadable", "class": "outside", "retry": { "kind": "ask" } })
    );
    std::fs::remove_dir_all(&vault).unwrap();
    assert_eq!(page.failure_of(LOG, &vault)["code"], "vault-missing");
}

#[test]
fn a_log_not_read_in_time_is_late_and_gives_no_count() {
    let vault = TestFolder::canonical("sent-log-late");
    with_record(&vault, FILE, FIXTURE);
    let _scope = EnforcedScope::granting(std::slice::from_ref(&*vault));
    assert_eq!(asked(&vault), Err(Halt::Late));
}

fn question() -> AuditDraft {
    AuditDraft {
        v: 1,
        at: "2026-12-24T07:00:00.000Z".into(),
        provider: "local".into(),
        host: "127.0.0.1:11434".into(),
        model: None,
        purpose: AuditPurpose::Agent,
        question: None,
        scope: AuditScope {
            nodes: Vec::new(),
            prompt_chars: 3,
            vault_chars: 2,
        },
        tools: None,
        tool_replies: Vec::new(),
        payload_sha256: String::new(),
        embed: None,
        download: None,
    }
}

fn answered() -> AuditOutcome {
    AuditOutcome {
        outcome: AuditEnd::Ok,
        http_status: Some(200),
        response_chars: 1,
        duration_ms: 1,
    }
}

fn send(vault: &Path) -> AuditReservation {
    reserve(vault, question(), START_WAIT).unwrap()
}

#[test]
fn requests_on_their_way_are_in_the_list_and_their_ends_take_no_row() {
    let vault = TestFolder::canonical("sent-log-on-its-way");
    let page = Page::granting(&vault);
    let told = || {
        let told = page.answer_of(LOG, &vault).unwrap();
        let ended = |row: &serde_json::Value| row["ended"].as_str().unwrap().to_string();
        let rows: Vec<_> = told["rows"].as_array().unwrap().iter().map(ended).collect();
        (told["total"].clone(), told["damaged"].clone(), rows)
    };
    let (first, second) = (send(&vault), send(&vault));
    let on_their_way = vec!["unknown".to_string(); 2];
    assert_eq!(told(), (json!(2), json!(0), on_their_way));
    record_end(second, &answered(), START_WAIT).unwrap();
    let one_ended = vec!["unknown".to_string(), "ok".to_string()];
    assert_eq!(told(), (json!(2), json!(0), one_ended));
    record_end(first, &answered(), START_WAIT).unwrap();
    assert_eq!(told(), (json!(2), json!(0), vec!["ok".to_string(); 2]));
}

/// A checkout of another branch, or a person, can take the log away while a request is under way.
#[test]
fn a_request_whose_log_was_taken_away_is_never_nothing_sent() {
    let vault = TestFolder::canonical("sent-log-gone");
    let page = Page::granting(&vault);
    let on_its_way = send(&vault);
    std::fs::remove_file(audit_log_path(&vault)).unwrap();
    record_end(on_its_way, &answered(), START_WAIT).unwrap();
    let told = page.answer_of(LOG, &vault).unwrap();
    assert_eq!((&told["total"], &told["damaged"]), (&json!(1), &json!(0)));
    assert_eq!(told["rows"][0]["to"], "127.0.0.1:11434");
}

#[test]
fn a_log_met_half_written_is_read_once_more_and_no_oftener() {
    for (first, reads) in [(LastLine::Whole, 1), (LastLine::Cut, 2)] {
        let mut asked = 0;
        let told = settled(|| {
            asked += 1;
            Ok(Some(Pass::ToTheEnd((SentLog::default(), first))))
        });
        assert!(told.is_ok());
        assert_eq!(asked, reads, "{first:?}");
    }
}
