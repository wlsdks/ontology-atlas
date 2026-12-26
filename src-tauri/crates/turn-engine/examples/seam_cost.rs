//! SPIKE. What the two ways cost at 2,000 items, and what ten resting conversations cost.
//! `cargo run --release -p turn-engine --example seam_cost`
#![allow(
    clippy::all,
    clippy::pedantic,
    clippy::unwrap_used,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a throwaway"
)]

#[path = "../tests/runner_seam/as_a_program.rs"]
mod as_a_program;
#[path = "../tests/runner_seam/script.rs"]
mod script;
#[path = "../tests/runner_seam/through_talk.rs"]
mod through_talk;

use std::alloc::{GlobalAlloc, Layout, System};
use std::io::{Read as _, Write as _};
use std::os::unix::net::UnixListener;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicI64, AtomicU64, Ordering::Relaxed};
use std::time::{Duration, Instant};

use agent_protocol::AgentLine;
use serde_json::{Value, json};
use turn_engine::talk::terminal::{FromTerminal, TerminalRunner};
use turn_engine::talk::*;
use turn_engine::{Conversation, Effect, View};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Claims {
    Rests,
    Works,
    Asks,
    NotKnown,
    Gone,
}
pub trait Way {
    fn does(&mut self, step: &script::Step);
    fn rows(&self) -> Vec<String>;
    fn claims(&self) -> Claims;
}

struct Counted;
static TAKEN: AtomicU64 = AtomicU64::new(0);
static BYTES: AtomicU64 = AtomicU64::new(0);
static HELD: AtomicI64 = AtomicI64::new(0);
// SAFETY: it only counts, and the system's allocator does the rest.
unsafe impl GlobalAlloc for Counted {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        TAKEN.fetch_add(1, Relaxed);
        BYTES.fetch_add(layout.size() as u64, Relaxed);
        HELD.fetch_add(layout.size() as i64, Relaxed);
        // SAFETY: as asked.
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        HELD.fetch_sub(layout.size() as i64, Relaxed);
        // SAFETY: as asked.
        unsafe { System.dealloc(pointer, layout) }
    }
}
#[global_allocator]
static COUNTED: Counted = Counted;

const ITEMS: usize = 2_000;
const LINES: usize = 10;

fn line(n: usize) -> String {
    format!(
        "Line {n} of what is said, about as long as one of a real answer is, with a word more.\n"
    )
}

/// Half messages of ten lines, half calls with an answer of 2 KB, in turns of twenty items.
fn hooks() -> Vec<String> {
    let mut hooks = vec![json!({ "hook_event_name": "SessionStart" })];
    for item in 0..ITEMS {
        let turn = item / 20;
        if item % 20 == 0 {
            hooks.push(
                json!({ "hook_event_name": "UserPromptSubmit", "prompt": format!("Go on {turn}") }),
            );
        }
        if item % 2 == 0 {
            for index in 0..LINES {
                hooks.push(json!({ "hook_event_name": "MessageDisplay", "turn_id": format!("t{turn}"), "message_id": format!("m{item}"),
                    "index": index, "final": index + 1 == LINES, "delta": line(index) }));
            }
        } else {
            let mut tool = json!({ "hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_use_id": format!("u{item}"), "tool_input": { "command": "ls -la /work/lamps" } });
            hooks.push(tool.clone());
            tool["hook_event_name"] = json!("PostToolUse");
            tool["tool_response"] = json!({ "stdout": "x".repeat(2_000) });
            hooks.push(tool);
        }
        if item % 20 == 19 {
            hooks.push(json!({ "hook_event_name": "Stop", "last_assistant_message": (0..LINES).map(line).collect::<String>(), "background_tasks": [] }));
        }
    }
    hooks.iter().map(Value::to_string).collect()
}

