use std::sync::Weak;
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};

use atlas_contract::Why;
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::ProcessRecord;
use machine_calls::resources::Usage;
use machine_calls::scripted::{Reads, Scripted, ScriptedProcesses, ScriptedUse};
use tokio::task::yield_now;
use tokio::time::advance;

use super::*;

const PERSON: u32 = 501;
const LIMIT: Duration = Duration::from_secs(5);
const SECOND: Duration = Duration::from_secs(1);

fn codex(pid: u32) -> Scripted {
    Scripted {
        record: ProcessRecord {
            key: ProcessKey::fixture(pid),
            parent: 1,
            uid: PERSON,
            name: "codex".into(),
        },
        executable: None,
        working_folder: None,
    }
}

fn on_a_paused_clock(test: impl Future<Output = ()>) {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .start_paused(true)
        .build();
    runtime.expect("a runtime").block_on(test);
}

fn measured() -> (ScriptedProcesses, MachineFacts) {
    let source = ScriptedProcesses::running(PERSON, vec![codex(40)]);
    let facts = MachineFacts::of(&Handle::current(), source.clone(), |_, _| None);
    (source, facts)
}

/// Whether the reading has rates, or why there is none.
async fn rated(facts: &MachineFacts) -> Known<bool> {
    let load = facts
        .load(LoadReader::Work, LIMIT)
        .await
        .expect("switched on");
    load.map(|load| load.has_rates)
}

/// Lets a read on another thread go on, without the clock moving by itself.
#[expect(
    clippy::disallowed_methods,
    reason = "a test waits for a thread, not for the paused clock"
)]
async fn until(what: &str, holds: impl Fn() -> bool) {
    for _ in 0..5_000 {
        if holds() {
            return;
        }
        std::thread::sleep(Duration::from_millis(1));
        yield_now().await;
    }
    panic!("{what}");
}

#[test]
fn until_the_switch_is_sent_and_while_it_is_off_nothing_is_read() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        for _ in 0..2 {
            assert!(facts.load(LoadReader::Work, LIMIT).await.is_none());
            facts.switch_load(LoadReader::Work, false).await;
        }
        assert_eq!(
            source.reads(),
            Reads::default(),
            "[R-FACT-7] load was read with its switch unread or off"
        );
        facts.switch_load(LoadReader::Work, true).await;
        assert_eq!(rated(&facts).await, Known::Yes(false));
        facts.switch_load(LoadReader::Work, false).await;
        assert!(facts.load(LoadReader::Work, LIMIT).await.is_none());
        assert_eq!(source.reads().computers, 1);
    });
}

#[test]
fn two_asks_at_once_are_both_answered_with_one_reading() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        facts.switch_load(LoadReader::Work, true).await;
        let ask = || {
            let facts = facts.clone();
            tokio::spawn(async move { facts.load(LoadReader::Work, LIMIT).await })
        };
        let (one, other) = (ask(), ask());
        let (one, other) = (one.await.expect("told"), other.await.expect("told"));
        let (Some(Known::Yes(one)), Some(Known::Yes(other))) = (one, other) else {
            panic!("an ask was left without figures");
        };
        assert!(Arc::ptr_eq(&one.load, &other.load));
        assert_eq!(source.reads().computers, 1);
    });
}

#[test]
fn a_reading_is_shared_for_four_seconds_and_on_again_changes_nothing() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        facts.switch_load(LoadReader::Work, true).await;
        rated(&facts).await;
        advance(LOAD_SHARED_FOR).await;
        rated(&facts).await;
        for _ in 0..3 {
            advance(SECOND).await;
            facts.switch_load(LoadReader::Work, true).await;
            assert_eq!(rated(&facts).await, Known::Yes(true));
        }
        assert_eq!(source.reads().computers, 2);
        advance(SECOND).await;
        assert_eq!(rated(&facts).await, Known::Yes(true));
        assert_eq!(source.reads().computers, 3);
    });
}

#[test]
fn a_reading_with_no_rates_is_shared_for_one_second_and_the_next_makes_them() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        facts.switch_load(LoadReader::Work, true).await;
        assert_eq!(rated(&facts).await, Known::Yes(false));
        advance(SECOND / 2).await;
        assert_eq!(rated(&facts).await, Known::Yes(false));
        assert_eq!(source.reads().computers, 1);
        advance(SECOND / 2).await;
        assert_eq!(rated(&facts).await, Known::Yes(true));
        assert_eq!(source.reads().computers, 2);
    });
}

#[test]
fn a_board_ask_with_load_lists_once_whichever_comes_first() {
    on_a_paused_clock(async {
        for load_first in [false, true] {
            let (source, facts) = measured();
            facts.switch_load(LoadReader::Work, true).await;
            if load_first {
                rated(&facts).await;
            }
            assert!(matches!(facts.processes(LIMIT).await, Known::Yes(_)));
            assert_eq!(rated(&facts).await, Known::Yes(false));
            assert_eq!(
                source.listings(),
                1,
                "[R-FACT-1] load listed the processes itself: it takes the owner's table"
            );
        }
    });
}

