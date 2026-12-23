use std::fmt::Debug;
use std::time::Duration;

use machine_calls::process_key::ProcessKey;
use machine_calls::processes::ProcessRecord;
use machine_calls::scripted::{Scripted, ScriptedProcesses};

use actor_kit::Known;
use tokio::runtime::Handle;

use super::*;
use crate::MachineFacts;
use crate::limits::{FIRST_REST, SHARED_FOR, TABLE_KEPT_FOR};
use crate::{AgentTool, Listing};

const PERSON: u32 = 501;
const LIMIT: Duration = Duration::from_secs(5);

/// `not_shown` is ambiguous, so this file does not compile, once a type of the list can be printed.
trait NotShown<Marker> {
    fn not_shown() {}
}
impl<T> NotShown<()> for T {}
impl<T: Debug> NotShown<u8> for T {}
const _: [fn(); 3] = [
    ProcessFacts::not_shown,
    Listing::not_shown,
    ProcessTable::not_shown,
];

fn process(pid: u32, parent: u32, name: &str) -> Scripted {
    Scripted {
        record: ProcessRecord {
            key: ProcessKey::fixture(pid),
            parent,
            uid: PERSON,
            name: name.into(),
        },
        executable: Some(format!("/opt/{name}").into()),
        working_folder: Some(format!("/work/{pid}").into()),
    }
}

fn computer(processes: impl IntoIterator<Item = Scripted>) -> ScriptedProcesses {
    ScriptedProcesses::running(PERSON, processes.into_iter().collect())
}

fn on_a_paused_clock(test: impl Future<Output = ()>) {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .start_paused(true)
        .build();
    runtime.expect("a runtime").block_on(test);
}

/// The pids of the table, Atlas's own aside, or why there is none.
async fn pids(facts: &MachineFacts) -> Known<Vec<u32>> {
    facts.processes(LIMIT).await.map(|table| {
        let others = table
            .listing
            .processes
            .iter()
            .filter(|fact| fact.name != "ontology-atlas");
        others.map(|fact| fact.pid).collect()
    })
}

/// Without the second half a table that is never read again would pass.
#[test]
fn a_board_ask_lists_once_and_a_process_started_since_is_in_the_next_table() {
    on_a_paused_clock(async {
        let source = computer([process(40, 1, "codex")]);
        let facts = MachineFacts::of(&Handle::current(), source.clone(), |_, _| None);
        assert_eq!(pids(&facts).await, Known::Yes(vec![40]));
        source.start(process(41, 40, "zsh"));
        for _ in 0..2 {
            tokio::time::advance(Duration::from_millis(300)).await;
            assert_eq!(pids(&facts).await, Known::Yes(vec![40]));
        }
        assert_eq!(
            source.listings(),
            1,
            "[R-FACT-1] one board ask listed the processes more than once: ask `MachineFacts`, \
             which hands one table to every reader"
        );
        tokio::time::advance(Duration::from_millis(400)).await;
        assert_eq!(pids(&facts).await, Known::Yes(vec![40, 41]));
        assert_eq!(source.listings(), 2);
    });
}

#[test]
fn a_refused_list_is_unknown_and_never_a_table_of_nobody() {
    on_a_paused_clock(async {
        for (unlisted, why) in [
            (Unlisted::Refused, Why::Refused),
            (Unlisted::NoSource, Why::NoSource),
        ] {
            let source = ScriptedProcesses::unlisted(unlisted);
            let facts = MachineFacts::of(&Handle::current(), source, |_, _| None);
            assert_eq!(pids(&facts).await, Known::Unknown(why));
        }
    });
}

#[test]
fn a_panic_and_a_refusal_are_told_with_the_last_table_until_the_next_listing_after_the_rest() {
    on_a_paused_clock(async {
        let source = computer([process(40, 1, "codex")]);
        let facts = MachineFacts::of(&Handle::current(), source.clone(), |_, _| None);
        pids(&facts).await;
        source.panic_once();
        tokio::time::advance(SHARED_FOR).await;
        assert_eq!(pids(&facts).await, Known::AsOf(vec![40], Why::Failed));
        tokio::time::advance(FIRST_REST).await;
        assert_eq!(pids(&facts).await, Known::Yes(vec![40]));
        source.refuse();
        tokio::time::advance(SHARED_FOR).await;
        assert_eq!(pids(&facts).await, Known::AsOf(vec![40], Why::Refused));
        tokio::time::advance(TABLE_KEPT_FOR).await;
        assert_eq!(pids(&facts).await, Known::Unknown(Why::Refused));
    });
}

#[test]
fn the_table_holds_an_agent_s_command_tree_with_its_folders_and_the_login_above_it() {
    let mut login = process(51, 50, "login");
    login.record.uid = 0;
    let source = computer([
        process(50, 1, "Terminal"),
        login,
        process(52, 51, "zsh"),
        process(53, 52, "codex"),
        process(54, 53, "make"),
        process(60, 1, "zsh"),
    ]);
    let table = TableOf(source.clone()).read((), None).expect("a table");
    let with_folder = table
        .listing
        .processes
        .iter()
        .filter(|fact| fact.folder.is_some());
    let with_folder: Vec<u32> = with_folder.map(|fact| fact.pid).collect();
    assert_eq!(with_folder, [53, 54]);
    assert_eq!(table.logins, HashMap::from([(51, 50)]));
    source.end_after_the_list(ProcessKey::fixture(53));
    let table = TableOf(source).read((), None).expect("a table");
    let ended = table.listing.processes.iter().find(|fact| fact.pid == 53);
    assert!(ended.is_some_and(|fact| fact.folder.is_none()));
}

#[test]
fn only_an_agent_s_command_tree_needs_its_folder() {
    let fact = |pid, parent, tool| ProcessFacts {
        pid,
        parent,
        started_at: None,
        tool,
        folder: None,
        name: String::new(),
    };
    let facts = [
        fact(1, 0, None),
        fact(10, 1, Some(AgentTool::Codex)),
        fact(11, 10, None),
        fact(12, 11, None),
        fact(20, 1, None),
        fact(30, 99, None),
        fact(40, 1, Some(AgentTool::ClaudeCode)),
    ];
    let mut wanted: Vec<u32> = under_agents(&facts).into_iter().collect();
    wanted.sort_unstable();
    assert_eq!(wanted, [10, 11, 12, 40]);
}
