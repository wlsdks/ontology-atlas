//! A job taught and used the way the page does it: every ask through the catalogue, and what is
//! kept through the command and its Undo.

use std::sync::LazyLock;

use act_door::{Catalogue, CatalogueBuilder, Dispatched, Failure, PageMint};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

use super::register;
use crate::organization::hand::organization_undo_hand_write;
use crate::organization::jobs::organization_keep_job_answer;
use crate::organization::reads::Reads;
use granted_vault::EnforcedScope;
use test_folder::TestFolder;

/// The process has one page mint, so every page here shares it.
static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("no test of this crate installs the app's handler"));

const PATH: &str = "organization/rules/quotes.md";

struct Page {
    catalogue: Catalogue,
    pool: tokio::runtime::Runtime,
    vault: TestFolder,
    _scope: EnforcedScope,
}

impl Page {
    fn new(name: &str) -> Self {
        let vault = TestFolder::canonical(name);
        let granted = vault.to_path_buf();
        let mut catalogue = CatalogueBuilder::default();
        register(&mut catalogue, &Reads);
        Self {
            catalogue: catalogue.build().expect("no name twice"),
            _scope: EnforcedScope::granting(std::slice::from_ref(&granted)),
            pool: tokio::runtime::Builder::new_multi_thread()
                .enable_time()
                .on_thread_start(move || {
                    std::mem::forget(EnforcedScope::granting(std::slice::from_ref(&granted)));
                })
                .build()
                .expect("a pool"),
            vault,
        }
    }

    fn call(&self, name: &str, input: &Value) -> Result<Value, Failure> {
        let answer = match self.catalogue.dispatch(&MINT.caller(), name, input)? {
            Dispatched::Pending(fetch) => self.pool.block_on(fetch.run())?,
            Dispatched::Answered(answer) => answer,
            Dispatched::Acting(_) | Dispatched::Streaming(_) => {
                unreachable!("a job is told once, and changes nothing")
            }
        };
        Ok(serde_json::from_str(&answer.into_string()).expect("JSON"))
    }

    fn ask(&self, name: &str, mut input: Value) -> Result<Value, Value> {
        if name != "organization_job_answer" {
            input["vaultPath"] = json!(*self.vault);
        }
        self.call(name, &input).map_err(|failure| {
            serde_json::to_value(failure.told()).expect("writes")["code"].clone()
        })
    }

    fn keep(&self, job: &Value) -> Result<Value, String> {
        let form = json!({ "job": job, "decidedBy": "Owner", "typedBy": "Kim" });
        let kept = block_on(organization_keep_job_answer(
            self.root(),
            serde_json::from_value(form).expect("a form"),
            "2026-12-24".into(),
        ))?;
        Ok(serde_json::to_value(kept).expect("writes"))
    }

    fn root(&self) -> String {
        self.vault.to_string_lossy().to_string()
    }
}

#[test]
fn a_first_try_reads_only_the_answer_to_its_own_request() {
    let page = Page::new("taught-job");
    assert_eq!(
        page.ask("organization_jobs", json!({})),
        Ok(json!({ "jobs": [], "notRead": [] }))
    );
    let first =
        json!({ "ask": { "kind": "first", "sentence": "Writing quotes. Call 010-1234-5678" } });
    let sent = page.ask("organization_job_request", first.clone()).unwrap();
    assert!(sent["prompt"].as_str().unwrap().contains("010-1234-5678"));
    let again = page.ask("organization_job_request", first).unwrap();
    assert_ne!(sent["run"], again["run"], "two requests never share a mark");

    let mark = |sent: &Value| -> String {
        let run: Value = serde_json::from_str(sent["run"].as_str().unwrap()).unwrap();
        run["mark"].as_str().unwrap().to_string()
    };
    let lines = json!([
        json!({ "id": format!("{}-0", mark(&sent)), "name": "Quotes" }).to_string(),
        json!({ "id": format!("{}-1", mark(&sent)), "case": "500 cards", "text": "Tax: [[Tax]]",
            "blanks": [{ "name": "Tax", "end": "decide", "question": "Is tax in it?" }] })
        .to_string(),
    ]);
    let read = |run: &Value| {
        page.ask(
            "organization_job_answer",
            json!({ "run": run, "lines": lines }),
        )
    };
    let answer = read(&sent["run"]).unwrap();
    assert_eq!(answer["questions"][0]["cases"], json!([1]));
    let other = read(&again["run"]).unwrap();
    assert_eq!(other["refusedLines"][0]["reason"], "not-asked");
    assert_eq!((&other["job"], &other["cases"]), (&Value::Null, &json!([])));
}

