//! Two Atlases one after the other, in one test: the first leaves its terminals, the second takes them.

use serde_json::json;

use super::*;
use crate::terminals::goes_on::{CameBack, Resumes, TookBack};

const ASKS_LATER: &str = r#"#!/bin/bash
echo "at work $$"
trap 'echo ended > ended; exit 0' TERM HUP
for turn in $(seq 1 60); do
  [ -e say ] && { cat say; rm say; }
  read -r -t 1 typed && echo "got <$typed>"
done
"#;

impl Desk {
    fn leaves_all(&self, whose: &[&str]) -> Option<usize> {
        let whose = |id: &str| whose.contains(&id).then(|| json!({ "task": id }));
        self.terminals
            .leave_all(&relay(), self.folder.path(), whose)
    }

    /// The next Atlas.
    fn starts_again(&mut self, knows: bool) -> Vec<CameBack> {
        self.terminals = Terminals::default();
        let program = |belongs: &serde_json::Value| -> Option<Resumes> {
            belongs.get("task").filter(|_| knows)?;
            Some(Resumes {
                program: Some(&ClaudeCode),
                talk: self.talk.clone(),
                ..Resumes::default()
            })
        };
        let TookBack {
            came_back,
            lost,
            stays_held,
        } = self.terminals.take_back(self.folder.path(), program);
        assert!(stays_held.is_none(), "{stays_held:?}");
        assert_eq!(lost, usize::from(!knows));
        came_back
    }

    fn has(&self, file: &str) -> bool {
        self.work().join(file).exists()
    }
}

/// The first Atlas is gone in the app, and the system's first process collects the shell it started.
fn collects(desk: &Desk, id: &str) {
    let shell = desk.terminals.shell_of(id).unwrap().pid();
    let shell = rustix::process::Pid::from_raw(shell.cast_signed()).unwrap();
    thread::spawn(move || {
        rustix::process::waitpid(Some(shell), rustix::process::WaitOptions::empty()).unwrap();
    });
}

fn an_agent(script: &str) -> (Desk, String, Screen) {
    let desk = Desk::with("/bin/zsh");
    desk.program("claude", script);
    let id = desk.open(Program::Talk(&ClaudeCode, a_start()));
    let screen = desk.watch(&id);
    screen.wait_for("at work");
    (desk, id, screen)
}

#[test]
fn an_agent_goes_on_while_atlas_is_closed_and_is_the_same_one_after() {
    let (mut desk, id, _) = an_agent(ASKS_LATER);
    assert_eq!(desk.leaves_all(&[&id]), Some(0));
    assert!(desk.terminals.list().unwrap().is_empty());

    fs::write(desk.work().join("say"), "drawn meanwhile\n").unwrap();
    let is_read = || !desk.has("say");
    until("a line of its own", is_read, String::new);
    thread::sleep(Duration::from_millis(200));
    assert!(!desk.has("ended"));

    let came_back = desk.starts_again(true);
    let [came] = came_back.as_slice() else {
        panic!("{came_back:?}");
    };
    assert_eq!(
        (&came.terminal, &came.belongs),
        (&id, &json!({ "task": id }))
    );
    assert_eq!(came.agent, Some(Agent::Running));
    assert!(!came.drew.is_empty());

    let screen = desk.watch(&id);
    let text = screen.wait_for("drawn meanwhile");
    assert_eq!(text.matches("at work").count(), 1, "{text}");
    desk.run(&id, "typed after");
    screen.wait_for("got <typed after>");

    collects(&desk, &id);
    assert_eq!(desk.terminals.end(&id).unwrap(), Some(0));
    until("its end", || desk.has("ended"), || screen.text());
    screen.wait_for_the_end();
}

#[test]
fn what_nobody_names_ends_as_atlas_leaves() {
    let (desk, id, _) = an_agent(ASKS_LATER);
    let (shell, screen) = desk.shell();
    desk.run(&shell, "echo pid=$$");
    let shell = told_pid(&screen, "pid");
    assert_eq!(desk.leaves_all(&[]), Some(0));
    assert!(desk.has("ended") && !runs(shell), "{id}");
}

