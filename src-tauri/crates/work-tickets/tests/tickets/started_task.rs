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
            agent: agent.map(str::to_string),
            place: store.place_of(folder).expect("a worktree"),
        }),
    }
}

/// What an agent in `folder` gets that asks for a ticket.
fn asks(store: &TicketStore, folder: &Path, agent: &str, may_change: &[&str]) -> Begun {
    let new = NewTicket {
        taker: Some(Taker {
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
    assert_eq!(planned.asked, SENTENCE, "the person's words stay");
    assert_eq!(planned.may_change, scopes(&["src/"]));
    assert_eq!(planned.done_when.len(), 2);
    assert_eq!((planned.began, planned.start), (began.began, began.start));

    let before = shop.text(1);
    let second = asks(&store, &shop.till(), "codex", &["docs/"]);
    assert!(matches!(&second, Begun::AlreadyOpen(it) if it.number == number(1)));
    assert_eq!(shop.text(1), before);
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
