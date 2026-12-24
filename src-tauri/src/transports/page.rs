use std::collections::HashSet;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::Instant;

use act_door::{
    AnswerJson, Catalogue, CatalogueBuilder, CatalogueFault, Dispatched, Failure, PageMint,
    PendingFetch,
};
use atlas_contract::FailureClass;
use serde_json::Value;
use tauri::ipc::{Invoke, InvokeBody, Response};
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

fn catalogue_of<R: Runtime>(
    app: &AppHandle<R>,
    register: Register<R>,
) -> Result<Catalogue, CatalogueFault> {
    let mut catalogue = CatalogueBuilder::default();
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
                self.wait_for(invoke, press.telling(Box::new(|_| {})));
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

    /// A name used twice fails here, in a test before any launch.
    fn catalogue(&self, app: &AppHandle<R>) -> &Catalogue {
        self.catalogue.get_or_init(|| {
            catalogue_of(app, self.register).expect("every operation has a name of its own")
        })
    }
}

/// The failures in the app log, by operation and code, of each operation since it last answered. A
/// read that fails at every poll is one line, not one a second.
#[derive(Default)]
struct FailuresLogged(Mutex<HashSet<(String, &'static str)>>);

impl FailuresLogged {
    /// The page receives what a `#[tauri::command]` would send it: the value alone, or the
    /// failure as the rejection. The app log names the operation and the code; an error under
    /// the failure is not written, since it can quote what the page sent.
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
                    log::log!(level, "operation {operation} failed: {code}");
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
