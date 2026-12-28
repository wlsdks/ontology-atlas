#![expect(clippy::unwrap_used, reason = "a test fails by panicking")]

use atlas_contract::{Budget, FailureCode as _, Fetch as _, Fetches, Halt};
use serde_json::{Value, json};

use super::TalkModels;
use crate::compositions::task_asks::tests::panel::PanelDesk;

fn models(desk: &PanelDesk, program: &str) -> Result<Value, String> {
    models_in(desk, program, &json!(desk.vault()))
}

fn models_in(desk: &PanelDesk, program: &str, folder: &Value) -> Result<Value, String> {
    let of = json!({ "program": program, "folder": folder });
    let of = serde_json::from_value(of).unwrap();
    let budget = Budget::of(TalkModels::DEADLINE);
    let told = Fetches::<TalkModels>::fetch(&desk.reads, of, &budget);
    told.map(|told| serde_json::to_value(told).unwrap())
        .map_err(|halt| match halt {
            Halt::Refused(why) => why.code().to_owned(),
            Halt::Late => "late".to_owned(),
        })
}

#[test]
fn an_account_is_told_what_it_has_and_what_answers_in_the_place_of_what_it_lacks() {
    let (desk, _) = PanelDesk::of_codex("look");
    let listed = json!([{ "id": "luna", "name": "LUNA", "efforts": ["low", "high"] }, { "id": "small", "name": "SMALL", "efforts": ["low", "high"] }]);
    for (named, answers, stands_in) in [
        (
            "small",
            json!({ "id": "small", "name": "SMALL", "efforts": ["low", "high"] }),
            Value::Null,
        ),
        // It is on no list and answers by its name.
        (
            "review",
            json!({ "id": "review", "name": "REVIEW", "efforts": ["low", "high"] }),
            Value::Null,
        ),
        (
            "astra",
            json!({ "id": "luna", "name": "LUNA", "efforts": ["low", "high"] }),
            json!({ "wanted": "astra", "id": "luna", "name": "LUNA" }),
        ),
    ] {
        desk.codex_settings_name(named);
        let told = models(&desk, "codex").unwrap();
        let expected = json!({ "models": listed, "answers": answers, "standsIn": stands_in });
        assert_eq!(told, expected, "{named}");
    }
}

#[test]
fn a_program_that_tells_nothing_and_a_folder_nobody_opened_are_named() {
    let (desk, _) = PanelDesk::of_codex("look");
    let not_told = Err("talk-models-not-told".to_owned());
    assert_eq!(models(&desk, "codex"), not_told);
    desk.codex_settings_name("small");
    assert_eq!(models(&desk, "claude-code"), not_told);
    assert_eq!(
        models_in(&desk, "codex", &json!("/nobody/opened/this")),
        Err("talk-models-no-folder".to_owned())
    );
}