struct Cost {
    ms: f64,
    allocations: u64,
    megabytes: f64,
    held: f64,
}
fn costs<T>(of: impl FnOnce() -> T) -> (T, Cost) {
    let (taken, bytes, held, began) = (
        TAKEN.load(Relaxed),
        BYTES.load(Relaxed),
        HELD.load(Relaxed),
        Instant::now(),
    );
    let made = of();
    let ms = began.elapsed().as_secs_f64() * 1e3;
    let cost = Cost {
        ms,
        allocations: TAKEN.load(Relaxed) - taken,
        megabytes: (BYTES.load(Relaxed) - bytes) as f64 / 1e6,
        held: (HELD.load(Relaxed) - held) as f64 / 1e6,
    };
    (made, cost)
}
fn tell(name: &str, cost: &Cost) {
    println!(
        "{name:<58} {:>8.2} ms {:>8} allocations {:>8.2} MB taken {:>7.2} MB still held",
        cost.ms, cost.allocations, cost.megabytes, cost.held
    );
}

fn cpu() -> f64 {
    let out = Command::new("ps")
        .args(["-o", "time=", "-p", &std::process::id().to_string()])
        .output()
        .unwrap();
    let text = String::from_utf8(out.stdout).unwrap();
    text.trim().split(':').fold(0.0, |all, part| {
        all * 60.0 + part.parse::<f64>().unwrap_or(0.0)
    })
}

const HOOK: &str = r#"exec 2>/dev/null; trap '' PIPE; zmodload zsh/net/socket || exit 0
atlas_asked=$(/bin/cat); cd -q -- "$1" && zsocket asks || exit 0; print -rn -u $REPLY -- "$atlas_asked"; exit 0"#;
/// The same without `cat`: zsh reads by itself, so one program is started.
const HOOK_ALONE: &str = r#"exec 2>/dev/null; trap '' PIPE; zmodload zsh/net/socket && zmodload zsh/system || exit 0
atlas_asked=; while sysread atlas_part; do atlas_asked+=$atlas_part; done
cd -q -- "$1" && zsocket asks || exit 0; print -rn -u $REPLY -- "$atlas_asked"; exit 0"#;

