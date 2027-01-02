//! Stands in for Claude Code on Windows, where no script can: it reads its settings, reports by its hooks, draws
//! an input line that is made up, and takes what is typed there. It calls nobody.
//!
//! It is the program of its own hooks as well, and the one that holds the terminals of a closed Atlas, as the
//! server beside the app is in both: on the
//! other systems, where a script stands in for the agent, it is nothing else. A test
//! reads in the home what it was started with (`seen.json`) and what it did (`did`). A word of a message has
//! it do something: `ASK` asks for a command, `WORK` goes on until it is stopped, `LEAVE n` leaves with `n`,
//! `DEAF` reads nothing more and leaves once the file `leaves` is there.

fn main() {
    #[cfg(unix)]
    if let Some(code) = held_terminals::run(std::env::args_os().skip(1)) {
        std::process::exit(code);
    }
    let given = std::env::args_os().skip(1);
    if let Some(code) = hook_relay::run(given) {
        std::process::exit(code);
    }
    #[cfg(windows)]
    agent::runs();
}

#[cfg(windows)]
#[expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a stand-in of the tests, whose failure is to be seen"
)]
mod agent {
    use std::fs::{self, OpenOptions};
    use std::io::{Read as _, Write as _};
    use std::path::PathBuf;
    use std::process::{Command, Stdio};

    use serde_json::{Map, Value, json};
    use windows_sys::Win32::System::Console::{
        ENABLE_VIRTUAL_TERMINAL_INPUT, ENABLE_VIRTUAL_TERMINAL_PROCESSING, GetConsoleMode,
        GetStdHandle, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE, SetConsoleCP, SetConsoleMode,
        SetConsoleOutputCP,
    };

    const UTF_8: u32 = 65001;

    struct Agent {
        home: PathBuf,
        hooks: Value,
        line: String,
        works: bool,
        questions: usize,
    }

    pub(super) fn runs() {
        let arguments: Vec<String> = std::env::args().skip(1).collect();
        let home = PathBuf::from(std::env::var_os("USERPROFILE").unwrap());
        let is_a_run = |name: &str| arguments.iter().any(|one| one == name);
        if is_a_run("--resume") && home.join("refuses").exists() {
            std::process::exit(1);
        }
        takes_keys_as_they_come();
        let settings = arguments
            .iter()
            .find_map(|one| one.strip_prefix("--settings="));
        let settings = settings.map(|file| fs::read_to_string(file).unwrap());
        let settings: Value =
            settings.map_or(Value::Null, |text| serde_json::from_str(&text).unwrap());
        let mut agent = Agent {
            hooks: settings["hooks"].clone(),
            home,
            line: String::new(),
            works: false,
            questions: 0,
        };
        let seen = json!({
            "args": arguments,
            "settings": settings,
            "folder": std::env::current_dir().unwrap(),
            "term": std::env::var("TERM").ok(),
            "account": std::env::var("CLAUDE_CONFIG_DIR").ok(),
        });
        let seen = seen.to_string();
        fs::write(agent.home.join("seeing"), seen).unwrap();
        fs::rename(agent.home.join("seeing"), agent.home.join("seen.json")).unwrap();
        print!("\x1b[?2004h");
        agent.hook("SessionStart", &json!({ "source": "startup" }));
        let mark = arguments.iter().position(|one| one == "--");
        if let Some(message) = mark.and_then(|at| arguments.get(at + 1)) {
            agent.enters(message);
        }
        agent.draws();
        agent.reads_until_it_leaves();
    }

    /// No line is edited, nothing is written back, and a key is told by the letters a terminal sends.
    #[expect(unsafe_code, reason = "the standard library sets no console up")]
    fn takes_keys_as_they_come() {
        // SAFETY: plain values and a live out pointer; a console that is not there answers an error.
        unsafe {
            SetConsoleCP(UTF_8);
            SetConsoleOutputCP(UTF_8);
            SetConsoleMode(
                GetStdHandle(STD_INPUT_HANDLE),
                ENABLE_VIRTUAL_TERMINAL_INPUT,
            );
            let output = GetStdHandle(STD_OUTPUT_HANDLE);
            let mut mode = 0;
            GetConsoleMode(output, &raw mut mode);
            SetConsoleMode(output, mode | ENABLE_VIRTUAL_TERMINAL_PROCESSING);
        }
    }

