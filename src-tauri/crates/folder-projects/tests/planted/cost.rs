//! Criterion 5 of the spec: 1,000 projects, names within 0.2 seconds and details within 2.

use std::time::{Duration, Instant};

use folder_projects::{Look, Stage, look_in};

use crate::plant::{Planted, cloned, line, looking};

#[test]
fn a_thousand_projects_are_named_at_once_and_told_apart_in_two_seconds() {
    let planted = Planted::new();
    for index in 0..1000 {
        let who = format!("p{index}");
        let log = [cloned(&who, 90), line(&who, index % 60, "commit: x")];
        let address = format!("git@example.com:me/{who}.git");
        planted.repository(&format!("team-{}/{who}", index % 25), &address, &log);
    }
    let began = Instant::now();
    let mut named = None;
    let look = look_in(&looking(&planted.top()), &mut |looked| {
        if let Look::Several { found } = &looked.look
            && found.stage == Stage::Facts
        {
            named.get_or_insert_with(|| (began.elapsed(), found.projects.len()));
        }
    });
    let whole = began.elapsed();
    let (named, count) = named.expect("names come before details");
    println!("names {named:?}, details {whole:?}");
    assert_eq!(count, 1000);
    assert!(matches!(look.look, Look::Several { found } if found.projects.len() == 1000));
    // Ten times what a person is promised. The promise is measured on a computer of a person's own
    // (`--nocapture` prints it); a shared one is up to three times as slow, and what this catches is
    // work that grows with the square of the projects, or a wait.
    assert!(named < Duration::from_secs(2), "{named:?}");
    assert!(whole < Duration::from_secs(20), "{whole:?}");
}
