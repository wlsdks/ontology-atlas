use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use act_door::{CatalogueBuilder, Door, Turns};
use machine_calls::process_key::ProcessKey;
use machine_calls::scripted::ScriptedProcesses;
use machine_facts::AgentTool;
use serde_json::{Value, json};
use tauri::test::MockRuntime;
use tokio::runtime::Builder;

use super::{LOOKS_FOR_ANOTHER, LOOKS_FOR_ITS_END};
use crate::acp::session::HostedAgent;
use crate::act_crash_tests::Scene;
use crate::work_status::acts_in_tests::{Acts, Told};
use crate::work_status::load::fake_mac::{FakeMac, MIB, started_at};
use crate::work_status::operations::ServerStop;
use crate::work_status::process_signal::{SignalSender, Stops};
use crate::work_status::running::{AtlasAgents, Running};

const NAME: &str = "server_stop";
const SESSION: u32 = 20;
const SHELL: u32 = 21;
const SERVER: u32 = 22;
const NEXT_SERVER: u32 = 23;
const PORT: u16 = 5173;
const HMR_PORT: u16 = 24_678;
const PLANTED: &str = "atlas-planted-7f3c";

impl AtlasAgents for Mutex<Vec<HostedAgent>> {
    fn hosted_agents(&self) -> Vec<HostedAgent> {
        self.lock().unwrap().clone()
    }

    fn ended_lately(&self) -> Vec<ProcessKey> {
        vec![]
    }

    fn open_task_folders(&self) -> Vec<(PathBuf, String)> {
        vec![]
    }
}

/// One dev server, whose end is a file, since the machine is a scripted one.
pub(crate) fn stop_scene(door: Door) -> Scene {
    struct Marks(PathBuf);

    impl SignalSender for Marks {
        fn terminate(&self, _: ProcessKey) -> bool {
            std::fs::write(&self.0, "").is_ok()
        }

        fn pause(&self) {}
    }

    let stage = Stage::new();
    let ended = stage.folder.path().join("ended");
    let (mut mac, mark) = (stage.mac(), ended.clone());
    let computer: ScriptedProcesses = mac.computer();
    computer.before_each_listing(move |computer, _| {
        if mark.exists() {
            mac.end(SERVER);
        }
        mac.tell(computer);
    });
    let stops = Stops {
        computer: Arc::new(computer),
        sender: Arc::new(Marks(ended.clone())),
    };
    let app = tauri::test::mock_app();
    let nobody: Arc<dyn AtlasAgents> = Arc::new(Mutex::new(Vec::new()));
    let domain = Running::of(app.handle()).stopping_on(nobody, stops);
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<ServerStop>(domain);
    Scene {
        catalogue,
        input: stage.row(),
        flips: ended,
        keeps: Box::new((stage, app)),
    }
}

struct Atlas {
    acts: Acts,
    door: Door,
    hosted: Arc<Mutex<Vec<HostedAgent>>>,
    _app: tauri::App<MockRuntime>,
}

impl Atlas {
    fn over(data: &Path, stops: Stops) -> Self {
        let app = tauri::test::mock_app();
        let hosted: Arc<Mutex<Vec<HostedAgent>>> = Arc::default();
        let agents: Arc<dyn AtlasAgents> = Arc::<Mutex<_>>::clone(&hosted);
        let domain = Running::of(app.handle()).stopping_on(agents, stops);
        let door = Door::with_log_in(data.to_path_buf(), Turns::shared_with_nobody());
        let mut catalogue = CatalogueBuilder::with_door(door.clone());
        catalogue.act::<ServerStop>(domain);
        Self {
            acts: Acts::of(catalogue, Builder::new_multi_thread()),
            door,
            hosted,
            _app: app,
        }
    }

    fn pressed(&self, offer: &Value) -> Told {
        self.acts.pressed(offer)
    }
}

fn log_in(data: &Path) -> String {
    std::fs::read_to_string(data.join("acts.log")).unwrap_or_default()
}

fn lines(log: &str) -> Vec<Value> {
    log.lines()
        .map(|line| serde_json::from_str(line).expect("a JSON line"))
        .collect()
}

/// How the one change of `log` ended, when it says so.
fn became(log: &str) -> Option<String> {
    let lines = lines(log);
    assert!(lines[0]["act"] == NAME && lines.len() < 3, "{log}");
    Some(lines.get(1)?["became"].as_str()?.to_string())
}

