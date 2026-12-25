use super::*;
use crate::work_status::agent_sessions::parse::parse_sessions;

const MINUTE_MS: i64 = 60_000;

fn session(pid: u32, says: &str) -> ListedSession {
    let entry = format!(
        r#"[{{"pid":{pid},"cwd":"/repo","kind":"interactive","startedAt":1700000005000,{says}}}]"#
    );
    let mut listed = parse_sessions(&entry, false).expect("a list");
    listed.remove(0)
}

fn asking(pid: u32) -> ListedSession {
    session(
        pid,
        r#""status":"waiting","waitingFor":"permission prompt""#,
    )
}

fn read(home: &str, sessions: Result<Vec<ListedSession>, ReadStatus>) -> HomeRead {
    HomeRead {
        home: home.into(),
        sessions,
    }
}

#[test]
fn a_word_stands_over_a_failed_read_until_a_tool_was_used_or_ten_minutes_passed() {
    let mut held = HeldList::default();
    held.take(vec![read("/a", Ok(vec![asking(1)]))], 0);
    assert!(!held.take(vec![read("/a", Err(ReadStatus::TimedOut))], MINUTE_MS));
    let word = |last_tool_use_ms, now_ms| held.word_of(&asking(1), last_tool_use_ms, now_ms);
    let waits = Some(SessionState::WaitingApproval);
    assert_eq!(word(None, 10 * MINUTE_MS - 1), waits);
    assert_eq!(word(Some(0), 9 * MINUTE_MS), waits, "the use it asks about");
    assert_eq!(word(None, 10 * MINUTE_MS), None);
    assert_eq!(word(Some(1), MINUTE_MS), None);
}

#[test]
fn a_home_read_well_lets_go_of_who_it_no_longer_lists_and_a_home_that_runs_nothing_of_all() {
    let mut held = HeldList::default();
    let both = |a| vec![read("/a", a), read("/b", Ok(vec![asking(3)]))];
    let pids = |held: &HeldList| -> Vec<u32> {
        held.sessions().iter().map(|session| session.pid).collect()
    };
    held.take(both(Ok(vec![asking(1), asking(2)])), 0);
    assert!(held.take(both(Ok(vec![asking(1)])), 1));
    assert_eq!(pids(&held), [1, 3]);
    assert!(!held.take(both(Err(ReadStatus::Failed)), 2));
    assert_eq!(pids(&held), [3, 1]);
    assert!(held.take(vec![read("/b", Ok(vec![asking(3)]))], 3));
    assert_eq!(pids(&held), [3]);
}