fn main() {
    let hooks = hooks();
    let now = Instant::now();
    println!(
        "{} hooks, {:.2} MB of JSON",
        hooks.len(),
        hooks.iter().map(String::len).sum::<usize>() as f64 / 1e6
    );

    for _ in 0..3 {
        // The lines of the protocol are made before the clock starts: only the engine is measured.
        let mut a = as_a_program::AsAProgram::new(now);
        let mut lines: Vec<String> = Vec::new();
        for hook in &hooks {
            lines.extend(
                a.program
                    .hook(&serde_json::from_str(hook).unwrap())
                    .iter()
                    .map(Value::to_string),
            );
        }
        let (view, cost) = costs(|| {
            let mut view = View::default();
            for line in &lines {
                a.conversation.hear(AgentLine::read(line.clone()), now);
                while let Some(effect) = a.conversation.next_effect() {
                    if let Effect::Publish(change) = effect {
                        view.take(&change)
                    }
                }
            }
            view
        });
        tell(
            &format!(
                "A  protocol lines -> rows ({} rows), and one reader",
                view.rows.iter().count()
            ),
            &cost,
        );
        let _: &Conversation = &a.conversation;

        let ((talk, page), cost) = costs(|| {
            let (mut talk, mut runner, mut page) = (
                Talk::new(turn_engine::talk::terminal::CAN),
                TerminalRunner::default(),
                Page::default(),
            );
            let mut said = Vec::new();
            for (no, hook) in hooks.iter().enumerate() {
                runner.hear(
                    FromTerminal::Hook(no as u64, serde_json::from_str(hook).unwrap()),
                    &mut said,
                );
                for said in said.drain(..) {
                    talk.hear(said, now)
                }
                while let Some(shown) = talk.next_shown() {
                    page.take(&shown)
                }
            }
            (talk, page)
        });
        tell(
            &format!(
                "B  hooks -> rows ({} lines), and one reader",
                page.lines.len()
            ),
            &cost,
        );
        drop(page);
        let (again, cost) = costs(|| talk.page().clone());
        tell("B  what someone who attaches is given (a copy)", &cost);
        let (written, cost) = costs(|| written(&again));
        tell(
            &format!("B  the same as JSON ({:.2} MB)", written.len() as f64 / 1e6),
            &cost,
        );
    }

    // Ten at rest: 2,000 items each, a listener each, and nothing to do.
    let folder = std::env::temp_dir().join(format!("seam-{}", std::process::id()));
    let before = HELD.load(Relaxed);
    let mut held = Vec::new();
    for n in 0..10 {
        let mut way = through_talk::ThroughTalk::new(now);
        for hook in &hooks {
            way.hook(serde_json::from_str(hook).unwrap())
        }
        way.page = Page::default();
        way.shown = Vec::new();
        assert!(
            way.talk.next_deadline().is_none(),
            "one at rest sets no clock"
        );
        let at = folder.join(n.to_string());
        std::fs::create_dir_all(&at).unwrap();
        let listener = UnixListener::bind(at.join("asks")).unwrap();
        let (tell, told) = std::sync::mpsc::channel::<Instant>();
        std::thread::spawn(move || {
            let mut talk = Talk::new(turn_engine::talk::terminal::CAN);
            let mut runner = TerminalRunner::default();
            for (no, connection) in listener.incoming().enumerate() {
                let mut text = String::new();
                connection.unwrap().read_to_string(&mut text).unwrap();
                let mut said = Vec::new();
                runner.hear(
                    FromTerminal::Hook(no as u64, serde_json::from_str(&text).unwrap()),
                    &mut said,
                );
                for said in said {
                    talk.hear(said, Instant::now())
                }
                while talk.next_shown().is_some() {}
                tell.send(Instant::now()).unwrap();
            }
        });
        held.push((way, at, told));
    }
    println!(
        "ten conversations of 2,000 items hold {:.1} MB each",
        (HELD.load(Relaxed) - before) as f64 / 1e7
    );
    let (began, waited) = (cpu(), Duration::from_secs(20));
    std::thread::sleep(waited);
    println!(
        "ten at rest: {:.2} s of processor time in {} s",
        cpu() - began,
        waited.as_secs()
    );

    for (name, hook) in [
        ("as `ask_door.rs` has it, zsh and cat", HOOK),
        ("zsh alone", HOOK_ALONE),
    ] {
        let (_, at, told) = &held[0];
        let mut took: Vec<f64> = (0..60).map(|n| {
            let report = json!({ "hook_event_name": "MessageDisplay", "turn_id": "t", "message_id": "m", "index": n, "final": false, "delta": line(n) }).to_string();
            let began = Instant::now();
            let mut child = Command::new("/bin/zsh").args(["-fc", hook, "atlas"]).arg(at).stdin(Stdio::piped()).stdout(Stdio::null()).spawn().unwrap();
            child.stdin.take().unwrap().write_all(report.as_bytes()).unwrap();
            let heard = told.recv_timeout(Duration::from_secs(5)).unwrap();
            child.wait().unwrap();
            (heard - began).as_secs_f64() * 1e3
        }).collect();
        took.sort_by(f64::total_cmp);
        println!(
            "from the start of a hook to its row ({name}): median {:.1} ms, 95 of 100 under {:.1} ms",
            took[30], took[56]
        );
    }
    std::fs::remove_dir_all(folder).unwrap();
}

/// As the page would be told it, about.
fn written(page: &Page) -> String {
    let lines: Vec<Value> = page.lines.iter().map(|line| match &line.body {
        Body::Person { text, .. } => json!({ "kind": "person", "text": text }),
        Body::Words { text, .. } => json!({ "kind": "agent", "text": text }),
        Body::Call(call) => json!({ "kind": "call", "title": call.title, "input": call.input, "output": format!("{:?}", call.output.is_some()), "text": match &call.output {
            Some(turn_engine::CallOutput::Whole { output }) => output.text().to_string(), _ => String::new() } }),
        _ => Value::Null,
    }).collect();
    json!(lines).to_string()
}