/// What the log said at each signal, and how often the stop waited.
#[derive(Default)]
struct Witness {
    log_at_signal: Vec<String>,
    waits: usize,
}

struct Recorder {
    data: PathBuf,
    told: Arc<Mutex<Witness>>,
}

impl SignalSender for Recorder {
    fn terminate(&self, server: ProcessKey) -> bool {
        assert_eq!(server, started_at(SERVER, u64::from(SERVER)));
        let mut told = self.told.lock().unwrap();
        told.log_at_signal.push(log_in(&self.data));
        true
    }

    fn pause(&self) {
        self.told.lock().unwrap().waits += 1;
    }
}

fn repository_in(folder: &Path) -> PathBuf {
    let root = folder.join("repo");
    let mut git = Command::new("git");
    let made = git.args(["init", "-q", "-b", "main"]).arg(&root).status();
    assert!(made.unwrap().success());
    root
}

/// A repository with a dev server that agent 20 started through shell 21.
struct Stage {
    folder: tempfile::TempDir,
    root: PathBuf,
}

impl Stage {
    fn new() -> Self {
        let folder = tempfile::tempdir().unwrap();
        let root = repository_in(&crate::verbatim::canonicalize(folder.path()).unwrap());
        Self { folder, root }
    }

    fn data(&self) -> PathBuf {
        self.folder.path().join("app-data")
    }

    fn mac(&self) -> FakeMac {
        let mut mac = FakeMac::with_cpu();
        let root = self.root.to_str().unwrap();
        let claude = Some(AgentTool::ClaudeCode);
        mac.add(SESSION, 1, "2.1.330", claude, root, 300);
        mac.add(SHELL, SESSION, "zsh", None, root, 1);
        let folder = self.root.join(PLANTED);
        mac.add(SERVER, SHELL, "node", None, folder.to_str().unwrap(), 200);
        mac.ports.insert(SERVER, vec![PORT, HMR_PORT]);
        mac
    }

    /// As the page sends the row of the server.
    fn row(&self) -> Value {
        let start = started_at(SERVER, u64::from(SERVER)).started();
        json!({
            "repositoryPath": self.root,
            "pid": SERVER,
            "startSecond": start.unix_seconds(),
            "ports": [PORT, HMR_PORT],
            "sessionPid": SESSION,
        })
    }

    /// Atlas on this machine, which `before_listing` changes as time passes. It is told how many
    /// signals were sent.
    fn atlas(
        &self,
        data: &Path,
        mut before_listing: impl FnMut(&mut FakeMac, usize, usize) + Send + 'static,
    ) -> (Atlas, Arc<Mutex<Witness>>) {
        let mut mac = self.mac();
        let computer: ScriptedProcesses = mac.computer();
        let told = Arc::<Mutex<Witness>>::default();
        let signals = Arc::clone(&told);
        computer.before_each_listing(move |computer, listing| {
            let sent = signals.lock().unwrap().log_at_signal.len();
            before_listing(&mut mac, listing, sent);
            mac.tell(computer);
        });
        let stops = Stops {
            computer: Arc::new(computer),
            sender: Arc::new(Recorder {
                data: data.to_path_buf(),
                told: Arc::clone(&told),
            }),
        };
        (Atlas::over(data, stops), told)
    }
}

/// The listing of the offer, and the look after its line is written: the next follows a signal.
const LISTINGS_UP_TO_THE_SIGNAL: usize = 2;

struct Stopped {
    /// What the server became, or the code of what was not done.
    end: String,
    answer: Value,
    signals: usize,
    log_at_signal: String,
    log: String,
    waits: usize,
}

/// The code of a target that was not done, or what the others became.
fn end_of(ended: &Value) -> String {
    [
        &ended["failure"]["code"],
        &ended["did"]["kind"],
        &ended["kind"],
    ]
    .into_iter()
    .find_map(Value::as_str)
    .unwrap()
    .to_string()
}

