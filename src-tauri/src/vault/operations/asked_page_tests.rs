use std::path::Path;

use act_door::{Catalogue, CatalogueBuilder, Dispatched, Failure};
use serde_json::{Value, json};
use tokio::runtime::{Builder, Runtime};

use super::register;
use crate::transports::page::tests::MINT;
use crate::vault::grants::EnforcedScope;
use crate::vault::reads::Reads;

/// The catalogue over a pool whose threads hold the grants `scope` sets.
pub(crate) struct Page {
    catalogue: Catalogue,
    pool: Runtime,
}

impl Page {
    pub(super) fn with(scope: impl Fn() -> EnforcedScope + Send + Sync + 'static) -> Self {
        Self::over(|catalogue| register(catalogue, &Reads::alone()), scope)
    }

    fn over(
        register: impl FnOnce(&mut CatalogueBuilder),
        scope: impl Fn() -> EnforcedScope + Send + Sync + 'static,
    ) -> Self {
        let mut catalogue = CatalogueBuilder::default();
        register(&mut catalogue);
        Self {
            catalogue: catalogue.build().expect("no name twice"),
            pool: Builder::new_multi_thread()
                .enable_time()
                .on_thread_start(move || std::mem::forget(scope()))
                .build()
                .expect("a pool"),
        }
    }

    pub(super) fn granting(vault: &Path) -> Self {
        Self::granting_to(|catalogue| register(catalogue, &Reads::alone()), vault)
    }

    pub(crate) fn granting_to(register: impl FnOnce(&mut CatalogueBuilder), vault: &Path) -> Self {
        let vault = vault.to_path_buf();
        Self::over(register, move || {
            EnforcedScope::granting(std::slice::from_ref(&vault))
        })
    }

    pub(super) fn answer_of(&self, fetch: &str, vault: &Path) -> Result<Value, Failure> {
        self.reply_to(fetch, &json!({ "vaultPath": vault }))
    }

    pub(crate) fn reply_to(&self, fetch: &str, input: &Value) -> Result<Value, Failure> {
        let asked = self.catalogue.dispatch(&MINT.caller(), fetch, input)?;
        let Dispatched::Pending(fetch) = asked else {
            panic!("the vault is read on the thread that asks");
        };
        let answer = self.pool.block_on(fetch.run())?;
        Ok(serde_json::from_str(&answer.into_string()).expect("JSON"))
    }

    pub(super) fn failure_of(&self, fetch: &str, vault: &Path) -> Value {
        let failure = self.answer_of(fetch, vault).expect_err("a failure");
        serde_json::to_value(failure.told()).expect("writes")
    }
}

pub(super) fn with_record(vault: &Path, name: &str, text: &str) {
    let folder = vault.join(".ontology-atlas");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join(name), text).unwrap();
}
