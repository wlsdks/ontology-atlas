#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::oneshot;

const MAX_REQUESTS: usize = 32;
const PREPARE_LIFETIME: Duration = Duration::from_secs(30);

struct Entry {
    owner: String,
    prepared: Instant,
    sender: Option<oneshot::Sender<()>>,
    receiver: Option<oneshot::Receiver<()>>,
}
#[derive(Default)]
struct Entries {
    next_id: u64,
    requests: HashMap<String, Entry>,
}
#[derive(Default)]
pub(crate) struct Registry(Mutex<Entries>);

pub(crate) struct Request {
    registry: Arc<Registry>,
    id: String,
    pub(super) receiver: oneshot::Receiver<()>,
}
impl Request {
    /// Returns once the person pressed Stop or the window went away.
    pub(crate) async fn stopped(&mut self) {
        let _ = (&mut self.receiver).await;
    }
}
impl Drop for Request {
    fn drop(&mut self) {
        self.registry.entries().requests.remove(&self.id);
    }
}
impl Registry {
    /// A holder that panicked leaves bookkeeping that is still valid, so a poisoned lock is taken over.
    fn entries(&self) -> MutexGuard<'_, Entries> {
        self.0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
    pub(crate) fn prepare(&self, owner: &str, now: Instant) -> Result<String, String> {
        let mut entries = self.entries();
        // O(MAX_REQUESTS), including abandoned prepared tickets; active requests keep their slot.
        entries.requests.retain(|_, entry| {
            entry.receiver.is_none() || now.duration_since(entry.prepared) < PREPARE_LIFETIME
        });
        if entries.requests.len() >= MAX_REQUESTS {
            return Err("request-failed: active_requests_limit=32".into());
        }
        entries.next_id = entries
            .next_id
            .checked_add(1)
            .ok_or("request-failed: request_identifier_exhausted")?;
        let id = entries.next_id.to_string();
        let (sender, receiver) = oneshot::channel();
        entries.requests.insert(
            id.clone(),
            Entry {
                owner: owner.into(),
                prepared: now,
                sender: Some(sender),
                receiver: Some(receiver),
            },
        );
        Ok(id)
    }
    pub(crate) fn claim(self: &Arc<Self>, owner: &str, id: &str) -> Result<Request, String> {
        let mut entries = self.entries();
        let entry = entries
            .requests
            .get_mut(id)
            .filter(|entry| entry.owner == owner)
            .ok_or("cancelled")?;
        if entry.receiver.is_some() && entry.prepared.elapsed() >= PREPARE_LIFETIME {
            entries.requests.remove(id);
            return Err("cancelled".into());
        }
        let receiver = entry
            .receiver
            .take()
            .ok_or("request-failed: duplicate_request")?;
        Ok(Request {
            registry: self.clone(),
            id: id.into(),
            receiver,
        })
    }
    pub(crate) fn cancel(&self, owner: &str, id: &str) -> bool {
        let mut entries = self.entries();
        let Some(entry) = entries
            .requests
            .get_mut(id)
            .filter(|entry| entry.owner == owner)
        else {
            return false;
        };
        let Some(sender) = entry.sender.take() else {
            return false;
        };
        let _ = sender.send(());
        if entry.receiver.is_some() {
            entries.requests.remove(id);
        }
        true
    }
    /// Whether a request holds this ticket now.
    #[cfg(test)]
    pub(crate) fn is_claimed(&self, owner: &str, id: &str) -> bool {
        self.entries()
            .requests
            .get(id)
            .is_some_and(|entry| entry.owner == owner && entry.receiver.is_none())
    }
    fn cancel_owner(&self, owner: Option<&str>) {
        let mut entries = self.entries();
        entries.requests.retain(|_, entry| {
            if owner.is_some_and(|owner| entry.owner != owner) {
                return true;
            }
            if let Some(sender) = entry.sender.take() {
                let _ = sender.send(());
            }
            entry.receiver.is_none()
        });
    }
}
pub(crate) fn registry() -> &'static Arc<Registry> {
    static REGISTRY: OnceLock<Arc<Registry>> = OnceLock::new();
    REGISTRY.get_or_init(|| Arc::new(Registry::default()))
}
/// The request the page prepared, held until dropped: once by the window that prepared it.
pub(crate) fn claim_request(
    window: &tauri::WebviewWindow,
    request_id: &str,
) -> Result<Request, String> {
    registry().claim(window.label(), request_id)
}
#[tauri::command]
pub fn llm_chat_prepare(window: tauri::WebviewWindow) -> Result<String, String> {
    registry().prepare(window.label(), Instant::now())
}
/// Stop: the ticket's request ends, and an agent turn holding the ticket halts before this
/// returns, so a Send right after it finds that turn stopping, not running.
pub(crate) fn cancel(owner: &str, id: &str) -> bool {
    let cancelled = registry().cancel(owner, id);
    super::agent_turn::command::stop_turn(owner, id) || cancelled
}
#[tauri::command]
pub fn llm_chat_cancel(window: tauri::WebviewWindow, request_id: String) -> bool {
    cancel(window.label(), &request_id)
}
pub(crate) fn cancel_owner(owner: Option<&str>) {
    registry().cancel_owner(owner);
}

#[cfg(test)]
mod tests;
