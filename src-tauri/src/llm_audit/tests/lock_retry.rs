#[cfg(unix)]
use super::*;
#[cfg(unix)]
use crate::llm_audit::log_file::{ABSORBED_INHERITED_BUSY, canonical_vault_dir, open_audit_file};
use crate::llm_audit::log_file::{AUDIT_LOCK_RETRIES, AUDIT_LOCK_RETRY_PAUSE};
#[cfg(unix)]
use std::sync::atomic::Ordering;
use std::time::Duration;

/// Serializes the tests that move the counter.
#[cfg(all(test, unix))]
static CONTENDING_TESTS: Mutex<()> = Mutex::new(());

/// The ceiling is the measured worst hold (12 658 µs) rounded up to whole pauses;
/// it must not grow into waiting for any holder.
#[test]
fn the_inherited_lock_retry_budget_stays_bounded() {
    let ceiling = AUDIT_LOCK_RETRY_PAUSE * AUDIT_LOCK_RETRIES;
    assert_eq!(
        ceiling,
        Duration::from_millis(13),
        "13 ms is the measured 12.658 ms worst hold rounded up to whole \
         {AUDIT_LOCK_RETRY_PAUSE:?} pauses; changing it needs a new measurement"
    );
    assert!(
        AUDIT_LOCK_RETRY_PAUSE <= Duration::from_micros(250),
        "a coarser pause spends the budget on sleeping, not on waiting out an exec"
    );
}

/// A lock this process cannot account for is waited out for the whole budget and
/// then refused; `open_audit_file` is called directly as a second process would.
#[cfg(unix)]
#[test]
fn the_budget_is_spent_and_then_the_lock_still_fails_closed() {
    let _serialized = CONTENDING_TESTS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let vault = temp_vault("budget-spent");
    let canonical = canonical_vault_dir(&vault).unwrap();
    let holder = open_audit_file(&canonical).expect("the first owner takes the lock");

    let before = ABSORBED_INHERITED_BUSY.load(Ordering::Relaxed);
    let refused = open_audit_file(&canonical);
    let retried = ABSORBED_INHERITED_BUSY.load(Ordering::Relaxed) - before;

    drop(holder);
    fs::remove_dir_all(&vault).ok();

    assert_eq!(
        refused.err().as_deref(),
        Some("audit-log-busy"),
        "a lock we cannot account for still fails closed"
    );
    assert_eq!(
        retried, AUDIT_LOCK_RETRIES as usize,
        "the whole budget is spent before giving up, and no more"
    );
}

/// A child spawned while a line is reserved holds a copy of the log's open file description until
/// it execs, which under load outlasts any budget. `try_clone` is that copy: the finalized line
/// must take its lock along, so the next reservation does not wait on the copy at all.
#[cfg(unix)]
#[test]
fn a_copy_of_the_log_a_spawned_child_inherited_does_not_keep_it_locked() {
    let vault = temp_vault("inherited-copy");
    for close in [true, false] {
        let reservation = reserve(&vault, verify_draft()).unwrap();
        let inherited = reservation.file.try_clone().unwrap();
        if close {
            finalize(
                reservation,
                &AuditOutcome {
                    outcome: "ok".into(),
                    http_status: Some(200),
                    response_chars: 0,
                    duration_ms: 1,
                },
            )
            .unwrap();
        } else {
            drop(reservation);
        }
        let next = reserve(&vault, verify_draft());
        assert!(
            next.is_ok(),
            "after {}: {next:?}",
            if close {
                "a finalize"
            } else {
                "a dropped line"
            }
        );
        drop(inherited);
    }
}
