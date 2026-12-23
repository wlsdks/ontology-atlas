use super::*;
use crate::acp::install::adapter::CacheCheck;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Default)]
struct App {
    sessions: AcpSessions,
    setups: SetupJobs,
    fetches: AdapterFetches,
}

impl App {
    fn users(&self) -> Users<'_> {
        Users {
            sessions: &self.sessions,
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
    let app = App::default();
    for (folder, shown) in [
        ("/work/shop/web", "shop/web"),
        ("/shop", "shop"),
        ("/", "/"),
    ] {
        let start = app
            .sessions
            .begin_start("claude-acp", PathBuf::from(folder));
        assert_eq!(
            app.refusal(),
            serde_json::json!({ "code": "busy", "folder": shown, "chatsEnded": false })
        );
        drop(start);
    }
    assert_eq!(app.clear(|| Ok(())), Ok(((), false)));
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
        app.clear(|| {
            scope.spawn(|| {
                app.setups.run_or_join("claude-acp", |_| {
                    assert!(over.load(Ordering::SeqCst), "installed during a removal");
                    Ok(())
                })
            });
            std::thread::sleep(std::time::Duration::from_millis(200));
            over.store(true, Ordering::SeqCst);
            Ok(())
        })
        .unwrap();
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
    use crate::acp::isolation::{TEST_ATTEMPTS, sign_in_is_running, sign_in_isolated};
    let _one = TEST_ATTEMPTS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let base = crate::test_folder::TestFolder::new("clear-sign-in");
    let (cli, folder) = (base.join("claude"), base.join("claude-acp"));
    crate::test_program::write_stand_in(&cli, "exec /bin/sleep 30");
    std::fs::create_dir_all(&folder).unwrap();
    std::thread::scope(|scope| {
        let attempt = scope.spawn(|| sign_in_isolated(&cli, &folder, "/bin"));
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

/// Nothing brings the sign-in back while it is being deleted: not a press, and not the copy a
/// conversation start makes.
#[test]
fn the_sign_in_is_held_while_it_is_deleted() {
    let app = App::default();
    let deleted = AtomicBool::new(false);
    std::thread::scope(|scope| {
        app.clear(|| {
            scope.spawn(|| {
                let _login = isolation::hold_login("claude-acp");
                assert!(deleted.load(Ordering::SeqCst), "copied over a deletion");
            });
            std::thread::sleep(std::time::Duration::from_millis(200));
            deleted.store(true, Ordering::SeqCst);
            Ok(())
        })
        .unwrap();
    });
}
