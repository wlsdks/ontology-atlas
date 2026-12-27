use super::*;
use crate::install::adapter::CacheCheck;
use crate::isolation::NotRemoved;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// So a test whose answer never comes fails instead of waiting on.
const SOON: Duration = Duration::from_secs(10);

#[derive(Default)]
enum StandInChats {
    #[default]
    None,
    BusyIn(PathBuf),
    Idle(Idle),
}

#[derive(Default)]
struct Idle {
    ended: AtomicBool,
    cannot_end: Option<&'static str>,
}

struct HeldStandIn<'a>(Option<&'a Idle>);

impl HeldChats for HeldStandIn<'_> {
    fn has_idle_chats(&self) -> bool {
        self.0.is_some()
    }

    fn end_idle_chats(&mut self) -> Result<(), String> {
        let Some(idle) = self.0 else { return Ok(()) };
        idle.ended.store(true, Ordering::SeqCst);
        idle.cannot_end.map_or(Ok(()), |why| Err(why.to_string()))
    }
}

impl Chats for StandInChats {
    fn hold_for_removal<'a>(
        &'a self,
        _runtime_id: &str,
    ) -> Result<Box<dyn HeldChats + 'a>, BusyChat> {
        match self {
            Self::None => Ok(Box::new(HeldStandIn(None))),
            Self::BusyIn(folder) => Err(BusyChat {
                folder: folder.clone(),
            }),
            Self::Idle(idle) => Ok(Box::new(HeldStandIn(Some(idle)))),
        }
    }
}

#[derive(Default)]
struct App {
    chats: StandInChats,
    setups: SetupJobs,
    fetches: AdapterFetches,
}

impl App {
    fn users(&self) -> Users<'_> {
        Users {
            chats: &self.chats,
            setups: &self.setups,
            fetches: &self.fetches,
        }
    }

    fn clear<T>(&self, clear: impl FnOnce() -> Result<T, Why>) -> Result<(T, bool), NotCleared> {
        once_nothing_runs(self.users(), "claude-acp", Path::new("/no/such"), clear)
    }

    fn refusal(&self) -> serde_json::Value {
        let refused = self.clear(|| -> Result<(), Why> { panic!("something was deleted") });
        serde_json::to_value(refused.unwrap_err()).unwrap()
    }
}

/// A chat that works keeps everything where it is, and the page can name its folder. Two folders
/// are often both called `web`, so one name would not say which.
#[test]
fn a_working_chat_refuses_before_the_first_deletion() {
    let two_names = Path::new("shop").join("web");
    for (folder, shown) in [
        ("/work/shop/web", two_names.as_path()),
        ("/shop", Path::new("shop")),
        ("/", Path::new("/")),
    ] {
        let app = App {
            chats: StandInChats::BusyIn(PathBuf::from(folder)),
            ..App::default()
        };
        assert_eq!(
            app.refusal(),
            serde_json::json!({ "code": "busy", "folder": shown, "chatsEnded": false })
        );
    }
    assert_eq!(App::default().clear(|| Ok(())), Ok(((), false)));
}

/// An idle chat would go on with a program that is no longer there. The page says that chats ended,
/// after a removal that failed too.
#[test]
fn idle_chats_end_before_the_first_deletion_and_the_page_is_told() {
    let ending = |cannot_end| App {
        chats: StandInChats::Idle(Idle {
            cannot_end,
            ..Idle::default()
        }),
        ..App::default()
    };
    let app = ending(None);
    let StandInChats::Idle(idle) = &app.chats else {
        unreachable!("made idle above")
    };
    let deleted_after_the_end = app.clear(|| Ok(idle.ended.load(Ordering::SeqCst)));
    assert_eq!(deleted_after_the_end, Ok((true, true)));

    assert_eq!(
        ending(Some("still there")).refusal(),
        serde_json::json!({
            "code": "chatStillRunning", "detail": "still there", "chatsEnded": true
        })
    );
}

