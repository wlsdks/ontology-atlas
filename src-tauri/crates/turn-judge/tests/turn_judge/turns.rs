//! What a mandate takes from a turn, and what that does to an answer already judged.

use serde_json::json;
use turn_judge::{
    Allowed, Arguments, Because, BuiltInCall, Call, HostedCall, JudgedAllow, ListedAs, Mandate,
    Narrowing, Placed, Refusal, Review, ToolName, TurnId, TurnStart, TurnTools, Verdict, Within,
    Work, judge,
};

use crate::support::{
    KNOWN, allowed, arguments, atlas_write, edit, mandate, mandate_within, of_a_note, placed, start,
};

fn narrowed(by: impl IntoIterator<Item = Narrowing>) -> Mandate {
    let mut mandate = mandate();
    for step in by {
        mandate.narrow(step);
    }
    mandate
}

fn proof(mandate: &Mandate, call: &Call<'_>) -> JudgedAllow {
    let proof = match judge(Some(mandate), call, &KNOWN) {
        Verdict::Allow(proof) => Some(proof),
        Verdict::AskPerson(_) | Verdict::Refuse(_) => None,
    };
    proof.expect("it goes")
}

#[test]
fn a_switch_to_ask_before_every_write_stales_the_proof_and_holds_the_next_write() {
    let note = of_a_note();
    let call = Call::Hosted(edit(&note));
    let mut mandate = mandate();
    let judged_before = proof(&mandate, &call);
    assert!(!judged_before.is_stale(&mandate));
    mandate.narrow(Narrowing::AskEveryWrite);
    assert!(judged_before.is_stale(&mandate));
    assert_eq!(
        judge(Some(&mandate), &call, &KNOWN),
        Verdict::AskPerson(Because::AskEveryWrite)
    );
}

#[test]
fn each_narrowing_stales_an_answer_judged_before_it_and_the_same_one_again_does_not() {
    let steps = [
        Narrowing::AskEveryWrite,
        Narrowing::ReadOnly,
        Narrowing::Tools(TurnTools::default()),
    ];
    let mut mandate = Mandate::new(TurnStart {
        tools: ["work_status_read"].into_iter().collect(),
        ..start()
    });
    let nothing = Arguments::new();
    let read = Call::BuiltIn(BuiltInCall {
        tool: "list_concepts",
        listed_as: ListedAs::Reads,
        arguments: &nothing,
    });
    for step in steps {
        let judged_before = proof(&mandate, &read);
        mandate.narrow(step.clone());
        assert!(judged_before.is_stale(&mandate), "{step:?}");
        let judged_after = proof(&mandate, &read);
        mandate.narrow(step.clone());
        assert!(!judged_after.is_stale(&mandate), "{step:?} again");
    }
    mandate.narrow(Narrowing::Tools(["work_status_read"].into_iter().collect()));
    assert_eq!(
        judge(Some(&mandate), &Call::TurnRead("work_status_read"), &KNOWN),
        Verdict::Refuse(Refusal::NotOffered)
    );
}

/// Every request here, under every start, and then under every narrowing of it.
#[test]
fn no_narrowing_lets_go_what_was_held() {
    let note = of_a_note();
    let in_the_fix = arguments(&json!({ "file_path": "/fix/app.ts" }));
    let of_the_map = arguments(&json!({ "slug": "capabilities/pay", "body": "Pays." }));
    let calls = [
        Call::Hosted(edit(&note)),
        Call::Hosted(edit(&in_the_fix)),
        Call::Hosted(atlas_write("mcp__atlas-vault__patch_concept", &of_the_map)),
        Call::BuiltIn(BuiltInCall {
            tool: "patch_concept",
            listed_as: ListedAs::Writes,
            arguments: &of_the_map,
        }),
        Call::TurnRead("work_status_read"),
    ];
    let places = [Placed::InVault, Placed::FixWorktree, Placed::Elsewhere];
    let steps = [
        Narrowing::AskEveryWrite,
        Narrowing::ReadOnly,
        Narrowing::Tools(TurnTools::default()),
    ];
    for within in [None, Some(Within::Organization), Some(Within::FixWorktree)] {
        for (call, place) in calls
            .iter()
            .flat_map(|call| places.map(|place| (*call, place)))
        {
            let wide = Mandate::new(TurnStart {
                within,
                tools: ["work_status_read"].into_iter().collect(),
                ..start()
            });
            for step in &steps {
                let mut narrow = wide.clone();
                narrow.narrow(step.clone());
                let facts = placed(place);
                let goes = |mandate| {
                    let verdict = judge(Some(mandate), &call, &facts);
                    matches!(verdict, Verdict::Allow(_))
                };
                assert!(
                    goes(&wide) || !goes(&narrow),
                    "[R-TURN-4] the mandate of an open turn grew: {within:?} {step:?} {call:?}"
                );
            }
        }
    }
}

#[test]
fn a_turn_that_only_reads_changes_nothing_without_the_person() {
    let note = of_a_note();
    let started_so = Mandate::new(TurnStart {
        work: Work::ReadOnly,
        ..start()
    });
    let call = Call::Hosted(edit(&note));
    for mandate in [started_so, narrowed([Narrowing::ReadOnly])] {
        assert_eq!(
            judge(Some(&mandate), &call, &KNOWN),
            Verdict::AskPerson(Because::ReadOnlyTurn)
        );
    }
}