#[test]
fn a_graphics_read_that_hangs_leaves_the_process_rows_fresh() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        facts.switch_load(LoadReader::Work, true).await;
        rated(&facts).await;
        let ends = source.hold_the_computer();
        advance(LOAD_SHARED_FOR).await;
        let asking = tokio::spawn({
            let facts = facts.clone();
            async move { rated(&facts).await }
        });
        until("the read begins", || source.reads().usages == 4).await;
        source.start(codex(41));
        advance(SHARED_FOR).await;
        let rows = tokio::spawn({
            let facts = facts.clone();
            async move { facts.processes(LIMIT).await }
        });
        let fresh = "[R-FACT-1] load's read held up the table of who is running";
        until(fresh, || rows.is_finished()).await;
        let Known::Yes(table) = rows.await.expect("an answer") else {
            panic!("{fresh}");
        };
        assert!(table.listing.has(ProcessKey::fixture(41)));
        advance(LOAD_READ_DEADLINE).await;
        let told = asking.await.expect("an answer");
        assert_eq!(told, Known::AsOf(false, Why::Late));
        drop(ends);
    });
}

#[test]
fn a_refused_list_leaves_load_unknown_and_a_table_from_before_makes_no_figures() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        facts.switch_load(LoadReader::Work, true).await;
        facts.processes(LIMIT).await;
        advance(SHARED_FOR).await;
        source.refuse();
        assert_eq!(rated(&facts).await, Known::Unknown(Why::Refused));
        assert_eq!(source.reads().usages, 0);
    });
}

#[test]
fn switching_off_waits_out_a_read_in_flight_and_drops_every_reading() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        facts.switch_load(LoadReader::Work, true).await;
        let last = held(&facts).await;
        let ends = source.hold_the_computer();
        advance(LOAD_SHARED_FOR).await;
        let asking = tokio::spawn({
            let facts = facts.clone();
            async move { facts.load(LoadReader::Work, SECOND).await.is_some() }
        });
        until("the read begins", || source.reads().usages == 4).await;
        let off = tokio::spawn({
            let facts = facts.clone();
            async move { facts.switch_load(LoadReader::Work, false).await }
        });
        yield_now().await;
        assert!(
            facts.load(LoadReader::Work, LIMIT).await.is_none(),
            "off counts at once"
        );
        assert!(!off.is_finished(), "[R-FACT-7] a read outlived the switch");
        drop(ends);
        off.await.expect("off");
        assert!(asking.await.expect("an answer"));
        assert!(last.upgrade().is_none(), "a reading was still held");
        assert_eq!(source.reads().computers, 2);
    });
}

#[test]
fn switching_off_waits_for_who_still_reads_the_figures_but_not_for_a_read_that_hangs() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        facts.switch_load(LoadReader::Work, true).await;
        let Some(Known::Yes(being_joined)) = facts.load(LoadReader::Work, LIMIT).await else {
            panic!("a reading");
        };
        let off = tokio::spawn({
            let facts = facts.clone();
            async move { facts.switch_load(LoadReader::Work, false).await }
        });
        advance(SECOND).await;
        assert!(!off.is_finished());
        drop(being_joined);
        off.await.expect("off");

        facts.switch_load(LoadReader::Work, true).await;
        let ends = source.hold_the_computer();
        let asked = facts.clone();
        let asking =
            tokio::spawn(async move { asked.load(LoadReader::Work, SECOND).await.is_some() });
        until("the read begins", || source.reads().usages == 4).await;
        let off = tokio::spawn(async move { facts.switch_load(LoadReader::Work, false).await });
        yield_now().await;
        advance(LOAD_READ_DEADLINE).await;
        off.await.expect("off, though the read still hangs");
        assert!(asking.await.expect("an answer"));
        drop(ends);
    });
}

/// Each read that hangs holds a thread of the pool every read of the app shares.
#[test]
fn off_and_on_again_during_a_read_that_hangs_begins_no_other() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        facts.switch_load(LoadReader::Work, true).await;
        let ends = source.hold_the_computer();
        let asked = facts.clone();
        let asking =
            tokio::spawn(async move { asked.load(LoadReader::Work, SECOND).await.is_some() });
        until("the read begins", || source.reads().usages == 2).await;
        for _ in 0..2 {
            let off = tokio::spawn({
                let facts = facts.clone();
                async move { facts.switch_load(LoadReader::Work, false).await }
            });
            yield_now().await;
            advance(LOAD_READ_DEADLINE).await;
            off.await.expect("off");
            assert!(facts.load(LoadReader::Work, LIMIT).await.is_none());
            facts.switch_load(LoadReader::Work, true).await;
            assert_eq!(rated(&facts).await, Known::Unknown(Why::Late));
        }
        assert!(asking.await.expect("an answer"));
        assert_eq!(source.reads().usages, 2, "a second read began beside it");
        drop(ends);
        until("the read ends", || {
            facts.load.measuring.borrow().is_last_gone()
        })
        .await;
        assert_eq!(rated(&facts).await, Known::Yes(false));
    });
}

