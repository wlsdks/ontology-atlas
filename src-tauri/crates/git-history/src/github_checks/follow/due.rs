//! What is asked of GitHub next without a press, and when, judged from times alone.

const MINUTE: i64 = 60;
/// While something runs; the state of a run is read by people, who look again after a while.
const GOING_EACH: i64 = 2 * MINUTE;
const STILL_EACH: i64 = 10 * MINUTE;
const DEPLOYMENTS_EACH: i64 = 60 * MINUTE;
const DEPLOYMENTS_AFTER_A_RUN: i64 = 5 * MINUTE;
const ARRIVAL_EACH: i64 = 4 * MINUTE;
/// GitHub needs a moment to start the runs of a push.
pub(super) const AFTER_A_PUSH: i64 = 20;
/// However often the page tells of a push.
pub(super) const PUSHES_APART: i64 = GOING_EACH;
const LEAST_APART: i64 = 10;
/// While GitHub did not say what is left: 48 an hour.
const APART_UNTOLD: i64 = 75;
/// Of the 60 an hour these stay for the person's own presses.
pub(super) const LEFT_FOR_PRESSES: u64 = 12;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(in crate::github_checks) enum Ask {
    Runs,
    Jobs(String),
    Deployments,
    Arrival(String),
}

/// What is known, in seconds since 1970.
#[derive(Debug, Default)]
pub(super) struct Known {
    pub(super) runs_at: Option<i64>,
    pub(super) is_going: bool,
    /// When the newest run ended.
    pub(super) run_ended_at: Option<i64>,
    /// The runs that are open on the page and had not ended when their jobs were asked for.
    pub(super) open: Vec<(String, i64)>,
    pub(super) deployments_at: Option<i64>,
    /// Those that were sent and not seen to arrive, with when that was asked.
    pub(super) under_way: Vec<(String, Option<i64>)>,
    /// When the person last pushed from here.
    pub(super) pushed_at: Option<i64>,
    /// The last request of any kind, a press included.
    pub(super) last_at: Option<i64>,
    /// What is left of the hour and when GitHub counts anew.
    pub(super) limit: Option<(u64, i64)>,
}

/// The one request that is due first, with the second it is due at; one in the past is due now.
pub(super) fn next(known: &Known, now: i64) -> (i64, Ask) {
    let (due, ask) = first_wanted(known);
    let due = match (known.last_at, known.limit) {
        (_, Some((left, resets_at))) if left <= LEFT_FOR_PRESSES => due.max(resets_at),
        // A repository nobody asked about yet is not held up by another one.
        (Some(last), Some(_)) if known.runs_at.is_none() => due.max(last + LEAST_APART),
        // What is left is spread over what is left of the hour.
        (Some(last), Some((left, resets_at))) => {
            let to_spend = i64::try_from(left - LEFT_FOR_PRESSES).unwrap_or(i64::MAX);
            let apart = (resets_at - now).max(0) / to_spend;
            due.max(last + apart.max(LEAST_APART))
        }
        (Some(last), None) => due.max(last + APART_UNTOLD),
        (None, _) => due,
    };
    (due, ask)
}

