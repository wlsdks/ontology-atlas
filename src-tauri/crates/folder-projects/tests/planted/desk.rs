//! The desk a page asks, over and over, until the look is over.

use std::time::{Duration, Instant};

use folder_projects::{Desk, Look, Needs, NotOpened, Seen};

use crate::plant::Planted;

fn to_the_end(desk: &Desk) -> Seen {
    let began = Instant::now();
    loop {
        let seen = desk.seen(0);
        if seen.is_over {
            return seen;
        }
        assert!(began.elapsed() < Duration::from_secs(20), "{seen:?}");
        std::thread::sleep(Duration::from_millis(5));
    }
}

#[test]
fn an_answer_is_told_once_and_a_new_folder_takes_the_place_of_the_old_one() {
    let planted = Planted::new();
    planted.repository("two/a", "", &[]);
    planted.repository("two/b", "", &[]);
    planted.folder("none/x");
    let desk = Desk::new(Needs {
        home: || None,
        may_open: |_| true,
        allow: |_| {},
        allow_as_one: |_| {},
        open: |_| None,
    });
    desk.begin_again();
    assert_eq!(desk.seen(0).look, None);

    desk.begin(&planted.at("two"));
    let two = to_the_end(&desk);
    assert!(matches!(&two.look, Some(Look::Several { found }) if found.projects.len() == 2));
    let again = desk.seen(two.number);
    assert_eq!((again.look, again.is_over), (None, true));

    desk.begin(&planted.at("none"));
    let none = to_the_end(&desk);
    let looked = |look| matches!(look, Some(Look::Nothing { found }) if found.looked == 2);
    assert!(looked(none.look));
    assert!(none.number > two.number);

    planted.repository("none/x", "", &[]);
    desk.begin_again();
    assert!(matches!(to_the_end(&desk).look, Some(Look::One { .. })));
}

thread_local! {
    static AS_ONE: std::cell::RefCell<Vec<std::path::PathBuf>> = const { std::cell::RefCell::new(Vec::new()) };
}

#[test]
fn only_what_a_look_told_as_one_is_let_open_as_one() {
    let planted = Planted::new();
    planted.repository("one/a/shop", "", &[]);
    planted.folder("one/a/shop/src");
    planted.folder("none/x");
    planted.repository("two/a", "", &[]);
    planted.repository("two/b", "", &[]);
    let desk = Desk::new(Needs {
        home: || None,
        may_open: |place| place.is_dir(),
        allow: |_| {},
        allow_as_one: |place| AS_ONE.with_borrow_mut(|all| all.push(place.to_path_buf())),
        open: |_| None,
    });
    assert_eq!(desk.allow_as_one(), Err(NotOpened::NotListed));
    for (picked, opens) in [
        ("one", "one/a/shop"),
        ("one/a/shop", "one/a/shop"),
        ("one/a/shop/src", "one/a/shop"),
        ("none", "none"),
    ] {
        desk.begin(&planted.at(picked));
        to_the_end(&desk);
        assert_eq!(desk.allow_as_one(), Ok(planted.at(opens)), "{picked}");
    }
    let allowed = AS_ONE.take();
    assert_eq!(allowed.len(), 4);
    for refused in ["two", "not-there"] {
        desk.begin(&planted.at(refused));
        to_the_end(&desk);
        assert_eq!(desk.allow_as_one(), Err(NotOpened::NotListed), "{refused}");
    }
    desk.begin(&planted.at("one"));
    to_the_end(&desk);
    std::fs::remove_dir_all(planted.at("one")).expect("gone");
    assert_eq!(desk.allow_as_one(), Err(NotOpened::AllGone));
    assert!(AS_ONE.take().is_empty());
}