/// One stop of the server its row shows.
fn stop(before_listing: impl FnMut(&mut FakeMac, usize) + Send + 'static) -> Stopped {
    let mut before_listing = before_listing;
    let stage = Stage::new();
    let (atlas, told) = stage.atlas(&stage.data(), move |mac, listing, _| {
        before_listing(mac, listing);
    });
    let answer = atlas
        .acts
        .offer(NAME, &stage.row())
        .and_then(|offer| atlas.pressed(&offer));
    let (end, answer) = match answer {
        Ok(all) => (end_of(&all[0]), all[0].clone()),
        Err(code) => (code.to_string(), Value::Null),
    };
    let told = told.lock().unwrap();
    Stopped {
        end,
        answer,
        signals: told.log_at_signal.len(),
        log_at_signal: told.log_at_signal.first().cloned().unwrap_or_default(),
        log: log_in(&stage.data()),
        waits: told.waits,
    }
}

#[test]
fn the_line_is_written_before_the_signal_and_completed_with_what_became_of_the_server() {
    let stopped = stop(|mac, listing| {
        if listing > LISTINGS_UP_TO_THE_SIGNAL {
            mac.end(SERVER);
        }
    });
    let did = json!({ "kind": "stopped", "memoryBytes": 200 * MIB });
    assert_eq!(stopped.answer, json!({ "kind": "done", "did": did }));
    assert_eq!(stopped.waits, 1 + LOOKS_FOR_ANOTHER);
    assert_eq!(stopped.signals, 1);
    let at_signal = lines(&stopped.log_at_signal);
    let mark = &at_signal[0]["will"]["repository"];
    assert!(mark.is_string());
    let will = json!({ "program": "node", "port": PORT, "port-2": HMR_PORT, "repository": mark });
    assert_eq!((at_signal.len(), &at_signal[0]["will"]), (1, &will));
    assert_eq!(became(&stopped.log), Some("done".into()));
    assert!(!stopped.log.contains(PLANTED));
}

#[test]
fn a_server_that_stays_is_still_running_after_the_whole_wait() {
    let stopped = stop(|_, _| ());
    assert_eq!(stopped.end, "still-running");
    assert_eq!(stopped.answer["did"]["ports"], json!([PORT, HMR_PORT]));
    assert_eq!(stopped.waits, LOOKS_FOR_ITS_END);
    assert_eq!(stopped.signals, 1);
}

#[test]
fn another_server_of_the_session_on_either_port_reads_again() {
    let again = stop(|mac, listing| {
        if listing == LISTINGS_UP_TO_THE_SIGNAL + 1 {
            mac.end(SERVER);
        }
        if listing == LISTINGS_UP_TO_THE_SIGNAL + 3 {
            mac.add(NEXT_SERVER, SHELL, "node", None, "/repo", 90);
            mac.ports.insert(NEXT_SERVER, vec![HMR_PORT]);
        }
    });
    assert_eq!(again.end, "again");
    assert_eq!(again.answer["did"]["ports"], json!([HMR_PORT]));
}

/// A server shutting down in good order takes no more visitors and ends once the last has left.
#[test]
fn a_server_that_closed_its_port_and_goes_on_running_is_told_as_that() {
    for (ports, did) in [
        (
            vec![],
            json!({ "kind": "port-closed", "memoryBytes": 200 * MIB }),
        ),
        (
            vec![HMR_PORT],
            json!({ "kind": "still-running", "ports": [HMR_PORT] }),
        ),
    ] {
        let stopped = stop(move |mac, listing| {
            if listing > LISTINGS_UP_TO_THE_SIGNAL {
                mac.ports.insert(SERVER, ports.clone());
            }
        });
        assert_eq!(stopped.answer["did"], did);
        assert_eq!(became(&stopped.log).as_deref(), did["kind"].as_str());
    }
}

/// That it closed one is not known, and that it runs is.
#[test]
fn a_running_server_whose_ports_are_refused_is_not_said_to_have_closed_them() {
    let stopped = stop(|mac, listing| {
        mac.refuse_ports = listing > LISTINGS_UP_TO_THE_SIGNAL;
    });
    let did = json!({ "kind": "still-running", "ports": [PORT, HMR_PORT] });
    assert_eq!(stopped.answer["did"], did);
}

/// Its successor listens already, so the port is not the old one's any more.
#[test]
fn a_server_that_goes_on_running_after_another_took_its_port_has_closed_it() {
    let stopped = stop(|mac, listing| {
        if listing > LISTINGS_UP_TO_THE_SIGNAL {
            mac.ports.insert(SERVER, vec![]);
            mac.add(NEXT_SERVER, SHELL, "node", None, "/repo", 90);
            mac.ports.insert(NEXT_SERVER, vec![PORT, HMR_PORT]);
        }
    });
    assert_eq!(stopped.end, "port-closed");
}

