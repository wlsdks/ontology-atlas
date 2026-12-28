//! Another program writes one file at a moment of its own while a press runs. A text may only be gone where
//! that program wrote over it itself.

use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use super::*;
use crate::switching::ChangesGo;

const LATER: &str = "written meanwhile\n";
const FEATURE: &str = "기능/결제";
/// Each: what is written, where, and the text it writes over.
const WRITES: [(&str, &str); 4] = [
    ("나중 것.md", ""),
    ("a.md", "mine\n"),
    ("많은 것/3.txt", "n 3\n"),
    ("t.md", "t\n"),
];

fn moments() -> u64 {
    let asked = std::env::var("ATLAS_MOMENTS").ok();
    asked.and_then(|it| it.parse().ok()).unwrap_or(16)
}

/// `ATLAS_MOMENTS=500` runs that many of each, as the decision record tells.
#[test]
fn a_file_written_at_any_moment_is_never_lost() {
    let (moments, next, longest) = (moments(), AtomicU64::new(0), AtomicU64::new(1));
    let all = moments * 2 * WRITES.len() as u64;
    let lost: Vec<String> = thread::scope(|scope| {
        let at_work = [0; 8].map(|_| {
            scope.spawn(|| {
                let mut lost = Vec::new();
                loop {
                    let press = next.fetch_add(1, Ordering::Relaxed);
                    if press >= all {
                        return lost;
                    }
                    lost.extend(lost_at(press, moments, &longest));
                }
            })
        });
        at_work
            .into_iter()
            .flat_map(|it| it.join().unwrap())
            .collect()
    });
    eprintln!("{} of {all} lost", lost.len());
    assert_eq!(lost, Vec::<String>::new());
}

fn lost_at(press: u64, moments: u64, longest: &AtomicU64) -> Option<String> {
    let (name, written_over) = WRITES[usize::try_from(press).unwrap() % WRITES.len()];
    let is_switch = press / WRITES.len() as u64 % 2 == 0;
    let moment = press / (2 * WRITES.len() as u64);
    let repo = Planted::new("aside-random", &[("a.md", "a\n"), ("t.md", "t\n")]);
    repo.branch_with(FEATURE, &[("b.md", "b\n")]);
    for at in 0..30 {
        repo.write(&format!("많은 것/{at}.txt"), &format!("n {at}\n"));
    }
    repo.write("a.md", "mine\n");
    let mut before = repo.texts();
    // How a folder is written down there; an empty one goes.
    before.remove(&b"a folder"[..]);
    // Spread over the longest press seen so far.
    let wait = Duration::from_micros(longest.load(Ordering::Relaxed) * moment / moments);
    let work = repo.work.clone();
    let writer = thread::spawn(move || {
        thread::sleep(wait);
        // An editor makes the folder again where it is gone.
        write_in(&work, name, LATER);
    });
    let begun = Instant::now();
    let went = if is_switch {
        format!("{:?}", repo.switch(FEATURE, ChangesGo::Stash))
    } else {
        format!("{:?}", repo.stash_as(None))
    };
    let took = u64::try_from(begun.elapsed().as_micros()).unwrap();
    longest.fetch_max(took, Ordering::Relaxed);
    // Between making the folder and the file it may be cleared away: the writer is told, and nothing is.
    let wrote = writer.join().is_ok();
    let now = repo.texts();
    let mut lost = before
        .difference(&now)
        .filter(|text| *text != written_over.as_bytes());
    let lost = lost.next().cloned();
    let lost = lost.or_else(|| (wrote && !now.contains(LATER.as_bytes())).then(|| LATER.into()))?;
    let lost = String::from_utf8_lossy(&lost).into_owned();
    Some(format!(
        "{lost:?}: {name} after {wait:?} of {took} us: {went}"
    ))
}