#[test]
fn a_session_two_homes_list_says_what_the_home_read_last_says() {
    let mut held = HeldList::default();
    let working = session(1, r#""status":"busy""#);
    held.take(vec![read("/a", Ok(vec![asking(1)]))], 0);
    let reads = vec![
        read("/a", Err(ReadStatus::Failed)),
        read("/b", Ok(vec![working.clone()])),
    ];
    held.take(reads, 1);
    assert_eq!(held.sessions(), [&working]);
    assert_eq!(held.word_of(&working, None, 2), Some(SessionState::Working));
}

/// Random scripts through the read itself, with one home's answer or every home's removed.
#[cfg(target_os = "macos")]
mod through_the_read {
    use std::time::{Duration, Instant};

    use super::super::super::call::CallFailure;
    use super::super::super::{ReadBounds, listed_across};
    use super::*;
    use crate::work_status::seeded_random::SeededRandom;

    const SAYS: [(&str, SessionState); 5] = [
        (
            r#""status":"waiting","waitingFor":"permission prompt""#,
            SessionState::WaitingApproval,
        ),
        (
            r#""status":"waiting","waitingFor":"input needed""#,
            SessionState::WaitingAnswer,
        ),
        (r#""status":"busy""#, SessionState::Working),
        (r#""status":"idle""#, SessionState::Replied),
        (r#""state":"failed""#, SessionState::Failed),
    ];
    const HOMES: usize = 3;
    const PER_HOME: usize = 2;

    struct Truth {
        says: usize,
        last_tool_use_ms: Option<i64>,
        /// What its home's last good read told, and when.
        told: Option<(SessionState, i64)>,
    }

    fn answer_of(home: usize, truth: &[Truth]) -> Vec<u8> {
        let sessions = truth
            .iter()
            .enumerate()
            .skip(home * PER_HOME)
            .take(PER_HOME);
        let entries: Vec<String> = sessions
            .map(|(pid, session)| {
                let says = SAYS[session.says].0;
                format!(
                    r#"{{"pid":{pid},"cwd":"/repo","kind":"interactive","startedAt":1,{says}}}"#
                )
            })
            .collect();
        format!("[{}]", entries.join(",")).into_bytes()
    }

    fn homes_in(scratch: &std::path::Path) -> Vec<PathBuf> {
        let homes: Vec<PathBuf> = (0..HOMES).map(|at| scratch.join(at.to_string())).collect();
        for home in &homes {
            std::fs::create_dir_all(home.join("sessions")).expect("the sessions folder");
            std::fs::write(home.join("sessions/1.json"), "{}").expect("a session file");
        }
        homes
    }

    #[test]
    fn no_session_loses_its_word_to_a_read_that_did_not_come_and_none_keeps_it_too_long() {
        let scratch = crate::test_folder::TestFolder::canonical("held-list-homes");
        let homes = homes_in(&scratch);
        let bounds = ReadBounds {
            deadline: Instant::now() + Duration::from_mins(10),
            switched_off: &|| false,
        };
        let (mut held_over, mut expired, mut used_since) = (0, 0, 0);
        for seed in 0..200 {
            let mut random = SeededRandom::of(seed);
            let mut held = HeldList::default();
            let mut now_ms = 1_800_000_000_000;
            let mut truth: Vec<Truth> = (0..HOMES * PER_HOME)
                .map(|_| Truth {
                    says: 0,
                    last_tool_use_ms: None,
                    told: None,
                })
                .collect();
            for _ in 0..40 {
                now_ms += [2_000, 10_000, 60_000, 200_000][random.below(4)];
                for session in &mut truth {
                    if random.below(4) == 0 {
                        session.says = random.below(SAYS.len());
                    }
                    if random.below(12) == 0 {
                        session.last_tool_use_ms = Some(now_ms - 1);
                    }
                }
                let fails = match random.below(3) {
                    0 => [false; HOMES],
                    1 => [true; HOMES],
                    _ => std::array::from_fn(|_| random.below(2) == 0),
                };
                let list = listed_across(&homes, false, &bounds, |home, _| {
                    let at = homes
                        .iter()
                        .position(|asked| asked == home)
                        .expect("a home");
                    if fails[at] {
                        return Err(CallFailure::TimedOut);
                    }
                    Ok(answer_of(at, &truth))
                });
                assert_eq!(
                    list.status == ReadStatus::TimedOut,
                    fails == [true; HOMES],
                    "one home read is a list read"
                );
                held.take(list.homes, now_ms);
                for (pid, session) in truth.iter_mut().enumerate() {
                    let is_read = !fails[pid / PER_HOME];
                    if is_read {
                        session.told = Some((SAYS[session.says].1, now_ms));
                    }
                    let shown = held
                        .sessions()
                        .into_iter()
                        .find(|listed| listed.pid as usize == pid)
                        .cloned();
                    assert_eq!(
                        shown.is_some(),
                        session.told.is_some(),
                        "[R-EVT-2] {seed}: a list that did not come took session {pid} away"
                    );
                    let (Some(shown), Some((word, told_at_ms))) = (shown, session.told) else {
                        continue;
                    };
                    let used = session.last_tool_use_ms.is_some_and(|at| at > told_at_ms);
                    let old = now_ms - told_at_ms >= 10 * MINUTE_MS;
                    let stands = held.word_of(&shown, session.last_tool_use_ms, now_ms);
                    assert_eq!(stands, (!used && !old).then_some(word), "{seed}: {pid}");
                    held_over += u32::from(!is_read && stands.is_some());
                    expired += u32::from(old);
                    used_since += u32::from(used);
                }
            }
        }
        assert!(held_over > 0 && expired > 0 && used_since > 0);
    }

    #[test]
    fn a_sessions_folder_that_cannot_be_opened_is_a_home_not_read_and_an_absent_one_runs_nothing() {
        let scratch = crate::test_folder::TestFolder::canonical("held-list-folder");
        let bounds = ReadBounds {
            deadline: Instant::now() + Duration::from_mins(1),
            switched_off: &|| false,
        };
        let homes = [scratch.join("home")];
        let list = || listed_across(&homes, false, &bounds, |_, _| Ok(b"[]".to_vec()));
        std::fs::create_dir_all(&homes[0]).expect("the home");
        assert!(list().homes.is_empty());
        std::fs::write(homes[0].join("sessions"), "").expect("no folder");
        assert_eq!(list().homes[0].sessions, Err(ReadStatus::Failed));
    }
}