/// It ended between the last look of the wait and the read of its ports.
#[test]
fn a_server_that_ends_as_the_wait_does_is_told_as_ended() {
    let stopped = stop(|mac, listing| {
        if listing > LISTINGS_UP_TO_THE_SIGNAL + LOOKS_FOR_ITS_END {
            mac.end(SERVER);
        }
    });
    assert_eq!(stopped.end, "stopped");
}

/// Its row has no Stop: ending it would leave the port to the other.
#[test]
fn a_server_that_shares_a_port_in_its_session_gets_no_signal() {
    for shared_at in 1..=LISTINGS_UP_TO_THE_SIGNAL {
        let refused = stop(move |mac, listing| {
            if listing == shared_at {
                mac.add(NEXT_SERVER, SHELL, "node", None, "/repo", 90);
                mac.ports.insert(NEXT_SERVER, vec![PORT]);
            }
        });
        assert_eq!((&*refused.end, refused.signals), ("server-changed", 0));
    }
}

/// A worker below the server shares its port and has no row, and the agent's own port is no server.
#[test]
fn a_listener_that_was_there_before_the_signal_did_not_start_again() {
    for (listener, parent) in [(NEXT_SERVER, SERVER), (SESSION, 1)] {
        let stopped = stop(move |mac, listing| {
            if listing == 1 {
                if parent == SERVER {
                    mac.add(listener, parent, "node", None, "/repo", 90);
                }
                mac.ports.insert(listener, vec![PORT]);
            }
            if listing == LISTINGS_UP_TO_THE_SIGNAL + 1 {
                mac.end(SERVER);
                if parent == SERVER {
                    mac.process(listener).parent = SHELL;
                }
            }
        });
        let did = json!({ "kind": "port-held", "ports": [PORT] });
        assert_eq!(stopped.answer["did"], did, "{listener}");
    }
}

/// The server closed its own port, and its worker still answers on it.
#[test]
fn a_port_its_worker_still_holds_is_not_closed() {
    let stopped = stop(|mac, listing| {
        if listing == 1 {
            mac.add(NEXT_SERVER, SERVER, "node", None, "/repo", 90);
            mac.ports.insert(NEXT_SERVER, vec![PORT]);
        }
        if listing > LISTINGS_UP_TO_THE_SIGNAL {
            mac.ports.insert(SERVER, vec![]);
        }
    });
    let did = json!({ "kind": "still-running", "ports": [PORT] });
    assert_eq!(stopped.answer["did"], did);
}

/// The server ended, and a program it left behind outside the session keeps the port.
#[test]
fn a_port_kept_open_outside_the_session_is_told_apart_from_a_server_that_runs() {
    for (port, end) in [
        (PORT, "port-held"),
        (HMR_PORT, "port-held"),
        (PORT + 1, "stopped"),
    ] {
        let stopped = stop(move |mac, listing| {
            if listing == LISTINGS_UP_TO_THE_SIGNAL + 1 {
                mac.end(SERVER);
                mac.add(NEXT_SERVER, 1, "node", None, "/repo", 90);
                mac.ports.insert(NEXT_SERVER, vec![port]);
            }
        });
        assert_eq!(stopped.end, end, "{port}");
        let held = &stopped.answer["did"]["ports"];
        assert!(end == "stopped" || *held == json!([port]), "{held}");
    }
}

/// The server ended, and the system refused the one listing that tells who holds its port now.
#[test]
fn a_port_nobody_could_check_after_the_end_is_neither_stopped_nor_in_use() {
    let stopped = stop(|mac, listing| {
        if listing > LISTINGS_UP_TO_THE_SIGNAL {
            mac.end(SERVER);
        }
        mac.refuse_listing = listing == LISTINGS_UP_TO_THE_SIGNAL + 2 + LOOKS_FOR_ANOTHER;
    });
    assert_eq!(stopped.end, "ended-unchecked");
    assert_eq!(became(&stopped.log), Some("ended-unchecked".into()));
}

