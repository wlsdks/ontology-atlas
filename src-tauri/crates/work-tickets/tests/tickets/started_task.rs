//! The ticket Atlas writes as a task starts, and the agent that says its plan in it.

use std::path::Path;

use work_tickets::{AskedIs, Begun, NewTicket, Plan, Taker, TicketStore, WrittenBy};

use crate::shop::{Shop, asked, closed, commit, git, number, scopes, ticket};

const SENTENCE: &str = "show what this Mac spends, by app";

fn started(store: &TicketStore, folder: &Path, agent: Option<&str>) -> NewTicket {
    NewTicket {
        written_by: WrittenBy::Start,
        asked: SENTENCE.into(),
        asked_is: AskedIs::TheirWords,
        title: None,
        plan: Plan::default(),
        taker: Some(Taker {
            began: None,
            agent: agent.map(str::to_string),
            place: store.place_of(folder).expect("a worktree"),
        }),
    }
}

/// What an agent in `folder` gets that asks for a ticket.
fn asks(store: &TicketStore, folder: &Path, agent: &str, may_change: &[&str]) -> Begun {
    let new = NewTicket {
        taker: Some(Taker {
            began: None,
            agent: Some(agent.into()),
            place: store.place_of(folder).expect("a worktree"),
        }),
        ..asked("the agent's own summary", may_change)
    };
    store.begin(&new).expect("it begins")
}

#[test]
fn the_first_plan_goes_into_the_ticket_of_the_start_and_the_next_does_not() {
    let shop = Shop::new();
    let store = shop.store();
    store
        .begin(&started(&store, &shop.till(), Some("claude")))
        .expect("written");
    let began = ticket(&store, 1);
    assert_eq!(began.agent.as_deref(), Some("claude-code"));
    assert!(began.start.is_some());

    let first = asks(&store, &shop.till(), "claude-code", &["src/"]);
    assert!(matches!(&first, Begun::New(it) if it.number == number(1)));
    let planned = ticket(&store, 1);
    assert!(planned.asked.starts_with(SENTENCE), "their words stay");
    assert_eq!(planned.may_change, scopes(&["src/"]));
    assert_eq!(planned.done_when.len(), 2);
    assert_eq!((planned.began, planned.start), (began.began, began.start));

    let before = shop.text(1);
    let second = asks(&store, &shop.till(), "codex", &["docs/"]);
    assert!(matches!(&second, Begun::AlreadyOpen(it) if it.number == number(1)));
    assert_eq!(shop.text(1), before);
}

#[test]
fn a_later_request_in_the_same_terminal_names_the_ticket_and_stands_behind_the_first_words() {
    let shop = Shop::new();
    let store = shop.store();
    let plans = |asked: &str, asked_is, title: Option<&str>| NewTicket {
        written_by: WrittenBy::Agent,
        asked: asked.into(),
        asked_is,
        title: title.map(str::to_string),
        ..crate::shop::asked("", &["src/"])
    };
    let of = |folder: &Path, new: NewTicket| {
        store
            .begin(&started(&store, folder, Some("claude")))
            .expect("written");
        let taker = started(&store, folder, Some("claude")).taker;
        let begun = store.begin(&NewTicket { taker, ..new });
        begun.expect("planned").ticket().clone()
    };
    let another = "add a switch for the dark mode";
    let later = of(&shop.till(), plans(another, AskedIs::TheirWords, None));
    assert_eq!(later.title, another);
    assert_eq!(later.asked, format!("{SENTENCE} {another}"));

    let same = of(
        &shop.worktree("same"),
        plans(SENTENCE, AskedIs::TheirWords, Some("Heat by app")),
    );
    assert_eq!(
        (same.title.as_str(), same.asked.as_str()),
        ("Heat by app", SENTENCE)
    );

    let summed = of(
        &shop.worktree("summed"),
        plans("a dark mode", AskedIs::MySummary, None),
    );
    assert_eq!(
        (summed.title.as_str(), summed.asked.as_str()),
        ("a dark mode", SENTENCE)
    );
}

#[test]
fn taking_the_ticket_of_a_start_by_its_number_gives_it_the_plan_only_on_its_own_branch() {
    let shop = Shop::new();
    let store = shop.store();
    let start = started(&store, &shop.till(), Some("claude"));
    store.begin(&start).expect("written");
    let by = |folder: &Path| Taker {
        began: None,
        agent: Some("codex".into()),
        place: store.place_of(folder).expect("a worktree"),
    };
    let plan = asked("", &["src/"]).plan;
    let before = shop.text(1);
    let elsewhere = store.take(number(1), &by(&shop.worktree("other")), &plan);
    assert!(matches!(elsewhere, Ok(Begun::AlreadyOpen(_))));
    assert_eq!(shop.text(1), before);
    let here = store.take(number(1), &by(&shop.till()), &plan);
    assert!(matches!(&here, Ok(Begun::New(it)) if it.done_when.len() == 2));
}

