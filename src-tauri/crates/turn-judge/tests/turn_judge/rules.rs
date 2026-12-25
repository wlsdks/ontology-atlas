use serde_json::json;
use turn_judge::{
    AgentRuns, Arguments, Because, BuiltInCall, Call, CardSlot, Copies, Fact, JudgeFacts, Known,
    ListedAs, Mandate, Narrowing, Offered, OptionKind, Placed, Question, Refusal, Request,
    StartedBy, TurnRemovals, TurnStart, Undo, Verdict, Within, judge, turns_on,
};

use crate::support::{
    ALLOW_ONCE, ASKED, KNOWN, allowed, arguments, asking, atlas_write, edit, mandate, of_a_note,
    placed, start,
};

/// Why nobody can tell, as a source says it: a later read may bring the value.
fn unknown<T>() -> Known<T> {
    JudgeFacts::UNREAD
        .undo
        .map(|_| unreachable!("it is unknown"))
}

/// The same fact with a value that is only the last one read.
fn as_of<T>(value: T) -> Known<T> {
    match unknown::<T>() {
        Known::Unknown(why) => Known::AsOf(value, why),
        known => known,
    }
}

struct Rule {
    name: &'static str,
    within: Option<Within>,
    arguments: Arguments,
    call: fn(&Arguments) -> Call<'_>,
    /// Under which it goes.
    facts: JudgeFacts<'static>,
    /// The same with the one fact unknown, then with it as it was last read.
    without: [JudgeFacts<'static>; 2],
    fact: Option<Fact>,
}

impl Rule {
    fn mandate(&self, started_by: StartedBy) -> Mandate {
        let mut mandate = Mandate::new(TurnStart {
            started_by,
            ..start()
        });
        if let Some(place) = self.within {
            mandate.narrow(Narrowing::To(place));
        }
        mandate
    }
}

fn of_the_map(arguments: &Arguments) -> Call<'_> {
    Call::Hosted(atlas_write("mcp__atlas-vault__patch_concept", arguments))
}

fn removal(arguments: &Arguments) -> Call<'_> {
    Call::Hosted(atlas_write("mcp__atlas-vault__delete_concept", arguments))
}

fn hosted_edit(arguments: &Arguments) -> Call<'_> {
    Call::Hosted(edit(arguments))
}

fn built_in(arguments: &Arguments) -> Call<'_> {
    Call::BuiltIn(BuiltInCall {
        tool: "patch_concept",
        listed_as: ListedAs::Writes,
        arguments,
    })
}

fn a_look(arguments: &Arguments) -> Call<'_> {
    Call::Hosted(turn_judge::HostedCall {
        tool: Some("Read"),
        kind: Some("read"),
        ..edit(arguments)
    })
}