/// The last look that was answered decides; without one, whether the server still runs is not known.
#[test]
fn only_a_server_nobody_could_look_at_after_the_signal_is_unknown() {
    for (refused_from, end) in [
        (1, "unknown"),
        (2, "still-running"),
        (LOOKS_FOR_ITS_END, "still-running"),
    ] {
        let stopped = stop(move |mac, listing| {
            mac.refuse_listing = listing >= LISTINGS_UP_TO_THE_SIGNAL + refused_from;
        });
        assert_eq!(stopped.end, end);
        assert_eq!(stopped.signals, 1);
        assert_eq!(became(&stopped.log), Some(end.into()));
    }
}

/// Nothing but the look itself may stand between the look and the signal.
#[test]
fn the_look_before_the_signal_comes_after_the_line_is_on_disk() {
    let stage = Stage::new();
    let (data, at_look) = (stage.data(), Arc::new(Mutex::new(String::new())));
    let noted = Arc::clone(&at_look);
    let (atlas, _) = stage.atlas(&stage.data(), move |_, listing, _| {
        if listing == LISTINGS_UP_TO_THE_SIGNAL {
            *noted.lock().unwrap() = log_in(&data);
        }
    });
    atlas
        .pressed(&atlas.acts.offer(NAME, &stage.row()).unwrap())
        .unwrap();
    assert_eq!(became(&at_look.lock().unwrap()), None);
}

type Change = (&'static str, &'static str, fn(&mut FakeMac));

/// In turn before the offer, whose row was read earlier, and between the offer and the signal.
#[test]
fn a_server_that_is_no_longer_what_its_row_showed_gets_no_signal() {
    let changes: [Change; 5] = [
        ("it ended", "server-gone", |mac| mac.end(SERVER)),
        (
            "its number is another program's now",
            "server-gone",
            |mac| {
                let birth = mac.births.get_mut(&SERVER).unwrap();
                birth.key = started_at(SERVER, 1_000_000_000);
            },
        ),
        ("it ended and another has its port", "server-gone", |mac| {
            mac.end(SERVER);
            mac.add(NEXT_SERVER, SHELL, "node", None, "/repo", 90);
            mac.ports.insert(NEXT_SERVER, vec![PORT, HMR_PORT]);
        }),
        ("its session let it go", "server-changed", |mac| {
            mac.process(SERVER).parent = 1;
        }),
        ("the list is refused", "processes-unread", |mac| {
            mac.refuse_listing = true;
        }),
    ];
    for (what, code, change) in changes {
        for changed_at in 1..=LISTINGS_UP_TO_THE_SIGNAL {
            let refused = stop(move |mac, listing| {
                if listing == changed_at {
                    change(mac);
                }
            });
            assert_eq!(refused.end, code, "{what} at listing {changed_at}");
            assert_eq!(refused.signals, 0, "{what} at listing {changed_at}");
            let is_offered = changed_at == LISTINGS_UP_TO_THE_SIGNAL;
            let word = is_offered.then(|| became(&refused.log)).flatten();
            assert_eq!(word.as_deref(), is_offered.then_some(code), "{what}");
        }
    }

    let moved = stop(|mac, listing| {
        if listing == LISTINGS_UP_TO_THE_SIGNAL {
            mac.ports.insert(SERVER, vec![PORT]);
        }
    });
    assert_eq!((&*moved.end, moved.signals), ("target-changed", 0));
}

#[test]
fn a_row_that_shows_other_ports_or_another_session_offers_nothing() {
    let stage = Stage::new();
    let (atlas, _) = stage.atlas(&stage.data(), |_, _, _| ());
    for (field, shown) in [("ports", json!([PORT])), ("sessionPid", json!(SHELL))] {
        let mut row = stage.row();
        row[field] = shown;
        assert_eq!(atlas.acts.offer(NAME, &row), Err("server-changed"));
    }
    assert!(atlas.acts.offer(NAME, &stage.row()).is_ok());
}

#[test]
fn a_server_under_a_conversation_of_atlas_is_never_stopped() {
    let stage = Stage::new();
    let (atlas, told) = stage.atlas(&stage.data(), |_, _, _| ());
    let offer = atlas.acts.offer(NAME, &stage.row()).unwrap();
    atlas.hosted.lock().unwrap().push(HostedAgent {
        key: started_at(SESSION, u64::from(SESSION)),
        runtime_id: "claude-code".into(),
        folder: stage.root.clone(),
    });
    let answer = atlas.pressed(&offer).unwrap();
    assert_eq!(end_of(&answer[0]), "server-changed");
    assert_eq!(atlas.acts.offer(NAME, &stage.row()), Err("server-changed"));
    assert_eq!(told.lock().unwrap().log_at_signal.len(), 0);
}