/// Whichever agent is being set up may be adding the Node.js a removal would take, and a connector
/// being fetched runs on it.
#[test]
fn an_install_of_any_agent_refuses_and_is_named() {
    let app = App::default();
    app.setups
        .run_or_join("codex-acp", |_| {
            assert_eq!(
                app.refusal(),
                serde_json::json!({
                    "code": "installing", "runtimeId": "codex-acp", "chatsEnded": false
                })
            );
            Ok(())
        })
        .unwrap();

    let (fetched, wait) = std::sync::mpsc::channel::<()>();
    std::thread::scope(|scope| {
        scope.spawn(|| {
            app.fetches.ensure(
                "claude-acp",
                || CacheCheck::Fetch,
                move || {
                    wait.recv().ok();
                    Ok(())
                },
            )
        });
        while !app.fetches.is_fetching("claude-acp") {
            std::thread::yield_now();
        }
        let answer = app.clear(|| Ok(()));
        fetched.send(()).unwrap();
        let runtime_id = "claude-acp".to_string();
        assert_eq!(answer.unwrap_err().why, Why::Installing { runtime_id });
    });
    assert!(app.clear(|| Ok(())).is_ok());
}

/// The keychain may wait two minutes for a password. An Install pressed meanwhile would add what the
/// removal then deletes, so it starts once that is over.
#[test]
fn an_install_waits_until_the_removal_is_over() {
    let app = App::default();
    let over = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let (install, _) = app
            .clear(|| {
                let install = scope.spawn(|| {
                    // Told outside the run, which answers a panic of its own as a failed install.
                    let ran_after = std::cell::Cell::new(None);
                    let ran = app.setups.run_or_join("claude-acp", |_| {
                        ran_after.set(Some(over.load(Ordering::SeqCst)));
                        Ok(())
                    });
                    ran.map(|()| ran_after.get())
                });
                std::thread::sleep(Duration::from_millis(200));
                over.store(true, Ordering::SeqCst);
                Ok(install)
            })
            .unwrap();
        assert_eq!(
            install.join().unwrap(),
            Ok(Some(true)),
            "installed during a removal"
        );
    });
}

/// A chat opened during a removal would find the Node.js that is being deleted. It looks for its
/// programs once the removal is over; a quit does not wait for either.
#[test]
fn a_chat_looks_for_its_programs_once_the_removal_is_over() {
    let app = App::default();
    let (found, finds) = std::sync::mpsc::channel();
    let look = |runtime_id: &'static str| found.send(app.fetches.prepare(runtime_id).is_some());
    let waits = || finds.recv_timeout(Duration::from_millis(200)).is_err();
    std::thread::scope(|scope| {
        app.clear(|| {
            look("codex-acp").unwrap();
            assert_eq!(
                finds.recv_timeout(SOON),
                Ok(true),
                "another agent's chat waits"
            );
            scope.spawn(|| look("claude-acp"));
            assert!(waits(), "looked for programs during a removal");
            Ok(())
        })
        .unwrap();
        assert_eq!(finds.recv_timeout(SOON), Ok(true));
        app.clear(|| {
            scope.spawn(|| look("claude-acp"));
            assert!(waits());
            app.fetches.terminate_all();
            assert_eq!(
                finds.recv_timeout(SOON),
                Ok(false),
                "a quit waits for a removal"
            );
            Ok(())
        })
        .unwrap();
    });
}

/// The other order: the chat has its programs and has not started the fetch yet.
#[test]
fn a_removal_waits_for_a_chat_that_has_found_its_programs() {
    let app = App::default();
    let (cleared, clears) = std::sync::mpsc::channel();
    let remove = || cleared.send(app.clear(|| Ok(())).map_err(|refused| refused.why));
    let waits = || clears.recv_timeout(Duration::from_millis(200)).is_err();
    let runtime_id = "claude-acp";
    std::thread::scope(|scope| {
        let looks = app.fetches.prepare(runtime_id).unwrap();
        scope.spawn(remove);
        assert!(waits(), "removed under a chat's fetch");
        drop(looks);
        assert_eq!(clears.recv_timeout(SOON), Ok(Ok(((), false))));

        let _looks = app.fetches.prepare(runtime_id).unwrap();
        scope.spawn(remove);
        assert!(waits());
        let (go, wait) = std::sync::mpsc::channel::<()>();
        scope.spawn(|| {
            let fetch = move || {
                wait.recv().ok();
                Ok(())
            };
            app.fetches.ensure(runtime_id, || CacheCheck::Fetch, fetch)
        });
        let runtime_id = runtime_id.to_string();
        assert_eq!(
            clears.recv_timeout(SOON),
            Ok(Err(Why::Installing { runtime_id }))
        );
        go.send(()).unwrap();
    });
}