#[test]
fn an_organization_turn_changes_no_other_file_of_the_vault() {
    let mandate = mandate_within(Within::Organization);
    let refused = |path: &str, kind| {
        let given = arguments(&json!({ "file_path": path }));
        let call = HostedCall {
            kind,
            ..edit(&given)
        };
        match judge(Some(&mandate), &Call::Hosted(call), &KNOWN) {
            Verdict::Refuse(Refusal::OutsideItsPlace { file }) => Some(file),
            _ => None,
        }
    };
    let file = |name: &str| Some(name.to_string());
    let write = Some("edit");
    assert_eq!(refused("/vault/a.md", write), file("a.md"));
    assert_eq!(refused("/vault/wiki/a.md", None), file("wiki/a.md"));
    for leads_out in ["organization/../a.md", "../b/organization/a.md"] {
        let path = format!("/vault/{leads_out}");
        assert_eq!(refused(&path, write), file(leads_out));
    }
    for stays in [
        "organization/a.md",
        "Organization/a.md",
        "wiki/../organization/a.md",
    ] {
        assert_eq!(refused(&format!("/vault/{stays}"), write), None, "{stays}");
    }
    assert_eq!(refused("/vault/a.md", Some("read")), None);
    assert_eq!(refused("/elsewhere/a.md", write), None, "it is asked about");

    let patch = arguments(&json!({ "slug": "capabilities/pay", "body": "Pays." }));
    let of_the_map = Call::Hosted(atlas_write("mcp__atlas-vault__patch_concept", &patch));
    assert!(allowed(&mandate, of_the_map, &KNOWN).is_some());
    let built_in = Call::BuiltIn(BuiltInCall {
        tool: "patch_concept",
        listed_as: ListedAs::Writes,
        arguments: &patch,
    });
    assert_eq!(allowed(&mandate, built_in, &KNOWN), None);
}

#[test]
fn a_fix_edits_its_worktree_and_no_vault() {
    let mandate = mandate_within(Within::FixWorktree);
    let in_the_fix = arguments(&json!({ "file_path": "/fix/app.ts" }));
    let in_the_fix = Call::Hosted(edit(&in_the_fix));
    let place = placed(Placed::FixWorktree);
    let goes = Some(Allowed::EditsFix {
        target: "app.ts".to_string(),
    });
    assert_eq!(allowed(&mandate, in_the_fix, &place), goes);
    let note = of_a_note();
    let elsewhere = |mandate: &Mandate, call, facts| {
        assert_eq!(
            judge(Some(mandate), &call, facts),
            Verdict::AskPerson(Because::OutsideItsPlace)
        );
    };
    elsewhere(&mandate, Call::Hosted(edit(&note)), &KNOWN);
    elsewhere(&self::mandate(), in_the_fix, &place);
    elsewhere(&mandate_within(Within::Organization), in_the_fix, &place);
}

#[test]
fn a_proof_of_one_turn_is_stale_in_the_next() {
    let note = of_a_note();
    let proof = proof(&mandate(), &Call::Hosted(edit(&note)));
    let next_turn = Mandate::new(TurnStart {
        turn: TurnId {
            turn: "t2".to_string(),
            ..start().turn
        },
        ..start()
    });
    assert!(proof.is_stale(&next_turn));
}

/// Does not compile while the proof has the trait: two impls would then fit `_`.
macro_rules! never {
    ($type:ty: $($bound:tt)+) => {{
        trait Fits<Which> {
            fn one() {}
        }
        impl<T: ?Sized> Fits<()> for T {}
        impl<T: $($bound)+> Fits<u8> for T {}
        <$type as Fits<_>>::one();
    }};
}

#[test]
fn a_proof_is_neither_copied_nor_read_from_text() {
    never!(JudgedAllow: Clone);
    never!(JudgedAllow: serde::de::DeserializeOwned);
}

#[test]
fn an_unoffered_tool_of_the_app_is_refused() {
    let mandate = Mandate::new(TurnStart {
        tools: TurnTools::from_iter(["work_status_read"]),
        ..start()
    });
    let read = |tool| judge(Some(&mandate), &Call::TurnRead(tool), &KNOWN);
    assert!(matches!(read("work_status_read"), Verdict::Allow(_)));
    assert_eq!(
        read("agent_sessions_read"),
        Verdict::Refuse(Refusal::NotOffered)
    );
}

#[test]
fn a_ticket_goes_in_every_turn_that_may_write_and_not_as_the_words_of_a_command() {
    let of_a_ticket = arguments(&json!({ "ticket": "T-1", "folder": "/elsewhere/worktree" }));
    let named = "mcp__atlas-vault__update_ticket";
    let call = HostedCall {
        kind: Some("other"),
        review: Review::of(Some(named), Some("atlas-vault")),
        ..atlas_write(named, &of_a_ticket)
    };
    let settings = [
        mandate(),
        narrowed([Narrowing::AskEveryWrite]),
        mandate_within(Within::Organization),
        mandate_within(Within::FixWorktree),
    ];
    let reads_only = narrowed([Narrowing::ReadOnly]);
    let went = allowed(&reads_only, Call::Hosted(call), &placed(Placed::Elsewhere));
    assert_eq!(went, None, "a turn that only reads");
    for (at, mandate) in settings.iter().enumerate() {
        for place in [Placed::Elsewhere, Placed::CodeFolder] {
            let went = allowed(mandate, Call::Hosted(call), &placed(place));
            assert!(
                matches!(went, Some(Allowed::Reads { .. })),
                "{at}: {went:?}"
            );
        }
        let words = HostedCall {
            kind: Some("execute"),
            name_is: ToolName::Stated,
            ..call
        };
        let went = allowed(mandate, Call::Hosted(words), &placed(Placed::Elsewhere));
        assert_eq!(went, None, "{at}");
    }
}
