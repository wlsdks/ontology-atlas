//! One ticket made from lines that others left.

use work_tickets::{
    Addition, Begun, Close, LeftLine, LineId, MOST_LINES_SETTLED, NotSettled, NotWritten,
    SettledAs, Taker, WhyNotSettled,
};

use crate::shop::{Shop, asked, closed, left, number, ticket};

fn line(ticket: u32, line: u32) -> LeftLine {
    LeftLine {
        ticket: number(ticket),
        line: LineId::new(line).expect("a line"),
    }
}

/// `tickets` closed ones, each with two lines left.
fn shop_with(tickets: u32) -> Shop {
    let shop = Shop::new();
    let store = shop.store();
    for of in 1..=tickets {
        shop.of_nobody(of);
        let close = Close {
            left_out: vec![left("fan speed", "fan speed")],
            not_checked: vec![left("not tried", "installed app")],
            ..closed()
        };
        store
            .add(number(of), &[Addition::Close(close)])
            .expect("closed");
    }
    shop
}

#[test]
fn one_ticket_settles_the_lines_of_several() {
    let shop = shop_with(3);
    let store = shop.store();
    let lines = [line(1, 2), line(2, 2), line(3, 2), line(3, 1)];
    let (begun, refused) = store
        .begin_from(&asked("try the installed app", &["src/"]), &lines)
        .expect("written");
    let by = begun.ticket().number;
    assert_eq!((by, refused), (number(4), Vec::new()));
    assert_eq!(begun.ticket().from, lines);
    assert_eq!(ticket(&store, 4).from, lines, "read again from the file");
    let text = shop.text(4);
    assert!(text.contains("from:\n  - T-1 L2\n  - T-2 L2\n"), "{text}");
    for left in lines {
        let settled = ticket(&store, left.ticket.get()).settled_as(left.line);
        assert_eq!(settled, Some(SettledAs::Ticket(by)));
    }
    let open = ticket(&store, 1);
    assert_eq!(open.open_lines().count(), 1);
    // Taken back, it is open again.
    let again = Addition::Settle {
        line: lines[0].line,
        how: SettledAs::OpenAgain,
    };
    assert_eq!(
        store
            .add(number(1), &[again])
            .expect("written")
            .open_lines()
            .count(),
        2
    );
}

#[test]
fn a_line_that_cannot_be_settled_is_named_and_the_ticket_is_made() {
    let shop = shop_with(4);
    let store = shop.store();
    let not_needed = Addition::Settle {
        line: line(1, 1).line,
        how: SettledAs::NotNeeded,
    };
    store.add(number(1), &[not_needed]).expect("settled");
    let newer = shop.text(2).replace("ticket/v1", "ticket/v9");
    shop.write(2, &newer);
    shop.write(3, "torn");
    let lines = [
        line(1, 1),
        line(1, 7),
        line(2, 1),
        line(3, 1),
        line(9, 1),
        line(4, 1),
    ];
    let (begun, refused) = store
        .begin_from(&asked("settle them", &["src/"]), &lines)
        .expect("written");
    let refused_as = |line, why| NotSettled { line, why };
    assert_eq!(
        refused,
        [
            refused_as(lines[0], WhyNotSettled::AlreadySettled),
            refused_as(lines[1], WhyNotSettled::Gone),
            refused_as(lines[2], WhyNotSettled::Newer),
            refused_as(lines[3], WhyNotSettled::Damaged),
            refused_as(lines[4], WhyNotSettled::Gone),
        ]
    );
    assert_eq!(
        ticket(&store, begun.ticket().number.get()).asked,
        "settle them"
    );
    assert_eq!(begun.ticket().from, [line(4, 1)], "only what it settled");
    assert_eq!(ticket(&store, 4).open_lines().count(), 1);
    assert_eq!((shop.text(2), shop.text(3)), (newer, "torn".to_string()));
}

#[test]
fn as_many_lines_as_one_ticket_settles_and_no_more() {
    let shop = shop_with(1);
    let many = u32::try_from(MOST_LINES_SETTLED).expect("few") + 1;
    let left: String = (3..=many)
        .map(|id| format!("- L{id} (fan speed): a\n"))
        .collect();
    shop.write(1, &format!("{}{left}", shop.text(1)));
    let mut lines = vec![line(1, 1)];
    lines.extend((1..=many).map(|id| line(1, id)));
    let (_, refused) = shop
        .store()
        .begin_from(&asked("a", &["src/"]), &lines)
        .expect("written");
    let too_many = NotSettled {
        line: line(1, many),
        why: WhyNotSettled::TooMany,
    };
    assert_eq!(refused, [too_many]);
    let settled = ticket(&shop.store(), 1).settled;
    assert_eq!(settled.len(), 200, "a line named twice is settled once");
}

#[test]
fn an_open_ticket_names_the_lines_it_settles_later_too() {
    let shop = shop_with(1);
    let store = shop.store();
    let begun = shop.begin(&shop.till());
    assert_eq!(begun.from, []);
    let mut new = asked("a", &["src/"]);
    new.taker = Some(Taker {
        began: None,
        agent: None,
        place: store.place_of(&shop.till()).expect("a worktree"),
    });
    for left in [line(1, 2), line(1, 1)] {
        let (open, refused) = store.begin_from(&new, &[left]).expect("written");
        assert!(matches!(open, Begun::AlreadyOpen(_)) && refused.is_empty());
    }
    assert_eq!(
        ticket(&store, begun.number.get()).from,
        [line(1, 2), line(1, 1)]
    );
}

#[test]
fn a_line_that_is_not_there_cannot_be_settled() {
    let shop = shop_with(1);
    let settle = Addition::Settle {
        line: line(1, 9).line,
        how: SettledAs::NotNeeded,
    };
    let before = shop.text(1);
    let refused = shop.store().add(number(1), &[settle]);
    assert!(matches!(refused, Err(NotWritten::NoSuchLine)));
    assert_eq!(shop.text(1), before);
}

/// The ticket names its lines first. Here the program ended before it settled them.
#[test]
fn what_a_killed_program_did_not_settle_is_settled_by_the_next_write() {
    let shop = shop_with(1);
    let store = shop.store();
    shop.begin(&shop.till());
    let torn = shop.text(2);
    let torn = torn.replacen("asked_is:", "from:\n  - T-1 L1\n  - T-1 L2\nasked_is:", 1);
    shop.write(2, &torn);
    assert_eq!(ticket(&store, 1).open_lines().count(), 2);
    let found = |text: &str| Addition::Found(vec![text.into()]);
    store.add(number(2), &[found("a")]).expect("written");
    assert_eq!(ticket(&store, 1).open_lines().count(), 0);
    // A person opens one again: it is no line this ticket still has to settle.
    let again = Addition::Settle {
        line: line(1, 2).line,
        how: SettledAs::OpenAgain,
    };
    store.add(number(1), &[again]).expect("written");
    store.add(number(2), &[found("b")]).expect("written");
    assert_eq!(ticket(&store, 1).open_lines().count(), 1);
}
