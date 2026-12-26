use act_door::{
    Became, CatalogueBuilder, Cleared, EffectOf, LineFollows, OfferOf, Performs, Record,
};
use atlas_contract::{Budget, Halt};

use super::operations::{
    GivenAnswer, TaskAskAnswer, TaskAskAnswerFailure, TaskAskAnswerInput, TaskAskAnswerSeen,
    TaskAskAnswerTarget,
};
use super::reads::Reads;
use super::talks::Whose;

/// The same act, held to what the menu bar panel can show whole, whatever the panel comes to draw:
/// one leave or a refusal, to a plain command of a task.
struct FromMenuBar(Reads);

/// Adds the answer to a request and nothing else.
pub(crate) fn answers_alone(catalogue: &mut CatalogueBuilder, reads: &Reads) {
    catalogue.act::<TaskAskAnswer>(FromMenuBar(reads.clone()));
}

impl FromMenuBar {
    fn may_answer(&self, input: &TaskAskAnswerInput) -> Result<(), TaskAskAnswerFailure> {
        let is_plain = self.0.talks.waiting(input.ask.as_str(), |of, ask| {
            matches!(of.whose, Whose::Task(_)) && ask.what.plain_command().is_some()
        });
        let is_plain = is_plain.ok_or(TaskAskAnswerFailure::NotWaiting)?;
        let is_once = matches!(
            input.answer,
            GivenAnswer::AllowOnce {} | GivenAnswer::Refuse { .. }
        );
        (is_plain && is_once)
            .then_some(())
            .ok_or(TaskAskAnswerFailure::DoesNotFit)
    }
}

impl Performs<TaskAskAnswer> for FromMenuBar {
    type Target = TaskAskAnswerTarget;
    type Seen = TaskAskAnswerSeen;

    const ONLY_TAKES_AWAY: Option<EffectOf<TaskAskAnswer, Self, LineFollows>> =
        Some(|this, cleared| this.0.refuse_only(&cleared));

    fn offer(&self, input: TaskAskAnswerInput, budget: &Budget) -> OfferOf<TaskAskAnswer, Self> {
        self.may_answer(&input).map_err(Halt::Refused)?;
        let offered = Performs::<TaskAskAnswer>::offer(&self.0, input, budget)?;
        Ok(act_door::Offered {
            shown: offered.shown,
            targets: offered.targets,
        })
    }

    fn look(
        &self,
        target: &TaskAskAnswerTarget,
    ) -> Result<TaskAskAnswerSeen, TaskAskAnswerFailure> {
        Performs::<TaskAskAnswer>::look(&self.0, target)
    }

    fn recorded(target: &TaskAskAnswerTarget, seen: &TaskAskAnswerSeen) -> Record {
        <Reads as Performs<TaskAskAnswer>>::recorded(target, seen).name("from", "menu-bar")
    }

    fn perform(
        &self,
        cleared: Cleared<'_, TaskAskAnswerTarget, TaskAskAnswerSeen>,
    ) -> Became<(), TaskAskAnswerFailure> {
        Performs::<TaskAskAnswer>::perform(&self.0, cleared)
    }
}

#[cfg(test)]
mod tests {
    use act_door::{CatalogueBuilder, Door, Turns};
    use serde_json::{Value, json};

    use super::answers_alone;
    use crate::compositions::task_asks::tests::offer;
    use crate::compositions::task_asks::tests::panel::PanelDesk;

    #[test]
    fn a_request_of_atlas_own_chat_is_not_answered_from_the_menu_bar() {
        let desk = PanelDesk::new();
        let told = desk.opens(&desk.new_talk()).unwrap();
        let asks = json!({
            "hook_event_name": "PermissionRequest", "tool_name": "Bash",
            "tool_input": { "command": "ls" },
        });
        desk.reports(0, &[asks]);
        let terminal: &Value = &told["terminal"];
        desk.waits("the request", terminal, |view| !view.asks.is_empty());
        let ask = desk.view(terminal, |view| view.asks[0].id.as_str().to_owned());

        let door = Door::with_log_in(desk.log(), Turns::shared_with_nobody());
        let mut acts = CatalogueBuilder::with_door(door);
        answers_alone(&mut acts, &desk.reads);
        let acts = acts.build().unwrap();
        for answer in [
            json!({ "kind": "allow-once" }),
            json!({ "kind": "refuse", "reason": "" }),
        ] {
            let refused = offer(&acts, &ask, &answer);
            assert_eq!(refused, Err("task-ask-answer-does-not-fit"));
        }
        desk.waits("the request still", terminal, |view| view.asks.len() == 1);
    }
}
