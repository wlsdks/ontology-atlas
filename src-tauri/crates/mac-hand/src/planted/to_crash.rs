use std::path::{Path, PathBuf};
use std::time::Duration;

use act_door::CatalogueBuilder;
use hand_rules::wire::AskOf;
use serde_json::{Value, json};
use turn_door::{AnswersTurn as _, AskedBy};

use super::{
    NOTES, PlantedHand, PlantedItem, PlantedMac, as_asked, desk_over, flip, installed, locked,
    picked, told, turn,
};
use crate::Desk;
use crate::marks::Mark;

/// One act of the hand that can change something, for the app's crash tests.
pub struct ToCrash {
    desk: Desk,
    pub input: Value,
    /// A file that is there before the act or after it, and never both.
    pub flips: PathBuf,
}

impl ToCrash {
    pub fn register(&self, catalogue: &mut CatalogueBuilder) {
        crate::operations::register(catalogue, &self.desk);
    }
}

/// `act` is an operation of this crate that changes something outside Atlas's own memory, and `folder`
/// takes what the planted parts write.
pub fn to_crash(act: &str, folder: &Path) -> Option<ToCrash> {
    let (notes, flips) = (installed(NOTES, "Notes"), folder.join("flips"));
    let is_picked = matches!(act, "hand_stop" | "hand_unpick");
    let mut item = PlantedItem::with(is_picked.then(|| picked(&notes)));
    if act == "hand_every_app_off" {
        *locked(&item.text) = Some(r#"{"v":1,"picks":[],"every_app":true}"#.into());
    }
    if matches!(act, "hand_unpick" | "hand_every_app_off") {
        flip(&flips, true);
    }
    let mut asked_of_the_hand = None;
    match act {
        "hand_every_app_off" | "hand_every_app_on" | "hand_pick" | "hand_unpick"
        | "hand_ask_answer" => {
            item.place = Some(flips.clone());
        }
        "hand_control_set" | "hand_turn_off" | "hand_turn_on" => {}
        "hand_stop" | "hand_permission_ask" => asked_of_the_hand = Some(flips.clone()),
        _ => return None,
    }
    let hand = PlantedHand::that(move |what| {
        let is_the_act = matches!(what, AskOf::Stop {} | AskOf::Permission { app: None, .. });
        if let Some(place) = asked_of_the_hand.as_ref().filter(|_| is_the_act) {
            flip(place, true);
        }
        as_asked(what)
    });
    let records = folder.join("hand");
    let flips = match act {
        "hand_turn_off" | "hand_turn_on" => Mark::TurnedOff.place_in(&records),
        "hand_control_set" => Mark::ControlHidden.place_in(&records),
        _ => flips,
    };
    if act == "hand_turn_on" {
        std::fs::create_dir_all(&records).expect("the folder is made");
        flip(&flips, true);
    }
    let mac = PlantedMac::with(&[notes]);
    let desk = desk_over(mac, item, hand, &records, Duration::ZERO, None);
    let turn = turn(1, AskedBy::Person);
    let input = match act {
        "hand_pick" | "hand_unpick" => json!({ "id": NOTES }),
        "hand_control_set" => json!({ "isShown": false }),
        "hand_every_app_off"
        | "hand_every_app_on"
        | "hand_permission_ask"
        | "hand_turn_off"
        | "hand_turn_on" => json!({}),
        "hand_stop" => {
            desk.turn_begins(&turn);
            told(&desk, &turn, "look", json!({ "app": NOTES }));
            json!({ "conversation": turn.of.id })
        }
        _ => {
            desk.turn_begins(&turn);
            told(&desk, &turn, "look", json!({ "app": NOTES }));
            let ask = desk.board().asks.first().map(|ask| ask.id.to_string());
            json!({ "ask": ask, "answer": "always" })
        }
    };
    Some(ToCrash { desk, input, flips })
}