#[test]
fn no_signal_is_sent_when_its_line_cannot_be_written() {
    let stage = Stage::new();
    std::fs::write(stage.data(), "no folder").unwrap();
    let (atlas, told) = stage.atlas(&stage.data(), |_, _, _| ());
    let offer = atlas.acts.offer(NAME, &stage.row()).unwrap();
    let refused = atlas.pressed(&offer).unwrap_err();
    assert!(refused.starts_with("cannot-"), "{refused}");
    assert_eq!(told.lock().unwrap().log_at_signal.len(), 0);
}

/// The same offer pressed twice, and the row pressed a second time while the first stop runs.
#[test]
fn a_second_press_sends_no_second_signal() {
    let stage = Stage::new();
    let (atlas, told) = stage.atlas(&stage.data(), |mac, _, sent| {
        if sent > 0 {
            mac.end(SERVER);
        }
    });
    let offers = [(); 2].map(|()| atlas.acts.offer(NAME, &stage.row()).unwrap());
    let presses = [&offers[0], &offers[1], &offers[0], &offers[1]]
        .map(|offer| atlas.acts.press_telling(offer, Box::new(|_| {})));
    let mut ends = presses.map(|press| {
        let answer = atlas.acts.pool.block_on(press).unwrap().unwrap();
        end_of(&answer[0])
    });
    ends.sort();
    assert_eq!(ends, ["server-gone", "server-gone", "stopped", "stopped"]);
    assert_eq!(told.lock().unwrap().log_at_signal.len(), 1);
}

const QUITS_IN: &str = "ATLAS_TEST_SERVER_STOP_QUITS_IN";

/// Atlas ends with its signal out and nothing said of it.
struct Quits;

impl SignalSender for Quits {
    fn terminate(&self, _: ProcessKey) -> bool {
        std::process::abort()
    }

    fn pause(&self) {}
}

fn atlas_that_quits(stage: &Stage, data: &Path) -> Atlas {
    let stops = Stops {
        computer: Arc::new(stage.mac().computer()),
        sender: Arc::new(Quits),
    };
    Atlas::over(data, stops)
}

#[test]
fn a_quit_in_the_middle_leaves_a_line_without_an_ending() {
    if let Some(data) = std::env::var_os(QUITS_IN) {
        let stage = Stage::new();
        let atlas = atlas_that_quits(&stage, Path::new(&data));
        let _ = atlas.pressed(&atlas.acts.offer(NAME, &stage.row()).unwrap());
        return;
    }
    let stage = Stage::new();
    std::fs::create_dir(stage.data()).unwrap();
    let (_, module) = module_path!().split_once("::").unwrap();
    let this_test = "a_quit_in_the_middle_leaves_a_line_without_an_ending";
    let ended = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", &format!("{module}::{this_test}")])
        .env(QUITS_IN, stage.data())
        .output()
        .unwrap();
    assert!(!ended.status.success());
    assert_eq!(became(&log_in(&stage.data())), None);
    let unended = atlas_that_quits(&stage, &stage.data())
        .door
        .unended()
        .unwrap();
    assert_eq!(unended.len(), 1);
}

/// The row, the kernel, the signal and the log at once, with stand-ins this test started itself.
#[cfg(target_os = "macos")]
mod on_this_mac {
    use std::os::unix::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::{Child, Command, Stdio};
    use std::time::{Duration, Instant};

    use std::sync::Arc;

    use serde_json::json;

    use super::{Atlas, NAME, became, log_in, repository_in};
    use crate::work_status::load::Asked;
    use crate::work_status::load::stand_ins::read_of;
    use crate::work_status::process_signal::{KernelSignals, Stops};
    use machine_calls::one_tree::OneTree;
    use machine_calls::signal::{exit_uncollected, kill_group};

    const TEST_NAME: &str = "a_real_server_a_shell_started_is_stopped_and_its_agent_goes_on";
    const PLAYS_THE_SERVER: &str = "ATLAS_STOP_TEST_PLAYS_THE_SERVER";
    const PORT_FILE: &str = "ATLAS_STOP_TEST_PORT_FILE";
    const HANG_LIMIT: Duration = Duration::from_secs(60);

    struct KilledWithItsGroup(Child);

