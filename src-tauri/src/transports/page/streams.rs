use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use act_door::{Attachment, Defect, Failure, StreamAsk, Unwritten};
use serde::Deserialize;
use tauri::async_runtime::JoinHandle;
use tauri::ipc::{Channel, Invoke, InvokeBody, JavaScriptChannelId, Response};
use tauri::{AppHandle, Manager, Runtime};

/// The frame that tells a page its stream has ended, so it attaches anew or learns why it cannot.
const END: &str = r#"{"kind":"end"}"#;

/// How many streams one window may hold open. Each may hold a window of Q27 and one large body.
const OPEN_AT_MOST: usize = 32;

/// The attachments of every window. The app forgets those of a page that is gone.
#[derive(Default)]
pub(crate) struct PageStreams(Mutex<HashMap<Place, Carried>>);

/// An attachment of a window: the id of the channel its page made for it.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct Place {
    window: String,
    attachment: u32,
}

/// Dropped, nothing more is sent.
struct Carried {
    attachment: Arc<Attachment>,
    carrying: JoinHandle<()>,
}

impl Drop for Carried {
    fn drop(&mut self) {
        self.carrying.abort();
    }
}

impl PageStreams {
    pub(crate) fn forget_page(&self, window: &str) {
        self.open().retain(|place, _| place.window != window);
    }

    fn at(&self, place: &Place) -> Option<Arc<Attachment>> {
        let open = self.open();
        Some(Arc::clone(&open.get(place)?.attachment))
    }

    fn close(&self, place: &Place) {
        self.open().remove(place);
    }

    fn open(&self) -> MutexGuard<'_, HashMap<Place, Carried>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Where the page hears a stream: the channel it sent as it opened it.
#[derive(Deserialize)]
struct Heard {
    frames: JavaScriptChannelId,
}

/// An attachment that is gone is no failure: an acknowledgement answers `false`, and a part is empty.
pub(super) fn answer<R: Runtime>(invoke: &Invoke<R>, ask: StreamAsk) -> Result<Response, Failure> {
    let webview = invoke.message.webview_ref();
    let streams = webview.state::<PageStreams>();
    let place = |attachment| Place {
        window: webview.label().to_string(),
        attachment,
    };
    Ok(match ask {
        StreamAsk::Open(attachment) => {
            let frames = frames_of(invoke)?;
            let place = place(frames.id());
            let attachment = Arc::new(attachment);
            // Held until the attachment is in it: one that ends at once takes itself out.
            let mut open = streams.open();
            let of_window = open.keys().filter(|open| open.window == place.window);
            if of_window.count() >= OPEN_AT_MOST {
                return Err(Defect::TooManyStreams.into());
            }
            let carrying = tauri::async_runtime::spawn(carry(
                webview.app_handle().clone(),
                invoke.message.command().to_string(),
                place.clone(),
                Arc::clone(&attachment),
                frames,
            ));
            open.insert(
                place,
                Carried {
                    attachment,
                    carrying,
                },
            );
            told("null")
        }
        StreamAsk::Acknowledge {
            attachment,
            through,
        } => match streams.at(&place(attachment)) {
            Some(attachment) => {
                attachment.acknowledge(through);
                told("true")
            }
            None => told("false"),
        },
        StreamAsk::Part {
            attachment,
            at,
            from,
        } => {
            let attachment = streams.at(&place(attachment));
            let part = attachment.and_then(|attachment| attachment.part(at, from));
            Response::new(part.unwrap_or_default())
        }
        StreamAsk::Close { attachment } => {
            streams.close(&place(attachment));
            told("null")
        }
    })
}

fn told(json: &str) -> Response {
    Response::new(json.to_string())
}

fn frames_of<R: Runtime>(invoke: &Invoke<R>) -> Result<Channel<Response>, Failure> {
    let sent = match invoke.message.payload() {
        InvokeBody::Json(sent) => sent,
        InvokeBody::Raw(_) => &serde_json::Value::Null,
    };
    let heard = Heard::deserialize(sent).map_err(Failure::InvalidInput)?;
    Ok(heard.frames.channel_on(invoke.message.webview()))
}

async fn carry<R: Runtime>(
    app: AppHandle<R>,
    stream: String,
    place: Place,
    attachment: Arc<Attachment>,
    frames: Channel<Response>,
) {
    let is_heard = loop {
        match attachment.next().await {
            Ok(Some(frame)) => {
                if frames.send(Response::new(frame)).is_err() {
                    break false;
                }
                continue;
            }
            Ok(None) => {}
            // The error may quote what the stream tells.
            Err(Unwritten::Unwritable(_)) => {
                log::error!("the present of {stream} does not write as JSON");
            }
            Err(Unwritten::Panicked) => log::error!("the present of {stream} panicked"),
        }
        break true;
    };
    // The place is free before the page hears the end: it may ask at once. This aborts the task it
    // runs in, which takes hold only at an await, and none follows.
    app.state::<PageStreams>().close(&place);
    if is_heard {
        // A window that is gone hears no end.
        let _ = frames.send(told(END));
    }
}