/// The table came at once for the first reading and after a second and a half for the next: one core
/// kept busy from the first to the second is one core.
#[test]
fn a_rate_covers_the_time_between_its_reads_and_not_the_wait_for_a_table() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        let busy_for = |time: Duration| ScriptedUse {
            usage: Some(Usage {
                memory_bytes: 1,
                cpu_ns: u64::try_from(time.as_nanos()).expect("short"),
                children_cpu_ns: 0,
            }),
            ..ScriptedUse::default()
        };
        source.uses(40, busy_for(Duration::ZERO));
        facts.switch_load(LoadReader::Work, true).await;
        rated(&facts).await;

        let waits = Arc::new([AtomicBool::new(false), AtomicBool::new(false)]);
        source.before_each_listing({
            let waits = Arc::clone(&waits);
            move |_, _| {
                let [has_begun, may_end] = &*waits;
                has_begun.store(true, SeqCst);
                while !may_end.load(SeqCst) {
                    std::thread::yield_now();
                }
            }
        });
        let [has_begun, may_end] = &*waits;
        advance(LOAD_SHARED_FOR).await;
        let asking = tokio::spawn({
            let facts = facts.clone();
            async move { facts.load(LoadReader::Work, LIMIT).await }
        });
        until("the listing begins", || has_begun.load(SeqCst)).await;
        let wait = Duration::from_millis(1500);
        advance(wait).await;
        source.uses(40, busy_for(LOAD_SHARED_FOR + wait));
        may_end.store(true, SeqCst);
        let Some(Known::Yes(load)) = asking.await.expect("an answer") else {
            panic!("a reading");
        };
        let codex = load.processes.iter().find(|process| process.pid == 40);
        let cores = codex.and_then(|codex| codex.cores).expect("a rate");
        assert!((cores - 1.0).abs() < 0.01, "{cores} cores");
    });
}

/// The table's owner rests after a miss of its own, so load need not.
#[test]
fn load_is_read_again_as_soon_as_there_is_a_table() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        facts.switch_load(LoadReader::Work, true).await;
        source.refuse();
        let refused = facts.processes(LIMIT).await;
        assert!(matches!(refused, Known::Unknown(Why::Refused)));
        advance(SECOND).await;
        assert_eq!(rated(&facts).await, Known::Unknown(Why::Refused));
        source.becomes(Ok(vec![codex(40)]));
        advance(SECOND).await;
        assert!(matches!(facts.processes(LIMIT).await, Known::Yes(_)));
        let told = rated(&facts).await;
        assert_eq!(told, Known::Yes(false), "load rested on the table's miss");
    });
}

/// A reading nobody asked for in ten seconds is let go, and the next has nothing to rate against.
#[test]
fn ten_seconds_after_the_last_ask_no_reading_is_held() {
    on_a_paused_clock(async {
        let (_, facts) = measured();
        facts.switch_load(LoadReader::Work, true).await;
        let last = held(&facts).await;
        tokio::time::sleep(SECOND * 9).await;
        assert!(last.upgrade().is_some());
        tokio::time::sleep(SECOND * 2).await;
        assert!(last.upgrade().is_none(), "a reading was still held");
        assert_eq!(rated(&facts).await, Known::Yes(false));
    });
}

/// Work goes out of sight while the panel stands open, and the other way round.
#[test]
fn who_looks_no_more_takes_no_figures_from_another_who_does() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        for (one, other) in [
            (LoadReader::Work, LoadReader::MenuBarPanel),
            (LoadReader::MenuBarPanel, LoadReader::Work),
        ] {
            facts.switch_load(one, true).await;
            assert!(facts.load(other, LIMIT).await.is_none(), "not asked for");
            facts.switch_load(other, true).await;
            let before = source.reads().computers;
            assert!(facts.load(one, LIMIT).await.is_some());
            assert!(facts.load(other, LIMIT).await.is_some());
            assert_eq!(source.reads().computers, before + 1, "one reading for both");
            facts.switch_load(one, false).await;
            assert!(facts.load(one, LIMIT).await.is_none());
            advance(SECOND).await;
            let Some(Known::Yes(anew)) = facts.load_anew(other, LIMIT).await else {
                panic!("a reading");
            };
            assert!(anew.has_rates, "the reading before was dropped");
            assert_eq!(source.reads().computers, before + 2);
            drop(anew);
            facts.switch_load(other, false).await;
            assert!(facts.load(other, LIMIT).await.is_none());
        }
    });
}

async fn held(facts: &MachineFacts) -> Weak<Load> {
    let Some(Known::Yes(load)) = facts.load(LoadReader::Work, LIMIT).await else {
        panic!("a reading");
    };
    Arc::downgrade(&load.load)
}
