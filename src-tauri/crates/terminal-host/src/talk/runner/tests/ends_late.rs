//! What Codex tells of a command that outlives its turn: a message that is sent while it runs cuts the wait for
//! it short, the turn answers and ends, and its hook tells of its end after that.

use agent_talk::PartPlace;

use super::*;

fn of_the_turn(name: &str, fields: &Value) -> Value {
    let mut report = hook(name, fields);
    report["turn_id"] = json!("t1");
    report
}

fn sleeps(name: &str, id: &str) -> Value {
    let command =
        json!({ "tool_name": "Bash", "tool_use_id": id, "tool_input": { "command": "sleep 25" } });
    of_the_turn(name, &command)
}

fn codex_tells(scene: &mut Scene, second: usize, report: &Value) {
    let report = Codex.report(report.to_string().as_bytes()).unwrap();
    scene.runner.hear(at(second), report);
    scene.follow();
}

fn over(id: &str) -> Report {
    Report::CallOver {
        id: id.into(),
        state: StepState::Done,
        returned: None,
    }
}

/// As Codex 0.180.0 told it on 2026-12-27.
fn answered_while_a_command_ran() -> Scene {
    let mut scene = Scene::new();
    scene.runner.run.program = &Codex;
    let says = |message: &str, text: &str| Report::Words {
        turn: "t1".into(),
        message: message.into(),
        number: 0,
        place: PartPlace::Last,
        text: text.into(),
    };
    let asks = |text: &str| of_the_turn("UserPromptSubmit", &json!({ "prompt": text }));
    codex_tells(&mut scene, 1, &asks("Run: sleep 25"));
    scene.runner.hear(at(2), says("m1", "I will run it."));
    codex_tells(&mut scene, 3, &sleeps("PreToolUse", "c1"));
    codex_tells(&mut scene, 24, &asks("3+3="));
    scene.runner.hear(at(27), says("m2", "6."));
    codex_tells(
        &mut scene,
        28,
        &of_the_turn("Stop", &json!({ "last_assistant_message": "6." })),
    );
    assert_eq!(scene.talk.view().stands, TalkStanding::Answered);
    scene
}

type Tells<'a> = &'a dyn Fn(&mut Scene, usize);

const ALL_OF_IT: [&str; 5] = [
    "person: Run: sleep 25",
    "agent: I will run it.",
    "step: Bash Done",
    "person: 3+3=",
    "agent: 6.",
];

#[test]
fn a_command_that_ends_after_its_turn_leaves_no_gap_whoever_says_so_first() {
    let by_the_hook =
        |scene: &mut Scene, second| codex_tells(scene, second, &sleeps("PostToolUse", "c1"));
    let by_the_file = |scene: &mut Scene, second| {
        scene.runner.hear(at(second), over("c1"));
        scene.follow();
    };
    let orders: [&[Tells<'_>]; 4] = [
        &[&by_the_hook],
        &[&by_the_file],
        &[&by_the_hook, &by_the_file],
        &[&by_the_file, &by_the_hook],
    ];
    for (number, order) in orders.into_iter().enumerate() {
        let mut scene = answered_while_a_command_ran();
        for (second, tells) in order.iter().enumerate() {
            tells(&mut scene, 30 + second);
        }
        assert_eq!(scene.rows()[..5], ALL_OF_IT, "order {number}");
        assert!(!scene.rows().contains(&"gap".to_owned()), "order {number}");
        assert_eq!(scene.talk.view().stands, TalkStanding::Answered);
        assert_eq!(scene.talk.view().turns.len(), 1, "order {number}");
        assert!(!scene.runner.has_left_running());
    }
}

#[test]
fn a_call_whose_beginning_was_not_heard_after_a_turn_still_shows_that_something_is_missing() {
    for name in ["PreToolUse", "PostToolUse"] {
        let mut scene = answered_while_a_command_ran();
        codex_tells(&mut scene, 30, &sleeps(name, "c9"));
        assert!(scene.rows().contains(&"gap".to_owned()), "{name}");
    }
}