#[test]
fn an_agent_that_left_is_not_kept_for_its_shell() {
    let (desk, id, screen) = an_agent("#!/bin/bash\necho at work\n");
    until(
        "a shell",
        || matches!(desk.listed(&id).agent, Some(Agent::Left(_))),
        || screen.text(),
    );
    assert_eq!(desk.leaves_all(&[&id]), Some(0));
    assert!(take_nothing(&desk));
}

fn take_nothing(desk: &Desk) -> bool {
    held_terminals::take(desk.folder.path()).next().is_none()
}

#[test]
fn one_that_the_next_atlas_does_not_know_ends() {
    let (mut desk, id, _) = an_agent(ASKS_LATER);
    assert_eq!(desk.leaves_all(&[&id]), Some(0));
    assert!(!desk.has("ended"));
    assert!(desk.starts_again(false).is_empty());
    until("its end", || desk.has("ended"), String::new);
    assert!(desk.terminals.list().unwrap().is_empty());
}

#[test]
fn where_nobody_holds_them_they_end_with_atlas() {
    let (desk, id, _) = an_agent(ASKS_LATER);
    let whose = |_: &str| Some(json!(1));
    let nobody = Path::new("/usr/bin/false");
    assert_eq!(
        desk.terminals.leave_all(nobody, desk.folder.path(), whose),
        Some(0)
    );
    assert!(desk.has("ended"), "{id}");
}

#[test]
fn an_agent_that_leaves_meanwhile_is_told_so() {
    let (mut desk, id, _) =
        an_agent("#!/bin/bash\necho at work\nwhile [ ! -e go ]; do sleep 0.02; done\nexit 3\n");
    assert_eq!(desk.leaves_all(&[&id]), Some(0));
    fs::write(desk.work().join("go"), "").unwrap();
    thread::sleep(Duration::from_millis(500));
    let came_back = desk.starts_again(true);
    assert_eq!(came_back.len(), 1);
    assert_eq!(came_back[0].agent, Some(Agent::Left(3)));
    desk.run(&id, "echo from the sh''ell");
    desk.watch(&id).wait_for("from the shell");
}

#[test]
fn a_question_of_before_is_answered_in_the_terminal_and_a_later_one_is_heard() {
    let questions = Arc::new(Questions::default());
    let mut desk = Desk::with("/bin/zsh");
    desk.draws_as("claude");
    desk.talk = Some(questions.told());
    let menu = ASKS_FOR_LEAVE.replace("$command?", "$command?\\r\\n \u{276f} 1. Yes");
    desk.program("claude", &menu);
    let id = desk.open(Program::Talk(&ClaudeCode, a_start()));
    let screen = desk.watch(&id);
    let (_, hook) = hook_of(&questions, &screen);

    assert_eq!(desk.leaves_all(&[&id]), Some(0));
    until("no hook", || !runs(hook), || screen.text());
    questions.0.lock().unwrap().clear();

    let came_back = desk.starts_again(true);
    let [came] = came_back.as_slice() else {
        panic!("{came_back:?}");
    };
    let drawn = came.asks.as_ref().unwrap().join("\n");
    assert!(drawn.contains("leave for one?"), "{drawn}");
    let screen = desk.watch(&id);
    screen.wait_for("leave for one?");
    assert!(questions.all().is_empty());
    desk.terminals.write(&id, "1\r").unwrap();
    screen.wait_for("one: typed");
    until(
        "a later question",
        || questions.all().len() == 1,
        || screen.text(),
    );
    let ask = questions.all().remove(0);
    assert_eq!(ask.terminal, id);
    assert_eq!(desk.terminals.answer(allow(&ask.id)), Arrived::Sent);
    screen.wait_for("two: hook allow");
}
