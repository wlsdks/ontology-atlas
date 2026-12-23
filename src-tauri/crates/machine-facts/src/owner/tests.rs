use std::sync::Weak;

use atlas_contract::Why;
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::ProcessRecord;
use machine_calls::scripted::{Reads, Scripted, ScriptedProcesses};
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
    let load = facts.load(LIMIT).await.expect("switched on");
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
            assert!(facts.load(LIMIT).await.is_none());
            facts.switch_load(false).await;
        }
        assert_eq!(
            source.reads(),
            Reads::default(),
            "[R-FACT-7] load was read with its switch unread or off"
        );
        facts.switch_load(true).await;
        assert_eq!(rated(&facts).await, Known::Yes(false));
        facts.switch_load(false).await;
        assert!(facts.load(LIMIT).await.is_none());
        assert_eq!(source.reads().computers, 1);
    });
}

#[test]
fn two_asks_at_once_are_both_answered_with_one_reading() {
    on_a_paused_clock(async {
        let (source, facts) = measured();
        facts.switch_load(true).await;
        let ask = || {
            let facts = facts.clone();
            tokio::spawn(async move { facts.load(LIMIT).await })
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
        facts.switch_load(true).await;
        rated(&facts).await;
        for _ in 0..3 {
            advance(SECOND).await;
            facts.switch_load(true).await;
            assert_eq!(rated(&facts).await, Known::Yes(false));
        }
        assert_eq!(source.reads().computers, 1);
        advance(SECOND).await;
        assert_eq!(rated(&facts).await, Known::Yes(true));
        assert_eq!(source.reads().computers, 2);
    });
}

#[test]
fn a_board_ask_with_load_lists_once_whichever_comes_first() {
    on_a_paused_clock(async {
        for load_first in [false, true] {
            let (source, facts) = measured();
            facts.switch_load(true).await;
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
        facts.switch_load(true).await;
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
        facts.switch_load(true).await;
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
        facts.switch_load(true).await;
        let last = held(&facts).await;
        let ends = source.hold_the_computer();
        advance(LOAD_SHARED_FOR).await;
        let asking = tokio::spawn({
            let facts = facts.clone();
            async move { facts.load(SECOND).await.is_some() }
        });
        until("the read begins", || source.reads().usages == 4).await;
        let off = tokio::spawn({
            let facts = facts.clone();
            async move { facts.switch_load(false).await }
        });
        yield_now().await;
        assert!(facts.load(LIMIT).await.is_none(), "off counts at once");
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
        facts.switch_load(true).await;
        let Some(Known::Yes(being_joined)) = facts.load(LIMIT).await else {
            panic!("a reading");
        };
        let off = tokio::spawn({
            let facts = facts.clone();
            async move { facts.switch_load(false).await }
        });
        advance(SECOND).await;
        assert!(!off.is_finished());
        drop(being_joined);
        off.await.expect("off");

        facts.switch_load(true).await;
        let ends = source.hold_the_computer();
        let asked = facts.clone();
        let asking = tokio::spawn(async move { asked.load(SECOND).await.is_some() });
        until("the read begins", || source.reads().usages == 4).await;
        let off = tokio::spawn(async move { facts.switch_load(false).await });
        yield_now().await;
        advance(LOAD_READ_DEADLINE).await;
        off.await.expect("off, though the read still hangs");
        assert!(asking.await.expect("an answer"));
        drop(ends);
    });
}

/// A reading nobody asked for in ten seconds is let go, and the next has nothing to rate against.
#[test]
fn ten_seconds_after_the_last_ask_no_reading_is_held() {
    on_a_paused_clock(async {
        let (_, facts) = measured();
        facts.switch_load(true).await;
        let last = held(&facts).await;
        tokio::time::sleep(SECOND * 9).await;
        assert!(last.upgrade().is_some());
        tokio::time::sleep(SECOND * 2).await;
        assert!(last.upgrade().is_none(), "a reading was still held");
        assert_eq!(rated(&facts).await, Known::Yes(false));
    });
}

async fn held(facts: &MachineFacts) -> Weak<Load> {
    let Some(Known::Yes(load)) = facts.load(LIMIT).await else {
        panic!("a reading");
    };
    Arc::downgrade(&load.load)
}
