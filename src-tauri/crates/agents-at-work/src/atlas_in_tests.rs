//! The app as Running needs it, with conversations a test writes down.

use std::path::PathBuf;
use std::sync::{Arc, LazyLock, Mutex};

use act_door::PageMint;
#[cfg(not(windows))]
use act_door::Turns;
use machine_calls::process_key::ProcessKey;
use tauri::Manager;
use tauri::test::MockRuntime;

use crate::running::{AtlasAgents, HostedAgent, NeedsOfRunning};

pub static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("no test of this crate installs the app's handler"));

#[derive(Clone, Default)]
pub struct Conversations(Arc<Mutex<Vec<HostedAgent>>>);

impl Conversations {
    pub fn begin(&self, agent: HostedAgent) {
        self.0
            .lock()
            .expect("no test failed holding them")
            .push(agent);
    }

    /// Claude Code as process `pid`, at work in `folder`.
    pub fn begin_claude(&self, pid: u32, folder: PathBuf) {
        self.begin(HostedAgent {
            key: ProcessKey::fixture(pid),
            runtime_id: "claude-acp".into(),
            folder,
        });
    }
}

impl AtlasAgents for Conversations {
    fn hosted_agents(&self) -> Vec<HostedAgent> {
        self.0.lock().expect("no test failed holding them").clone()
    }

    fn ended_lately(&self) -> Vec<ProcessKey> {
        vec![]
    }

    fn open_task_folders(&self) -> Vec<(PathBuf, String)> {
        vec![]
    }
}

pub fn app_with(conversations: &Conversations) -> tauri::App<MockRuntime> {
    let app = tauri::test::mock_app();
    app.manage(NeedsOfRunning {
        agents: Arc::new(conversations.clone()),
        #[cfg(not(windows))]
        turns_of_an_offer: Turns::shared_with_nobody(),
    });
    app
}

/// One with no conversation.
pub fn app() -> tauri::App<MockRuntime> {
    app_with(&Conversations::default())
}
