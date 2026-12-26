//! The same judge over the calls of Codex, in the names its hooks give them. No Codex runs here.

#![expect(clippy::unwrap_used, reason = "a test fails by panicking")]

use agent_programs::CallsOfCodex;
use serde_json::{Value, json};

use super::*;
use crate::compositions::task_asks::tests::panel::PanelDesk;

struct Run {
    desk: PanelDesk,
    judge: JudgeOfPanel,
}

impl Run {
    fn opened() -> Self {
        let desk = PanelDesk::new();
        let asked: TalkOpenInput = serde_json::from_value(desk.new_talk()).unwrap();
        let place = PlaceOfRun::Folder(desk.vault());
        let notes = NotesOf::of(&asked, Uuid::nil(), None);
        let server = Some("atlas-vault-k3");
        let judge = JudgeOfPanel::of(&CallsOfCodex, &asked, &place, None, server, notes);
        let judge = judge.unwrap();
        Self { desk, judge }
    }

    fn judged(&self, tool: &str, input: &Value, limit: TurnLimit) -> Judged {
        let folder = self.desk.vault();
        let call = CallToJudge {
            tool,
            input: input.as_object().unwrap(),
            server_from: None,
            mode: None,
            folder: folder.to_str(),
        };
        self.judge.judge(&call, limit)
    }

    fn goes(&self, tool: &str, input: &Value, limit: TurnLimit) -> Goes {
        self.judged(tool, input, limit).goes
    }
}

/// `OnlyAsked` is a refusal here, as Codex takes no question from a hook before a call.
#[test]
fn a_limit_is_left_to_codex_s_sandbox_but_for_what_that_does_not_see() {
    use Goes::{AsTheProgramFinds as Left, OnlyAsked, Unasked};
    use TurnLimit::{AsksEachWrite, Follows, ReadsOnly};
    let refused = || Goes::No(WhyHeldBack::ReadsOnly);
    let run = Run::opened();
    let patch = json!({ "command": "*** Begin Patch\n*** Add File: a.md\n+a\n*** End Patch" });
    let command = json!({ "command": "touch a" });
    let slug = json!({ "slug": "domains/a" });
    let nothing = json!({});
    for (tool, input, [follows, asks, reads]) in [
        ("apply_patch", &patch, [Left, Left, refused()]),
        ("Bash", &command, [Left, Left, Left]),
        ("view_image", &nothing, [Left, Left, Left]),
        ("mcp__mail__send", &nothing, [Left, OnlyAsked, OnlyAsked]),
        ("a_new_tool", &nothing, [Left, OnlyAsked, OnlyAsked]),
        (
            "mcp__atlas_vault_k3__get_concept",
            &slug,
            [Unasked, Unasked, Unasked],
        ),
        (
            "mcp__atlas_vault_k3__add_concept",
            &slug,
            [Unasked, Left, refused()],
        ),
        (
            "mcp__atlas_vault_k3__delete_concept",
            &slug,
            [Left, Left, refused()],
        ),
    ] {
        for (limit, goes) in [
            (Follows, follows),
            (AsksEachWrite, asks),
            (ReadsOnly, reads),
        ] {
            assert_eq!(run.goes(tool, input, limit), goes, "{tool} {limit:?}");
        }
    }
}
