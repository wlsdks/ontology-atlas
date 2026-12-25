//! What a mandate takes from a turn, and what that does to an answer already judged.

use serde_json::json;
use turn_judge::{
    Allowed, Answers, Arguments, Asked, Asking, Because, BuiltInCall, Call, HostedCall,
    JudgedAllow, ListedAs, Mandate, Narrowing, Offered, OptionKind, Placed, Question, Refusal,
    Request, ShownHash, TurnId, TurnStart, TurnTools, Verdict, Within, Work, judge,
};

use crate::support::{
    ALLOW_ONCE, ASKED, KNOWN, QUESTION, allowed, arguments, asking, atlas_write, edit, mandate,
    mandate_within, of_a_note, placed, start,
};

fn narrowed(by: impl IntoIterator<Item = Narrowing>) -> Mandate {
    let mut mandate = mandate();
    for step in by {
        mandate.narrow(step);
    }
    mandate
}

fn proof(mandate: &Mandate, request: &Request<'_>) -> JudgedAllow {
    let proof = match judge(Some(mandate), request, &KNOWN) {
        Verdict::Allow(proof) => Some(proof),
        Verdict::AskPerson(_) | Verdict::Refuse(_) => None,
    };
    proof.expect("it goes")
}

#[test]
fn a_switch_to_ask_before_every_write_stales_the_proof_and_holds_the_next_write() {
    let note = of_a_note();
    let request = asking(Call::Hosted(edit(&note)));
    let mut mandate = mandate();
    let judged_before = proof(&mandate, &request);
    assert!(!judged_before.is_stale(&mandate));
    mandate.narrow(Narrowing::AskEveryWrite);
    assert!(judged_before.is_stale(&mandate));
    assert_eq!(
        judge(Some(&mandate), &request, &KNOWN),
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
    let read = asking(Call::BuiltIn(BuiltInCall {
        tool: "list_concepts",
        listed_as: ListedAs::Reads,
        arguments: &nothing,
    }));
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
        judge(
            Some(&mandate),
            &asking(Call::TurnRead("work_status_read")),
            &KNOWN
        ),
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
                    let verdict = judge(Some(mandate), &asking(call), &facts);
                    matches!(verdict, Verdict::Allow(_))
                };
                assert!(
                    goes(&wide) || !goes(&narrow),
                    "{within:?} {step:?} {call:?}"
                );
            }
        }
    }
}

#[test]
fn a_kept_mandate_made_again_is_never_wider_than_it_was_or_than_the_setting() {
    let note = of_a_note();
    let edit = Call::Hosted(edit(&note));
    let goes = |mandate: &Mandate| allowed(mandate, edit, &KNOWN).is_some();
    let wide = mandate();
    let narrow = narrowed([Narrowing::AskEveryWrite]);
    let again = |kept: &Mandate, setting| Mandate::made_again(kept.clone(), setting);
    assert!(goes(&again(&wide, Asking::ByTheRule)));
    assert!(!goes(&again(&wide, Asking::EveryWrite)));
    assert!(!goes(&again(&narrow, Asking::ByTheRule)));
    assert_eq!(again(&narrow, Asking::ByTheRule), narrow);
    let judged_before = proof(&wide, &asking(edit));
    assert!(judged_before.is_stale(&again(&wide, Asking::EveryWrite)));
}

#[test]
fn a_turn_that_only_reads_changes_nothing_without_the_person() {
    let note = of_a_note();
    let started_so = Mandate::new(TurnStart {
        work: Work::ReadOnly,
        ..start()
    });
    let request = asking(Call::Hosted(edit(&note)));
    for mandate in [started_so, narrowed([Narrowing::ReadOnly])] {
        assert_eq!(
            judge(Some(&mandate), &request, &KNOWN),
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
        match judge(Some(&mandate), &asking(Call::Hosted(call)), &KNOWN) {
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
            judge(Some(mandate), &asking(call), facts),
            Verdict::AskPerson(Because::OutsideItsPlace)
        );
    };
    elsewhere(&mandate, Call::Hosted(edit(&note)), &KNOWN);
    elsewhere(&self::mandate(), in_the_fix, &place);
    elsewhere(&mandate_within(Within::Organization), in_the_fix, &place);
}

#[test]
fn a_proof_answers_its_own_request_of_its_own_turn_alone() {
    let note = of_a_note();
    let mandate = mandate();
    let proof = proof(&mandate, &asking(Call::Hosted(edit(&note))));
    assert_eq!(
        proof.answers(),
        &Answers::AProgram {
            request: "7".to_string(),
            option: "yes".to_string(),
            shown: ShownHash::of(ASKED.shown, &[ALLOW_ONCE]),
        }
    );
    assert!(proof.is_for("c1", QUESTION));
    assert!(
        !proof.is_for("c2", QUESTION),
        "ids repeat across conversations"
    );
    let of = |asked, options| Question::OfAProgram { asked, options };
    let other = Asked { id: "8", ..ASKED };
    assert!(!proof.is_for("c1", of(other, &[ALLOW_ONCE])));
    let changed = Asked {
        shown: "Edit /vault/b.md",
        ..ASKED
    };
    assert!(!proof.is_for("c1", of(changed, &[ALLOW_ONCE])));
    let turned = Offered {
        kind: OptionKind::AllowAlways,
        ..ALLOW_ONCE
    };
    assert!(!proof.is_for("c1", of(ASKED, &[turned])));
    assert!(!proof.is_for("c1", Question::OfItsOwnTurn(ASKED)));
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
    let read = |tool| judge(Some(&mandate), &asking(Call::TurnRead(tool)), &KNOWN);
    assert!(matches!(read("work_status_read"), Verdict::Allow(_)));
    assert_eq!(
        read("agent_sessions_read"),
        Verdict::Refuse(Refusal::NotOffered)
    );
}