/// What the deletion could not do reaches the page as a code it matches.
#[test]
fn a_failure_keeps_its_kind() {
    let app = App::default();
    let kept = |why| serde_json::to_value(app.clear(|| Err::<(), _>(why)).unwrap_err()).unwrap();
    let io = || std::io::Error::other("stuck");
    assert_eq!(kept(NotRemoved::SignIn(io()).into())["by"], "file");
    assert_eq!(
        kept(NotRemoved::Leftover(io()).into())["code"],
        "leftBehind"
    );
    #[cfg(target_os = "macos")]
    assert_eq!(kept(NotRemoved::KeychainRefused.into())["by"], "keychain");
}

/// The browser may finish a sign-in at any moment, which would bring back what is deleted.
#[cfg(unix)]
#[test]
fn a_waiting_sign_in_ends_before_the_first_deletion() {
    use crate::isolation::{SignInPress, SignInWay, sign_in_is_running};
    let base = crate::test_folder::TestFolder::new("clear-sign-in");
    let (cli, folder) = (base.join("claude"), base.join("claude-acp"));
    test_git_settings::write_stand_in(&cli, "exec /bin/sleep 30");
    std::fs::create_dir_all(&folder).unwrap();
    std::thread::scope(|scope| {
        let attempt = scope.spawn(|| {
            SignInPress::now(&folder)
                .begin(&cli, SignInWay::Plan, "/bin")?
                .wait()
        });
        while !sign_in_is_running(&folder) {
            assert!(!attempt.is_finished(), "the sign-in never waited");
            std::thread::yield_now();
        }
        let app = App::default();
        once_nothing_runs(app.users(), "claude-acp", &folder, || {
            assert!(!sign_in_is_running(&folder), "deleted under a sign-in");
            Ok(())
        })
        .unwrap();
        assert!(attempt.join().unwrap().is_err());
    });
}

/// Nothing brings the sign-in back while it is being deleted.
#[test]
fn the_sign_in_is_held_while_it_is_deleted() {
    let app = App::default();
    let deleted = AtomicBool::new(false);
    std::thread::scope(|scope| {
        app.clear(|| {
            scope.spawn(|| {
                let _login = isolation::hold_login("claude-acp");
                assert!(
                    deleted.load(Ordering::SeqCst),
                    "signed in during a deletion"
                );
            });
            std::thread::sleep(Duration::from_millis(200));
            deleted.store(true, Ordering::SeqCst);
            Ok(())
        })
        .unwrap();
    });
}

/// `claude` may write the login again while it is asked whether it is signed in. A question that
/// runs ends before the first deletion, and one that comes meanwhile is not put.
#[cfg(unix)]
#[test]
fn no_question_to_claude_runs_while_its_login_is_deleted() {
    use crate::isolation::ClaudeFolder;
    let base = crate::test_folder::TestFolder::new("clear-questions");
    let (cli, folder) = (
        base.join("claude"),
        base.join("app/agent-config/claude-acp"),
    );
    std::fs::create_dir_all(&folder).unwrap();
    for file in [".credentials.json", ".atlas-signed-in-here"] {
        std::fs::write(folder.join(file), "{}").unwrap();
    }
    let (asked, go, answered) = (base.join("asked"), base.join("go"), base.join("answered"));
    test_git_settings::write_stand_in(
        &cli,
        &format!(
            "echo >> {asked}\n{until_go}\n/usr/bin/touch {answered}",
            asked = asked.display(),
            until_go = test_git_settings::until_flagged(&go),
            answered = answered.display()
        ),
    );
    let signed_in = || {
        ClaudeFolder {
            cli: &cli,
            app_data_dir: &base.join("app"),
            path_env: "/bin",
        }
        .signed_in()
    };
    let app = App::default();
    std::thread::scope(|scope| {
        let running = scope.spawn(signed_in);
        while !asked.exists() {
            assert!(!running.is_finished(), "`claude` was never asked");
            std::thread::yield_now();
        }
        scope.spawn(|| std::fs::write(&go, "").unwrap());
        once_nothing_runs(app.users(), "claude-acp", &folder, || {
            assert!(answered.exists(), "deleted under a question");
            assert_eq!(signed_in(), None);
            Ok(())
        })
        .unwrap();
        assert_eq!(running.join().unwrap(), Some(true));
    });
    let times = std::fs::read_to_string(&asked).unwrap().lines().count();
    assert_eq!(times, 1, "asked while the login was deleted");
    assert_eq!(signed_in(), Some(true));
}
