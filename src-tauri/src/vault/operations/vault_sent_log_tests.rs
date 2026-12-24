use std::path::Path;

use atlas_contract::{Budget, Fetches, Halt};
use serde_json::json;

use super::super::asked_page_tests::{Page, with_record};
use super::*;
use crate::llm_audit::{AuditDraft, AuditOutcome, AuditScope, finalize, finalize_with, reserve};
use crate::test_folder::TestFolder;
use crate::vault::grants::EnforcedScope;
use crate::vault::reads::Reads;

const LOG: &str = "vault_sent_log";
const FILE: &str = "llm-audit.jsonl";
const FIXTURE: &str = include_str!("../../../../tests/fixtures/llm-audit-log.sample.jsonl");

fn asked(vault: &Path) -> Result<vault_records::sent::SentLog, Halt<SentLogFailure>> {
    let input = serde_json::from_value(json!({ "vaultPath": vault })).unwrap();
    Fetches::<VaultSentLog>::fetch(&Reads, input, &Budget::of(std::time::Duration::ZERO))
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
    assert_eq!(told["total"], 8);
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
        (&json!(8), &json!(1), &json!(1)),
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
        purpose: "agent".into(),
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
        outcome: "ok".into(),
        http_status: Some(200),
        response_chars: 1,
        duration_ms: 1,
    }
}

/// The app holds the log locked and open from before the send until the answer, and the list is read
/// all the while.
#[test]
fn a_request_on_its_way_is_in_the_list_and_its_end_takes_no_second_row() {
    let vault = TestFolder::canonical("sent-log-on-its-way");
    let page = Page::granting(&vault);
    let on_its_way = reserve(&vault, question()).unwrap();
    let ended =
        |told: &serde_json::Value| (told["total"].clone(), told["rows"][0]["ended"].clone());
    let told = page.answer_of(LOG, &vault).unwrap();
    assert_eq!(ended(&told), (json!(1), json!("unknown")));

    finalize(on_its_way, &answered()).unwrap();
    let told = page.answer_of(LOG, &vault).unwrap();
    assert_eq!(ended(&told), (json!(1), json!("ok")));
}

/// The outcome is written into a line already on disk. Between the cut and the rest of the line a
/// request that left is told as a line that does not read, and as a request again once a full disk has
/// refused the rest: never as nothing.
#[test]
fn a_request_whose_line_is_cut_is_never_missing_without_a_word() {
    for before in [0, 1] {
        let vault = TestFolder::canonical("sent-log-cut");
        let page = Page::granting(&vault);
        for _ in 0..before {
            finalize(reserve(&vault, question()).unwrap(), &answered()).unwrap();
        }
        let counts = || {
            let told = page.answer_of(LOG, &vault).unwrap();
            (told["total"].clone(), told["damaged"].clone())
        };
        let mut in_the_gap = None;
        let on_its_way = reserve(&vault, question()).unwrap();
        finalize_with(on_its_way, &answered(), |_, _| {
            in_the_gap = Some(counts());
            Err(std::io::ErrorKind::StorageFull.into())
        })
        .unwrap_err();
        let cut = (json!(before), json!(1));
        assert_eq!(in_the_gap, Some(cut), "after {before} requests");
        assert_eq!(counts(), (json!(before + 1), json!(0)));

        finalize(reserve(&vault, question()).unwrap(), &answered()).unwrap();
        assert_eq!(counts(), (json!(before + 2), json!(0)));
    }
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
