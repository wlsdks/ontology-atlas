//! Acts asked and pressed as the page does it. Only tests link it, by a dev-dependency or behind a
//! `test-hooks`.

#![expect(
    clippy::panic,
    clippy::unwrap_used,
    reason = "a test ends where what it asked for does not come"
)]

use act_door::{Caller, Catalogue, CatalogueBuilder, Dispatched, OnStep};
use serde_json::{Value, json};
use tokio::runtime::{Builder, Runtime};
use tokio::task::JoinHandle;

/// The answer, or the code of the refusal.
pub type Told = Result<Value, &'static str>;

pub struct Acts {
    catalogue: Catalogue,
    pub pool: Runtime,
    /// The process has one mint of callers, and whoever asks here holds it.
    page: fn() -> Caller,
}

impl Acts {
    pub fn of(catalogue: CatalogueBuilder, mut pool: Builder, page: fn() -> Caller) -> Self {
        Self {
            catalogue: catalogue.build().unwrap(),
            pool: pool.enable_time().build().unwrap(),
            page,
        }
    }

    pub fn ask(&self, name: &str, asked: &Value) -> Dispatched {
        self.catalogue
            .dispatch(&(self.page)(), name, asked)
            .unwrap()
    }

    pub fn offer(&self, name: &str, input: &Value) -> Told {
        let asked = self.ask(name, &json!({ "ask": "offer", "input": input }));
        let Dispatched::Pending(offer) = asked else {
            panic!("an offer is read off the thread that asks")
        };
        let answer = self.pool.block_on(offer.run());
        let answer = answer.map_err(|failure| failure.code())?;
        Ok(serde_json::from_str(&answer.into_string()).unwrap())
    }

    pub fn press_telling(&self, offer: &Value, on_step: OnStep) -> JoinHandle<Told> {
        let asked = json!({ "ask": "press", "id": offer["id"] });
        let Dispatched::Acting(press) = self.ask(offer["act"].as_str().unwrap(), &asked) else {
            panic!("a press waits for its transport")
        };
        let press = press.telling(on_step);
        self.pool.spawn(async move {
            let answer = press.run().await.map_err(|failure| failure.code())?;
            Ok(serde_json::from_str(&answer.into_string()).unwrap())
        })
    }

    pub fn pressed(&self, offer: &Value) -> Told {
        let press = self.press_telling(offer, Box::new(|_| {}));
        self.pool.block_on(press).unwrap()
    }
}
