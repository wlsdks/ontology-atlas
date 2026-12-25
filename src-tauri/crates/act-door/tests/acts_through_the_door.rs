//! The act door, met as a transport and an act's author meet it: only what the crate exports.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests read the log, plant what a crash leaves and start a second Atlas"
)]
#![expect(
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

mod door {
    pub mod acts {
        use crate::world::World;

        act_door::operations! {
            pub register for World;
            act probe_act::ProbeAct;
            act probe_alone::ProbeAlone;
        }

        pub fn page_types() -> atlas_contract::page_types::PageTypes {
            with_listed(atlas_contract::page_types::PageTypes::new(
                "ProbeOperations",
            ))
        }
    }
    mod changes;
    mod claims;
    mod full_disk;
    mod log;
    mod proof;
    mod quit;
    mod registration;
    pub mod world;
}
use door::{acts, world};

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use act_door::{Catalogue, CatalogueBuilder, Dispatched, Door, Failure, OnStep, PageMint, Turns};
use serde_json::{Value, json};
use tokio::runtime::{Builder, Runtime};
use tokio::task::JoinHandle;

use world::World;

static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("only these tests take the mint"));

static RUNTIME: LazyLock<Runtime> = LazyLock::new(|| {
    Builder::new_multi_thread()
        .enable_time()
        .build()
        .expect("a runtime")
});

type Told = Result<Value, &'static str>;

/// One start of Atlas over the data in one folder.
struct Atlas {
    catalogue: Catalogue,
    door: Door,
    turns: Turns,
    world: World,
    data: PathBuf,
}

impl Atlas {
    fn over(data: &Path) -> Self {
        Self::with_turns(data, Turns::shared_with_nobody())
    }

    fn with_turns(data: &Path, turns: Turns) -> Self {
        let door = Door::with_log_in(data.join("app"), turns.clone());
        let world = World::new(data.to_path_buf(), door.clone());
        let mut catalogue = CatalogueBuilder::with_door(door.clone());
        acts::register(&mut catalogue, &world);
        Self {
            catalogue: catalogue.build().expect("both probes are fit"),
            door,
            turns,
            world,
            data: data.to_path_buf(),
        }
    }

    fn ask(&self, name: &str, asked: &Value) -> Result<Dispatched, Failure> {
        self.catalogue.dispatch(&MINT.caller(), name, asked)
    }

    fn offer_of(&self, name: &str, input: &Value) -> Value {
        let asked = self.ask(name, &json!({ "ask": "offer", "input": input }));
        let Ok(Dispatched::Pending(offer)) = asked else {
            panic!("an offer is read off the thread that asks: {asked:?}");
        };
        let answer = RUNTIME.block_on(offer.run()).unwrap();
        serde_json::from_str(&answer.into_string()).unwrap()
    }

    fn offer(&self, targets: u8, does: &str) -> Value {
        self.offer_holding(targets, does, "its-act")
    }

    fn offer_holding(&self, targets: u8, does: &str, holds: &str) -> Value {
        let input = json!({ "targets": targets, "does": does, "holds": holds });
        self.offer_of("probe_act", &input)
    }

    fn press_telling(&self, offer: &Value, on_step: OnStep) -> JoinHandle<Told> {
        let name = offer["act"].as_str().unwrap();
        let asked = self.ask(name, &json!({ "ask": "press", "id": offer["id"] }));
        let Ok(Dispatched::Acting(press)) = asked else {
            panic!("a press waits for its transport: {asked:?}");
        };
        let press = press.telling(on_step);
        RUNTIME.spawn(async move {
            let answer = press.run().await.map_err(|failure| failure.code())?;
            Ok(serde_json::from_str(&answer.into_string()).unwrap())
        })
    }

    fn press(&self, offer: &Value) -> JoinHandle<Told> {
        self.press_telling(offer, Box::new(|_| {}))
    }

    fn pressed(&self, offer: &Value) -> Told {
        RUNTIME.block_on(self.press(offer)).unwrap()
    }

    fn effects(&self) -> usize {
        self.world.effects()
    }

    /// `will` or the word of the ending, line by line.
    fn log(&self) -> Vec<String> {
        let lines = fs::read_to_string(self.data.join("app/acts.log")).unwrap_or_default();
        lines
            .lines()
            .filter_map(|line| serde_json::from_str::<Value>(line).ok())
            .map(|line| line["became"].as_str().unwrap_or("will").to_string())
            .collect()
    }
}

/// As the press of `offer` tells it: by the one id that is on its lines too.
fn not_done(offer: &Value, code: &str, class: &str) -> Value {
    let retry = json!({ "kind": "never" });
    let failure = json!({ "code": code, "class": class, "retry": retry, "requestId": offer["id"] });
    json!({ "kind": "not-done", "failure": failure })
}

/// How each target ended: its kind, or the code of what stopped it.
fn endings(told: Told) -> Vec<String> {
    let all = told.expect("the press has an answer");
    let ending = |one: &Value| {
        let code = one["failure"]["code"].as_str();
        code.or_else(|| one["kind"].as_str()).unwrap().to_string()
    };
    all.as_array().unwrap().iter().map(ending).collect()
}
