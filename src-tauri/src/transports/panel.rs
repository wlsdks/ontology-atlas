//! Takes the person's answers from the menu bar panel. It holds the one act that answers a request
//! and no other.

use std::sync::Arc;

use act_door::{
    Catalogue, CatalogueBuilder, Dispatched, Door, Failure, OnStep, PanelMint, RequestId,
};
use serde::Deserialize;
use serde_json::{Value, json};

/// All that can be said there: nothing that lasts, and no words.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Answer {
    AllowOnce,
    Deny,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Became {
    Sent,
    /// Atlas can give it no answer any more: it is over, or stands in its terminal alone. Nothing was
    /// sent.
    TooLate,
    /// The disk has no room for the line a leave needs. Nothing was sent.
    NotNoted,
    /// Nothing was sent, and the request may still wait.
    NotSent,
    CannotTell,
}

pub(crate) struct PanelTransport {
    mint: Arc<PanelMint>,
    /// The name of the one act.
    act: &'static str,
    acts: Catalogue,
}

#[derive(Deserialize)]
struct Offered {
    id: String,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
enum Ended {
    Done {},
    NotDone { failure: Told },
    Unknown {},
}

#[derive(Deserialize)]
struct Told {
    code: String,
}

impl Answer {
    fn wire(self) -> Value {
        match self {
            Self::AllowOnce => json!({ "kind": "allow-once" }),
            Self::Deny => json!({ "kind": "refuse", "reason": "" }),
        }
    }
}

/// Of an answer that was not carried out.
fn not_carried_out(code: &str) -> Became {
    match code {
        "task-ask-not-waiting" => Became::TooLate,
        "task-ask-leave-not-noted" => Became::NotNoted,
        _ => Became::NotSent,
    }
}

/// Of a press that has no ending: these say that it may have begun.
fn without_an_ending(code: &str) -> Became {
    match code {
        "act-on-record" | "act-cut-off" | "deadline-passed" | "atlas-defect" => Became::CannotTell,
        _ => not_carried_out(code),
    }
}

fn says_what_was_not_noted(act: &'static str, request: RequestId) -> OnStep {
    Box::new(move |step| {
        if let Some(error) = step.disk_error() {
            let kind = error.kind();
            log::warn!("a line of {act} (request {request}) is not in the act log ({kind:?})");
        }
    })
}

impl PanelTransport {
    /// The app has one panel, which holds `act` and nothing else. `door` is the one every other act goes through: a second one would find
    /// the act log taken, and quitting would not wait for it.
    pub(crate) fn of_the_app(
        door: Door,
        act: &'static str,
        register: impl FnOnce(&mut CatalogueBuilder),
    ) -> Self {
        let mint = PanelMint::take().expect("the app installs one panel");
        Self::new(Arc::new(mint), door, act, register)
    }

    fn new(
        mint: Arc<PanelMint>,
        door: Door,
        act: &'static str,
        register: impl FnOnce(&mut CatalogueBuilder),
    ) -> Self {
        let mut acts = CatalogueBuilder::with_door(door);
        register(&mut acts);
        let acts = acts.build().expect("one act is named once");
        assert!(
            acts.names().eq([act]),
            "the panel answers and does nothing else"
        );
        Self { mint, act, acts }
    }

    /// Gives the request `ask` the person's answer, once.
    pub(crate) async fn answer(&self, ask: &str, answer: Answer) -> Became {
        let offer = json!({ "ask": "offer", "input": { "ask": ask, "answer": answer.wire() } });
        let offered: Offered = match self.asked(&offer).await {
            Ok(offered) => offered,
            Err(code) => return not_carried_out(code),
        };
        let press = json!({ "ask": "press", "id": offered.id });
        match self.asked::<[Ended; 1]>(&press).await {
            Ok([Ended::Done {}]) => Became::Sent,
            Ok([Ended::NotDone { failure }]) => not_carried_out(&failure.code),
            Ok([Ended::Unknown {}]) => Became::CannotTell,
            Err(code) => without_an_ending(code),
        }
    }

    async fn asked<T: for<'told> Deserialize<'told>>(
        &self,
        asked: &Value,
    ) -> Result<T, &'static str> {
        let act = self.act;
        let caller = self.mint.caller();
        let mut request = caller.request();
        let told = match self.acts.dispatch(&caller, act, asked) {
            Ok(Dispatched::Pending(offer)) => offer.run().await,
            Ok(Dispatched::Acting(press)) => {
                request = press.request().into();
                press
                    .telling(says_what_was_not_noted(act, request))
                    .run()
                    .await
            }
            Ok(_) => return Err("atlas-defect"),
            Err(refused) => Err(refused),
        };
        let told = told.map_err(|refused: Failure| {
            let code = refused.code();
            log::warn!("{act} from the menu bar (request {request}) failed with {code}");
            code
        })?;
        serde_json::from_str(&told.into_string()).map_err(|_| "atlas-defect")
    }
}

#[cfg(test)]
#[path = "panel_tests.rs"]
mod tests;
