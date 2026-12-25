use super::*;

/// Only the measured code 1 means signed out; any other failure says nothing about the sign-in.
#[test]
fn only_the_measured_code_means_signed_out() {
    assert_eq!(answer_in(Some(0)), Some(true));
    assert_eq!(answer_in(Some(SIGNED_OUT_EXIT)), Some(false));
    for code in [Some(2), Some(3), Some(126), Some(127), Some(255), None] {
        assert_eq!(answer_in(code), None, "{code:?}");
    }
}

#[cfg(unix)]
mod with_a_stand_in {
    use super::*;
    use crate::test_folder::TestFolder;
    use crate::test_program::{until_flagged, write_stand_in};

    /// A `claude` that notes its start, waits for the test, then notes its end: a slow answer without
    /// a clock.
    struct Slow {
        base: TestFolder,
        cli: PathBuf,
    }

    impl Slow {
        fn new(exit: i32) -> Self {
            let base = TestFolder::new("sign-in-question");
            let cli = base.join("claude");
            let at = |name: &str| base.join(name).display().to_string();
            write_stand_in(
                &cli,
                &format!(
                    "echo $$ >> {}\n{}\necho >> {}\nexit {exit}",
                    at("started"),
                    until_flagged(&base.join("go")),
                    at("ended")
                ),
            );
            Self { base, cli }
        }

        fn ask(&self, wait: Duration) -> Option<bool> {
            let cli = self.cli.clone();
            ask(
                About::Folder(self.base.to_path_buf()),
                move || Command::new(&cli),
                (),
                wait,
            )
        }

        fn lines(&self, name: &str) -> usize {
            std::fs::read_to_string(self.base.join(name)).map_or(0, |text| text.lines().count())
        }

        fn wait_for(&self, name: &str) {
            while self.lines(name) == 0 {
                std::thread::yield_now();
            }
        }

        fn go(&self) {
            std::fs::write(self.base.join("go"), "").unwrap();
        }
    }

    /// Nothing else ends the program, so no way out of a test leaves before it ended.
    impl Drop for Slow {
        fn drop(&mut self) {
            let _ = std::fs::write(self.base.join("go"), "");
            drop(hold_questions(&self.base, LONG));
        }
    }

    const BRIEFLY: Duration = Duration::from_millis(50);
    const LONG: Duration = Duration::from_secs(60);

    /// The caller goes on, the program does not end, a second look does not start another one, and the
    /// answer that comes at last is told to whoever asks then.
    #[test]
    fn a_slow_answer_is_waited_for_no_longer_and_never_ended() {
        let claude = Slow::new(0);
        assert_eq!(claude.ask(BRIEFLY), None);
        claude.wait_for("started");
        for _ in 0..3 {
            assert_eq!(claude.ask(BRIEFLY), None);
        }
        assert_eq!(claude.lines("ended"), 0);
        std::thread::scope(|scope| {
            let next = scope.spawn(|| claude.ask(LONG));
            claude.go();
            assert_eq!(next.join().unwrap(), Some(true));
        });
        assert_eq!((claude.lines("started"), claude.lines("ended")), (1, 1));
    }

    /// Reaped by the thread that waits for it: a program nobody waited for would stay as a zombie,
    /// which still answers `kill -0`.
    #[test]
    fn a_question_nobody_waits_for_is_reaped() {
        let claude = Slow::new(7);
        assert_eq!(claude.ask(BRIEFLY), None);
        claude.wait_for("started");
        let pid = std::fs::read_to_string(claude.base.join("started")).unwrap();
        claude.go();
        drop(hold_questions(&claude.base, LONG).expect("the question ends"));
        let there = Command::new("/bin/kill")
            .args(["-0", pid.trim()])
            .stderr(Stdio::null())
            .status()
            .unwrap();
        assert!(!there.success(), "the program was never reaped");
    }

    /// A quit of Atlas, or a Ctrl-C in the terminal it was started from, reaches its process group and
    /// its pipes. The program is in neither.
    #[test]
    fn a_question_is_out_of_reach_of_the_apps_end() {
        let claude = Slow::new(0);
        assert_eq!(claude.ask(BRIEFLY), None);
        claude.wait_for("started");
        let pid = std::fs::read_to_string(claude.base.join("started")).unwrap();
        let group = Command::new("/bin/ps")
            .args(["-o", "pgid=", "-p", pid.trim()])
            .output()
            .unwrap();
        let group = String::from_utf8_lossy(&group.stdout).trim().to_owned();
        claude.go();
        assert_eq!(group, pid.trim(), "it shares the app's process group");
    }

    /// "Signed out" sends a person to the browser, so one failure under load must not say it.
    #[test]
    fn signed_out_is_asked_twice() {
        let base = TestFolder::new("sign-in-twice");
        let cli = base.join("claude");
        let ask_it = |cli: PathBuf| {
            ask(
                About::Folder(base.to_path_buf()),
                move || Command::new(&cli),
                (),
                LONG,
            )
        };
        let times = base.join("times");
        write_stand_in(&cli, &format!("echo >> {}; exit 1", times.display()));
        assert_eq!(ask_it(cli.clone()), Some(false));
        assert_eq!(std::fs::read_to_string(&times).unwrap().lines().count(), 2);
        let seen = base.join("seen");
        write_stand_in(
            &cli,
            &format!(
                "[ -e {0} ] && exit 0; /usr/bin/touch {0}; exit 1",
                seen.display()
            ),
        );
        assert_eq!(ask_it(cli), None, "one of two answers was believed");
    }

    /// A deletion waits for the question, and gives up rather than end it; until it is done nobody
    /// asks.
    #[test]
    fn a_deletion_waits_for_the_question_and_never_ends_it() {
        let claude = Slow::new(0);
        assert_eq!(claude.ask(BRIEFLY), None);
        claude.wait_for("started");
        assert_eq!(
            hold_questions(&claude.base, BRIEFLY).err(),
            Some(StillAsked)
        );
        assert_eq!(claude.lines("ended"), 0);
        claude.go();
        let held = hold_questions(&claude.base, LONG).expect("the question ends");
        assert_eq!(claude.ask(LONG), None);
        assert_eq!(claude.lines("started"), 1, "asked during a deletion");
        drop(held);
        assert_eq!(claude.ask(LONG), Some(true));
    }
}
