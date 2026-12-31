//! Reads that do not rest on each other's answer, several at once.

use std::panic::resume_unwind;
use std::sync::atomic::{AtomicUsize, Ordering};

use crate::last_moment::{ending_by, last_moment};

/// `read` of each item, in their order, at most `most` at a time, the caller's own thread being one
/// of them. Each ends by the moment the caller's reads end by.
pub fn each_at_once<T: Sync, R: Send>(
    most: usize,
    items: &[T],
    read: impl Fn(&T) -> R + Sync,
) -> Vec<R> {
    let next = AtomicUsize::new(0);
    let read_some = || {
        let mut done = Vec::new();
        loop {
            let at = next.fetch_add(1, Ordering::Relaxed);
            let Some(item) = items.get(at) else {
                return done;
            };
            done.push((at, read(item)));
        }
    };
    let moment = last_moment();
    let mut answers: Vec<(usize, R)> = std::thread::scope(|scope| {
        let others: Vec<_> = (1..most.min(items.len()))
            .map(|_| scope.spawn(|| ending_by(moment, read_some)))
            .collect();
        let mut answers = read_some();
        for other in others {
            answers.extend(other.join().unwrap_or_else(|panic| resume_unwind(panic)));
        }
        answers
    });
    answers.sort_unstable_by_key(|(at, _)| *at);
    answers.into_iter().map(|(_, answer)| answer).collect()
}

#[cfg(test)]
mod tests {
    use std::sync::Barrier;
    use std::time::Instant;

    use super::*;

    #[test]
    fn answers_keep_the_order_of_the_items_and_the_moment_of_the_caller() {
        let now = Instant::now();
        // Neither of the first two ends before both have begun, so two threads are at work.
        let both = Barrier::new(2);
        let answers = ending_by(Some(now), || {
            each_at_once(2, &[0, 1, 2, 3, 4], |item| {
                if *item < 2 {
                    both.wait();
                }
                (*item, last_moment())
            })
        });
        let expected: Vec<_> = (0..5).map(|item| (item, Some(now))).collect();
        assert_eq!(answers, expected);
    }

    #[test]
    fn nothing_to_read_reads_nothing() {
        assert_eq!(each_at_once(4, &[], |item: &u8| *item), Vec::<u8>::new());
    }
}