    impl Agent {
        fn did(&self, what: &str) {
            let file = self.home.join("did");
            let mut did = OpenOptions::new()
                .append(true)
                .create(true)
                .open(file)
                .unwrap();
            writeln!(did, "{}", json!(what)).unwrap();
        }

        /// Runs the hook as Claude Code does: the program with its arguments, and no shell.
        fn hook(&self, name: &str, fields: &Value) -> String {
            let hook = &self.hooks[name][0]["hooks"][0];
            let Some(program) = hook["command"].as_str() else {
                return String::new();
            };
            let mut report = Map::from_iter([("hook_event_name".to_owned(), json!(name))]);
            report.extend(fields.as_object().cloned().unwrap());
            let arguments = hook["args"].as_array().unwrap().iter();
            let mut hook = Command::new(program)
                .args(arguments.map(|one| one.as_str().unwrap()))
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .spawn()
                .unwrap();
            let report = Value::Object(report).to_string();
            let mut input = hook.stdin.take().unwrap();
            input.write_all(report.as_bytes()).unwrap();
            drop(input);
            let ended = hook.wait_with_output().unwrap();
            String::from_utf8(ended.stdout).unwrap()
        }

        fn enters(&mut self, text: &str) {
            self.did(&format!("entered {text}"));
            self.hook("UserPromptSubmit", &json!({ "prompt": text }));
            if let Some(code) = text.strip_prefix("LEAVE ") {
                std::process::exit(code.trim().parse().unwrap());
            }
            if text == "DEAF" {
                self.did("deaf");
                while !self.home.join("leaves").exists() {
                    std::thread::sleep(std::time::Duration::from_millis(1));
                }
                std::process::exit(0);
            }
            if text.contains("ASK") {
                let asked = json!({ "tool_name": "Bash", "tool_input": { "command": "one" } });
                let answer = self.hook("PermissionRequest", &asked);
                self.questions += 1;
                let file = self.home.join(format!("answer-{}", self.questions));
                fs::write(file, answer).unwrap();
            }
            if text.contains("WORK") {
                self.works = true;
                return;
            }
            self.rests();
        }

        fn rests(&mut self) {
            self.works = false;
            let rested = json!({ "last_assistant_message": "", "background_tasks": [] });
            self.hook("Stop", &rested);
        }

        fn draws(&self) {
            let rule = "─".repeat(80);
            let shown = if self.line.is_empty() {
                "\x1b[7mT\x1b[27m\x1b[2mry something\x1b[22m".to_owned()
            } else {
                format!("{}\x1b[7m \x1b[27m", self.line)
            };
            let mut output = std::io::stdout().lock();
            let screen = format!(
                "\x1b[2J\x1b[H{rule}\r\n❯\u{a0}{shown}\r\n{rule}\r\n  \x1b[2m? for shortcuts\x1b[22m\r\n"
            );
            output.write_all(screen.as_bytes()).unwrap();
            output.flush().unwrap();
        }

        fn reads_until_it_leaves(&mut self) {
            let mut input = std::io::stdin().lock();
            let mut held = String::new();
            let mut room = [0; 4096];
            loop {
                let read = input.read(&mut room).unwrap_or(0);
                if read == 0 {
                    return;
                }
                held.push_str(&String::from_utf8_lossy(&room[..read]));
                while let Some(after) = self.takes(&held) {
                    held = after;
                }
                self.draws();
            }
        }

        /// What is left of `held` behind the first key or paste of it. `None` until that is whole.
        fn takes(&mut self, held: &str) -> Option<String> {
            if let Some(pasted) = held.strip_prefix("\x1b[200~") {
                let (text, rest) = pasted.split_once("\x1b[201~")?;
                self.did(&format!("pasted {}", text.replace('\r', "\n")));
                self.line.push_str(&text.replace(['\r', '\n'], " "));
                return Some(rest.to_owned());
            }
            if "\x1b[200~".starts_with(held) && held.len() > 1 {
                return None;
            }
            let mut letters = held.chars();
            match letters.next()? {
                '\x1b' => {
                    self.did("escape");
                    if self.works {
                        self.works = false;
                        self.hook("Interrupt", &json!({}));
                    }
                }
                '\r' => {
                    let text = std::mem::take(&mut self.line);
                    if !text.is_empty() {
                        self.enters(&text);
                    }
                }
                '\x03' => std::process::exit(130),
                letter => self.line.push(letter),
            }
            Some(letters.as_str().to_owned())
        }
    }
}
