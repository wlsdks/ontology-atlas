//! What a mandate takes from a turn, and what that does to an answer already judged.

use std::iter::empty;

use serde_json::json;
use turn_judge::{
    Allowed, Answers, Asked, Asking, Because, Call, HostedCall, JudgedAllow, Mandate, Narrowing,
    Placed, Refusal, Request, Revision, ShownHash, TurnId, TurnStart, TurnTools, Verdict, Within,
    Work, judge,
};

use crate::support::{
    ASKED, KNOWN, allowed, arguments, asking, atlas_write, edit, mandate, of_a_note, placed, start,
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
fn each_narrowing_raises_the_revision_once_and_gives_nothing_back() {
    let steps = [
        Narrowing::AskEveryWrite,
        Narrowing::ReadOnly,
        Narrowing::To(Within::Organization),
        Narrowing::Tools(empty::<String>().collect()),
    ];
    let mut mandate = Mandate::new(TurnStart {
        tools: ["work_status_read"].into_iter().collect(),
        ..start()
    });
    let mut seen: Vec<Revision> = vec![mandate.revision()];
    for step in steps {
        mandate.narrow(step.clone());
        assert!(!seen.contains(&mandate.revision()), "{step:?}");
        seen.push(mandate.revision());
        mandate.narrow(step.clone());
        assert_eq!(seen.last(), Some(&mandate.revision()), "{step:?} again");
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
    assert_eq!(
        again(&narrow, Asking::ByTheRule).revision(),
        narrow.revision()
    );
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
    let mandate = narrowed([Narrowing::To(Within::Organization)]);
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
}

#[test]
fn a_fix_edits_its_worktree_and_no_vault() {
    let mandate = narrowed([Narrowing::To(Within::FixWorktree)]);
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
    let places = [Within::FixWorktree, Within::Organization].map(Narrowing::To);
    elsewhere(&narrowed(places), in_the_fix, &place);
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
            shown: ShownHash::of(ASKED.shown),
        }
    );
    assert!(proof.is_for("c1", ASKED));
    assert!(
        !proof.is_for("c2", ASKED),
        "ids repeat across conversations"
    );
    assert!(!proof.is_for("c1", Asked { id: "8", ..ASKED }));
    let changed = Asked {
        shown: "Edit /vault/b.md",
        ..ASKED
    };
    assert!(!proof.is_for("c1", changed));
    let next_turn = Mandate::new(TurnStart {
        turn: TurnId {
            turn: "t2".to_string(),
            ..start().turn
        },
        ..start()
    });
    assert_eq!(next_turn.revision(), mandate.revision());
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
