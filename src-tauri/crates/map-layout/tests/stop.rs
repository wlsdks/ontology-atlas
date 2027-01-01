//! A layout the caller stops: it ends at the check that answered yes, with no further call, and
//! gives nothing; a layout never stopped gives the bytes the goldens' digests hold. Calls are
//! counted, never timed.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::sync::atomic::{AtomicUsize, Ordering};

use map_layout::{FlatLayout, layout_flat_graph_unless_stopped};

mod golden_input;

use golden_input::{Case, read_case};

/// The layout pool's largest size.
const POOL_THREADS: usize = 16;

fn run(case: &Case, threads: usize, stopped: &(dyn Fn() -> bool + Sync)) -> Option<FlatLayout> {
    layout_flat_graph_unless_stopped(
        &case.model,
        &case.order,
        &case.tokens,
        case.pins.as_ref(),
        case.frame.as_ref(),
        threads,
        stopped,
    )
}

/// Runs the layout with a stop that answers yes from its `k`-th call on; returns the layout and
/// how many calls were made.
fn stopped_at(case: &Case, threads: usize, k: usize) -> (Option<FlatLayout>, usize) {
    let calls = AtomicUsize::new(0);
    let asked = || calls.fetch_add(1, Ordering::Relaxed) + 1 >= k;
    let layout = run(case, threads, &asked);
    (layout, calls.load(Ordering::Relaxed))
}

fn digest_f64(layout: &FlatLayout) -> u64 {
    layout
        .positions
        .iter()
        .flat_map(|(_, p)| [p.x.to_bits(), p.y.to_bits()])
        .fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
            (h ^ b).wrapping_mul(0x100_0000_01b3)
        })
}

#[test]
fn a_layout_never_stopped_gives_the_bytes_the_goldens_hold() {
    let never = || false;
    for name in [
        "repo-vault",
        "synth-2000",
        "one-wide-domain",
        "pinned-refit",
    ] {
        let case = read_case(name);
        for threads in [1, POOL_THREADS] {
            let layout = run(&case, threads, &never).unwrap();
            assert_eq!(digest_f64(&layout), case.digest_f64, "{name} on {threads}");
        }
    }
}

/// Exact on one thread: the layout makes `checks` calls when never stopped, ends with `None` at
/// the `k`-th for every `k` up to it with no call after, and ends settled when the yes would come
/// one call past the last.
#[test]
fn a_stop_after_k_checks_ends_the_layout_at_that_check() {
    for name in ["repo-vault", "one-wide-domain", "pinned-refit"] {
        let case = read_case(name);
        let (settled, checks) = stopped_at(&case, 1, usize::MAX);
        assert!(settled.is_some(), "{name}");
        // With nothing pinned the domains' ForceAtlas2 alone asks once an iteration.
        let iterations = case.tokens.domain_iterations as usize;
        assert!(
            case.pins.is_some() || checks >= iterations,
            "{name}: {checks} checks"
        );
        for k in [1, 2, checks / 3, checks / 2, checks - 1, checks] {
            let (layout, calls) = stopped_at(&case, 1, k);
            assert!(layout.is_none(), "{name}: stopped at {k} of {checks}");
            assert_eq!(calls, k, "{name}: calls after a stop at {k}");
        }
        let (layout, calls) = stopped_at(&case, 1, checks + 1);
        assert!(layout.is_some() && calls == checks, "{name}");
    }
}

/// On the pool's threads each worker still at work may ask once more before it sees the yes.
#[test]
fn a_stop_on_several_threads_ends_within_one_check_a_thread() {
    let case = read_case("synth-2000");
    let (_, checks) = stopped_at(&case, POOL_THREADS, usize::MAX);
    for k in [checks / 4, checks / 2, checks - 1] {
        let (layout, calls) = stopped_at(&case, POOL_THREADS, k);
        assert!(layout.is_none(), "stopped at {k} of {checks}");
        assert!(
            calls < k + POOL_THREADS,
            "{calls} calls after a stop at {k}"
        );
    }
}