    impl Drop for KilledWithItsGroup {
        fn drop(&mut self) {
            // The group `process_group(0)` made for this child.
            kill_group(&self.0);
            let _ = self.0.wait();
        }
    }

    /// Runs this test alone, where `PLAYS_THE_SERVER` makes it the server.
    fn arguments() -> [String; 3] {
        let (_, module) = module_path!().split_once("::").expect("a module");
        [
            "--exact".into(),
            format!("{module}::{TEST_NAME}"),
            "--test-threads=1".into(),
        ]
    }

    /// The server is the child of a shell, and the agent goes on after it.
    const STARTS_THE_SERVER: &str = "/bin/sh -c '\"$0\" \"$@\"; true' \"$0\" \"$@\"; /bin/sleep 60";

    fn play_the_server() {
        let server = std::net::TcpListener::bind("127.0.0.1:0").expect("a port");
        let port = server.local_addr().expect("bound").port();
        let file = PathBuf::from(std::env::var_os(PORT_FILE).expect("the port file"));
        let unfinished = file.with_extension("next");
        std::fs::write(&unfinished, port.to_string()).expect("the port is told");
        std::fs::rename(unfinished, file).expect("the port is told whole");
        std::thread::sleep(HANG_LIMIT);
    }

    fn port_told_in(file: &Path) -> u16 {
        let deadline = Instant::now() + HANG_LIMIT;
        loop {
            if let Ok(port) = std::fs::read_to_string(file) {
                return port.parse().expect("a port");
            }
            assert!(Instant::now() < deadline, "the server never listened");
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn a_real_server_a_shell_started_is_stopped_and_its_agent_goes_on() {
        if std::env::var_os(PLAYS_THE_SERVER).is_some() {
            play_the_server();
            return;
        }
        let base = tempfile::tempdir().expect("a temporary folder");
        let base = crate::verbatim::canonicalize(base.path()).expect("its canonical path");
        let repository = repository_in(&base);
        let program = base.join("claude");
        crate::test_program::place_program(&program);
        // Only a program named as a runtime may be stopped. A link has its name and, unlike a copy, is no
        // new file of 320 MB for macOS to check.
        let server = base.join("node");
        std::fs::hard_link(std::env::current_exe().expect("this program"), &server)
            .expect("a second name for this program");
        let port_file = base.join("port");
        let agent = KilledWithItsGroup(
            Command::new(program)
                .args(["-c", STARTS_THE_SERVER])
                .arg(server)
                .args(arguments())
                .env(PLAYS_THE_SERVER, "1")
                .env(PORT_FILE, &port_file)
                .current_dir(&repository)
                .process_group(0)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .expect("the stand-in agent starts"),
        );
        let port = port_told_in(&port_file);

        let stand_ins = OneTree {
            root: agent.0.id(),
            keeps_beside: |_| false,
        };
        let worktrees = [(repository.clone(), "main".to_string())];
        let sent = [agent.0.id()];
        let read = read_of(stand_ins, Asked::new(&worktrees, &[], &sent)).expect("this Mac");
        let rows = read.ports.expect("the ports");
        let [row] = rows.as_slice() else {
            panic!("one row, not {}", rows.len());
        };
        assert_eq!(row.ports, [port]);
        let input = json!({
            "repositoryPath": repository,
            "pid": row.stop_pid.expect("a server that may be stopped"),
            "startSecond": row.started_at,
            "ports": row.ports,
            "sessionPid": agent.0.id(),
        });

        let stops = Stops {
            computer: Arc::new(stand_ins),
            sender: Arc::new(KernelSignals),
        };
        let atlas = Atlas::over(&base, stops);
        let answer = atlas.pressed(&atlas.acts.offer(NAME, &input).expect("an offer"));
        let did = &answer.expect("pressed")[0]["did"];
        assert_eq!(did["kind"], "stopped", "{did}");
        assert!(did["memoryBytes"].as_u64() > Some(0), "{did}");
        // Not `try_wait`, which would free the number `KilledWithItsGroup` signals.
        assert_eq!(exit_uncollected(&agent.0).expect("asked"), None);
        let log = log_in(&base);
        assert_eq!(became(&log), Some("done".into()));
        assert!(!log.contains(&*base.to_string_lossy()));
        assert_eq!(
            atlas.acts.offer(NAME, &input),
            Err("server-gone"),
            "the row is still shown and its server has ended"
        );
    }
}
