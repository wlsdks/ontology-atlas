use super::*;

#[test]
fn a_request_is_refused_once_its_wait_for_the_log_is_up() {
    let vault = temp_vault("refused");
    let holder = held_by_an_older_build(&vault);
    let wait = Duration::from_millis(40);
    let started = Instant::now();
    let refused = reserve(&vault, verify_draft(), wait).unwrap_err();
    assert_eq!(refused, "audit-log-busy");
    assert!(started.elapsed() >= wait);
    drop(holder);
    assert_eq!(
        fs::read(audit_log_path(&vault)).unwrap(),
        b"",
        "nothing is recorded of a request that is not sent"
    );
}

#[test]
fn an_end_whose_wait_is_up_says_that_the_request_was_sent() {
    let vault = temp_vault("end-refused");
    let sent = reserve(&vault, verify_draft(), SHORT).unwrap();
    let holder = held_by_an_older_build(&vault);
    let failure = record_end(sent, &ok_outcome(), Duration::from_millis(40)).unwrap_err();
    assert_eq!(failure.why(), "audit-log-busy");
    assert_eq!(String::from(failure), "audit-end-failed: audit-log-busy");
    drop(holder);
}

#[test]
fn the_end_of_a_sent_request_waits_longer_than_a_start() {
    let vault = temp_vault("end-waits");
    let sent = reserve(&vault, verify_draft(), SHORT).unwrap();
    let holder = held_by_an_older_build(&vault);
    let released = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(100));
        drop(holder);
    });
    record_end(sent, &ok_outcome(), END_WAIT).unwrap();
    released.join().unwrap();
    let log = fs::read_to_string(audit_log_path(&vault)).unwrap();
    assert_eq!(only_request(&log)["outcome"], "ok");
    assert!(END_WAIT > START_WAIT);
}

#[test]
fn requests_of_many_threads_all_get_their_lines_whole() {
    let vault = temp_vault("many-threads");
    std::thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| {
                for _ in 0..5 {
                    let sent = reserve(&vault, verify_draft(), START_WAIT).unwrap();
                    record_end(sent, &ok_outcome(), END_WAIT).unwrap();
                }
            });
        }
    });
    let requests = requests_in(&fs::read_to_string(audit_log_path(&vault)).unwrap());
    assert_eq!(requests.len(), 20);
    assert!(requests.iter().all(|request| request["outcome"] == "ok"));
}

/// macOS can answer one of two callers that create a file at once that there is no such file.
#[test]
fn the_first_requests_of_a_folder_can_make_the_log_together() {
    for round in 0..60 {
        let vault = temp_vault(&format!("first-together-{round}"));
        let together = std::sync::Barrier::new(4);
        std::thread::scope(|scope| {
            for _ in 0..4 {
                scope.spawn(|| {
                    together.wait();
                    reserve(&vault, verify_draft(), START_WAIT).unwrap();
                });
            }
        });
        let log = fs::read_to_string(audit_log_path(&vault)).unwrap();
        assert_eq!(requests_in(&log).len(), 4);
    }
}

/// A child spawned while the log is open holds a copy of its open file description until it execs,
/// which under load outlasts any wait. `try_clone` is that copy: a closed log must take its lock
/// along, so the next line does not wait on the copy at all.
#[cfg(unix)]
#[test]
fn a_copy_of_the_log_a_spawned_child_inherited_does_not_keep_it_locked() {
    let vault = temp_vault("inherited-copy");
    let canonical = canonical_vault_dir(&vault).unwrap();
    let log = LockedLog(open_audit_file(&canonical, SHORT).unwrap().1);
    let inherited = log.try_clone().unwrap();
    drop(log);
    reserve(&vault, verify_draft(), Duration::ZERO).unwrap();
    drop(inherited);
}
