//! What a start hands over to be written down, and when.

use std::sync::{Arc, Mutex};

use act_door::Turns;

use super::{Desk, git};
use crate::{
    Ask, ForThisTask, Opens, StartAnswer, StartedWork, TicketAsked, WorkToWriteDown, WritesTickets,
};

#[derive(Debug, PartialEq, Eq)]
struct Told {
    branch: String,
    ticket: TicketAsked,
    agent: Option<&'static str>,
    terminals_open: usize,
}

struct Listens {
    work: StartedWork,
    told: Arc<Mutex<Vec<Told>>>,
}

impl WritesTickets for Listens {
    fn work_starts(&self, work: &WorkToWriteDown<'_>) {
        let rows = self.work.list().unwrap();
        self.told.lock().unwrap().push(Told {
            branch: git(work.folder, &["branch", "--show-current"])
                .trim()
                .into(),
            ticket: work.ticket.clone(),
            agent: work.agent,
            terminals_open: rows.iter().map(|row| row.terminals.len()).sum(),
        });
    }
}

fn written(asked: &str) -> TicketAsked {
    TicketAsked::Written {
        asked: asked.into(),
    }
}

#[test]
fn the_words_are_written_down_in_the_new_worktree_before_anything_opens_there() {
    let desk = Desk::new();
    let told = Arc::new(Mutex::new(Vec::new()));
    desk.work.write_tickets_with(Arc::new(Listens {
        work: desk.work.clone(),
        told: Arc::clone(&told),
    }));
    let start = |message: &str, ticket: Option<TicketAsked>, opens| {
        let ask = Ask {
            ticket,
            own: ForThisTask {
                opens,
                ..ForThisTask::default()
            },
            ..desk.ask(message)
        };
        let started = desk.work.start(&Turns::of_the_app(), &ask);
        assert!(
            matches!(started, StartAnswer::Started { .. }),
            "{started:?}"
        );
        let mut told = told.lock().unwrap();
        std::mem::take(&mut *told)
    };
    let with_place = start(
        "fix login\n\nPlace: Login",
        Some(written("fix login")),
        Opens::Agent,
    );
    assert_eq!(with_place.len(), 1);
    assert_eq!(
        with_place[0],
        Told {
            branch: "fix-login".into(),
            ticket: written("fix login"),
            agent: Some("claude"),
            terminals_open: 0,
        }
    );
    assert_eq!(start("fix logout", None, Opens::Agent), []);
    let by_hand = start(
        "look at the cart",
        Some(written("look at the cart")),
        Opens::Shell,
    );
    assert_eq!(by_hand[0].agent, None);
    assert_eq!(start("", Some(written("  ")), Opens::Shell), []);
    assert_eq!(start("hello!", Some(written("hello!")), Opens::Agent), []);
    let taken = TicketAsked::Taken {
        number: "T-12".into(),
        repository: "/shop".into(),
    };
    let of_a_ticket = start("do T-12", Some(taken.clone()), Opens::Agent);
    assert_eq!(of_a_ticket[0].ticket, taken);
}