#[test]
fn a_persons_ticket_started_in_atlas_takes_the_plan_and_keeps_what_they_wrote() {
    let shop = Shop::new();
    let store = shop.store();
    let by_a_person = NewTicket {
        written_by: WrittenBy::Person,
        taker: None,
        ..started(&store, &shop.till(), None)
    };
    let taker = |folder: &Path| {
        started(&store, folder, Some("claude"))
            .taker
            .expect("a worktree")
    };
    let plan = asked("", &["src/"]).plan;
    let folders = [shop.worktree("by-number"), shop.worktree("by-asking")];
    for (at, folder) in (1..).zip(&folders) {
        store.begin(&by_a_person).expect("written");
        let begun = store.take(number(at), &taker(folder), &Plan::default());
        assert!(matches!(&begun, Ok(Begun::New(it)) if it.waits_for_a_plan()));
    }
    let by_number = store.take(number(1), &taker(&folders[0]), &plan);
    let by_asking = store.begin(&NewTicket {
        taker: Some(taker(&folders[1])),
        ..asked("do T-2", &["src/"])
    });
    for begun in [by_number, by_asking] {
        let begun = begun.expect("planned");
        assert!(matches!(begun, Begun::New(_)));
        let ticket = begun.ticket();
        assert_eq!(
            (ticket.title.as_str(), ticket.asked.as_str()),
            (SENTENCE, SENTENCE)
        );
        assert_eq!(ticket.done_when.len(), 2);
    }
}

#[test]
fn an_agent_begun_by_hand_in_a_terminal_is_given_the_ticket_of_that_start() {
    let shop = Shop::new();
    let store = shop.store();
    store
        .begin(&started(&store, &shop.till(), None))
        .expect("written");
    assert_eq!(ticket(&store, 1).agent, None);
    let given = asks(&store, &shop.till(), "codex-mcp-client", &["src/"]);
    assert!(matches!(&given, Begun::New(it) if it.number == number(1)));
    assert_eq!(ticket(&store, 1).agent.as_deref(), Some("codex"));
}

#[test]
fn a_branch_the_agent_made_before_its_plan_keeps_the_ticket() {
    let shop = Shop::new();
    let store = shop.store();
    store
        .begin(&started(&store, &shop.till(), Some("claude")))
        .expect("written");
    git(&shop.till(), &["switch", "-q", "-c", "feat/heat"]);
    let given = asks(&store, &shop.till(), "claude-code", &["src/"]);
    assert!(matches!(&given, Begun::New(it) if it.number == number(1)));
    let moved = ticket(&store, 1);
    assert_eq!(moved.branch.as_deref(), Some("feat/heat"));
    assert_eq!(moved.went_on[0].from.as_deref(), Some("till"));
}

#[test]
fn work_after_the_started_one_is_in_main_gets_a_ticket_of_its_own() {
    let shop = Shop::new();
    let store = shop.store();
    store
        .begin(&started(&store, &shop.till(), Some("claude")))
        .expect("written");
    commit(&shop.till(), "c", "1");
    git(
        &shop.main(),
        &["merge", "-q", "--no-ff", "--no-edit", "till"],
    );
    git(&shop.till(), &["switch", "-q", "-c", "next"]);
    let next = asks(&store, &shop.till(), "claude-code", &["src/"]);
    assert!(matches!(&next, Begun::New(it) if it.number == number(2)));
}

#[test]
fn a_start_on_a_branch_with_an_open_ticket_goes_on_with_that_one() {
    let shop = Shop::new();
    let store = shop.store();
    shop.begin(&shop.till());
    let before = shop.text(1);
    let start = started(&store, &shop.till(), Some("claude"));
    let begun = store.begin(&start).expect("it answers");
    assert!(matches!(&begun, Begun::AlreadyOpen(it) if it.number == number(1)));
    assert_eq!(shop.text(1), before);
    store
        .add(number(1), &[work_tickets::Addition::Close(closed())])
        .expect("closed");
    let begun = store.begin(&start).expect("written");
    assert!(matches!(&begun, Begun::New(it) if it.number == number(2)));
}
