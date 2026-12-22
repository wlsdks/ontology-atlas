use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use super::{Lease, quiet_left};

#[test]
fn a_renewal_counts_the_whole_quiet_time_again() {
    let quiet = Duration::from_secs(10);
    let first = Instant::now();
    let renewed = first + Duration::from_secs(9);
    let now = first + Duration::from_secs(12);
    assert_eq!(quiet_left(quiet, first, now), Duration::ZERO);
    assert_eq!(quiet_left(quiet, renewed, now), Duration::from_secs(7));
}

#[test]
fn the_end_runs_once_a_lease_and_again_after_a_later_renewal() {
    static ENDED: AtomicUsize = AtomicUsize::new(0);
    static LEASE: Lease = Lease::new(Duration::from_millis(1), || {
        ENDED.fetch_add(1, Ordering::SeqCst);
    });
    for lease in 1..=2 {
        LEASE.renew();
        while LEASE.lock().is_some() {
            std::thread::yield_now();
        }
        assert_eq!(ENDED.load(Ordering::SeqCst), lease);
    }
}
