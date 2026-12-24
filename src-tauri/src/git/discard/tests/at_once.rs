//! What a running act holds up: the hooks of a commit can last for minutes.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::channel;
use std::time::Duration;

use super::*;
use act_door::{Claim, Turns};

fn edited() -> Planted {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write("a.txt", "mine\n");
    planted
}

#[test]
fn an_act_holds_up_the_next_one_of_its_repository_and_nothing_else() {
    let (here, elsewhere) = (edited(), edited());
    let root = here.work.clone();
    let is_over = &AtomicBool::new(false);
    let (began, begins) = channel();
    let (ends, end) = channel();
    std::thread::scope(|scope| {
        scope.spawn(move || {
            let running = Turns::of_the_app().wait([Claim::repository(&root)]);
            began.send(()).unwrap();
            // Where the others wait for it all the same, the test fails and does not hang.
            let _ = end.recv_timeout(Duration::from_secs(20));
            std::thread::sleep(Duration::from_millis(1500));
            is_over.store(true, Ordering::SeqCst);
            drop(running);
        });
        begins.recv().unwrap();
        assert_eq!(json!(git_held_texts(here.vault()).unwrap()), json!([]));
        here.question("a.txt");
        elsewhere.press_discard("a.txt").unwrap();
        assert!(!is_over.load(Ordering::SeqCst), "nothing of it waited");
        ends.send(()).unwrap();
        here.press_discard("a.txt").unwrap();
        assert!(is_over.load(Ordering::SeqCst), "the next act waited");
    });
}
