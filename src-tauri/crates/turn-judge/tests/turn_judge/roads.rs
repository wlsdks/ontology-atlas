//! One request, asked by a hosted agent through its program and by the built-in agent in its turn.

use serde_json::{Value, json};
use turn_judge::{
    Allowed, BuiltInCall, Call, HostedCall, JudgeFacts, ListedAs, Mandate, Narrowing, Placed,
    ReadIn, Review, Verdict, judge, turns_on,
};

use crate::support::{KNOWN, allowed, applies, arguments, asking, atlas_write, mandate, placed};

struct Roads {
    hosted: Option<Allowed>,
    built_in: Option<Allowed>,
}

fn both(mandate: &Mandate, tool: &str, listed_as: ListedAs, given: &Value) -> Roads {
    let given = arguments(given);
    let named = format!("mcp__atlas-vault__{tool}");
    let hosted = HostedCall {
        review: match listed_as {
            ListedAs::Reads => Review::Permission,
            ListedAs::Writes => Review::OntologyWrite,
        },
        ..atlas_write(&named, &given)
    };
    let built_in = BuiltInCall {
        tool,
        listed_as,
        arguments: &given,
    };
    Roads {
        hosted: allowed(mandate, Call::Hosted(hosted), &placed(Placed::Elsewhere)),
        built_in: allowed(mandate, Call::BuiltIn(built_in), &KNOWN),
    }
}

#[test]
fn get_concepts_gets_one_verdict_whichever_road_it_came_by() {
    let mut narrowed = mandate();
    narrowed.narrow(Narrowing::AskEveryWrite);
    narrowed.narrow(Narrowing::ReadOnly);
    for mandate in [mandate(), narrowed] {
        for (given, goes) in [
            (json!({ "slugs": ["capabilities/pay"] }), true),
            (json!({ "path": "capabilities/pay.md" }), true),
            (json!({ "rootPath": "/elsewhere" }), false),
            (json!({ "path": "../a.md" }), false),
        ] {
            let roads = both(&mandate, "get_concepts", ListedAs::Reads, &given);
            let place = ReadIn::OpenFolder;
            let expected = goes.then_some(Allowed::Reads { place });
            assert_eq!(roads.hosted, expected, "{given}");
            assert_eq!(
                roads.built_in, expected,
                "[R-TURN-6] {given}: a road decides for itself: ask the judge"
            );
        }
    }
}

#[test]
fn a_patch_goes_and_waits_on_both_roads_alike() {
    let given = json!({ "slug": "capabilities/pay", "body": "Charges a card." });
    let patched = |mandate: &Mandate| both(mandate, "patch_concept", ListedAs::Writes, &given);
    let goes = Some(applies("patch_concept", None));
    let roads = patched(&mandate());
    assert_eq!((roads.hosted, roads.built_in), (goes.clone(), goes));
    let mut asks = mandate();
    asks.narrow(Narrowing::AskEveryWrite);
    let roads = patched(&asks);
    assert_eq!(
        (roads.hosted, roads.built_in),
        (None, None),
        "[I8] a request outside the mandate went without the person"
    );
}

/// The app reads a fact only when it is named here, so a read that needs none costs no look at the
/// disk.
#[test]
fn a_read_of_the_map_turns_on_no_fact() {
    let given = arguments(&json!({ "slugs": ["capabilities/pay"] }));
    let hosted = HostedCall {
        review: Review::Permission,
        ..atlas_write("mcp__atlas-vault__get_concepts", &given)
    };
    let built_in = BuiltInCall {
        tool: "get_concepts",
        listed_as: ListedAs::Reads,
        arguments: &given,
    };
    for call in [Call::Hosted(hosted), Call::BuiltIn(built_in)] {
        let request = asking(call);
        assert_eq!(turns_on(&mandate(), &request, &JudgeFacts::UNREAD), None);
        let verdict = judge(Some(&mandate()), &request, &JudgeFacts::UNREAD);
        assert!(matches!(verdict, Verdict::Allow(_)));
    }
}

/// The rule's own table must agree with what the server lists, or the call waits.
#[test]
fn a_read_listed_as_a_write_does_not_go_as_one() {
    let given = json!({ "slugs": ["capabilities/pay"] });
    let roads = both(&mandate(), "get_concepts", ListedAs::Writes, &given);
    assert_eq!((roads.hosted, roads.built_in), (None, None));
}
