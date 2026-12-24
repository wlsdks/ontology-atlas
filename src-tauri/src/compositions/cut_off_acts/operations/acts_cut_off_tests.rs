use act_door::{Door, Turns};
use atlas_contract::{Budget, Fetch, Fetches, Halt};
use serde_json::{Value, json};

use super::{ActsCutOff, ActsCutOffInput};
use crate::compositions::cut_off_acts::reads::Reads;
use crate::test_folder::TestFolder;

const NOWHERE: ActsCutOffInput = ActsCutOffInput {
    open_folder: None,
    code_folder: None,
};

fn atlas_over(log: &str) -> (TestFolder, Reads) {
    let data = TestFolder::canonical("cut-off");
    std::fs::write(data.join("acts.log"), log).unwrap();
    let door = Door::with_log_in(data.to_path_buf(), Turns::shared_with_nobody());
    (data, Reads::through(door, |_| None))
}

fn told(reads: &Reads, of: ActsCutOffInput) -> Result<Value, &'static str> {
    let budget = Budget::of(ActsCutOff::DEADLINE);
    match Fetches::<ActsCutOff>::fetch(reads, of, &budget) {
        Ok(acts) => Ok(serde_json::to_value(acts).unwrap()),
        Err(Halt::Refused(code)) => Err(atlas_contract::FailureCode::code(&code)),
        Err(Halt::Late) => panic!("nothing here waits"),
    }
}

#[test]
fn acts_cut_off_names_each_change_without_an_ending_by_what_its_line_says() {
    let (_data, reads) = atlas_over(concat!(
        r#"{"v":1,"at":7,"id":"a","n":0,"act":"removal","will":{"branch":"feat/x","folder":"x"}}"#,
        "\n",
        r#"{"v":1,"at":8,"id":"a","n":1,"act":"removal","will":{"folder":"y","sha":"1"}}"#,
        "\n",
        r#"{"v":1,"at":8,"id":"ended","n":0,"act":"removal","will":{"branch":"feat/z"}}"#,
        "\n",
        r#"{"v":1,"at":9,"id":"ended","n":0,"became":"done"}"#,
        "\n",
        r#"{"v":1,"at":9,"id":"b","n":0,"act":"stop","will":{"program":"node","port":5173}}"#,
        "\n",
        r#"{"v":2,"at":"2027","id":"c","n":0,"act":"later","will":{"places":[1]}}"#,
        "\n",
    ));
    let act = |id: &str, n: u64, act: &str, at: u64, on: Option<&str>, newer: bool| json!({ "id": id, "n": n, "act": act, "atMs": at, "on": on, "isOfANewerAtlas": newer, "inOpenFolder": null, "inCodeFolder": null });
    let all = json!([
        act("a", 0, "removal", 7, Some("feat/x"), false),
        act("a", 1, "removal", 8, Some("y"), false),
        act("b", 0, "stop", 9, Some(":5173"), false),
        act("c", 0, "later", 0, None, true),
    ]);
    assert_eq!(told(&reads, NOWHERE), Ok(all));
}

#[test]
fn acts_cut_off_says_why_the_log_was_not_read() {
    let (data, first) = atlas_over("");
    assert_eq!(told(&first, NOWHERE), Ok(json!([])));
    let second = Door::with_log_in(data.to_path_buf(), Turns::shared_with_nobody());
    assert_eq!(
        told(&Reads::through(second, |_| None), NOWHERE),
        Err("another-atlas")
    );
    let nowhere = Door::without_a_log(Turns::shared_with_nobody());
    assert_eq!(
        told(&Reads::through(nowhere, |_| None), NOWHERE),
        Err("cannot-record")
    );
}
