//! A change that a proof begins, with nobody there to press.

use std::convert::Infallible;
use std::fs;
use std::sync::Arc;

use act_door::{Became, Cleared, Failure, OfferOf, Offered, Performs, PerformsProven, Record};
use atlas_contract::{Act, Budget, Operation, wire};
use serde_json::Value;

use crate::Atlas;
use crate::world::World;

struct ProbeProven;

#[wire(input)]
struct ProbeProvenInput {}

/// Judged while the world's number was this one.
struct Judged(usize);

struct Byte;

#[derive(PartialEq)]
struct Number(usize);

struct Answers(World);

impl Operation for ProbeProven {
    const NAME: &'static str = "probe_proven";
    const SUMMARY: &'static str = "Adds a byte a judge allowed.";
}

impl Act for ProbeProven {
    type Input = ProbeProvenInput;
    type Shown = ();
    type Did = ();
    type Failure = Infallible;
}

impl Performs<ProbeProven> for Answers {
    type Target = Byte;
    type Seen = Number;

    fn offer(&self, _: ProbeProvenInput, _: &Budget) -> OfferOf<ProbeProven, Self> {
        Ok(Offered {
            shown: (),
            targets: vec![(Byte, Number(self.0.number()))],
        })
    }

    fn look(&self, _: &Byte) -> Result<Number, Infallible> {
        Ok(Number(self.0.number()))
    }

    fn recorded(_: &Byte, _: &Number) -> Record {
        Record::default()
    }

    fn perform(&self, cleared: Cleared<'_, Byte, Number>) -> Became<(), Infallible> {
        self.0.add(cleared.turn());
        Became::Done(())
    }
}

impl PerformsProven<ProbeProven> for Answers {
    type Proof = Judged;

    fn proven(&self, Judged(number): Judged) -> (Byte, Number) {
        (Byte, Number(number))
    }
}

fn answers(atlas: &Atlas, proof: Judged) -> Result<(), Failure> {
    let answers = Arc::new(Answers(atlas.world.clone()));
    atlas.door.by_proof::<ProbeProven, _>(&answers, proof)
}

fn began(atlas: &Atlas) -> Vec<Value> {
    let log = fs::read_to_string(atlas.data.join("app/acts.log")).unwrap();
    let lines = log
        .lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok());
    lines
        .filter(|line| line["became"].is_null() && line["act"] == "probe_proven")
        .map(|line| line["by"].clone())
        .collect()
}

#[test]
fn what_a_proof_allows_has_its_lines_and_they_say_that_a_judge_began_it() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    answers(&atlas, Judged(0)).unwrap();
    assert_eq!(atlas.effects(), 1);
    assert_eq!(atlas.log(), ["will", "done"]);
    assert_eq!(began(&atlas), ["judge"]);
}

#[test]
fn a_proof_that_no_longer_holds_changes_nothing() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    atlas.world.change_the_number();
    answers(&atlas, Judged(0)).unwrap();
    assert_eq!(atlas.effects(), 0);
    assert_eq!(atlas.log(), ["will", "target-changed"]);
}

#[test]
fn no_line_no_change_and_none_once_atlas_closes() {
    let data = tempfile::tempdir().unwrap();
    let app = data.path().join("app");
    fs::write(&app, "a file where the folder would be").unwrap();
    let atlas = Atlas::over(data.path());
    let refused = answers(&atlas, Judged(0)).unwrap_err();
    assert_eq!(refused.code(), "cannot-record");
    fs::remove_file(app).unwrap();
    atlas.door.close();
    let refused = answers(&atlas, Judged(0)).unwrap_err();
    assert_eq!(refused.code(), "app-closing");
    assert_eq!(atlas.effects(), 0);
}
