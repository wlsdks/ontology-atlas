//! The desk a page asks, over and over, until the look is over.

use std::path::PathBuf;
use std::time::{Duration, Instant};

use folder_projects::{Desk, Look, Needs, Seen};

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
        allow: <[PathBuf]>::to_vec,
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
