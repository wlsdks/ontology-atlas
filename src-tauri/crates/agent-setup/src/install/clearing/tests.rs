use super::*;
use crate::isolation::NotRemoved;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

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
}

impl App {
    fn users(&self) -> Users<'_> {
        Users {
            chats: &self.chats,
            setups: &self.setups,
        }
    }

    fn clear<T>(&self, clear: impl FnOnce() -> Result<T, Why>) -> Result<(T, bool), NotCleared> {
        once_nothing_runs(self.users(), "claude-acp", clear)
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

/// Whichever agent is being installed may be adding the Node.js a removal would take.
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
