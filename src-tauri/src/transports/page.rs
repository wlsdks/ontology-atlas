use std::collections::HashSet;
use std::fmt;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::Instant;

use act_door::{
    AnswerJson, Caller, Catalogue, CatalogueBuilder, CatalogueFault, Dispatched, Door, Failure,
    OnStep, PageMint, PendingFetch, RequestId, Step,
};
use atlas_contract::FailureClass;
use serde::Deserialize;
use serde_json::Value;
use tauri::ipc::{Channel, Invoke, InvokeBody, JavaScriptChannelId, Response};
use tauri::{AppHandle, Manager, Runtime};

mod streams;
#[cfg(test)]
pub(crate) mod tests;

pub(crate) use streams::PageStreams;

/// The log target of this module. A development build logs how long each fetch took under it.
#[cfg(debug_assertions)]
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
        move |invoke| {
            let caller = self.mint.caller();
            let request = caller.request();
            match self.dispatch(&caller, &invoke) {
                Err(Failure::UnknownOperation) => command_list(invoke),
                Ok(Dispatched::Pending(fetch)) => {
                    self.wait_for(Call::of(request, invoke), fetch);
                    true
                }
                Ok(Dispatched::Acting(press)) => {
                    let call = Call::pressing(press.request().into(), invoke);
                    match steps_of(&call) {
                        Ok(on_step) => self.wait_for(call, press.telling(on_step)),
                        Err(failure) => self.failures_logged.reply(call, Err(failure)),
                    }
                    true
                }
                Ok(Dispatched::Streaming(ask)) => {
                    let answer = streams::answer(&invoke, ask);
                    self.failures_logged
                        .reply(Call::of(request, invoke), answer);
                    true
                }
                Ok(Dispatched::Answered(answer)) => {
                    let answer = Ok(json(answer));
                    self.failures_logged
                        .reply(Call::of(request, invoke), answer);
                    true
                }
                Err(failure) => {
                    self.failures_logged
                        .reply(Call::of(request, invoke), Err(failure));
                    true
                }
            }
        }
    }

    fn wait_for(&self, call: Call<R>, fetch: PendingFetch) {
        let failures_logged = Arc::clone(&self.failures_logged);
        tauri::async_runtime::spawn(async move {
            let asked_at = Instant::now();
            let answer = fetch.run().await;
            let took_ms = asked_at.elapsed().as_millis();
            log::debug!("operation {} took {took_ms} ms", call.asked);
            failures_logged.reply(call, answer.map(json));
        });
    }

    fn dispatch(&self, caller: &Caller, invoke: &Invoke<R>) -> Result<Dispatched, Failure> {
        let message = &invoke.message;
        let input = match message.payload() {
            InvokeBody::Json(input) => input,
            InvokeBody::Raw(_) => &Value::Null,
        };
        self.catalogue(message.webview_ref().app_handle()).dispatch(
            caller,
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

/// What the page waits for an answer to, by the name the app log gives it.
struct Call<R: Runtime> {
    invoke: Invoke<R>,
    asked: Asked,
}

/// The operation, and the one ask of it: a person reports a failure by its id.
#[derive(Debug, Clone)]
struct Asked {
    operation: String,
    request: RequestId,
    is_press: bool,
}

impl<R: Runtime> Call<R> {
    fn of(request: RequestId, invoke: Invoke<R>) -> Self {
        let asked = Asked {
            operation: invoke.message.command().to_string(),
            request,
            is_press: false,
        };
        Self { invoke, asked }
    }

    fn pressing(request: RequestId, invoke: Invoke<R>) -> Self {
        let mut call = Self::of(request, invoke);
        call.asked.is_press = true;
        call
    }
}

impl fmt::Display for Asked {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{} (request {})", self.operation, self.request)
    }
}

/// Where a press tells each step: the channel the page sent with it, if it wants to hear them.
#[derive(Deserialize)]
struct ToldSteps {
    steps: Option<JavaScriptChannelId>,
}

fn steps_of<R: Runtime>(call: &Call<R>) -> Result<OnStep, Failure> {
    let message = &call.invoke.message;
    let told = match message.payload() {
        InvokeBody::Json(asked) => ToldSteps::deserialize(asked).map_err(Failure::InvalidInput)?,
        InvokeBody::Raw(_) => ToldSteps { steps: None },
    };
    let steps: Option<Channel<Step>> = told.steps.map(|id| id.channel_on(message.webview()));
    let asked = call.asked.clone();
    Ok(Box::new(move |step| {
        if let Some(error) = step.disk_error() {
            let disk = kind_and_number(error);
            log::warn!("a line of {asked} is not in the act log{disk}");
        }
        if let Some(steps) = &steps {
            // A window that is gone hears nothing; the change goes on without it.
            let _ = steps.send(step);
        }
    }))
}

fn json(answer: AnswerJson) -> Response {
    Response::new(answer.into_string())
}

/// Of an error whose text may name a path.
fn kind_and_number(error: &std::io::Error) -> String {
    let kind = error.kind();
    match error.raw_os_error() {
        Some(number) => format!(" ({kind:?}, os error {number})"),
        None => format!(" ({kind:?})"),
    }
}

/// The failures in the app log, by what was asked and code, of each operation since it last answered.
/// A read that fails at every poll is one line of a released app, not one a second: the next ones are at
/// the debug level, which only a development build keeps. Each press that fails has its own.
#[derive(Default)]
struct FailuresLogged(Mutex<HashSet<LoggedFailure>>);

#[derive(PartialEq, Eq, Hash)]
struct LoggedFailure {
    operation: String,
    /// Of a press alone, since each has a line of its own.
    press: Option<RequestId>,
    code: &'static str,
}

impl FailuresLogged {
    /// The page receives what a `#[tauri::command]` would send it: the value alone, or the
    /// failure as the rejection. The app log names the operation and the code; an error under
    /// the failure is not written, since it can quote what the page sent: of a disk's, its kind.
    fn reply<R: Runtime>(&self, call: Call<R>, answer: Result<Response, Failure>) {
        let Call { invoke, asked } = call;
        match answer {
            Ok(answer) => {
                self.forget(&asked.operation);
                invoke.resolver.resolve(answer);
            }
            Err(failure) => {
                let code = failure.code();
                let level = if self.is_new(&asked, code) {
                    match failure.class() {
                        FailureClass::Defect => log::Level::Error,
                        FailureClass::Invalid
                        | FailureClass::NotAllowed
                        | FailureClass::Changed
                        | FailureClass::Superseded
                        | FailureClass::NotNow
                        | FailureClass::Outside => log::Level::Warn,
                    }
                } else {
                    log::Level::Debug
                };
                let disk = failure.disk_error().map(kind_and_number);
                let disk = disk.unwrap_or_default();
                log::log!(level, "operation {asked} failed: {code}{disk}");
                invoke.resolver.reject(failure.told_of(asked.request));
            }
        }
    }

    fn is_new(&self, asked: &Asked, code: &'static str) -> bool {
        let mut logged = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        logged.insert(LoggedFailure {
            operation: asked.operation.clone(),
            press: asked.is_press.then_some(asked.request),
            code,
        })
    }

    fn forget(&self, operation: &str) {
        let mut logged = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        logged.retain(|failed| failed.operation != operation);
    }
}
