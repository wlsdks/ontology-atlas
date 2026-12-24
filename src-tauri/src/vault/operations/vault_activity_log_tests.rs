use std::path::Path;

use act_door::{Catalogue, CatalogueBuilder, Dispatched, Failure};
use atlas_contract::{Budget, Fetches, Halt};
use serde_json::{Value, json};
use tokio::runtime::{Builder, Runtime};

use super::register;
use super::vault_activity_log::{ActivityLogFailure, VaultActivityLog};
use crate::test_folder::TestFolder;
use crate::transports::page::tests::MINT;
use crate::vault::grants::EnforcedScope;
use crate::vault::reads::Reads;

/// The catalogue over a pool whose threads hold the grants `scope` sets.
struct Page {
    catalogue: Catalogue,
    pool: Runtime,
}

impl Page {
    fn with(scope: impl Fn() -> EnforcedScope + Send + Sync + 'static) -> Self {
        let mut catalogue = CatalogueBuilder::default();
        register(&mut catalogue, &Reads);
        Self {
            catalogue: catalogue.build().expect("no name twice"),
            pool: Builder::new_multi_thread()
                .enable_time()
                .on_thread_start(move || std::mem::forget(scope()))
                .build()
                .expect("a pool"),
        }
    }

    fn granting(vault: &Path) -> Self {
        let vault = vault.to_path_buf();
        Self::with(move || EnforcedScope::granting(std::slice::from_ref(&vault)))
    }

    fn log_of(&self, vault: &Path) -> Result<Value, Failure> {
        let input = json!({ "vaultPath": vault });
        let asked = self
            .catalogue
            .dispatch(&MINT.caller(), "vault_activity_log", &input)?;
        let Dispatched::Pending(fetch) = asked else {
            panic!("the log is read on the thread that asks");
        };
        let answer = self.pool.block_on(fetch.run())?;
        Ok(serde_json::from_str(&answer.into_string()).expect("JSON"))
    }

    fn told(&self, vault: &Path) -> Value {
        let failure = self.log_of(vault).expect_err("a failure");
        serde_json::to_value(failure.told()).expect("writes")
    }
}

fn with_log(vault: &Path, log: &str) {
    let folder = vault.join(".ontology-atlas");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("activity.jsonl"), log).unwrap();
}

const OWN: &str = r#"{"v":1,"at":"2026-12-24T07:00:00.000Z","tool":"add_concept","target":"domains/shop","summary":"add shop","agent":"claude-code","why":null}"#;

#[test]
fn a_vault_no_agent_wrote_in_has_no_log_and_one_with_a_log_tells_it() {
    let vault = TestFolder::canonical("activity-log");
    let page = Page::granting(&vault);
    assert_eq!(page.log_of(&vault).unwrap(), json!({ "kind": "absent" }));
    with_log(&vault, "");
    assert_eq!(
        page.log_of(&vault).unwrap(),
        json!({ "kind": "read", "entries": [], "newer": 0, "damaged": 0 })
    );
    with_log(&vault, &format!("{OWN}\n").repeat(60));
    let told = page.log_of(&vault).unwrap();
    assert_eq!(told["entries"].as_array().map(Vec::len), Some(50));
    assert_eq!(told["entries"][0]["summary"], "add shop");
}

/// T22: the lines of a newer Atlas are counted, and stay as they are.
#[test]
fn a_newer_activity_log_is_kept_as_it_is() {
    let vault = TestFolder::canonical("activity-log-newer");
    let log = format!("{OWN}\n{{\"v\":2,\"when\":\"2027\"}}\nbroken\n");
    with_log(&vault, &log);
    let told = Page::granting(&vault).log_of(&vault).unwrap();
    assert_eq!(told["entries"].as_array().map(Vec::len), Some(1));
    assert_eq!(
        (&told["newer"], &told["damaged"]),
        (&json!(1), &json!(1)),
        "[T22] a line of a newer format is counted, never left out in silence"
    );
    assert_eq!(
        std::fs::read_to_string(vault.join(".ontology-atlas/activity.jsonl")).unwrap(),
        log
    );
}

#[test]
fn each_failure_says_who_can_act_and_whether_to_ask_again() {
    let base = TestFolder::canonical("activity-log-failures");
    let vault = base.join("vault");
    std::fs::create_dir(&vault).unwrap();

    let starting = Page::with(EnforcedScope::before_the_records_are_read);
    assert_eq!(
        starting.told(&vault),
        json!({ "code": "starting", "class": "not-now", "retry": { "kind": "after", "afterMs": 250 } }),
        "[R-LIFE-7] answer starting: do not hold the ask"
    );

    let page = Page::granting(&vault);
    assert_eq!(
        page.told(&base),
        json!({ "code": "vault-root-not-granted", "class": "not-allowed", "retry": { "kind": "never" } })
    );
    // A folder where the log belongs, on every system.
    std::fs::create_dir_all(vault.join(".ontology-atlas/activity.jsonl")).unwrap();
    assert_eq!(
        page.told(&vault),
        json!({ "code": "activity-log-unreadable", "class": "outside", "retry": { "kind": "ask" } })
    );
    std::fs::remove_dir_all(&vault).unwrap();
    assert_eq!(
        page.told(&vault),
        json!({ "code": "vault-missing", "class": "outside", "retry": { "kind": "ask" } })
    );
}

#[test]
fn a_log_not_read_in_time_is_late_and_gives_no_count() {
    let vault = TestFolder::canonical("activity-log-late");
    with_log(&vault, &format!("{OWN}\n"));
    let _scope = EnforcedScope::granting(std::slice::from_ref(&*vault));
    let input = serde_json::from_value(json!({ "vaultPath": vault.to_path_buf() })).unwrap();
    let read: Result<_, Halt<ActivityLogFailure>> =
        Fetches::<VaultActivityLog>::fetch(&Reads, input, &Budget::of(std::time::Duration::ZERO));
    assert_eq!(read, Err(Halt::Late));
}
