//! Two reads at once.

use atlas_contract::coded_error::coded;

use crate::stand_in;

/// Asks `there` on a thread of its own while this one asks `here`. Neither may rest on the other's
/// answer. Both begin where the first of two would have, so the one that would have come second is
/// further from what is done next: two reads that together guard the same text stay one after the other
/// where a change between them would then be seen by neither.
pub fn side_by_side<A, B: Send, E: From<String> + Send>(
    here: impl FnOnce() -> A,
    there: impl FnOnce() -> Result<B, E> + Send,
) -> (A, Result<B, E>) {
    let (moment, git) = (hardened_git::last_moment(), stand_in::installed());
    std::thread::scope(|scope| {
        let there = scope.spawn(move || {
            let _git = git.map(stand_in::Installed::also_here);
            hardened_git::ending_by(moment, there)
        });
        let here = here();
        let stopped = |_| Err(coded("git-command-failed", "a reader stopped").into());
        (here, there.join().unwrap_or_else(stopped))
    })
}

#[cfg(test)]
mod tests {
    use std::time::Instant;

    use super::*;

    #[test]
    fn both_answer_and_both_end_by_the_moment_of_the_question() {
        let now = Instant::now();
        let ends = || hardened_git::last_moment();
        let (here, there) =
            hardened_git::ending_by(Some(now), || side_by_side(ends, || Ok::<_, String>(ends())));
        assert_eq!((here, there), (Some(now), Ok(Some(now))));
    }
}
