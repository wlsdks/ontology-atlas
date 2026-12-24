//! What an act must be to stand in a catalogue, and what the page is told of it.

use std::convert::Infallible;

use act_door::{Became, CatalogueBuilder, Cleared, Dispatched, OfferOf, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, wire};
use serde_json::json;

use crate::{Atlas, acts};

#[test]
fn an_act_joins_the_types_of_its_domain_by_its_line() {
    let types = acts::page_types();
    assert_eq!(types.names(), ["probe_act", "probe_alone"]);
    let text = types.text("a command");
    for row in [
        "probe_act: { kind: 'act'; input: ProbeActInput; shown: number; did: number; code: never };",
        "probe_alone: { kind: 'act'; input: ProbeAloneInput; shown: null; did: null; code: 'probe-refused' };",
    ] {
        assert!(text.contains(row), "{text}");
    }
}

struct Echo;
struct EchoDomain;

#[wire(input)]
struct EchoInput {}

impl Operation for Echo {
    const NAME: &'static str = "echo";
    const SUMMARY: &'static str = "Nothing: its look reads nothing.";
}

impl Act for Echo {
    type Input = EchoInput;
    type Shown = ();
    type Did = ();
    type Failure = Infallible;
}

impl Performs<Echo> for EchoDomain {
    type Target = String;
    type Seen = String;

    fn offer(&self, _: EchoInput, _: &Budget) -> OfferOf<Echo, Self> {
        Err(Halt::Late)
    }

    fn look(&self, target: &String) -> Result<String, Infallible> {
        Ok(target.clone())
    }

    fn recorded(_: &String, _: &String) -> Record {
        Record::default()
    }

    fn perform(&self, _: Cleared<'_, String, String>) -> Became<(), Infallible> {
        Became::Done(())
    }
}

#[test]
fn an_act_whose_look_could_hand_back_its_argument_makes_no_catalogue() {
    let mut catalogue = CatalogueBuilder::default();
    catalogue.act::<Echo>(EchoDomain);
    let refused = catalogue.build().unwrap_err().to_string();
    assert!(refused.contains("`look` could hand back"), "{refused}");
}

#[test]
fn a_field_an_act_does_not_declare_is_refused() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let id = atlas.offer(1, "add")["id"].clone();
    for asked in [
        json!({ "ask": "press", "id": id, "is_sure": true }),
        json!({ "ask": "offer", "input": { "isRefused": false }, "id": id }),
        json!({ "ask": "press" }),
        json!({ "isRefused": false }),
    ] {
        let refused = atlas.ask("probe_alone", &asked);
        assert_eq!(refused.unwrap_err().code(), "invalid-input", "{asked}");
    }
    let from_the_page = json!({ "ask": "press", "id": id, "steps": "__CHANNEL__:7" });
    let taken = atlas.ask("probe_act", &from_the_page);
    assert!(matches!(taken, Ok(Dispatched::Acting(_))), "{taken:?}");
}