#[test]
fn a_job_is_taught_corrected_used_and_undone() {
    let page = Page::new("taught-job-kept");
    let said = |words: &str| json!({ "about": "Tax", "question": "Is tax in it?", "words": words });
    let kept = page
        .keep(&json!({ "kind": "new", "name": "Quotes", "sentence": "Writing quotes.", "answer": said("No.") }))
        .unwrap();
    assert_eq!(
        (&kept["jobPath"], &kept["number"]),
        (&json!(PATH), &json!(2))
    );
    let before = std::fs::read(page.vault.join(PATH)).unwrap();
    let correction = |replaced: &str| {
        page.keep(
            &json!({ "kind": "correction", "jobPath": PATH, "replaces": 2,
            "replacedWords": replaced, "words": "Yes." }),
        )
    };
    let refused = correction("Always.").unwrap_err();
    assert!(refused.contains("organization-job-replaces"), "{refused}");
    let corrected = correction("No.").unwrap();
    let listed = page.ask("organization_jobs", json!({})).unwrap();
    assert_eq!(
        listed["jobs"],
        json!([{ "jobPath": PATH, "name": "Quotes", "lastDay": "2026-12-24", "work": null }])
    );
    let job = page
        .ask("organization_job", json!({ "jobPath": PATH }))
        .unwrap();
    assert_eq!(
        (&job["rules"][0]["words"], &job["rules"][1]["words"]),
        (&json!("Writing quotes."), &json!("Yes."))
    );

    let sentence = |at: usize| job["rules"][at]["isJobSentence"].clone();
    assert_eq!((sentence(0), sentence(1)), (json!(true), json!(false)));

    let job = json!({ "kind": "kept", "jobPath": PATH });
    let asked = |cases: Value| {
        page.ask(
            "organization_job_request",
            json!({ "ask": { "kind": "cases", "job": job, "cases": cases,
                "asked": [{ "about": "Card", "question": "Do you write one?" }] } }),
        )
    };
    let pasted = asked(json!({ "kind": "pasted", "text": "a\nb\n\nc" })).unwrap();
    assert_eq!(
        (&pasted["cases"][0]["text"], &pasted["cases"][1]["text"]),
        (&json!("a\nb"), &json!("c"))
    );
    let redone = asked(
        json!({ "kind": "again", "cases": [{ "number": 7, "text": "a", "note": "shorter" }] }),
    );
    let redone = redone.unwrap();
    assert_eq!(
        redone["cases"],
        json!([{ "number": 7, "text": "a", "note": "shorter" }])
    );
    assert!(
        redone["prompt"]
            .as_str()
            .unwrap()
            .contains(r#""note":"shorter""#)
    );
    assert!(
        redone["prompt"]
            .as_str()
            .unwrap()
            .contains(r#"{"name":"Card","question":"Do you write one?"}"#)
    );

    let undo = |kept: &Value| {
        let receipt = serde_json::from_value(kept["receipt"].clone()).unwrap();
        block_on(organization_undo_hand_write(page.root(), receipt))
    };
    undo(&corrected).unwrap();
    assert_eq!(std::fs::read(page.vault.join(PATH)).unwrap(), before);
    undo(&kept).unwrap();
    assert!(!page.vault.join(PATH).exists());
}

#[test]
fn a_job_with_nothing_to_ask_is_kept_as_its_sentence_and_no_wrong_shape_is_taken() {
    let page = Page::new("taught-job-bare");
    let bare = json!({ "kind": "new", "name": "Minutes", "sentence": "Notes into minutes.", "answer": null });
    assert_eq!(page.keep(&bare).unwrap()["number"], 1);
    assert_eq!(page.keep(&bare).unwrap()["name"], "Minutes 2");
    let gone = json!({ "kind": "kept", "jobPath": "organization/rules/no.md",
        "answer": { "about": "a", "question": null, "words": "b" } });
    assert_eq!(page.keep(&gone), Err("organization-job-no-job".to_string()));
}

#[test]
fn each_ask_that_cannot_be_answered_says_why() {
    let page = Page::new("taught-job-refused");
    std::fs::create_dir_all(page.vault.join("organization/rules")).unwrap();
    std::fs::write(page.vault.join("organization/rules/broken.md"), "x").unwrap();
    let request = |job: Value, text: &str| json!({ "ask": { "kind": "cases", "job": job, "cases": { "kind": "pasted", "text": text } } });
    let new =
        |name: &str, sentence: &str| json!({ "kind": "new", "name": name, "sentence": sentence });
    for (name, input, code) in [
        (
            "organization_job",
            json!({ "jobPath": "organization/rules/no.md" }),
            "job-missing",
        ),
        (
            "organization_job",
            json!({ "jobPath": "organization/rules/broken.md" }),
            "job-unreadable",
        ),
        (
            "organization_job_request",
            json!({ "ask": { "kind": "first", "sentence": " " } }),
            "job-sentence",
        ),
        (
            "organization_job_request",
            request(new(" ", "s"), "a"),
            "job-name",
        ),
        (
            "organization_job_request",
            request(new("n", " "), "a"),
            "job-sentence",
        ),
        (
            "organization_job_request",
            request(new("n", "s"), " \n"),
            "no-cases",
        ),
        (
            "organization_job_answer",
            json!({ "run": "{}", "lines": [] }),
            "job-run-not-known",
        ),
        (
            "organization_job_answer",
            json!({ "run": "{}", "lines": vec![""; 1_001] }),
            "invalid-input",
        ),
        (
            "organization_job_request",
            json!({ "ask": { "kind": "cases", "job": new("n", "s"),
            "cases": { "kind": "again", "cases": vec![json!({ "number": 1, "text": "a" }); 25] } } }),
            "invalid-input",
        ),
    ] {
        assert_eq!(
            page.ask(name, input.clone()),
            Err(json!(code)),
            "{name} {input}"
        );
    }
    let listed = page.ask("organization_jobs", json!({})).unwrap();
    assert_eq!(listed["notRead"][0]["reason"], "unreadable");
    let elsewhere = TestFolder::canonical("taught-job-elsewhere");
    let failure = page
        .call("organization_jobs", &json!({ "vaultPath": *elsewhere }))
        .expect_err("not granted");
    assert_eq!(
        serde_json::to_value(failure.told()).unwrap()["code"],
        "vault-root-not-granted"
    );
    std::fs::remove_dir_all(page.vault.join("organization/rules")).unwrap();
    std::fs::write(page.vault.join("organization/rules"), "a file").unwrap();
    assert_eq!(
        page.ask("organization_jobs", json!({})),
        Err(json!("jobs-unreadable"))
    );
}

#[test]
fn a_copy_is_made_of_the_file_as_it_stands_and_tells_what_it_lacks() {
    let page = Page::new("taught-job-copied");
    let job = json!({ "kind": "new", "name": "Quotes", "sentence": "Writing it.", "answer": null });
    page.keep(&job).unwrap();
    let labels = json!({ "question": "Q", "decidedBy": "D", "day": "On" });
    let ask = |path: &str| {
        page.ask(
            "organization_job_copy",
            json!({ "jobPath": path, "labels": labels }),
        )
    };
    let whole = ask(PATH).unwrap();
    let text = whole["text"].as_str().unwrap();
    assert!(text.starts_with("# Quotes\n\n## 1. Quotes\n\n> Writing it.\n\n- D: "));
    assert_eq!(whole["leftOut"], 0);

    let held = std::fs::read_to_string(page.vault.join(PATH)).unwrap();
    std::fs::write(
        page.vault.join(PATH),
        format!("{held}\n## 2. Tax\n\nhalf\n"),
    )
    .unwrap();
    let partly = ask(PATH).unwrap();
    assert_eq!(
        (&partly["text"], &partly["leftOut"]),
        (&whole["text"], &json!(1))
    );

    assert_eq!(ask("organization/rules/gone.md"), Err(json!("job-missing")));
}

#[test]
fn another_name_is_answered_as_a_whole_file_and_writes_nothing() {
    let page = Page::new("taught-job-renamed");
    let keep = |name: &str| {
        let job = json!({ "kind": "new", "name": name, "sentence": "Writing it.", "answer": null });
        page.keep(&job).unwrap();
    };
    keep("Quotes");
    keep("Refunds");
    let ask = |path: &str, name: &str| {
        page.ask(
            "organization_job_renamed",
            json!({ "jobPath": path, "name": name }),
        )
    };
    let on_disk = || std::fs::read_to_string(page.vault.join(PATH)).unwrap();
    let before = on_disk();
    let renamed = ask(PATH, " Group\norders ").unwrap();
    assert_eq!(renamed["name"], "Group orders");
    assert_eq!(renamed["before"], json!(before));
    assert_eq!(
        renamed["after"],
        json!(
            before
                .replace("title: \"Quotes\"", "title: \"Group orders\"")
                .replace("\n# Quotes\n", "\n# Group orders\n")
        )
    );
    assert_eq!(on_disk(), before, "an ask writes nothing");

    assert_eq!(ask(PATH, " "), Err(json!("job-name")));
    assert_eq!(ask(PATH, "[[Tax]]"), Err(json!("job-name")));
    assert_eq!(ask(PATH, "refunds"), Err(json!("job-name-taken")));
    assert_eq!(
        ask("organization/rules/gone.md", "Any"),
        Err(json!("job-missing"))
    );
    let indented = before
        .replace("\ntype:", "\n  type:")
        .replace("\ntitle:", "\n  title:");
    std::fs::write(page.vault.join(PATH), indented).unwrap();
    assert_eq!(ask(PATH, "Any"), Err(json!("job-title-shape")));
    std::fs::write(page.vault.join(PATH), "no job").unwrap();
    assert_eq!(ask(PATH, "Any"), Err(json!("job-unreadable")));
}

#[test]
fn a_job_is_tied_to_a_work_of_the_folder_by_its_own_file_and_nothing_is_written() {
    let page = Page::new("taught-job-linked");
    let work = "organization/work/bean-order";
    std::fs::create_dir_all(page.vault.join("organization/work")).unwrap();
    let text = "---\ntype: work\ntitle: Bean order\nsummary: S.\nclaims: []\n---\n";
    std::fs::write(page.vault.join(format!("{work}.md")), text).unwrap();
    let named = json!({ "path": work, "title": "Bean order" });
    let job = |name: &str, work: &Value| json!({ "kind": "new", "name": name, "sentence": "It.", "answer": null, "work": work });
    page.keep(&job("Quotes", &Value::Null)).unwrap();
    page.keep(&job("Orders", &json!(work))).unwrap();
    let works = || {
        let list = page.ask("organization_jobs", json!({})).unwrap();
        let jobs = list["jobs"].as_array().unwrap().clone();
        jobs.iter()
            .map(|job| job["work"].clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(works(), [named.clone(), Value::Null], "by file name");

    let ask = |path: &str, work: &Value| {
        page.ask(
            "organization_job_linked",
            json!({ "jobPath": path, "work": work }),
        )
    };
    let before = std::fs::read_to_string(page.vault.join(PATH)).unwrap();
    let linked = ask(PATH, &json!(work)).unwrap();
    assert_eq!(linked["before"], json!(before));
    assert_eq!(
        std::fs::read_to_string(page.vault.join(PATH)).unwrap(),
        before,
        "an ask writes nothing"
    );
    std::fs::write(page.vault.join(PATH), linked["after"].as_str().unwrap()).unwrap();
    assert_eq!(works(), [named.clone(), named]);
    assert_eq!(ask(PATH, &Value::Null).unwrap()["after"], json!(before));

    for path in [
        "organization/work/gone",
        "organization/roles/lead",
        "../../etc",
        "",
    ] {
        assert_eq!(
            ask(PATH, &json!(path)),
            Err(json!("job-work-missing")),
            "{path}"
        );
    }
    assert_eq!(
        ask("organization/rules/gone.md", &json!(work)),
        Err(json!("job-missing"))
    );
    std::fs::remove_file(page.vault.join(format!("{work}.md"))).unwrap();
    assert_eq!(
        works(),
        [Value::Null, Value::Null],
        "a document that is gone names no work"
    );
}
