use std::collections::HashSet;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::Instant;

use act_door::{
    AnswerJson, Catalogue, CatalogueBuilder, CatalogueFault, Dispatched, Door, Failure, OnStep,
    PageMint, PendingFetch, Step,
};
use atlas_contract::FailureClass;
use serde::Deserialize;
use serde_json::Value;
use tauri::ipc::{Channel, Invoke, InvokeBody, JavaScriptChannelId, Response};
use tauri::{AppHandle, Manager, Runtime};

#[cfg(test)]
pub(crate) mod tests;

/// The log target of this module. A development build logs how long each fetch took under it.
pub(crate) const LOG_TARGET: &str = module_path!();

/// Adds every operation the app answers, each bound to what it reads of the app.
pub(crate) type Register<R> = fn(&AppHandle<R>, &mut CatalogueBuilder);

/// The app's invoke handler: the catalogue of what `register` adds answers the names it holds, and
/// `command_list` answers every other name as if nothing stood before it.
pub(crate) fn handler<R: Runtime>(
    register: Register<R>,
    command_list: impl Fn(Invoke<R>) -> bool + Send + Sync + 'static,
) -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    let mint = PageMint::take().expect("the app installs one invoke handler");
    PageTransport::new(Arc::new(mint), register).before(command_list)
}

pub(crate) fn catalogue_of<R: Runtime>(
    app: &AppHandle<R>,
    register: Register<R>,
) -> Result<Catalogue, CatalogueFault> {
    let mut catalogue = CatalogueBuilder::with_door(app.state::<Door>().inner().clone());
    register(app, &mut catalogue);
    catalogue.build()
}

/// The handler is installed before the app and its state exist, so the first call builds the
/// catalogue: a call carries the app.
struct PageTransport<R: Runtime> {
    mint: Arc<PageMint>,
    register: Register<R>,
    catalogue: OnceLock<Catalogue>,
    failures_logged: Arc<FailuresLogged>,
}

impl<R: Runtime> PageTransport<R> {
    fn new(mint: Arc<PageMint>, register: Register<R>) -> Self {
        Self {
            mint,
            register,
            catalogue: OnceLock::new(),
            failures_logged: Arc::default(),
        }
    }

    fn before(
        self,
        command_list: impl Fn(Invoke<R>) -> bool + Send + Sync + 'static,
    ) -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
        move |invoke| match self.dispatch(&invoke) {
            Err(Failure::UnknownOperation) => command_list(invoke),
            Ok(Dispatched::Pending(fetch)) => {
                self.wait_for(invoke, fetch);
                true
            }
            Ok(Dispatched::Acting(press)) => {
                match steps_of(&invoke) {
                    Ok(on_step) => self.wait_for(invoke, press.telling(on_step)),
                    Err(failure) => self.failures_logged.reply(invoke, Err(failure)),
                }
                true
            }
            Ok(Dispatched::Answered(answer)) => {
                self.failures_logged.reply(invoke, Ok(answer));
                true
            }
            Err(failure) => {
                self.failures_logged.reply(invoke, Err(failure));
                true
            }
        }
    }

    fn wait_for(&self, invoke: Invoke<R>, fetch: PendingFetch) {
        let failures_logged = Arc::clone(&self.failures_logged);
        tauri::async_runtime::spawn(async move {
            let asked_at = Instant::now();
            let answer = fetch.run().await;
            let took_ms = asked_at.elapsed().as_millis();
            log::debug!("operation {} took {took_ms} ms", invoke.message.command());
            failures_logged.reply(invoke, answer);
        });
    }

    fn dispatch(&self, invoke: &Invoke<R>) -> Result<Dispatched, Failure> {
        let message = &invoke.message;
        let input = match message.payload() {
            InvokeBody::Json(input) => input,
            InvokeBody::Raw(_) => &Value::Null,
        };
        self.catalogue(message.webview_ref().app_handle()).dispatch(
            &self.mint.caller(),
            message.command(),
            input,
        )
    }

    /// A catalogue that cannot be built fails here, in a test before any launch.
    fn catalogue(&self, app: &AppHandle<R>) -> &Catalogue {
        self.catalogue.get_or_init(|| {
            catalogue_of(app, self.register)
                .expect("no name is listed twice and no act can skip its second look")
        })
    }
}

/// Where a press tells each step: the channel the page sent with it, if it wants to hear them.
#[derive(Deserialize)]
struct ToldSteps {
    steps: Option<JavaScriptChannelId>,
}

fn steps_of<R: Runtime>(invoke: &Invoke<R>) -> Result<OnStep, Failure> {
    let message = &invoke.message;
    let told = match message.payload() {
        InvokeBody::Json(asked) => ToldSteps::deserialize(asked).map_err(Failure::InvalidInput)?,
        InvokeBody::Raw(_) => ToldSteps { steps: None },
    };
    let steps: Option<Channel<Step>> = told.steps.map(|id| id.channel_on(message.webview()));
    let act = message.command().to_string();
    Ok(Box::new(move |step| {
        if let Some(error) = step.disk_error() {
            let disk = kind_and_number(error);
            log::warn!("a line of {act} is not in the act log{disk}");
        }
        if let Some(steps) = &steps {
            // A window that is gone hears nothing; the change goes on without it.
            let _ = steps.send(step);
        }
    }))
}

/// Of an error whose text may name a path.
fn kind_and_number(error: &std::io::Error) -> String {
    let kind = error.kind();
    match error.raw_os_error() {
        Some(number) => format!(" ({kind:?}, os error {number})"),
        None => format!(" ({kind:?})"),
    }
}

/// The failures in the app log, by operation and code, of each operation since it last answered. A
/// read that fails at every poll is one line, not one a second.
#[derive(Default)]
struct FailuresLogged(Mutex<HashSet<(String, &'static str)>>);

impl FailuresLogged {
    /// The page receives what a `#[tauri::command]` would send it: the value alone, or the
    /// failure as the rejection. The app log names the operation and the code; an error under
    /// the failure is not written, since it can quote what the page sent: of a disk's, its kind.
    fn reply<R: Runtime>(&self, invoke: Invoke<R>, answer: Result<AnswerJson, Failure>) {
        let operation = invoke.message.command();
        match answer {
            Ok(answer) => {
                self.forget(operation);
                invoke.resolver.resolve(Response::new(answer.into_string()));
            }
            Err(failure) => {
                let code = failure.code();
                if self.is_new(operation, code) {
                    let level = match failure.class() {
                        FailureClass::Defect => log::Level::Error,
                        FailureClass::Invalid
                        | FailureClass::NotAllowed
                        | FailureClass::Changed
                        | FailureClass::Superseded
                        | FailureClass::NotNow
                        | FailureClass::Outside => log::Level::Warn,
                    };
                    let disk = failure.disk_error().map(kind_and_number);
                    let disk = disk.unwrap_or_default();
                    log::log!(level, "operation {operation} failed: {code}{disk}");
                }
                invoke.resolver.reject(failure.told());
            }
        }
    }

    fn is_new(&self, operation: &str, code: &'static str) -> bool {
        let mut logged = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        logged.insert((operation.to_string(), code))
    }

    fn forget(&self, operation: &str) {
        let mut logged = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        logged.retain(|(failed, _)| failed != operation);
    }
}
