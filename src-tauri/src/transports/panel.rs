//! Takes the person's answers from the menu bar panel. It holds the one act that answers a request
//! and no other, so nothing else can be pressed there, whatever the panel comes to show.

use std::sync::Arc;

use act_door::{Catalogue, Dispatched, Failure, PanelMint};
use serde::Deserialize;
use serde_json::{Value, json};

const ACT: &str = "task_ask_answer";

/// All that can be said there: nothing that lasts, and no words.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Answer {
    AllowOnce,
    Deny,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Became {
    Sent,
    /// It was answered elsewhere, or its agent waits no more. Nothing was sent.
    TooLate,
    /// The disk has no room for the line a leave needs. Nothing was sent.
    NotNoted,
    /// Nothing was sent, and the request may still wait.
    NotSent,
    CannotTell,
}

pub(crate) struct PanelTransport {
    mint: Arc<PanelMint>,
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

impl PanelTransport {
    /// The app has one panel.
    pub(crate) fn of_the_app(acts: Catalogue) -> Self {
        let mint = PanelMint::take().expect("the app installs one panel");
        Self::new(Arc::new(mint), acts)
    }

    fn new(mint: Arc<PanelMint>, acts: Catalogue) -> Self {
        Self { mint, acts }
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
        let told = match self.acts.dispatch(&self.mint.caller(), ACT, asked) {
            Ok(Dispatched::Pending(offer)) => offer.run().await,
            Ok(Dispatched::Acting(press)) => press.telling(Box::new(|_| {})).run().await,
            Ok(_) => return Err("atlas-defect"),
            Err(refused) => Err(refused),
        };
        let told = told.map_err(|refused: Failure| refused.code())?;
        serde_json::from_str(&told.into_string()).map_err(|_| "atlas-defect")
    }
}

#[cfg(test)]
#[path = "panel_tests.rs"]
mod tests;
