//! Acts asked and pressed as the page does it.

use act_door::{Catalogue, CatalogueBuilder, Dispatched, OnStep};
use serde_json::{Value, json};
use tokio::runtime::{Builder, Runtime};
use tokio::task::JoinHandle;

use crate::transports::page::tests::MINT;

/// The answer, or the code of the refusal.
pub(crate) type Told = Result<Value, &'static str>;

pub(crate) struct Acts {
    catalogue: Catalogue,
    pub(crate) pool: Runtime,
}

impl Acts {
    pub(crate) fn of(catalogue: CatalogueBuilder, mut pool: Builder) -> Self {
        Self {
            catalogue: catalogue.build().unwrap(),
            pool: pool.enable_time().build().unwrap(),
        }
    }

    pub(crate) fn ask(&self, name: &str, asked: &Value) -> Dispatched {
        self.catalogue
            .dispatch(&MINT.caller(), name, asked)
            .unwrap()
    }

    pub(crate) fn offer(&self, name: &str, input: &Value) -> Told {
        let asked = self.ask(name, &json!({ "ask": "offer", "input": input }));
        let Dispatched::Pending(offer) = asked else {
            panic!("an offer is read off the thread that asks")
        };
        let answer = self.pool.block_on(offer.run());
        let answer = answer.map_err(|failure| failure.code())?;
        Ok(serde_json::from_str(&answer.into_string()).unwrap())
    }

    pub(crate) fn press_telling(&self, offer: &Value, on_step: OnStep) -> JoinHandle<Told> {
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

    pub(crate) fn pressed(&self, offer: &Value) -> Told {
        let press = self.press_telling(offer, Box::new(|_| {}));
        self.pool.block_on(press).unwrap()
    }
}