/// A rule that goes on [`KNOWN`] and not with one fact of it replaced by either of `without`.
const fn rule(
    name: &'static str,
    arguments: Arguments,
    call: fn(&Arguments) -> Call<'_>,
    without: [JudgeFacts<'static>; 2],
    fact: Option<Fact>,
) -> Rule {
    Rule {
        name,
        within: None,
        arguments,
        call,
        facts: KNOWN,
        without,
        fact,
    }
}

fn patch() -> Arguments {
    arguments(&json!({ "slug": "capabilities/pay", "body": "Pays." }))
}

fn without_a_place(place: Placed) -> [JudgeFacts<'static>; 2] {
    [unknown(), as_of(place)].map(|place| JudgeFacts { place, ..KNOWN })
}

/// Each rule that lets a request go because of a fact.
fn rules() -> Vec<Rule> {
    let undo = [unknown(), as_of(Undo::Ready)].map(|undo| JudgeFacts { undo, ..KNOWN });
    let copies = [unknown(), as_of(Copies::EveryFile)].map(|copies| JudgeFacts { copies, ..KNOWN });
    let agent = [unknown(), as_of(AgentRuns::InTheVault)];
    let agent = agent.map(|agent_runs| JudgeFacts {
        agent_runs,
        ..KNOWN
    });
    let removals = [unknown(), as_of(TurnRemovals::RestAllowed {})];
    let removals = removals.map(|removals| JudgeFacts { removals, ..KNOWN });
    let in_vault = without_a_place(Placed::InVault);
    let of_file = |file: &str| Some(Fact::Copies(vec![file.to_string()]));
    let old = arguments(&json!({ "slug": "capabilities/old", "confirm": true }));
    let (place, runs) = (Some(Fact::Place), Some(Fact::AgentRuns));
    vec![
        rule(
            "an edit with its undo",
            of_a_note(),
            hosted_edit,
            undo,
            None,
        ),
        rule("a map write with its undo", patch(), of_the_map, undo, None),
        rule(
            "a built-in write with its undo",
            patch(),
            built_in,
            undo,
            None,
        ),
        rule(
            "an edit in the vault",
            of_a_note(),
            hosted_edit,
            in_vault,
            place.clone(),
        ),
        rule(
            "a look into the vault",
            of_a_note(),
            a_look,
            in_vault,
            place,
        ),
        rule("a map write in the vault", patch(), of_the_map, agent, runs),
        rule(
            "a copied edit",
            of_a_note(),
            hosted_edit,
            copies,
            of_file("/vault/a.md"),
        ),
        rule(
            "a copied built-in write",
            patch(),
            built_in,
            copies,
            of_file("capabilities/pay.md"),
        ),
        rule(
            "a removal within the budget",
            old,
            removal,
            removals,
            Some(Fact::Removals),
        ),
        an_edit_in_the_fix(),
        a_fitting_organization_document(),
    ]
}

fn an_edit_in_the_fix() -> Rule {
    Rule {
        within: Some(Within::FixWorktree),
        facts: placed(Placed::FixWorktree),
        ..rule(
            "an edit in the fix",
            of_a_note(),
            hosted_edit,
            without_a_place(Placed::FixWorktree),
            Some(Fact::Place),
        )
    }
}

fn a_fitting_organization_document() -> Rule {
    let fits = Some("organization/pay.md");
    let with = |organization_fits| JudgeFacts {
        organization_fits,
        ..KNOWN
    };
    Rule {
        facts: with(Known::Yes(fits)),
        ..rule(
            "a fitting organization document",
            arguments(&json!({ "file_path": "/vault/organization/pay.md" })),
            hosted_edit,
            [unknown(), as_of(fits)].map(with),
            Some(Fact::OrganizationFits),
        )
    }
}

#[test]
fn what_goes_on_a_known_fact_asks_on_an_unknown_one_and_says_which() {
    for rule in rules() {
        let Rule {
            name, facts, fact, ..
        } = &rule;
        let mandate = &rule.mandate(StartedBy::Person);
        let call = (rule.call)(&rule.arguments);
        assert!(allowed(mandate, call, facts).is_some(), "{name}");
        for without in &rule.without {
            let verdict = judge(Some(mandate), &asking(call), without);
            assert!(
                matches!(verdict, Verdict::AskPerson(_)),
                "[R-TURN-7] rule `{name}` allowed with a fact unknown: an unknown fact answers `AskPerson`"
            );
            assert_eq!(turns_on(mandate, &asking(call), without), *fact, "{name}");
        }
    }
}

#[test]
fn a_run_without_a_free_card_is_refused_where_a_person_would_be_asked() {
    for rule in rules() {
        let mandate = rule.mandate(StartedBy::Run);
        let request = asking((rule.call)(&rule.arguments));
        for (card_slot, is_asked) in [
            (Known::Yes(CardSlot::Open), true),
            (Known::Yes(CardSlot::Full), false),
            (as_of(CardSlot::Open), false),
            (unknown(), false),
        ] {
            let facts = JudgeFacts {
                card_slot,
                ..rule.without[0]
            };
            match judge(Some(&mandate), &request, &facts) {
                Verdict::AskPerson(_) => assert!(is_asked, "{}", rule.name),
                Verdict::Refuse(Refusal::NobodyToAsk(_)) => assert!(!is_asked, "{}", rule.name),
                other => panic!("{}: {other:?}", rule.name),
            }
        }
    }
}

#[test]
fn nothing_goes_without_an_open_turn() {
    for rule in rules() {
        let request = asking((rule.call)(&rule.arguments));
        let expected = match rule.name {
            // The page refuses these, since the tool server would.
            "a map write with its undo"
            | "a map write in the vault"
            | "a removal within the budget" => Verdict::Refuse(Refusal::NoTurn),
            _ => Verdict::AskPerson(Because::NoTurn),
        };
        assert_eq!(
            judge(None, &request, &rule.facts),
            expected,
            "{}",
            rule.name
        );
    }
    let read = asking(Call::TurnRead("work_status_read"));
    assert_eq!(judge(None, &read, &KNOWN), Verdict::Refuse(Refusal::NoTurn));
}

#[test]
fn an_allow_that_lasts_is_never_chosen() {
    let offered = |id, kind| Offered { id, kind };
    let always = offered("always", OptionKind::AllowAlways);
    let again = offered("yes too", OptionKind::AllowOnce);
    let no = offered("no", OptionKind::RejectOnce);
    let odd = offered("odd", OptionKind::Other);
    let note = of_a_note();
    let chosen = |call, options: &[Offered<'_>]| {
        let question = Question::OfAProgram {
            asked: ASKED,
            options,
        };
        match judge(Some(&mandate()), &Request { question, call }, &KNOWN) {
            Verdict::Allow(proof) => match proof.answers() {
                turn_judge::Answers::AProgram { option, .. } => Some(option.clone()),
                other => panic!("{other:?}"),
            },
            Verdict::AskPerson(Because::NoSingleAllow) => None,
            other => panic!("{other:?}"),
        }
    };
    let yes = Some("yes".to_string());
    for (call, of_several) in [(hosted_edit(&note), None), (a_look(&note), yes.clone())] {
        assert_eq!(chosen(call, &[always, no, ALLOW_ONCE]), yes);
        assert_eq!(chosen(call, &[ALLOW_ONCE, again]), of_several);
        for without in [&[][..], &[always][..], &[always, no, odd][..]] {
            assert_eq!(
                chosen(call, without),
                None,
                "[R-TURN-8] a mandate chose a lasting allow: only the person chooses one"
            );
        }
    }
}

#[test]
fn an_agent_that_runs_in_another_folder_writes_nothing_unasked() {
    let patch = arguments(&json!({ "slug": "capabilities/pay", "body": "Pays." }));
    let facts = JudgeFacts {
        agent_runs: Known::Yes(AgentRuns::InAnotherFolder),
        ..KNOWN
    };
    assert_eq!(
        judge(Some(&mandate()), &asking(of_the_map(&patch)), &facts),
        Verdict::AskPerson(Because::AnotherFolder)
    );
}