fn first_wanted(known: &Known) -> (i64, Ask) {
    let Some(runs_at) = known.runs_at else {
        return (i64::MIN, Ask::Runs);
    };
    let each = if known.is_going {
        GOING_EACH
    } else {
        STILL_EACH
    };
    let pushed = known.pushed_at.map(|at| at + AFTER_A_PUSH);
    let after_push = pushed.filter(|at| runs_at < *at);
    let runs = after_push.map_or(runs_at + each, |at| at.min(runs_at + each));
    let deployments = known.deployments_at.map_or(i64::MIN, |at| {
        let has_run_ended = known.run_ended_at.is_some_and(|ended| ended > at);
        at + if has_run_ended {
            DEPLOYMENTS_AFTER_A_RUN
        } else {
            DEPLOYMENTS_EACH
        }
    });
    let jobs = known.open.iter();
    let jobs = jobs.map(|(id, at)| (at + GOING_EACH, Ask::Jobs(id.clone())));
    let arrivals = known.under_way.iter();
    let arrivals = arrivals.map(|(id, at)| {
        let due = at.map_or(i64::MIN, |at| at + ARRIVAL_EACH);
        (due, Ask::Arrival(id.clone()))
    });
    [(runs, Ask::Runs), (deployments, Ask::Deployments)]
        .into_iter()
        .chain(jobs)
        .chain(arrivals)
        .min_by_key(|(due, _)| *due)
        .unwrap_or((runs, Ask::Runs))
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: i64 = 1_800_000_000;

    fn settled(at: i64) -> Known {
        Known {
            runs_at: Some(at),
            deployments_at: Some(at),
            last_at: Some(at),
            ..Known::default()
        }
    }

    #[test]
    fn the_first_look_asks_at_once_and_a_still_repository_seldom() {
        assert!(next(&Known::default(), START).0 <= START);
        let (due, ask) = next(&settled(START), START);
        assert_eq!((due - START, ask), (STILL_EACH, Ask::Runs));
    }

    #[test]
    fn a_push_is_looked_at_soon_and_once() {
        let mut known = settled(START);
        known.pushed_at = Some(START + 60);
        assert_eq!(next(&known, START + 61).0, START + 60 + AFTER_A_PUSH);
        known.runs_at = Some(START + 90);
        assert_eq!(next(&known, START + 91).0, START + 90 + STILL_EACH);
    }

    #[test]
    fn a_run_that_ended_brings_the_deployments_sooner() {
        let mut known = settled(START);
        known.runs_at = Some(START + 600);
        known.run_ended_at = Some(START + 590);
        assert_eq!(next(&known, START + 600).1, Ask::Deployments);
    }

    /// An hour with a run open on the page and a deployment under way, all that can be asked of GitHub.
    #[test]
    fn the_busiest_hour_leaves_the_person_their_own_questions() {
        let resets_at = START + 3_600;
        let mut left = 60_u64;
        let mut known = Known {
            is_going: true,
            open: vec![("1".into(), START), ("2".into(), START)],
            under_way: vec![("7".into(), None)],
            limit: Some((left, resets_at)),
            ..Known::default()
        };
        let mut asked = Vec::new();
        for now in START..resets_at {
            let (due, ask) = next(&known, now);
            if due > now {
                continue;
            }
            left -= 1;
            known.limit = Some((left, resets_at));
            known.last_at = Some(now);
            match &ask {
                Ask::Runs => known.runs_at = Some(now),
                Ask::Deployments => known.deployments_at = Some(now),
                Ask::Jobs(id) => known
                    .open
                    .iter_mut()
                    .filter(|(open, _)| open == id)
                    .for_each(|(_, at)| *at = now),
                Ask::Arrival(_) => known.under_way[0].1 = Some(now),
            }
            asked.push((now, ask));
        }
        assert!(left >= LEFT_FOR_PRESSES, "{left} left");
        let runs: Vec<_> = asked.iter().filter(|(_, ask)| *ask == Ask::Runs).collect();
        assert!(runs.len() >= 10, "{} looks at the runs", runs.len());
        let longest = runs.windows(2).map(|two| two[1].0 - two[0].0).max();
        assert!(longest <= Some(6 * MINUTE), "{longest:?} s between two");
    }

    #[test]
    fn without_a_word_on_what_is_left_an_hour_has_room_for_all_it_sends() {
        let mut known = Known::default();
        let mut asked = 0;
        for now in START..START + 3_600 {
            if next(&known, now).0 > now {
                continue;
            }
            known.last_at = Some(now);
            asked += 1;
        }
        assert_eq!(asked, 3_600 / APART_UNTOLD);
    }

    #[test]
    fn a_repository_nobody_asked_about_does_not_wait_for_another_one() {
        let known = Known {
            last_at: Some(START),
            limit: Some((20, START + 3_600)),
            ..Known::default()
        };
        assert_eq!(next(&known, START + 1).0, START + LEAST_APART);
    }

    #[test]
    fn nothing_is_asked_past_what_is_kept_for_presses() {
        let mut known = settled(START);
        known.runs_at = Some(START - 7_200);
        known.limit = Some((LEFT_FOR_PRESSES, START + 900));
        assert_eq!(next(&known, START).0, START + 900);
    }
}
