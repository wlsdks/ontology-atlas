use std::sync::Mutex;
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
    static LEASE: Lease = Lease::trying(Duration::from_millis(1), || {
        ENDED.fetch_add(1, Ordering::SeqCst);
        true
    });
    for lease in 1..=2 {
        LEASE.renew();
        while LEASE.lock().is_some() {
            std::thread::yield_now();
        }
        assert_eq!(ENDED.load(Ordering::SeqCst), lease);
    }
}

/// Review: a read that outlasts the lease holds what its end takes. The renewal that follows the
/// read neither waits for that end nor is undone by it.
#[test]
fn an_end_kept_out_by_a_long_read_neither_blocks_a_renewal_nor_undoes_it() {
    static HELD: Mutex<()> = Mutex::new(());
    static TRIED: AtomicUsize = AtomicUsize::new(0);
    static ENDED: AtomicUsize = AtomicUsize::new(0);
    static LEASE: Lease = Lease::trying(Duration::from_millis(400), || {
        TRIED.fetch_add(1, Ordering::SeqCst);
        let free = HELD.try_lock().is_ok();
        ENDED.fetch_add(usize::from(free), Ordering::SeqCst);
        free
    });
    LEASE.renew();
    let read = HELD.lock().expect("free");
    while TRIED.load(Ordering::SeqCst) == 0 {
        std::thread::yield_now();
    }
    let (renewed, done) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        LEASE.renew();
        renewed.send(()).expect("the test still waits");
    });
    let waited = done.recv_timeout(Duration::from_secs(5));
    assert!(waited.is_ok(), "the renewal waits for the read");
    drop(read);
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(ENDED.load(Ordering::SeqCst), 0, "the renewal holds");
    while LEASE.lock().is_some() {
        std::thread::yield_now();
    }
    assert_eq!(ENDED.load(Ordering::SeqCst), 1);
}
