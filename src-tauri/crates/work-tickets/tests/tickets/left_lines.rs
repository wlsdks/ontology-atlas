//! One ticket made from lines that others left.

use work_tickets::{
    Addition, Close, LeftLine, LineId, MOST_LINES_SETTLED, NotSettled, NotWritten, SettledAs,
    WhyNotSettled,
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
        store.begin(&asked("a", &["src/"])).expect("written");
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
    assert_eq!(ticket(&store, 4).open_lines().count(), 1);
    assert_eq!((shop.text(2), shop.text(3)), (newer, "torn".to_string()));
}

#[test]
fn as_many_lines_as_one_ticket_settles_and_no_more() {
    let shop = shop_with(1);
    let mut lines = vec![line(1, 1); MOST_LINES_SETTLED];
    lines.push(line(1, 2));
    let (_, refused) = shop
        .store()
        .begin_from(&asked("a", &["src/"]), &lines)
        .expect("written");
    let too_many = NotSettled {
        line: line(1, 2),
        why: WhyNotSettled::TooMany,
    };
    assert_eq!(refused, [too_many]);
    let settled = ticket(&shop.store(), 1).settled;
    assert_eq!(settled.len(), 1, "a line named twice is settled once");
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
